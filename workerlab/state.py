"""File-backed job project state (YAML)."""

from __future__ import annotations

import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import yaml

VALID_STATUSES = ("queued", "running", "done", "failed", "skipped")


def _utc_now() -> str:
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat()


def project_dir(path: Path) -> Path:
    p = Path(path)
    if p.is_file():
        return p.parent
    return p


def state_path(project: Path) -> Path:
    return project_dir(project) / "worker-state.yaml"


def load_state(project: Path) -> dict[str, Any]:
    sp = state_path(project)
    if not sp.is_file():
        raise FileNotFoundError(f"missing worker state: {sp} (run workerlab init first)")
    data = yaml.safe_load(sp.read_text(encoding="utf-8")) or {}
    if not isinstance(data, dict):
        raise ValueError(f"invalid state file: {sp}")
    data.setdefault("name", project_dir(project).name)
    data.setdefault("jobs", [])
    if not isinstance(data["jobs"], list):
        data["jobs"] = []
    return data


def save_state(project: Path, state: dict[str, Any]) -> Path:
    root = project_dir(project)
    root.mkdir(parents=True, exist_ok=True)
    sp = state_path(root)
    sp.write_text(
        yaml.safe_dump(state, sort_keys=False, allow_unicode=True),
        encoding="utf-8",
    )
    return sp


def init_project(project: Path, name: str | None = None) -> Path:
    root = project_dir(project)
    root.mkdir(parents=True, exist_ok=True)
    sp = state_path(root)
    if sp.is_file():
        return sp
    state = {
        "name": name or root.name,
        "created_at": _utc_now(),
        "jobs": [],
    }
    return save_state(root, state)


def enqueue_job(
    project: Path,
    title: str,
    payload: dict[str, Any] | None = None,
) -> dict[str, Any]:
    state = load_state(project)
    job = {
        "job_id": str(uuid.uuid4())[:8],
        "title": title,
        "status": "queued",
        "payload": payload or {},
        "created_at": _utc_now(),
        "updated_at": _utc_now(),
        "result": None,
        "error": None,
    }
    state["jobs"].append(job)
    save_state(project, state)
    return job


def claim_next(project: Path) -> dict[str, Any] | None:
    state = load_state(project)
    for job in state["jobs"]:
        if job.get("status") == "queued":
            job["status"] = "running"
            job["updated_at"] = _utc_now()
            save_state(project, state)
            return job
    return None


def finish_job(
    project: Path,
    job_id: str,
    *,
    ok: bool = True,
    result: Any = None,
    error: str | None = None,
) -> dict[str, Any]:
    state = load_state(project)
    for job in state["jobs"]:
        if job.get("job_id") == job_id:
            job["status"] = "done" if ok else "failed"
            job["result"] = result
            job["error"] = error
            job["updated_at"] = _utc_now()
            save_state(project, state)
            return job
    raise KeyError(f"job not found: {job_id}")


def status_report(project: Path) -> str:
    state = load_state(project)
    jobs = state.get("jobs") or []
    counts: dict[str, int] = {s: 0 for s in VALID_STATUSES}
    for j in jobs:
        st = j.get("status") or "queued"
        counts[st] = counts.get(st, 0) + 1
    lines = [
        f"project={state.get('name')} jobs={len(jobs)}",
        " ".join(f"{k}={v}" for k, v in counts.items()),
    ]
    for j in jobs:
        lines.append(
            f"  [{j.get('status')}] {j.get('job_id')} {j.get('title')}"
        )
    return "\n".join(lines)
