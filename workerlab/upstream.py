"""Self-health probe for WorkerLab (no third-party labs vendored).

Job lifecycle naming still follows common worker patterns
(run_id / queued|running|ok|error|skipped) implemented in workerlab.state.
"""

from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path

from workerlab.paths import repo_root
from workerlab.state import VALID_STATUSES


@dataclass
class SelfProbe:
    root: Path
    package_ok: bool
    state_module_ok: bool
    detail: list[str]


def probe_self() -> SelfProbe:
    root = repo_root()
    detail: list[str] = []
    package_ok = (
        (root / "workerlab" / "cli.py").is_file()
        and (root / "workerlab" / "state.py").is_file()
        and (root / "workerlab" / "live.py").is_file()
    )
    state_module_ok = set(VALID_STATUSES) >= {
        "queued",
        "running",
        "ok",
        "error",
        "skipped",
    }
    if package_ok:
        detail.append(f"package: {root / 'workerlab'}")
    else:
        detail.append("package: MISSING workerlab/cli.py, state.py, or live.py")
    if state_module_ok:
        detail.append(f"statuses: {', '.join(VALID_STATUSES)}")
    else:
        detail.append("statuses: incomplete VALID_STATUSES")
    return SelfProbe(
        root=root,
        package_ok=package_ok,
        state_module_ok=state_module_ok,
        detail=detail,
    )


def format_probe(p: SelfProbe | None = None) -> str:
    p = p or probe_self()
    lines = [
        "WorkerLab self probe:",
        f"  root:    {p.root}",
        f"  package: {'OK' if p.package_ok else 'FAIL'}",
        f"  state:   {'OK' if p.state_module_ok else 'FAIL'}",
    ]
    for d in p.detail:
        lines.append(f"  - {d}")
    ok = p.package_ok and p.state_module_ok
    lines.append(f"probe={'pass' if ok else 'fail'}")
    return "\n".join(lines)


def repo_layout_summary() -> str:
    root = repo_root()
    return (
        f"WorkerLab root: {root}\n"
        f"  workerlab/   live agent monitor + file-backed jobs\n"
        f"  skills/      Hermes skill attach\n"
        f"  sources/     reference catalog (external projects, not vendored)\n"
    )


# Back-compat aliases used by older call sites
def probe_upstream() -> SelfProbe:
    return probe_self()
