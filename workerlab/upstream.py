"""Load / probe OpenWorker (andrewyng) and OpenWork (different-ai) submodules.

Job lifecycle and naming follow OpenWorker automation models
(TaskRun / ScheduledTask) from labs/openworker/coworker/automation/models.py.
"""

from __future__ import annotations

import importlib.util
import sys
from dataclasses import dataclass
from pathlib import Path
from types import ModuleType
from typing import Any

from workerlab.paths import labs_openwork, labs_openworker, repo_root


@dataclass
class UpstreamProbe:
    openworker_root: Path
    openwork_root: Path
    openworker_ok: bool
    openwork_ok: bool
    openworker_commit: str | None
    openwork_commit: str | None
    models_ok: bool
    models_error: str | None
    detail: list[str]


def _git_short(path: Path) -> str | None:
    head = path / ".git"
    if not path.is_dir():
        return None
    # submodule: .git may be a file pointing at parent modules
    try:
        import subprocess

        r = subprocess.run(
            ["git", "-C", str(path), "rev-parse", "--short", "HEAD"],
            capture_output=True,
            text=True,
            timeout=10,
            check=False,
        )
        if r.returncode == 0:
            return (r.stdout or "").strip() or None
    except Exception:
        pass
    return None


def _marker_ok(root: Path, *parts: str) -> bool:
    return root.is_dir() and (root.joinpath(*parts)).is_file()


def load_openworker_models() -> ModuleType:
    """Import OpenWorker automation models without pulling scheduler/engine deps."""
    root = labs_openworker()
    models_py = root / "coworker" / "automation" / "models.py"
    if not models_py.is_file():
        raise FileNotFoundError(
            f"OpenWorker models missing: {models_py} "
            "(run: git submodule update --init labs/openworker)"
        )
    # Ensure coworker package is importable for relative imports inside models if needed
    root_s = str(root)
    if root_s not in sys.path:
        sys.path.insert(0, root_s)
    name = "workerlab_upstream_openworker_models"
    spec = importlib.util.spec_from_file_location(name, models_py)
    if spec is None or spec.loader is None:
        raise ImportError(f"cannot load {models_py}")
    mod = importlib.util.module_from_spec(spec)
    # models.py only needs stdlib at class body; grant_entries imports connectors lazily
    sys.modules[name] = mod
    spec.loader.exec_module(mod)
    for attr in ("TaskRun", "ScheduledTask", "Schedule"):
        if not hasattr(mod, attr):
            raise ImportError(f"OpenWorker models missing {attr}")
    return mod


def probe_upstream() -> UpstreamProbe:
    ow = labs_openworker()
    ow_desk = labs_openwork()
    detail: list[str] = []
    openworker_ok = _marker_ok(ow, "coworker", "engine.py") and _marker_ok(
        ow, "coworker", "automation", "models.py"
    )
    openwork_ok = _marker_ok(ow_desk, "package.json") and _marker_ok(
        ow_desk, "README.md"
    )
    if openworker_ok:
        detail.append(f"openworker engine: {ow / 'coworker' / 'engine.py'}")
    else:
        detail.append("openworker engine: MISSING (init labs/openworker)")
    if openwork_ok:
        detail.append(f"openwork desktop: {ow_desk / 'package.json'}")
    else:
        detail.append("openwork desktop: MISSING (init labs/openwork)")

    models_ok = False
    models_error = None
    if openworker_ok:
        try:
            mod = load_openworker_models()
            models_ok = True
            detail.append(
                "models: TaskRun/ScheduledTask/Schedule OK "
                f"({mod.__file__})"
            )
        except Exception as e:
            models_error = str(e)
            detail.append(f"models: FAIL {e}")

    return UpstreamProbe(
        openworker_root=ow,
        openwork_root=ow_desk,
        openworker_ok=openworker_ok,
        openwork_ok=openwork_ok,
        openworker_commit=_git_short(ow),
        openwork_commit=_git_short(ow_desk),
        models_ok=models_ok,
        models_error=models_error,
        detail=detail,
    )


def format_probe(p: UpstreamProbe | None = None) -> str:
    p = p or probe_upstream()
    lines = [
        "WorkerLab upstream probe (OpenWorker / OpenWork):",
        f"  openworker: {'OK' if p.openworker_ok else 'FAIL'} "
        f"commit={p.openworker_commit or '?'} path={p.openworker_root}",
        f"  openwork:   {'OK' if p.openwork_ok else 'FAIL'} "
        f"commit={p.openwork_commit or '?'} path={p.openwork_root}",
        f"  models:     {'OK' if p.models_ok else 'FAIL'}"
        + (f" ({p.models_error})" if p.models_error else ""),
    ]
    for d in p.detail:
        lines.append(f"  - {d}")
    ok = p.openworker_ok and p.openwork_ok and p.models_ok
    lines.append(f"probe={'pass' if ok else 'fail'}")
    return "\n".join(lines)


def openworker_cli_module() -> Any:
    """Import coworker.cli from labs/openworker (requires openworker deps installed)."""
    root = labs_openworker()
    if not root.is_dir():
        raise FileNotFoundError(root)
    root_s = str(root)
    if root_s not in sys.path:
        sys.path.insert(0, root_s)
    from coworker import cli as coworker_cli  # type: ignore

    return coworker_cli


def repo_layout_summary() -> str:
    root = repo_root()
    return (
        f"WorkerLab root: {root}\n"
        f"  labs/openworker → andrewyng/openworker (Python engine)\n"
        f"  labs/openwork   → different-ai/openwork (highest-star desktop)\n"
    )
