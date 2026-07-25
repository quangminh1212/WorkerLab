from pathlib import Path

from workerlab import __version__
from workerlab.sources import check_catalog, format_catalog, load_catalog
from workerlab.state import enqueue_job, init_project, load_state, status_report
from workerlab.cli import main
from workerlab.upstream import load_openworker_models, probe_upstream


def test_version():
    assert __version__


def test_cli_smoke():
    assert main(["smoke"]) == 0


def test_sources_catalog():
    entries = load_catalog()
    ids = {e.id for e in entries}
    assert "openwork" in ids
    assert "openworker" in ids
    # highest-star entry first in formatted output
    text = format_catalog()
    assert "different-ai/openwork" in text
    assert "andrewyng/openworker" in text
    assert check_catalog() == []


def test_upstream_openworker_models():
    probe = probe_upstream()
    assert probe.openworker_ok
    assert probe.openwork_ok
    assert probe.models_ok
    mod = load_openworker_models()
    assert hasattr(mod, "TaskRun")
    assert hasattr(mod, "ScheduledTask")


def test_job_lifecycle(tmp_path: Path):
    project = tmp_path / "demo"
    init_project(project, name="demo")
    job = enqueue_job(project, title="t1", payload={"n": 1})
    assert job["status"] == "queued"
    assert job["run_id"].startswith("run-")
    state = load_state(project)
    assert len(state["jobs"]) == 1
    assert main(["run", str(project), "--once"]) == 0
    state = load_state(project)
    assert state["jobs"][0]["status"] == "ok"
    report = status_report(project)
    assert "ok=1" in report
