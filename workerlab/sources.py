"""Reference catalog of external projects (not vendored into this repo)."""

from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path
from typing import Any

import yaml

from workerlab.paths import repo_root


def catalog_path() -> Path:
    return repo_root() / "sources" / "catalog.yaml"


@dataclass
class SourceEntry:
    id: str
    url: str
    license: str
    status: str
    role: str
    evidence: list[str]
    stars: int | None = None


def load_catalog() -> list[SourceEntry]:
    path = catalog_path()
    if not path.is_file():
        raise FileNotFoundError(f"catalog missing: {path}")
    data = yaml.safe_load(path.read_text(encoding="utf-8")) or {}
    out: list[SourceEntry] = []
    for e in data.get("entries") or []:
        if not isinstance(e, dict):
            continue
        stars = e.get("stars")
        out.append(
            SourceEntry(
                id=str(e.get("id") or ""),
                url=str(e.get("url") or ""),
                license=str(e.get("license") or ""),
                status=str(e.get("status") or "referenced"),
                role=str(e.get("role") or ""),
                evidence=[str(x) for x in (e.get("evidence") or [])],
                stars=int(stars) if stars is not None else None,
            )
        )
    return out


def check_catalog(root: Path | None = None) -> list[str]:
    root = root or repo_root()
    problems: list[str] = []
    entries = load_catalog()
    if not entries:
        problems.append("catalog empty")
        return problems
    for e in entries:
        if not e.id or not e.url:
            problems.append(f"incomplete entry: {e}")
            continue
        if e.status == "integrated":
            if not e.evidence:
                problems.append(f"{e.id}: integrated but no evidence paths")
            for rel in e.evidence:
                p = root / rel
                if not p.exists():
                    problems.append(f"{e.id}: missing evidence {rel}")
    return problems


def format_catalog() -> str:
    lines = ["WorkerLab reference sources (by stars):", ""]
    entries = sorted(
        load_catalog(),
        key=lambda x: (-(x.stars or 0), x.id),
    )
    for e in entries:
        star = f"★{e.stars}" if e.stars else "★?"
        lines.append(f"  [{e.status:10}] {star:8} {e.id:12} {e.url}")
        lines.append(f"               {e.role} ({e.license})")
    problems = check_catalog()
    lines.append("")
    if problems:
        lines.append(f"check: FAIL ({len(problems)})")
        for p in problems:
            lines.append(f"  - {p}")
    else:
        lines.append("check: PASS (catalog OK; third-party not vendored)")
    return "\n".join(lines)
