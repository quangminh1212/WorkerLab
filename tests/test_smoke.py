from pathlib import Path

from workerlab import __version__
from workerlab.state import enqueue_job, init_project, load_state, status_report
from workerlab.cli import main


def test_version():
    assert __version__


def test_cli_smoke():
    assert main(["smoke"]) == 0


def test_job_lifecycle(tmp_path: Path):
    project = tmp_path / "demo"
    init_project(project, name="demo")
    job = enqueue_job(project, title="t1", payload={"n": 1})
    assert job["status"] == "queued"
    state = load_state(project)
    assert len(state["jobs"]) == 1
    assert main(["run", str(project), "--once"]) == 0
    state = load_state(project)
    assert state["jobs"][0]["status"] == "done"
    report = status_report(project)
    assert "done=1" in report
