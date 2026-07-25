import multiprocessing
import os
from datetime import datetime, timedelta, timezone
from pathlib import Path

import pytest
import yaml

import workerlab.state as state_module
from workerlab.state import claim_next, enqueue_job, finish_job, init_project, load_state, save_state, state_path


def _enqueue_many(project: str, count: int) -> None:
    for index in range(count):
        enqueue_job(Path(project), f"job-{os.getpid()}-{index}")


def test_concurrent_enqueues_are_not_lost(tmp_path: Path):
    project = tmp_path / "queue"
    init_project(project)
    workers = [multiprocessing.Process(target=_enqueue_many, args=(str(project), 12)) for _ in range(4)]
    for worker in workers:
        worker.start()
    for worker in workers:
        worker.join(20)
        assert worker.exitcode == 0
    jobs = load_state(project)["jobs"]
    assert len(jobs) == 48
    assert len({job["run_id"] for job in jobs}) == 48


def test_failed_atomic_replace_preserves_valid_primary(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    project = tmp_path / "queue"
    init_project(project)
    enqueue_job(project, "before")
    original = state_path(project).read_bytes()
    real_replace = state_module.os.replace

    def fail_primary(source, destination):
        if Path(destination) == state_path(project):
            raise OSError("simulated crash")
        return real_replace(source, destination)

    monkeypatch.setattr(state_module.os, "replace", fail_primary)
    changed = load_state(project)
    changed["name"] = "after"
    with pytest.raises(OSError, match="simulated crash"):
        save_state(project, changed)
    assert state_path(project).read_bytes() == original
    assert load_state(project)["name"] == "queue"


def test_corrupt_primary_recovers_from_valid_backup(tmp_path: Path):
    project = tmp_path / "queue"
    init_project(project)
    enqueue_job(project, "kept")
    enqueue_job(project, "creates-new-backup")
    state_path(project).write_text("jobs: [", encoding="utf-8")
    recovered = load_state(project)
    assert [job["title"] for job in recovered["jobs"]] == ["kept"]
    assert yaml.safe_load(state_path(project).read_text(encoding="utf-8"))["jobs"][0]["title"] == "kept"


def test_stale_claim_requeues_and_timestamps_are_utc(tmp_path: Path):
    project = tmp_path / "queue"
    init_project(project)
    job = enqueue_job(project, "retry")
    claimed = claim_next(project, lease_seconds=60)
    assert claimed and claimed["run_id"] == job["run_id"]
    current = load_state(project)
    current["jobs"][0]["lease_expires_at"] = (datetime.now(timezone.utc) - timedelta(seconds=1)).isoformat()
    save_state(project, current)
    recovered = load_state(project)["jobs"][0]
    assert recovered["status"] == "queued"
    assert recovered["started_at"] is None
    claimed = claim_next(project)
    finished = finish_job(project, claimed["run_id"], result="done")
    for field in ("created_at", "started_at", "finished_at", "updated_at"):
        assert datetime.fromisoformat(finished[field]).utcoffset() == timedelta(0)


def test_only_running_job_can_finish(tmp_path: Path):
    project = tmp_path / "queue"
    init_project(project)
    job = enqueue_job(project, "queued")
    with pytest.raises(ValueError, match="not running"):
        finish_job(project, job["run_id"])
