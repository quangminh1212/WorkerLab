from pathlib import Path

from workerlab import __version__
from workerlab.cli import main
from workerlab.live import (
    AgentSnapshot,
    build_connections,
    collect_all,
    format_live_report,
    format_snapshot,
    normalize_phase,
    probe_grok,
    probe_hermes,
    status_text,
)
from workerlab.context import collect_context, inventory_grok
from workerlab.sources import check_catalog, format_catalog, load_catalog
from workerlab.state import enqueue_job, init_project, load_state, status_report
from workerlab.upstream import probe_self


def test_version():
    assert __version__
    assert __version__.startswith("0.")
    assert tuple(int(x) for x in __version__.split(".")[:2]) >= (0, 4)


def test_normalize_phase():
    assert normalize_phase("responding") == "responding"
    assert normalize_phase("tool") == "tool_running"
    assert normalize_phase("REASONING") == "thinking"
    assert normalize_phase("nope") == "unknown"
    assert normalize_phase(None) == "unknown"
    s = AgentSnapshot(agent="x", label="X", phase="response")
    assert s.phase == "responding"


def test_connections_and_status():
    conns = build_connections(
        model="grok-4.5",
        cwd=r"C:\Dev\AgentLab",
        current_tools=["run_terminal_command"],
        recent_tools=["read_file", "run_terminal_command"],
        pids=[1],
        phase="tool_running",
        alive=True,
    )
    kinds = {c["kind"] for c in conns}
    assert "model" in kinds
    assert "workspace" in kinds
    assert "process" in kinds
    assert any(c["label"] == "run_terminal_command" and c.get("active") for c in conns)
    assert "Đang gọi" in status_text(
        "tool_running", current_tools=["read_file"], alive=True
    )
    s = AgentSnapshot(
        agent="grok",
        label="Grok CLI",
        alive=True,
        phase="idle",
        current_tools=[],
        recent_tools=["read_file"],
        model="grok-4.5",
        cwd=r"C:\Dev\WorkerLab",
        pids=[9],
    )
    assert s.status
    assert s.connections
    assert s.process_alive
    d = s.to_dict()
    assert "connections" in d and "status" in d


def test_cli_smoke():
    assert main(["smoke"]) == 0


def test_sources_catalog():
    entries = load_catalog()
    ids = {e.id for e in entries}
    # External references only — not vendored submodules
    assert "openwork" in ids
    assert "openworker" in ids
    assert all(
        e.status == "referenced" or e.id in ("hermes-agent", "grok-cli")
        for e in entries
    )
    text = format_catalog()
    assert "different-ai/openwork" in text
    assert "andrewyng/openworker" in text
    assert check_catalog() == []


def test_self_probe():
    probe = probe_self()
    assert probe.package_ok
    assert probe.state_module_ok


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


def test_live_collect_no_crash():
    snaps = collect_all(include_idle_installed=True)
    assert isinstance(snaps, list)
    for s in snaps:
        assert isinstance(s, AgentSnapshot)
        assert s.agent
        assert s.label
    text = format_live_report(snaps)
    assert "WorkerLab live" in text
    assert main(["live"]) == 0
    assert main(["agents"]) == 0


def test_context_inventory():
    grok = inventory_grok()
    assert grok.get("agent") == "grok"
    assert isinstance(grok.get("mcp"), list)
    assert isinstance(grok.get("skills"), list)
    data = collect_context()
    assert "groups" in data and "summary" in data
    kinds = {g["kind"] for g in data["groups"]}
    assert "mcp" in kinds
    assert "skill" in kinds
    assert "rule" in kinds
    assert main(["context"]) == 0


def test_live_format_snapshot():
    s = AgentSnapshot(
        agent="grok",
        label="Grok CLI",
        alive=True,
        phase="tool_running",
        current_tools=["read_file"],
        thinking="probe paths",
        session_id="sess-1",
    )
    out = format_snapshot(s)
    assert "Grok CLI" in out
    assert "read_file" in out
    assert "probe paths" in out


def test_probe_grok_and_hermes_shapes():
    # Must return list (empty OK if agent not installed on CI)
    g = probe_grok([])
    h = probe_hermes([])
    assert isinstance(g, list)
    assert isinstance(h, list)
    for s in g + h:
        assert s.agent in ("grok", "hermes")
        assert isinstance(s.recent_tools, list)
        assert isinstance(s.current_tools, list)
