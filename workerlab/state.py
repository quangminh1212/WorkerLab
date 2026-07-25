"""Crash-safe, single-machine YAML job queue."""

from __future__ import annotations

import os
import socket
import tempfile
import uuid
from contextlib import contextmanager
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Iterator

import yaml

VALID_STATUSES = ("queued", "running", "ok", "error", "skipped")
_STATUS_ALIASES = {"done": "ok", "failed": "error", "success": "ok"}
_DEFAULT_LEASE_SECONDS = 300


def _utc_now() -> str:
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat()


def _parse_utc(value: Any) -> datetime | None:
    if not isinstance(value, str):
        return None
    try:
        parsed = datetime.fromisoformat(value.replace("Z", "+00:00"))
        return parsed.astimezone(timezone.utc) if parsed.tzinfo else parsed.replace(tzinfo=timezone.utc)
    except ValueError:
        return None


def project_dir(path: Path) -> Path:
    p = Path(path)
    return p.parent if p.is_file() else p


def state_path(project: Path) -> Path:
    return project_dir(project) / "worker-state.yaml"


def _backup_path(project: Path) -> Path:
    return state_path(project).with_suffix(".yaml.bak")


def normalize_status(status: str | None) -> str:
    st = _STATUS_ALIASES.get((status or "queued").strip().lower(), (status or "queued").strip().lower())
    return st if st in VALID_STATUSES else "queued"


@contextmanager
def _project_lock(project: Path) -> Iterator[None]:
    """OS lock released automatically when the process exits."""
    root = project_dir(project)
    root.mkdir(parents=True, exist_ok=True)
    handle = (root / ".worker-state.lock").open("a+b")
    try:
        if os.name == "nt":
            import msvcrt

            handle.seek(0)
            handle.write(b"0")
            handle.flush()
            handle.seek(0)
            msvcrt.locking(handle.fileno(), msvcrt.LK_LOCK, 1)
        else:
            import fcntl

            fcntl.flock(handle.fileno(), fcntl.LOCK_EX)
        yield
    finally:
        try:
            if os.name == "nt":
                handle.seek(0)
                msvcrt.locking(handle.fileno(), msvcrt.LK_UNLCK, 1)
            else:
                fcntl.flock(handle.fileno(), fcntl.LOCK_UN)
        finally:
            handle.close()


def _read_yaml(path: Path) -> dict[str, Any]:
    data = yaml.safe_load(path.read_text(encoding="utf-8")) or {}
    if not isinstance(data, dict) or not isinstance(data.get("jobs", []), list):
        raise ValueError(f"invalid state file: {path}")
    return data


def _normalize(data: dict[str, Any], project: Path) -> dict[str, Any]:
    data.setdefault("name", project_dir(project).name)
    data.setdefault("source", "workerlab")
    data.setdefault("jobs", [])
    for job in data["jobs"]:
        if isinstance(job, dict):
            job["status"] = normalize_status(job.get("status"))
            if "run_id" not in job and "job_id" in job:
                job["run_id"] = job["job_id"]
    return data


def _fsync_dir(path: Path) -> None:
    try:
        fd = os.open(path, os.O_RDONLY)
        try:
            os.fsync(fd)
        finally:
            os.close(fd)
    except OSError:  # Windows does not fsync directories.
        pass


def _atomic_bytes(path: Path, content: bytes) -> None:
    fd, raw = tempfile.mkstemp(prefix=f".{path.name}.", suffix=".tmp", dir=path.parent)
    tmp = Path(raw)
    try:
        with os.fdopen(fd, "wb") as stream:
            stream.write(content)
            stream.flush()
            os.fsync(stream.fileno())
        os.replace(tmp, path)
        _fsync_dir(path.parent)
    finally:
        tmp.unlink(missing_ok=True)


def _save_unlocked(project: Path, state: dict[str, Any]) -> Path:
    root = project_dir(project)
    root.mkdir(parents=True, exist_ok=True)
    target = state_path(root)
    backup = _backup_path(root)
    if target.is_file():
        try:
            _read_yaml(target)  # Never overwrite a valid backup with corrupt state.
        except (OSError, UnicodeError, yaml.YAMLError, ValueError):
            pass
        else:
            _atomic_bytes(backup, target.read_bytes())
    content = yaml.safe_dump(state, sort_keys=False, allow_unicode=True).encode("utf-8")
    _atomic_bytes(target, content)
    return target


def _load_unlocked(project: Path) -> dict[str, Any]:
    primary = state_path(project)
    if not primary.is_file():
        raise FileNotFoundError(f"missing worker state: {primary} (run workerlab init first)")
    try:
        data = _read_yaml(primary)
    except (OSError, UnicodeError, yaml.YAMLError, ValueError) as error:
        backup = _backup_path(project)
        try:
            data = _read_yaml(backup)
        except (OSError, UnicodeError, yaml.YAMLError, ValueError):
            raise ValueError(f"invalid state and backup: {primary}") from error
        _atomic_bytes(primary, backup.read_bytes())
    return _normalize(data, project)


def _recover_stale(state: dict[str, Any], now: datetime | None = None) -> bool:
    now = now or datetime.now(timezone.utc)
    changed = False
    for job in state["jobs"]:
        if not isinstance(job, dict) or normalize_status(job.get("status")) != "running":
            continue
        expiry = _parse_utc(job.get("lease_expires_at"))
        if expiry is not None and expiry > now:
            continue
        job.update(status="queued", started_at=None, claimed_by=None, lease_expires_at=None, updated_at=now.replace(microsecond=0).isoformat())
        changed = True
    return changed


def load_state(project: Path) -> dict[str, Any]:
    with _project_lock(project):
        state = _load_unlocked(project)
        if _recover_stale(state):
            _save_unlocked(project, state)
        return state


def save_state(project: Path, state: dict[str, Any]) -> Path:
    with _project_lock(project):
        return _save_unlocked(project, state)


def init_project(project: Path, name: str | None = None) -> Path:
    root = project_dir(project)
    with _project_lock(root):
        target = state_path(root)
        if target.is_file():
            return target
        return _save_unlocked(root, {"name": name or root.name, "source": "workerlab", "created_at": _utc_now(), "jobs": []})


def enqueue_job(project: Path, title: str, payload: dict[str, Any] | None = None, *, instructions: str | None = None, trigger: str = "manual") -> dict[str, Any]:
    with _project_lock(project):
        state = _load_unlocked(project)
        now = _utc_now()
        run_id = "run-" + uuid.uuid4().hex[:10]
        job = {"run_id": run_id, "job_id": run_id, "title": title, "instructions": instructions or title, "status": "queued", "payload": payload or {}, "trigger": trigger, "created_at": now, "updated_at": now, "started_at": None, "finished_at": None, "result_text": None, "result": None, "artifacts": [], "error": None, "session_id": f"__run__{run_id}", "claimed_by": None, "lease_expires_at": None}
        state["jobs"].append(job)
        _save_unlocked(project, state)
        return job.copy()


def claim_next(project: Path, *, lease_seconds: int = _DEFAULT_LEASE_SECONDS) -> dict[str, Any] | None:
    with _project_lock(project):
        state = _load_unlocked(project)
        _recover_stale(state)
        for job in state["jobs"]:
            if normalize_status(job.get("status")) == "queued":
                now = datetime.now(timezone.utc).replace(microsecond=0)
                job.update(status="running", started_at=now.isoformat(), updated_at=now.isoformat(), claimed_by=f"{socket.gethostname()}:{os.getpid()}", lease_expires_at=(now + timedelta(seconds=max(1, lease_seconds))).isoformat())
                _save_unlocked(project, state)
                return job.copy()
        return None


def finish_job(project: Path, run_id: str, *, ok: bool = True, result: Any = None, result_text: str | None = None, error: str | None = None, artifacts: list[str] | None = None, skipped: bool = False) -> dict[str, Any]:
    with _project_lock(project):
        state = _load_unlocked(project)
        for job in state["jobs"]:
            if (job.get("run_id") or job.get("job_id")) != run_id:
                continue
            if normalize_status(job.get("status")) != "running":
                raise ValueError(f"job is not running: {run_id}")
            now = _utc_now()
            job.update(status="skipped" if skipped else ("ok" if ok else "error"), result=result, result_text=str(result) if result_text is None and result is not None else result_text, error=error, finished_at=now, updated_at=now, claimed_by=None, lease_expires_at=None)
            if artifacts is not None:
                job["artifacts"] = list(artifacts)
            _save_unlocked(project, state)
            return job.copy()
    raise KeyError(f"job not found: {run_id}")


def status_report(project: Path) -> str:
    state = load_state(project)
    jobs = state.get("jobs") or []
    counts = {status: 0 for status in VALID_STATUSES}
    for job in jobs:
        status = normalize_status(job.get("status"))
        counts[status] = counts.get(status, 0) + 1
    lines = [f"project={state.get('name')} source={state.get('source')} jobs={len(jobs)}", " ".join(f"{key}={value}" for key, value in counts.items())]
    lines.extend(f"  [{normalize_status(job.get('status'))}] {job.get('run_id') or job.get('job_id')} {job.get('title')}" for job in jobs)
    return "\n".join(lines)
