"""Inventory of agent CLI references: MCP, skills, rules, workflows, plugins, roles.

Reads local config/home dirs only (no network).
"""

from __future__ import annotations

import json
import os
import re
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from workerlab.live import grok_home, hermes_home

try:
    import tomllib  # py3.11+
except ImportError:  # pragma: no cover
    tomllib = None  # type: ignore


def _iso_now() -> str:
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z")


def _read_text(path: Path, limit: int = 4000) -> str | None:
    try:
        if not path.is_file():
            return None
        data = path.read_text(encoding="utf-8", errors="replace")
        return data[:limit]
    except OSError:
        return None


def _load_toml(path: Path) -> dict[str, Any]:
    if not path.is_file():
        return {}
    raw = path.read_bytes()
    if tomllib is not None:
        try:
            return tomllib.loads(raw.decode("utf-8", errors="replace"))
        except Exception:
            pass
    # minimal fallback for mcp_servers only
    return _parse_mcp_toml_fallback(raw.decode("utf-8", errors="replace"))


def _parse_mcp_toml_fallback(text: str) -> dict[str, Any]:
    """Regex fallback when tomllib unavailable / partial parse."""
    servers: dict[str, Any] = {}
    cur: str | None = None
    for line in text.splitlines():
        m = re.match(r"\[mcp_servers\.([^\].]+)\]\s*$", line.strip())
        if m:
            name = m.group(1)
            if name.endswith(".env"):
                cur = None
                continue
            cur = name
            servers[cur] = {"enabled": True}
            continue
        if cur is None:
            continue
        if line.strip().startswith("enabled"):
            servers[cur]["enabled"] = "true" in line.lower()
        elif line.strip().startswith("command"):
            servers[cur]["command"] = line.split("=", 1)[-1].strip().strip('"').strip("'")
        elif line.strip().startswith("url"):
            servers[cur]["url"] = line.split("=", 1)[-1].strip().strip('"').strip("'")
    return {"mcp_servers": servers}


def _skill_dirs(*roots: Path) -> list[dict[str, Any]]:
    items: list[dict[str, Any]] = []
    seen: set[str] = set()
    for root in roots:
        if not root.is_dir():
            continue
        try:
            entries = sorted(root.iterdir(), key=lambda p: p.name.lower())
        except OSError:
            continue
        for p in entries:
            if not p.is_dir() and not p.is_symlink():
                continue
            name = p.name
            if name.startswith(".") or name == "shared":
                continue
            key = name.lower()
            if key in seen:
                continue
            skill_md = p / "SKILL.md" if p.is_dir() else None
            if p.is_dir() and skill_md and not skill_md.is_file():
                # allow junction/dir without SKILL if named skill
                if not any(p.iterdir()) if p.is_dir() else True:
                    continue
            seen.add(key)
            items.append(
                {
                    "id": name,
                    "label": name,
                    "path": str(p),
                    "hasSkillMd": bool(skill_md and skill_md.is_file()) if skill_md else False,
                    "source": str(root),
                }
            )
    return items


def _list_named_files(root: Path, pattern: str = "*") -> list[dict[str, Any]]:
    if not root.is_dir():
        return []
    out: list[dict[str, Any]] = []
    try:
        for p in sorted(root.glob(pattern)):
            if p.name.startswith("."):
                continue
            if p.is_file() or p.is_dir():
                out.append({"id": p.stem, "label": p.name, "path": str(p)})
    except OSError:
        pass
    return out


def _active_cwds() -> list[Path]:
    """cwd from Grok active_sessions.json."""
    path = grok_home() / "active_sessions.json"
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except Exception:
        return []
    sessions = data if isinstance(data, list) else data.get("sessions") or data.get("active") or []
    if isinstance(data, dict) and not sessions:
        # sometimes dict keyed by id
        sessions = list(data.values()) if all(isinstance(v, dict) for v in data.values()) else []
    cwds: list[Path] = []
    seen: set[str] = set()
    for s in sessions if isinstance(sessions, list) else []:
        if not isinstance(s, dict):
            continue
        cwd = s.get("cwd") or (s.get("info") or {}).get("cwd")
        if not cwd:
            continue
        p = Path(str(cwd))
        key = str(p).lower()
        if key in seen:
            continue
        seen.add(key)
        cwds.append(p)
    return cwds


def _project_rules(cwds: list[Path]) -> list[dict[str, Any]]:
    names = (
        "AGENTS.md",
        "agents.md",
        "CLAUDE.md",
        "Claude.md",
        ".cursorrules",
        "rule.md",
        "RULES.md",
        ".grok/AGENTS.md",
    )
    items: list[dict[str, Any]] = []
    seen: set[str] = set()
    for cwd in cwds:
        for name in names:
            p = cwd / name
            if not p.is_file():
                continue
            key = str(p).lower()
            if key in seen:
                continue
            seen.add(key)
            items.append(
                {
                    "id": f"{cwd.name}:{p.name}",
                    "label": p.name,
                    "path": str(p),
                    "project": str(cwd),
                    "projectName": cwd.name,
                }
            )
        # .grok/rules or similar
        grok_dir = cwd / ".grok"
        if grok_dir.is_dir():
            for p in sorted(grok_dir.glob("*.md")):
                key = str(p).lower()
                if key in seen:
                    continue
                seen.add(key)
                items.append(
                    {
                        "id": f"{cwd.name}:{p.name}",
                        "label": f".grok/{p.name}",
                        "path": str(p),
                        "project": str(cwd),
                        "projectName": cwd.name,
                    }
                )
    return items


def _workflows(cwds: list[Path]) -> list[dict[str, Any]]:
    roots = [grok_home() / "workflows", Path.home() / ".grok" / "workflows"]
    for cwd in cwds:
        roots.append(cwd / ".grok" / "workflows")
    items: list[dict[str, Any]] = []
    seen: set[str] = set()
    for root in roots:
        if not root.is_dir():
            continue
        try:
            paths = list(root.glob("*.rhai")) + list(root.glob("*.json")) + list(root.glob("*.yaml"))
        except OSError:
            continue
        for p in sorted(paths, key=lambda x: x.name.lower()):
            key = str(p).lower()
            if key in seen:
                continue
            seen.add(key)
            items.append(
                {
                    "id": p.stem,
                    "label": p.name,
                    "path": str(p),
                    "source": str(root),
                }
            )
    return items


def inventory_grok() -> dict[str, Any]:
    home = grok_home()
    cfg_path = home / "config.toml"
    cfg = _load_toml(cfg_path)
    mcp_raw = cfg.get("mcp_servers") or {}
    mcp_items: list[dict[str, Any]] = []
    if isinstance(mcp_raw, dict):
        for name, body in sorted(mcp_raw.items(), key=lambda x: x[0].lower()):
            if not isinstance(body, dict):
                continue
            # skip nested env tables if parsed oddly
            if name.endswith(".env"):
                continue
            enabled = body.get("enabled", True)
            if isinstance(enabled, str):
                enabled = enabled.lower() in ("true", "1", "yes")
            transport = "http" if body.get("url") else "stdio"
            detail = body.get("url") or body.get("command") or ""
            mcp_items.append(
                {
                    "id": name,
                    "label": name,
                    "enabled": bool(enabled),
                    "transport": transport,
                    "detail": str(detail)[:120],
                    "active": bool(enabled),
                }
            )

    models = cfg.get("models") or {}
    model_default = models.get("default") if isinstance(models, dict) else None

    skills_user = _skill_dirs(home / "skills")
    skills_bundled = _skill_dirs(home / "bundled" / "skills")
    for s in skills_user:
        s["scope"] = "user"
    for s in skills_bundled:
        s["scope"] = "bundled"

    agents = _list_named_files(home / "bundled" / "agents", "*.md")
    roles = _list_named_files(home / "bundled" / "roles", "*.toml")
    personas = _list_named_files(home / "bundled" / "personas", "*.toml")

    plugins_root = home / "installed-plugins"
    plugins: list[dict[str, Any]] = []
    if plugins_root.is_dir():
        try:
            for p in sorted(plugins_root.iterdir(), key=lambda x: x.name.lower()):
                if p.name.startswith("."):
                    continue
                plugins.append({"id": p.name, "label": p.name, "path": str(p)})
        except OSError:
            pass

    global_rules: list[dict[str, Any]] = []
    for name in ("AGENTS.md", "rule.md", "RULES.md"):
        p = home / name
        if p.is_file():
            global_rules.append(
                {
                    "id": name,
                    "label": name,
                    "path": str(p),
                    "scope": "global",
                    "bytes": p.stat().st_size if p.is_file() else 0,
                }
            )

    cwds = _active_cwds()
    project_rules = _project_rules(cwds)
    workflows = _workflows(cwds)

    return {
        "agent": "grok",
        "label": "Grok CLI",
        "home": str(home),
        "config": str(cfg_path),
        "modelDefault": model_default,
        "mcp": mcp_items,
        "skills": skills_user + skills_bundled,
        "skillsUser": skills_user,
        "skillsBundled": skills_bundled,
        "subagents": agents,
        "roles": roles,
        "personas": personas,
        "plugins": plugins,
        "rulesGlobal": global_rules,
        "rulesProject": project_rules,
        "workflows": workflows,
        "projects": [{"path": str(c), "name": c.name} for c in cwds],
    }


def inventory_hermes() -> dict[str, Any]:
    home = hermes_home()
    skills: list[dict[str, Any]] = []
    for sub in ("skills", "skills-custom", "skills-modified"):
        for item in _skill_dirs(home / sub):
            item["scope"] = sub
            skills.append(item)
    # also AgentLab hermes-local skills if present
    agentlab = Path(r"C:\Dev\AgentLab\hermes-local\skills-custom")
    for item in _skill_dirs(agentlab):
        item["scope"] = "agentlab-custom"
        skills.append(item)

    plugins: list[dict[str, Any]] = []
    for name in ("plugins-enabled.txt", "plugins-user.txt"):
        p = home / "manifest" / name
        if not p.is_file():
            # AgentLab pin
            p = Path(r"C:\Dev\AgentLab\hermes-local\manifest") / name
        text = _read_text(p, 8000)
        if not text:
            continue
        for line in text.splitlines():
            line = line.strip()
            if not line or line.startswith("#"):
                continue
            plugins.append({"id": line, "label": line, "source": str(p)})

    return {
        "agent": "hermes",
        "label": "Hermes",
        "home": str(home),
        "skills": skills,
        "plugins": plugins,
        "mcp": [],
        "workflows": [],
        "rulesGlobal": [],
        "rulesProject": [],
    }


def collect_context() -> dict[str, Any]:
    """Full reference inventory for dashboard."""
    grok = inventory_grok()
    hermes = inventory_hermes()

    def group(kind: str, title: str, items: list, hint: str = "") -> dict[str, Any]:
        return {
            "kind": kind,
            "title": title,
            "hint": hint,
            "count": len(items),
            "enabled": sum(1 for i in items if i.get("enabled") or i.get("active")),
            "items": items,
        }

    mcp_all = list(grok.get("mcp") or [])
    groups = [
        group(
            "mcp",
            "MCP servers",
            mcp_all,
            "config.toml · bật/tắt theo enabled",
        ),
        group(
            "skill",
            "Skills (Grok)",
            grok.get("skills") or [],
            "user + bundled SKILL.md",
        ),
        group(
            "skill-hermes",
            "Skills (Hermes)",
            hermes.get("skills") or [],
            "Hermes home + AgentLab custom",
        ),
        group(
            "workflow",
            "Workflows",
            grok.get("workflows") or [],
            ".rhai / .json trong ~/.grok/workflows hoặc project",
        ),
        group(
            "rule",
            "Rules / AGENTS.md",
            (grok.get("rulesGlobal") or []) + (grok.get("rulesProject") or []),
            "Global + theo project đang mở phiên",
        ),
        group(
            "plugin",
            "Plugins",
            (grok.get("plugins") or []) + (hermes.get("plugins") or []),
            "Grok installed-plugins + Hermes manifest",
        ),
        group(
            "subagent",
            "Subagents / roles / personas",
            (grok.get("subagents") or [])
            + [{**r, "kind": "role"} for r in (grok.get("roles") or [])]
            + [{**p, "kind": "persona"} for p in (grok.get("personas") or [])],
            "bundled agents · roles · personas",
        ),
        group(
            "project",
            "Project (phiên mở)",
            grok.get("projects") or [],
            "cwd từ active_sessions",
        ),
    ]

    summary = {
        "mcpTotal": len(mcp_all),
        "mcpOn": sum(1 for m in mcp_all if m.get("enabled")),
        "skills": len(grok.get("skills") or []) + len(hermes.get("skills") or []),
        "workflows": len(grok.get("workflows") or []),
        "rules": len(grok.get("rulesGlobal") or []) + len(grok.get("rulesProject") or []),
        "plugins": len(grok.get("plugins") or []) + len(hermes.get("plugins") or []),
        "subagents": len(grok.get("subagents") or []) + len(grok.get("roles") or []),
        "projects": len(grok.get("projects") or []),
        "modelDefault": grok.get("modelDefault"),
    }

    return {
        "updatedAt": _iso_now(),
        "summary": summary,
        "groups": groups,
        "grok": grok,
        "hermes": hermes,
    }
