"""Repo root helpers."""

from __future__ import annotations

from pathlib import Path


def repo_root() -> Path:
    return Path(__file__).resolve().parent.parent


def labs_openworker() -> Path:
    return repo_root() / "labs" / "openworker"


def labs_openwork() -> Path:
    return repo_root() / "labs" / "openwork"
