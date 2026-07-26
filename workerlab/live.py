"""Live activity monitor for coding agents on this machine.

Reads local session/log stores (no network) and normalizes:
  agent · session · phase · thinking · current/recent tools · cwd · model
"""

from __future__ import annotations

import json
import os
import re
import sqlite3
import time
from dataclasses import asdict, dataclass, field
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Iterable

# ---------------------------------------------------------------------------
# Paths / agent homes
# ---------------------------------------------------------------------------


def _home() -> Path:
    return Path.home()


def _local_appdata() -> Path:
    return Path(os.environ.get("LOCALAPPDATA") or (_home() / "AppData" / "Local"))


def _appdata() -> Path:
    return Path(os.environ.get("APPDATA") or (_home() / "AppData" / "Roaming"))


def grok_home() -> Path:
    return Path(os.environ.get("GROK_HOME") or (_home() / ".grok"))


def hermes_home() -> Path:
    env = os.environ.get("HERMES_HOME")
    if env:
        return Path(env)
    for p in (_local_appdata() / "hermes", _local_appdata() / "Hermes", _home() / ".hermes"):
        if p.is_dir():
            return p
    return _local_appdata() / "hermes"


# Known coding-agent process / home fingerprints (expandable)
AGENT_PROBES: list[dict[str, Any]] = [
    {
        "id": "grok",
        "label": "Grok CLI",
        "process_names": {"grok", "grok.exe"},
        "path_hints": (".grok", "grok"),
        "homes": lambda: [grok_home()],
    },
    {
        "id": "hermes",
        "label": "Hermes",
        "process_names": {"hermes", "hermes.exe", "hermes-agent"},
        "path_hints": ("hermes-agent", "hermes", "nous"),
        "homes": lambda: [hermes_home()],
    },
    {
        "id": "codex",
        "label": "Codex",
        "process_names": {"codex", "codex.exe"},
        "path_hints": (".codex", "codex"),
        "homes": lambda: [_home() / ".codex"],
    },
    {
        "id": "claude",
        "label": "Claude Code",
        "process_names": {"claude", "claude.exe"},
        "path_hints": (".claude", "claude-code", "claude"),
        "homes": lambda: [_home() / ".claude", _local_appdata() / "claude-cli-nodejs"],
    },
    {
        "id": "cursor",
        "label": "Cursor",
        "process_names": {"cursor", "cursor.exe"},
        "path_hints": ("cursor",),
        "homes": lambda: [_home() / ".cursor", _appdata() / "Cursor"],
    },
    {
        "id": "opencode",
        "label": "OpenCode",
        "process_names": {"opencode", "opencode.exe"},
        "path_hints": ("opencode",),
        "homes": lambda: [_home() / ".config" / "opencode", _home() / ".opencode"],
    },
    {
        "id": "aider",
        "label": "Aider",
        "process_names": {"aider", "aider.exe"},
        "path_hints": ("aider",),
        "homes": lambda: [_home() / ".aider"],
    },
    {
        "id": "windsurf",
        "label": "Windsurf",
        "process_names": {"windsurf", "windsurf.exe", "windsurf-next"},
        "path_hints": ("windsurf", "codeium"),
        "homes": lambda: [_home() / ".codeium" / "windsurf", _appdata() / "Windsurf"],
    },
    {
        "id": "gemini",
        "label": "Gemini CLI",
        "process_names": {"gemini", "gemini.exe"},
        "path_hints": ("gemini", ".gemini"),
        "homes": lambda: [_home() / ".gemini"],
    },
    {
        "id": "qwen",
        "label": "Qwen Code",
        "process_names": {"qwen", "qwen.exe"},
        "path_hints": ("qwen", ".qwen"),
        "homes": lambda: [_home() / ".qwen"],
    },
    {
        "id": "copilot",
        "label": "GitHub Copilot CLI",
        "process_names": {"copilot", "copilot.exe", "gh"},
        "path_hints": (".copilot", "github-copilot"),
        "homes": lambda: [_home() / ".copilot"],
    },
    {
        "id": "continue",
        "label": "Continue",
        "process_names": set(),
        "path_hints": ("continue",),
        "homes": lambda: [_home() / ".continue"],
    },
]


# Canonical activity phases (dashboard + CLI share this vocabulary).
VALID_PHASES = frozenset(
    {
        "thinking",
        "tool_running",
        "waiting_model",
        "running",
        "responding",
        "idle",
        "unknown",
    }
)

# Grok unified.jsonl sometimes emits alternate names.
_PHASE_ALIASES = {
    "tool": "tool_running",
    "tools": "tool_running",
    "tool_call": "tool_running",
    "tool_calls": "tool_running",
    "inference": "thinking",
    "reason": "thinking",
    "reasoning": "thinking",
    "wait": "waiting_model",
    "waiting": "waiting_model",
    "response": "responding",
    "done": "idle",
    "complete": "idle",
    "completed": "idle",
}


def normalize_phase(phase: str | None) -> str:
    if not phase:
        return "unknown"
    p = str(phase).strip().lower().replace("-", "_").replace(" ", "_")
    p = _PHASE_ALIASES.get(p, p)
    return p if p in VALID_PHASES else "unknown"


def _tool_kind(name: str) -> str:
    n = (name or "").lower()
    if "mcp" in n or n.startswith("use_tool") or (
        "__" in n
        and any(x in n for x in ("context7", "deepwiki", "fetch", "git", "time", "duck"))
    ):
        return "mcp"
    if any(x in n for x in ("browser", "playwright", "computer")):
        return "browser"
    if any(x in n for x in ("terminal", "shell", "bash", "process", "execute", "run_terminal")):
        return "terminal"
    if any(
        x in n
        for x in (
            "search_replace",
            "read_file",
            "write",
            "patch",
            "edit",
            "grep",
            "todo_write",
            "list_dir",
            "glob",
        )
    ) or n.endswith("_file") or "file" in n:
        return "file"
    if any(x in n for x in ("web_search", "web_", "http", "fetch", "curl", "open_page", "x_keyword", "x_semantic")):
        return "web"
    if "search" in n:
        return "web"
    return "tool"


def build_connections(
    *,
    model: str | None = None,
    cwd: str | None = None,
    current_tools: list[str] | None = None,
    recent_tools: list[str] | None = None,
    pids: list[int] | None = None,
    phase: str = "unknown",
    alive: bool = False,
) -> list[dict[str, Any]]:
    """Edges for spider map: agent → model / workspace / tools / process."""
    out: list[dict[str, Any]] = []
    active_work = alive and normalize_phase(phase) not in ("idle", "unknown")
    if model:
        out.append(
            {
                "kind": "model",
                "id": f"model:{model}",
                "label": str(model),
                "active": active_work,
            }
        )
    if cwd:
        try:
            short = Path(cwd).name or str(cwd)
        except Exception:
            short = str(cwd)
        out.append(
            {
                "kind": "workspace",
                "id": f"ws:{cwd}",
                "label": short,
                "detail": str(cwd),
                "active": bool(alive),
            }
        )
    seen_tools: set[str] = set()
    for t in current_tools or []:
        if not t or t in seen_tools:
            continue
        seen_tools.add(t)
        out.append(
            {
                "kind": _tool_kind(t),
                "id": f"tool:{t}",
                "label": str(t),
                "active": True,
                "now": True,
            }
        )
    for t in recent_tools or []:
        if not t or t in seen_tools:
            continue
        seen_tools.add(t)
        out.append(
            {
                "kind": _tool_kind(t),
                "id": f"tool:{t}",
                "label": str(t),
                "active": False,
                "now": False,
            }
        )
    if pids:
        out.append(
            {
                "kind": "process",
                "id": f"proc:{','.join(str(p) for p in pids[:6])}",
                "label": "pid " + ",".join(str(p) for p in pids[:4]),
                "active": True,
            }
        )
    return out


def refresh_derived(s: "AgentSnapshot") -> "AgentSnapshot":
    """Recompute status + connections after mutating a snapshot."""
    s.phase = normalize_phase(s.phase)
    s.process_alive = bool(s.pids) or bool(s.process_alive)
    # current_tools only meaningful while tool_running / waiting_model
    if s.phase not in ("tool_running", "waiting_model"):
        s.current_tools = []
    s.connections = build_connections(
        model=s.model,
        cwd=s.cwd,
        current_tools=s.current_tools,
        recent_tools=s.recent_tools,
        pids=s.pids,
        phase=s.phase,
        alive=s.alive,
    )
    s.status = status_text(
        s.phase,
        current_tools=s.current_tools,
        last_action=s.last_action,
        thinking=s.thinking,
        alive=s.alive,
        process_alive=s.process_alive,
    )
    return s


def status_text(
    phase: str,
    *,
    current_tools: list[str] | None = None,
    last_action: str | None = None,
    thinking: str | None = None,
    alive: bool = False,
    process_alive: bool = False,
) -> str:
    """Short Vietnamese status for UI."""
    ph = normalize_phase(phase)
    tools = current_tools or []
    if ph == "tool_running" and tools:
        return "Đang gọi " + ", ".join(tools[:3])
    if ph == "thinking":
        tip = _clip(thinking, 80) if thinking else None
        return f"Đang suy nghĩ: {tip}" if tip else "Đang suy nghĩ"
    if ph == "waiting_model":
        return "Chờ mô hình (sau tool)"
    if ph == "responding":
        return "Đang trả lời"
    if ph == "running":
        return "Đang chạy"
    if ph == "idle":
        if alive:
            return "Phiên mở · đang nghỉ"
        if process_alive:
            return "Process online · session nghỉ"
        return "Đang nghỉ"
    if last_action:
        return _clip(last_action, 100) or "Không rõ"
    return "Không rõ"


@dataclass
class AgentSnapshot:
    agent: str
    label: str
    alive: bool = False
    pids: list[int] = field(default_factory=list)
    session_id: str | None = None
    cwd: str | None = None
    model: str | None = None
    # thinking|tool_running|waiting_model|running|responding|idle|unknown
    phase: str = "unknown"
    thinking: str | None = None
    current_tools: list[str] = field(default_factory=list)
    recent_tools: list[str] = field(default_factory=list)
    # chronological-ish tool events: {tool, at?, ms?, ok?, event?}
    tool_history: list[dict[str, Any]] = field(default_factory=list)
    last_action: str | None = None
    title: str | None = None
    source: str | None = None  # data source used
    updated_at: str | None = None
    detail: str | None = None
    installed: bool = False
    process_alive: bool = False
    status: str | None = None  # human-readable doing-what
    connections: list[dict[str, Any]] = field(default_factory=list)

    def __post_init__(self) -> None:
        self.phase = normalize_phase(self.phase)
        self.process_alive = bool(self.process_alive or self.pids)
        if not self.connections:
            self.connections = build_connections(
                model=self.model,
                cwd=self.cwd,
                current_tools=self.current_tools,
                recent_tools=self.recent_tools,
                pids=self.pids,
                phase=self.phase,
                alive=self.alive,
            )
        if not self.status:
            self.status = status_text(
                self.phase,
                current_tools=self.current_tools,
                last_action=self.last_action,
                thinking=self.thinking,
                alive=self.alive,
                process_alive=self.process_alive,
            )

    def to_dict(self) -> dict[str, Any]:
        self.phase = normalize_phase(self.phase)
        if not self.status:
            self.status = status_text(
                self.phase,
                current_tools=self.current_tools,
                last_action=self.last_action,
                thinking=self.thinking,
                alive=self.alive,
                process_alive=self.process_alive,
            )
        if not self.connections:
            self.connections = build_connections(
                model=self.model,
                cwd=self.cwd,
                current_tools=self.current_tools,
                recent_tools=self.recent_tools,
                pids=self.pids,
                phase=self.phase,
                alive=self.alive,
            )
        return asdict(self)


# ---------------------------------------------------------------------------
# Process helpers
# ---------------------------------------------------------------------------


def _pid_alive(pid: int) -> bool:
    if pid <= 0:
        return False
    try:
        import ctypes

        PROCESS_QUERY_LIMITED_INFORMATION = 0x1000
        handle = ctypes.windll.kernel32.OpenProcess(
            PROCESS_QUERY_LIMITED_INFORMATION, False, int(pid)
        )
        if handle:
            ctypes.windll.kernel32.CloseHandle(handle)
            return True
        # fallback: if OpenProcess fails with access denied, process may still exist
        err = ctypes.windll.kernel32.GetLastError()
        if err == 5:  # ACCESS_DENIED
            return True
        return False
    except Exception:
        try:
            os.kill(pid, 0)
            return True
        except OSError:
            return False
        except Exception:
            return False


def list_processes() -> list[dict[str, Any]]:
    """Return [{pid, name, exe}] — fast path via Win32 Toolhelp, fallback tasklist."""
    out = _list_processes_toolhelp()
    if out:
        return out
    return _list_processes_tasklist()


def _list_processes_toolhelp() -> list[dict[str, Any]]:
    try:
        import ctypes
        from ctypes import wintypes

        TH32CS_SNAPPROCESS = 0x00000002
        INVALID_HANDLE_VALUE = ctypes.c_void_p(-1).value

        class PROCESSENTRY32W(ctypes.Structure):
            _fields_ = [
                ("dwSize", wintypes.DWORD),
                ("cntUsage", wintypes.DWORD),
                ("th32ProcessID", wintypes.DWORD),
                ("th32DefaultHeapID", ctypes.POINTER(ctypes.c_ulong)),
                ("th32ModuleID", wintypes.DWORD),
                ("cntThreads", wintypes.DWORD),
                ("th32ParentProcessID", wintypes.DWORD),
                ("pcPriClassBase", ctypes.c_long),
                ("dwFlags", wintypes.DWORD),
                ("szExeFile", wintypes.WCHAR * 260),
            ]

        k32 = ctypes.windll.kernel32
        snap = k32.CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0)
        if snap in (0, INVALID_HANDLE_VALUE, None):
            return []
        try:
            pe = PROCESSENTRY32W()
            pe.dwSize = ctypes.sizeof(PROCESSENTRY32W)
            if not k32.Process32FirstW(snap, ctypes.byref(pe)):
                return []
            result: list[dict[str, Any]] = []
            while True:
                name = pe.szExeFile
                pid = int(pe.th32ProcessID)
                result.append({"pid": pid, "name": name, "exe": name})
                if not k32.Process32NextW(snap, ctypes.byref(pe)):
                    break
            return result
        finally:
            k32.CloseHandle(snap)
    except Exception:
        return []


def _list_processes_tasklist() -> list[dict[str, Any]]:
    out: list[dict[str, Any]] = []
    try:
        import subprocess

        r = subprocess.run(
            ["tasklist", "/FO", "CSV", "/NH"],
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
            timeout=10,
            check=False,
        )
        for line in (r.stdout or "").splitlines():
            line = line.strip()
            if not line:
                continue
            parts = [p.strip().strip('"') for p in line.split('","')]
            if len(parts) < 2:
                continue
            name = parts[0].strip('"')
            try:
                pid = int(parts[1].strip('"'))
            except ValueError:
                continue
            out.append({"pid": pid, "name": name, "exe": name})
    except Exception:
        pass
    return out


def _process_image_path(pid: int) -> str | None:
    """Best-effort full image path (Windows)."""
    try:
        import ctypes
        from ctypes import wintypes

        PROCESS_QUERY_LIMITED_INFORMATION = 0x1000
        k32 = ctypes.windll.kernel32
        handle = k32.OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, False, int(pid))
        if not handle:
            return None
        try:
            buf = ctypes.create_unicode_buffer(1024)
            size = wintypes.DWORD(1024)
            # QueryFullProcessImageNameW
            if k32.QueryFullProcessImageNameW(handle, 0, buf, ctypes.byref(size)):
                return buf.value
        finally:
            k32.CloseHandle(handle)
    except Exception:
        return None
    return None


def match_agent_processes(
    procs: list[dict[str, Any]] | None = None,
) -> dict[str, list[dict[str, Any]]]:
    procs = procs if procs is not None else list_processes()
    matched: dict[str, list[dict[str, Any]]] = {a["id"]: [] for a in AGENT_PROBES}
    # Resolve full path only for ambiguous host processes (python/node)
    path_cache: dict[int, str | None] = {}

    def exe_of(p: dict[str, Any]) -> str:
        pid = int(p.get("pid") or 0)
        name = (p.get("name") or "").lower()
        if pid and name.replace(".exe", "") in {"python", "pythonw", "node", "py"}:
            if pid not in path_cache:
                path_cache[pid] = _process_image_path(pid)
            return (path_cache[pid] or name).lower().replace("\\", "/")
        return (p.get("exe") or name).lower().replace("\\", "/")

    for p in procs:
        name = (p.get("name") or "").lower()
        base = name.replace(".exe", "")
        exe = exe_of(p)
        for a in AGENT_PROBES:
            names = {n.lower().replace(".exe", "") for n in a.get("process_names") or set()}
            hints = tuple(h.lower() for h in (a.get("path_hints") or ()))
            hit = False
            if base in names or name in names:
                hit = True
            elif a["id"] == "hermes":
                if any(h in exe for h in ("hermes-agent", "/hermes/", "\\hermes\\".replace("\\", "/"))):
                    hit = True
                elif "hermes" in exe and base in {"python", "pythonw", "py"}:
                    hit = True
            elif a["id"] not in {"copilot", "continue"} and hints:
                # path hint match only when exe has real path
                if "/" in exe and any(h in exe for h in hints):
                    # avoid matching every node_modules path loosely
                    if a["id"] in {"cursor", "windsurf", "claude", "codex", "opencode", "aider", "gemini", "qwen"}:
                        hit = True
            if hit:
                p2 = dict(p)
                p2["exe"] = exe
                matched[a["id"]].append(p2)
    return matched


# ---------------------------------------------------------------------------
# File helpers
# ---------------------------------------------------------------------------


def _read_json(path: Path) -> Any | None:
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except Exception:
        return None


def _tail_lines(path: Path, max_bytes: int = 256_000, max_lines: int = 400) -> list[str]:
    if not path.is_file():
        return []
    try:
        size = path.stat().st_size
        with path.open("rb") as f:
            if size > max_bytes:
                f.seek(size - max_bytes)
                f.readline()  # drop partial
            data = f.read().decode("utf-8", errors="replace")
        lines = data.splitlines()
        return lines[-max_lines:]
    except Exception:
        return []


def _clip(s: str | None, n: int = 240) -> str | None:
    if s is None:
        return None
    s = re.sub(r"\s+", " ", s.strip())
    if len(s) <= n:
        return s
    return s[: n - 1] + "…"


def _iso_now() -> str:
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat()


def _from_epoch(ts: float | int | None) -> str | None:
    if ts is None:
        return None
    try:
        return datetime.fromtimestamp(float(ts), tz=timezone.utc).replace(microsecond=0).isoformat()
    except Exception:
        return None


# ---------------------------------------------------------------------------
# Grok probe
# ---------------------------------------------------------------------------


def _grok_session_dirs(sid: str) -> list[Path]:
    root = grok_home() / "sessions"
    if not root.is_dir():
        return []
    hits: list[Path] = []
    try:
        for cwd_dir in root.iterdir():
            if not cwd_dir.is_dir():
                continue
            cand = cwd_dir / sid
            if cand.is_dir():
                hits.append(cand)
    except OSError:
        pass
    return hits


def _parse_grok_chat(chat_path: Path) -> dict[str, Any]:
    """Extract latest thinking, tools from chat_history.jsonl."""
    thinking = None
    current_tools: list[str] = []
    recent_tools: list[str] = []
    last_action = None
    phase = "idle"
    for line in _tail_lines(chat_path, max_bytes=400_000, max_lines=80):
        try:
            o = json.loads(line)
        except Exception:
            continue
        t = o.get("type")
        if t == "reasoning":
            summary = o.get("summary") or []
            texts: list[str] = []
            if isinstance(summary, list):
                for item in summary:
                    if isinstance(item, dict) and item.get("text"):
                        texts.append(str(item["text"]))
                    elif isinstance(item, str):
                        texts.append(item)
            elif isinstance(summary, str):
                texts.append(summary)
            if texts:
                thinking = " ".join(texts)
                phase = "thinking"
                last_action = "reasoning"
        elif t == "assistant":
            tcs = o.get("tool_calls") or []
            if tcs:
                names = []
                for tc in tcs:
                    if not isinstance(tc, dict):
                        continue
                    name = tc.get("name") or (tc.get("function") or {}).get("name")
                    if name:
                        names.append(str(name))
                        recent_tools.append(str(name))
                if names:
                    current_tools = names
                    phase = "tool_running"
                    last_action = "tool_call: " + ", ".join(names)
            else:
                content = o.get("content")
                if content:
                    last_action = _clip(str(content), 160)
                    # Finished text turn — not actively calling tools anymore.
                    current_tools = []
                    phase = "idle"
        elif t == "tool_result":
            last_action = "tool_result"
            # Tool returned; model will continue — keep last tools as context.
            if phase == "tool_running":
                phase = "waiting_model"
    # unique recent, keep order
    seen: set[str] = set()
    uniq: list[str] = []
    for x in recent_tools[-20:]:
        if x not in seen:
            seen.add(x)
            uniq.append(x)
    return {
        "thinking": _clip(thinking, 320),
        "current_tools": current_tools,
        "recent_tools": uniq[-12:],
        "last_action": last_action,
        "phase": phase,
    }


def _parse_grok_unified(sid: str) -> dict[str, Any]:
    path = grok_home() / "logs" / "unified.jsonl"
    phase = None
    recent_tools: list[str] = []
    last_tool = None
    tool_history: list[dict[str, Any]] = []
    for line in _tail_lines(path, max_bytes=600_000, max_lines=1200):
        try:
            o = json.loads(line)
        except Exception:
            continue
        if o.get("sid") != sid:
            continue
        msg = o.get("msg") or ""
        ctx = o.get("ctx") or {}
        if msg == "turn.phase_transition":
            phase = ctx.get("to") or phase
        elif msg == "shell.tool.exec_done":
            tn = ctx.get("tool_name")
            if tn:
                recent_tools.append(str(tn))
                last_tool = str(tn)
                entry: dict[str, Any] = {
                    "tool": str(tn),
                    "event": "done",
                }
                ts = o.get("ts")
                if ts:
                    entry["at"] = str(ts)
                if ctx.get("elapsed_ms") is not None:
                    try:
                        entry["ms"] = int(ctx["elapsed_ms"])
                    except (TypeError, ValueError):
                        pass
                if "success" in ctx:
                    entry["ok"] = bool(ctx.get("success"))
                tool_history.append(entry)
        elif msg == "shell.turn.inference_done":
            phase = phase or "thinking"
    seen: set[str] = set()
    uniq: list[str] = []
    for x in recent_tools[-20:]:
        if x not in seen:
            seen.add(x)
            uniq.append(x)
    return {
        "phase": phase,
        "recent_tools": uniq[-12:],
        "last_tool": last_tool,
        "tool_history": tool_history[-40:],
    }


def probe_grok(procs: list[dict[str, Any]] | None = None) -> list[AgentSnapshot]:
    home = grok_home()
    installed = home.is_dir()
    matched = match_agent_processes(procs).get("grok") or []
    pids = [int(p["pid"]) for p in matched if p.get("pid") is not None]

    active_path = home / "active_sessions.json"
    active = _read_json(active_path) if active_path.is_file() else None
    sessions: list[dict[str, Any]] = []
    if isinstance(active, list):
        sessions = [s for s in active if isinstance(s, dict)]
    elif isinstance(active, dict) and "sessions" in active:
        sessions = [s for s in active["sessions"] if isinstance(s, dict)]

    snaps: list[AgentSnapshot] = []
    for s in sessions:
        sid = str(s.get("session_id") or s.get("id") or "")
        if not sid:
            continue
        pid = s.get("pid")
        try:
            pid_i = int(pid) if pid is not None else None
        except (TypeError, ValueError):
            pid_i = None
        alive = bool(pid_i and _pid_alive(pid_i))
        cwd = s.get("cwd")
        title = model = None
        thinking = None
        current_tools: list[str] = []
        recent_tools: list[str] = []
        tool_history: list[dict[str, Any]] = []
        last_action = None
        phase = "running" if alive else "idle"
        chat_parsed = None
        activity_ts: float | None = None
        for sdir in _grok_session_dirs(sid):
            summary_path = sdir / "summary.json"
            summary = _read_json(summary_path) or {}
            if isinstance(summary, dict):
                title = summary.get("generated_title") or summary.get("session_summary") or title
                model = summary.get("current_model_id") or model
                if not cwd:
                    info = summary.get("info") or {}
                    if isinstance(info, dict):
                        cwd = info.get("cwd") or cwd
            try:
                if summary_path.is_file():
                    activity_ts = max(activity_ts or 0.0, summary_path.stat().st_mtime)
            except OSError:
                pass
            chat = sdir / "chat_history.jsonl"
            if chat.is_file():
                try:
                    activity_ts = max(activity_ts or 0.0, chat.stat().st_mtime)
                except OSError:
                    pass
                chat_parsed = _parse_grok_chat(chat)
                break
        uni = _parse_grok_unified(sid)
        if chat_parsed:
            thinking = chat_parsed.get("thinking")
            current_tools = list(chat_parsed.get("current_tools") or [])
            recent_tools = list(chat_parsed.get("recent_tools") or [])
            last_action = chat_parsed.get("last_action")
            phase = chat_parsed.get("phase") or phase
        if uni.get("phase"):
            phase = normalize_phase(uni["phase"])
        phase = normalize_phase(phase)
        if uni.get("recent_tools"):
            # merge
            for t in uni["recent_tools"]:
                if t not in recent_tools:
                    recent_tools.append(t)
        if uni.get("tool_history"):
            tool_history = list(uni["tool_history"])
        if uni.get("last_tool") and not current_tools and phase == "tool_running":
            current_tools = [uni["last_tool"]]
        # Fallback: ordered recent tools without wall-clock (order only)
        if not tool_history and recent_tools:
            tool_history = [{"tool": t, "event": "seen"} for t in recent_tools[-16:]]
        # Only tool_running keeps "now" tools; other phases must not lie.
        if phase in ("idle", "responding", "thinking"):
            current_tools = []
        if not alive and not chat_parsed:
            phase = "idle"
        # Prefer chat/summary mtime over opened_at (opened_at is session start).
        if activity_ts:
            updated = _from_epoch(activity_ts) or _iso_now()
        else:
            updated = s.get("opened_at") or _iso_now()
        # Live process with active phase: treat as fresh even if files lag slightly.
        if alive and phase in ("thinking", "tool_running", "waiting_model", "running", "responding"):
            if not activity_ts or (time.time() - float(activity_ts)) > 120:
                updated = _iso_now()
        snaps.append(
            AgentSnapshot(
                agent="grok",
                label="Grok CLI",
                alive=alive,
                pids=[pid_i] if pid_i else [],
                session_id=sid,
                cwd=str(cwd) if cwd else None,
                model=model,
                phase=phase if alive else ("idle" if phase == "unknown" else phase),
                thinking=thinking,
                current_tools=current_tools,
                recent_tools=recent_tools[-12:],
                tool_history=tool_history[-40:],
                last_action=last_action,
                title=_clip(str(title), 120) if title else None,
                source="~/.grok/active_sessions+chat+unified",
                updated_at=updated,
                installed=installed,
            )
        )

    # Process-only (no active_sessions entry)
    covered = {p for snap in snaps for p in snap.pids}
    orphan_pids = [p for p in pids if p not in covered]
    if orphan_pids and not snaps:
        snaps.append(
            AgentSnapshot(
                agent="grok",
                label="Grok CLI",
                alive=True,
                pids=orphan_pids,
                phase="running",
                source="process",
                installed=installed,
                updated_at=_iso_now(),
                detail="process alive; no active_sessions entry",
            )
        )
    elif not snaps and installed:
        snaps.append(
            AgentSnapshot(
                agent="grok",
                label="Grok CLI",
                alive=False,
                phase="idle",
                installed=installed,
                source="~/.grok",
                updated_at=_iso_now(),
                detail="installed, no active session",
            )
        )
    elif not snaps and pids:
        snaps.append(
            AgentSnapshot(
                agent="grok",
                label="Grok CLI",
                alive=True,
                pids=pids,
                phase="running",
                source="process",
                updated_at=_iso_now(),
            )
        )
    return snaps


# ---------------------------------------------------------------------------
# Hermes probe
# ---------------------------------------------------------------------------

_HERMES_TOOL_RE = re.compile(
    r"tool_executor:\s*tool\s+(\S+)\s+(completed|failed|started)",
    re.I,
)
_HERMES_SESSION_RE = re.compile(r"\[(\d{8}_\d{6}_[0-9a-f]+)\]")


def _hermes_db() -> Path | None:
    p = hermes_home() / "state.db"
    return p if p.is_file() else None


def _sqlite_ro(path: Path) -> sqlite3.Connection | None:
    try:
        con = sqlite3.connect(f"file:{path.as_posix()}?mode=ro", uri=True, timeout=2.0)
        con.row_factory = sqlite3.Row
        return con
    except Exception:
        return None


# Sessions with last activity older than this are not "alive"
# (Hermes often leaves ended_at NULL — keep inventory rows a bit longer).
_HERMES_ALIVE_MAX_AGE_S = 20 * 60
# Still list older open sessions as idle inventory (not alive).
_HERMES_LIST_MAX_AGE_S = 6 * 3600
# Always keep the primary (last meaningful) session on the board even after
# Hermes stops working / process exits / session ends (idle inventory).
_HERMES_KEEP_LATEST = True


def _hermes_primary_session_id(rows: list[Any]) -> str | None:
    """Pick phiên gần nhất đang/đã làm thật — prefer desktop + tools, not empty subagent shells."""
    if not rows:
        return None
    scored: list[tuple[Any, ...]] = []
    for r in rows:
        tools = int(r["tool_call_count"] or 0)
        msgs = int(r["message_count"] or 0)
        last = float(r["last_msg_ts"] or r["started_at"] or 0)
        src = str(r["source"] or "").lower()
        # Thin subagent placeholders (1 empty msg, 0 tools) rank lower
        if tools > 0 or msgs >= 3 or src in ("desktop", "cli", "gateway"):
            weight = 2
        elif msgs >= 1:
            weight = 1
        else:
            weight = 0
        if src in ("desktop", "cli"):
            weight += 1
        scored.append((weight, last, tools, msgs, str(r["id"])))
    scored.sort(reverse=True)
    return scored[0][4]


def _hermes_from_db(limit: int = 8) -> list[AgentSnapshot]:
    db = _hermes_db()
    if not db:
        return []
    con = _sqlite_ro(db)
    if not con:
        return []
    snaps: list[AgentSnapshot] = []
    now = time.time()
    try:
        # Prefer sessions with recent message activity (ended_at is often left NULL).
        rows = con.execute(
            """
            SELECT s.id, s.source, s.model, s.cwd, s.title, s.display_name,
                   s.started_at, s.ended_at, s.message_count, s.tool_call_count,
                   s.profile_name,
                   (SELECT MAX(m.timestamp) FROM messages m WHERE m.session_id = s.id) AS last_msg_ts
            FROM sessions s
            WHERE COALESCE(s.archived, 0) = 0
            ORDER BY COALESCE(last_msg_ts, s.started_at) DESC
            LIMIT ?
            """,
            (limit,),
        ).fetchall()

        primary_id = _hermes_primary_session_id(list(rows)) if _HERMES_KEEP_LATEST else None

        for row in rows:
            sid = row["id"]
            last_ts = row["last_msg_ts"] or row["started_at"]
            age = (now - float(last_ts)) if last_ts else 1e18
            recent = age <= _HERMES_ALIVE_MAX_AGE_S
            listable = age <= _HERMES_LIST_MAX_AGE_S
            open_sess = row["ended_at"] is None
            is_primary = primary_id is not None and str(sid) == str(primary_id)
            # Always keep phiên gần nhất có việc thật (primary) on the board.
            if not is_primary:
                # Drop long-dead closed sessions; keep recent-open inventory.
                if not listable and not (open_sess and age <= _HERMES_LIST_MAX_AGE_S * 2):
                    continue
                if not recent and not open_sess:
                    continue
                # Skip very old abandoned "open" sessions when we already have recent ones
                if not recent and snaps:
                    continue

            msgs = con.execute(
                """
                SELECT role, content, tool_call_id, tool_calls, tool_name,
                       timestamp, finish_reason, reasoning, reasoning_content
                FROM messages
                WHERE session_id = ? AND COALESCE(active, 1) = 1
                ORDER BY id DESC
                LIMIT 30
                """,
                (sid,),
            ).fetchall()
            thinking = None
            current_tools: list[str] = []
            recent_tools: list[str] = []
            tool_history: list[dict[str, Any]] = []
            last_action = None
            phase = "idle"
            # msgs are DESC
            for m in msgs:
                role = m["role"]
                msg_at = _from_epoch(m["timestamp"]) if m["timestamp"] else None
                if thinking is None:
                    for key in ("reasoning_content", "reasoning"):
                        val = m[key]
                        if val:
                            thinking = str(val)
                            break
                if role == "assistant" and m["tool_calls"]:
                    try:
                        tcs = json.loads(m["tool_calls"]) if isinstance(m["tool_calls"], str) else m["tool_calls"]
                    except Exception:
                        tcs = None
                    if isinstance(tcs, list):
                        names = []
                        for tc in tcs:
                            if not isinstance(tc, dict):
                                continue
                            fn = tc.get("function") if isinstance(tc.get("function"), dict) else {}
                            name = tc.get("name") or (fn or {}).get("name")
                            if name:
                                names.append(str(name))
                        if names and not current_tools:
                            current_tools = names
                            phase = "tool_running"
                            last_action = "tool_call: " + ", ".join(names)
                        for n in names:
                            if n not in recent_tools:
                                recent_tools.append(n)
                            entry = {"tool": n, "event": "call"}
                            if msg_at:
                                entry["at"] = msg_at
                            tool_history.append(entry)
                if role == "tool" and m["tool_name"]:
                    tn = str(m["tool_name"])
                    if tn not in recent_tools:
                        recent_tools.append(tn)
                    entry = {"tool": tn, "event": "done"}
                    if msg_at:
                        entry["at"] = msg_at
                    tool_history.append(entry)
                    if last_action is None:
                        last_action = f"tool:{tn}"
                        phase = phase if phase != "idle" else "waiting_model"
                if role == "assistant" and m["content"] and last_action is None:
                    last_action = _clip(str(m["content"]), 160)
                    if m["finish_reason"] == "stop":
                        phase = "idle"
            recent_tools = list(reversed(recent_tools))[-12:]
            # msgs DESC → history is newest-first; reverse to chronological then keep tail
            tool_history = list(reversed(tool_history))[-40:]
            if msgs:
                top = msgs[0]
                if top["role"] == "assistant" and top["tool_calls"]:
                    phase = "tool_running"
                elif top["role"] == "tool":
                    phase = "waiting_model"
                elif top["role"] == "assistant" and top["content"]:
                    phase = "idle"
                    current_tools = []
                elif thinking and phase == "idle" and recent:
                    phase = "thinking"
                    current_tools = []

            # Alive = open session with fresh messages (process attach happens later).
            alive = bool(recent and open_sess)
            if not recent:
                phase = "idle"
                current_tools = []
            if phase in ("idle", "responding", "thinking"):
                current_tools = []
            # Keep last session graph (model/cwd/tools) even when Hermes stopped.
            # Only clear "current" tools; recent_tools + history stay for map.
            snaps.append(
                AgentSnapshot(
                    agent="hermes",
                    label="Hermes",
                    alive=alive,
                    pids=[],
                    session_id=str(sid),
                    cwd=row["cwd"],
                    model=row["model"],
                    phase=phase if alive else "idle",
                    thinking=_clip(thinking, 320) if alive else None,
                    current_tools=current_tools if alive else [],
                    recent_tools=recent_tools,
                    tool_history=tool_history,
                    last_action=last_action,
                    title=_clip(row["title"] or row["display_name"], 120),
                    source="HERMES_HOME/state.db",
                    updated_at=_from_epoch(last_ts or row["started_at"]),
                    detail=(
                        f"source={row['source']} tools={row['tool_call_count']} "
                        f"msgs={row['message_count']} age_s={int(age)}"
                        + ("; primary_session" if is_primary else "")
                        + ("; idle_kept" if is_primary and not alive else "")
                    ),
                    installed=True,
                )
            )
        # Ensure primary is first in list (map solo / focus prefers index 0 + working)
        if primary_id and snaps:
            snaps.sort(
                key=lambda s: (
                    0 if str(s.session_id) == str(primary_id) else 1,
                    0 if s.alive else 1,
                    0 if normalize_phase(s.phase) not in ("idle", "unknown") else 1,
                )
            )
    except Exception as e:
        snaps.append(
            AgentSnapshot(
                agent="hermes",
                label="Hermes",
                alive=False,
                phase="unknown",
                installed=True,
                source="state.db",
                detail=f"db error: {e}",
                updated_at=_iso_now(),
            )
        )
    finally:
        try:
            con.close()
        except Exception:
            pass
    return snaps


def _hermes_from_log() -> dict[str, Any]:
    log = hermes_home() / "logs" / "agent.log"
    recent_tools: list[str] = []
    session_id = None
    last_action = None
    for line in _tail_lines(log, max_bytes=200_000, max_lines=200):
        m = _HERMES_SESSION_RE.search(line)
        if m:
            session_id = m.group(1)
        tm = _HERMES_TOOL_RE.search(line)
        if tm:
            recent_tools.append(tm.group(1))
            last_action = f"tool {tm.group(1)} {tm.group(2)}"
    seen: set[str] = set()
    uniq: list[str] = []
    for t in recent_tools:
        if t not in seen:
            seen.add(t)
            uniq.append(t)
    return {
        "session_id": session_id,
        "recent_tools": uniq[-12:],
        "last_action": last_action,
    }


def probe_hermes(procs: list[dict[str, Any]] | None = None) -> list[AgentSnapshot]:
    home = hermes_home()
    installed = home.is_dir()
    if procs is None:
        procs = list_processes()
    matched = match_agent_processes(procs).get("hermes") or []
    pids = [int(p["pid"]) for p in matched if p.get("pid") is not None]

    snaps = _hermes_from_db() if installed else []
    log_info = _hermes_from_log() if installed else {}

    # attach pids (process online) and recompute derived fields
    if snaps and pids:
        # Mark process online on every listed session so map filter keeps them
        for s in snaps:
            s.pids = list(pids)
            refresh_derived(s)
    elif snaps:
        # Process stopped — still keep primary/latest session + tools on the board
        for s in snaps:
            refresh_derived(s)
    elif not snaps and pids:
        snaps.append(
            AgentSnapshot(
                agent="hermes",
                label="Hermes",
                alive=True,
                pids=pids,
                phase="running",
                session_id=log_info.get("session_id"),
                recent_tools=list(log_info.get("recent_tools") or []),
                last_action=log_info.get("last_action"),
                source="process+agent.log",
                installed=installed,
                updated_at=_iso_now(),
            )
        )
        refresh_derived(snaps[0])
    elif not snaps and installed:
        # merge log into empty
        snaps.append(
            AgentSnapshot(
                agent="hermes",
                label="Hermes",
                alive=False,
                phase="idle",
                session_id=log_info.get("session_id"),
                recent_tools=list(log_info.get("recent_tools") or []),
                last_action=log_info.get("last_action"),
                source="agent.log",
                installed=True,
                updated_at=_iso_now(),
                detail="no open session in state.db",
            )
        )
        refresh_derived(snaps[0])
    else:
        # enrich existing with log tools if empty
        for s in snaps:
            if not s.recent_tools and log_info.get("recent_tools"):
                s.recent_tools = list(log_info["recent_tools"])
            if not s.last_action and log_info.get("last_action"):
                s.last_action = log_info["last_action"]
            refresh_derived(s)

    # Map: one primary Hermes + any still-working sessions (drop idle subagent clutter).
    # Primary is always kept so "dừng làm" still shows phiên gần nhất.
    if len(snaps) > 1:
        primary = snaps[0]
        active_phases = {
            "thinking",
            "tool_running",
            "waiting_model",
            "running",
            "responding",
        }
        kept: list[AgentSnapshot] = [primary]
        seen = {str(primary.session_id or "")}
        for s in snaps[1:]:
            ph = normalize_phase(s.phase)
            if s.alive and ph in active_phases:
                sid = str(s.session_id or "")
                if sid and sid not in seen:
                    kept.append(s)
                    seen.add(sid)
        snaps = kept
    return snaps


# ---------------------------------------------------------------------------
# Generic process/home probes
# ---------------------------------------------------------------------------


def probe_generic(
    agent_id: str,
    procs: list[dict[str, Any]] | None = None,
) -> list[AgentSnapshot]:
    meta = next((a for a in AGENT_PROBES if a["id"] == agent_id), None)
    if not meta:
        return []
    homes = list(meta["homes"]())
    installed = any(h.is_dir() for h in homes)
    matched = match_agent_processes(procs).get(agent_id) or []
    pids = [int(p["pid"]) for p in matched if p.get("pid") is not None]
    if not installed and not pids:
        return []
    detail_parts = []
    for h in homes:
        if h.is_dir():
            detail_parts.append(str(h))
    return [
        AgentSnapshot(
            agent=agent_id,
            label=str(meta["label"]),
            alive=bool(pids),
            pids=pids,
            phase="running" if pids else "idle",
            installed=installed,
            source="process+home",
            detail="; ".join(detail_parts) if detail_parts else None,
            updated_at=_iso_now(),
        )
    ]


def probe_codex(procs: list[dict[str, Any]] | None = None) -> list[AgentSnapshot]:
    snaps = probe_generic("codex", procs)
    if not snaps:
        return []
    # best-effort: last log lines
    log_db = _home() / ".codex" / "logs_2.sqlite"
    if log_db.is_file():
        con = _sqlite_ro(log_db)
        if con:
            try:
                row = con.execute(
                    "SELECT ts, level, target, feedback_log_body FROM logs ORDER BY id DESC LIMIT 1"
                ).fetchone()
                if row:
                    body = row["feedback_log_body"]
                    snaps[0].last_action = _clip(str(body), 200) if body else None
                    snaps[0].source = "process+logs_2.sqlite"
                    snaps[0].updated_at = _from_epoch(row["ts"]) or snaps[0].updated_at
            except Exception:
                pass
            finally:
                con.close()
    return snaps


# ---------------------------------------------------------------------------
# Orchestration
# ---------------------------------------------------------------------------


def collect_all(*, only_alive: bool = False, include_idle_installed: bool = True) -> list[AgentSnapshot]:
    procs = list_processes()
    all_snaps: list[AgentSnapshot] = []

    all_snaps.extend(probe_grok(procs))
    all_snaps.extend(probe_hermes(procs))
    all_snaps.extend(probe_codex(procs))

    skip = {"grok", "hermes", "codex"}
    for a in AGENT_PROBES:
        if a["id"] in skip:
            continue
        all_snaps.extend(probe_generic(a["id"], procs))

    if only_alive:
        all_snaps = [s for s in all_snaps if s.alive or s.phase not in ("idle", "unknown")]
    if not include_idle_installed:
        all_snaps = [s for s in all_snaps if s.alive or s.session_id]

    # prefer alive first, then those with session activity
    def sort_key(s: AgentSnapshot) -> tuple:
        return (
            0 if s.alive else 1,
            0 if s.phase in ("thinking", "tool_running", "waiting_model", "running") else 1,
            s.agent,
            s.session_id or "",
        )

    all_snaps.sort(key=sort_key)
    return all_snaps


def format_snapshot(s: AgentSnapshot, *, verbose: bool = True) -> str:
    status = "ALIVE" if s.alive else ("idle" if s.installed else "—")
    head = f"[{s.label}] {status} phase={s.phase}"
    bits = [head]
    if s.pids:
        bits.append(f"  pid={','.join(str(p) for p in s.pids)}")
    if s.session_id:
        bits.append(f"  session={s.session_id}")
    if s.cwd:
        bits.append(f"  cwd={s.cwd}")
    if s.model:
        bits.append(f"  model={s.model}")
    if s.title:
        bits.append(f"  title={s.title}")
    if s.current_tools:
        bits.append(f"  tools.now={', '.join(s.current_tools)}")
    if s.recent_tools:
        bits.append(f"  tools.recent={', '.join(s.recent_tools)}")
    if s.thinking:
        bits.append(f"  thinking: {s.thinking}")
    if s.last_action:
        bits.append(f"  last: {s.last_action}")
    if verbose and s.detail:
        bits.append(f"  detail: {s.detail}")
    if verbose and s.source:
        bits.append(f"  source: {s.source}")
    if s.updated_at:
        bits.append(f"  updated: {s.updated_at}")
    return "\n".join(bits)


def format_live_report(
    snaps: list[AgentSnapshot] | None = None,
    *,
    only_alive: bool = False,
    json_mode: bool = False,
) -> str:
    snaps = snaps if snaps is not None else collect_all(only_alive=only_alive)
    if json_mode:
        return json.dumps([s.to_dict() for s in snaps], ensure_ascii=False, indent=2)
    if not snaps:
        return "No coding agents detected."
    lines = [
        f"WorkerLab live — {len(snaps)} agent view(s) @ {_iso_now()}",
        "",
    ]
    for s in snaps:
        lines.append(format_snapshot(s))
        lines.append("")
    alive_n = sum(1 for s in snaps if s.alive)
    with_tools = sum(1 for s in snaps if s.current_tools or s.recent_tools)
    lines.append(f"summary: alive={alive_n} with_tools={with_tools} total={len(snaps)}")
    return "\n".join(lines).rstrip() + "\n"


def format_agents_table(snaps: list[AgentSnapshot] | None = None) -> str:
    snaps = snaps if snaps is not None else collect_all(include_idle_installed=True)
    # collapse by agent id for inventory
    by: dict[str, list[AgentSnapshot]] = {}
    for s in snaps:
        by.setdefault(s.agent, []).append(s)
    lines = ["agent\talive\tsessions\tphase\ttools\thome"]
    for a in AGENT_PROBES:
        aid = a["id"]
        group = by.get(aid) or []
        if not group:
            homes = [str(h) for h in a["homes"]() if h.is_dir()]
            if not homes:
                continue
            lines.append(f"{aid}\tno\t0\tidle\t-\t{homes[0]}")
            continue
        alive = any(g.alive for g in group)
        sess = sum(1 for g in group if g.session_id)
        phases = sorted({g.phase for g in group})
        tools: list[str] = []
        for g in group:
            tools.extend(g.current_tools or g.recent_tools[:3])
        tool_s = ",".join(dict.fromkeys(tools) )[:60] or "-"
        home = next((g.detail for g in group if g.detail), "-")
        lines.append(
            f"{aid}\t{'yes' if alive else 'no'}\t{sess}\t{','.join(phases)}\t{tool_s}\t{home}"
        )
    return "\n".join(lines) + "\n"


def watch_loop(
    *,
    interval: float = 2.0,
    only_alive: bool = True,
    count: int | None = None,
) -> int:
    """Print refreshing live report. count=None means forever until Ctrl+C."""
    n = 0
    try:
        while True:
            report = format_live_report(only_alive=only_alive)
            # clear-ish
            print("\033[2J\033[H", end="")
            print(report)
            print(f"(refresh {interval}s, Ctrl+C to stop)")
            n += 1
            if count is not None and n >= count:
                return 0
            time.sleep(max(0.3, interval))
    except KeyboardInterrupt:
        print("\nstopped")
        return 0
