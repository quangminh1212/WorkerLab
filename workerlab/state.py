"""File-backed job project state (YAML).

Job shape mirrors OpenWorker automation TaskRun fields
(see labs/openworker/coworker/automation/models.py):
  run_id, status (queued|running|ok|error|skipped), trigger, artifacts, error, result_text
"""

from __future__ import annotations

import time
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import yaml

# Align with OpenWorker TaskRun.status (+ queued for local queue layer)
VALID_STATUSES = ("queued", "running", "ok", "error", "skipped")
# Accept legacy WorkerLab names on read
_STATUS_ALIASES = {
    "done": "ok",
    "failed": "error",
    "success": "ok",
}


def _utc_now() -> str:
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat()


def _now_epoch() -> float:
    return time.time()


def project_dir(path: Path) -> Path:
    p = Path(path)
    if p.is_file():
        return p.parent
    return p


def state_path(project: Path) -> Path:
    return project_dir(project) / "worker-state.yaml"


def normalize_status(status: str | None) -> str:
    st = (status or "queued").strip().lower()
    st = _STATUS_ALIASES.get(st, st)
    if st not in VALID_STATUSES:
        return "queued"
    return st


def load_state(project: Path) -> dict[str, Any]:
    sp = state_path(project)
    if not sp.is_file():
        raise FileNotFoundError(f"missing worker state: {sp} (run workerlab init first)")
    data = yaml.safe_load(sp.read_text(encoding="utf-8")) or {}
    if not isinstance(data, dict):
        raise ValueError(f"invalid state file: {sp}")
    data.setdefault("name", project_dir(project).name)
    data.setdefault("source", "openworker")
    data.setdefault("jobs", [])
    if not isinstance(data["jobs"], list):
        data["jobs"] = []
    for j in data["jobs"]:
        if isinstance(j, dict):
            j["status"] = normalize_status(j.get("status"))
            # legacy job_id → run_id
            if "run_id" not in j and "job_id" in j:
                j["run_id"] = j["job_id"]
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
        "source": "openworker",
        "created_at": _utc_now(),
        "jobs": [],
    }
    return save_state(root, state)


def enqueue_job(
    project: Path,
    title: str,
    payload: dict[str, Any] | None = None,
    *,
    instructions: str | None = None,
    trigger: str = "manual",
) -> dict[str, Any]:
    """Enqueue a job shaped like OpenWorker TaskRun (+ title/instructions)."""
    state = load_state(project)
    run_id = "run-" + uuid.uuid4().hex[:10]
    job = {
        "run_id": run_id,
        "job_id": run_id,  # back-compat alias
        "title": title,
        "instructions": instructions or title,
        "status": "queued",
        "payload": payload or {},
        "trigger": trigger,
        "created_at": _utc_now(),
        "updated_at": _utc_now(),
        "started_at": None,
        "finished_at": None,
        "result_text": None,
        "result": None,
        "artifacts": [],
        "error": None,
        "session_id": f"__run__{run_id}",
    }
    state["jobs"].append(job)
    save_state(project, state)
    return job


def claim_next(project: Path) -> dict[str, Any] | None:
    state = load_state(project)
    for job in state["jobs"]:
        if normalize_status(job.get("status")) == "queued":
            job["status"] = "running"
            job["started_at"] = _now_epoch()
            job["updated_at"] = _utc_now()
            save_state(project, state)
            return job
    return None


def finish_job(
    project: Path,
    run_id: str,
    *,
    ok: bool = True,
    result: Any = None,
    result_text: str | None = None,
    error: str | None = None,
    artifacts: list[str] | None = None,
    skipped: bool = False,
) -> dict[str, Any]:
    state = load_state(project)
    for job in state["jobs"]:
        rid = job.get("run_id") or job.get("job_id")
        if rid == run_id:
            if skipped:
                job["status"] = "skipped"
            else:
                job["status"] = "ok" if ok else "error"
            job["result"] = result
            if result_text is None and result is not None:
                result_text = str(result)
            job["result_text"] = result_text
            job["error"] = error
            if artifacts is not None:
                job["artifacts"] = list(artifacts)
            job["finished_at"] = _now_epoch()
            job["updated_at"] = _utc_now()
            save_state(project, state)
            return job
    raise KeyError(f"job not found: {run_id}")


def status_report(project: Path) -> str:
    state = load_state(project)
    jobs = state.get("jobs") or []
    counts: dict[str, int] = {s: 0 for s in VALID_STATUSES}
    for j in jobs:
        st = normalize_status(j.get("status"))
        counts[st] = counts.get(st, 0) + 1
    lines = [
        f"project={state.get('name')} source={state.get('source')} jobs={len(jobs)}",
        " ".join(f"{k}={v}" for k, v in counts.items()),
    ]
    for j in jobs:
        rid = j.get("run_id") or j.get("job_id")
        lines.append(
            f"  [{normalize_status(j.get('status'))}] {rid} {j.get('title')}"
        )
    return "\n".join(lines)
