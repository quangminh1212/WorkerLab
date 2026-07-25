# WorkerLab

**Live coding-agent activity monitor** for this machine: see who is thinking,
what they are doing, and which tools they are calling — plus a thin file-backed
job queue for Hermes and a local dashboard.

SoT: `C:\Dev\WorkerLab`. Hermes attaches via **skill junction only**.

Third-party OpenWork / OpenWorker projects are **references only** in
`sources/catalog.yaml` — not vendored as submodules.

## Dashboard (local)

```powershell
cd C:\Dev\WorkerLab
# optional once: python -m pip install -e ".[dev]"
npm start
# http://127.0.0.1:4173
```

Or double-click `run.bat` (opens browser + starts server). Node 20+, **no npm
dependencies** — pure `node:http` + existing Python probes.

| Endpoint | Purpose |
|----------|---------|
| `GET /api/health` | service + python probe status |
| `GET /api/agents` | full live snapshots |
| `GET /api/workflows` | active work only (thinking/tools/running…) |
| `GET /api/summary` | header stats + workflows |

Dashboard filters: **Đang xử lý** · **Phiên mở** · **Tất cả**. Theme light/dark
persists in `localStorage`.

## CLI

```powershell
cd C:\Dev\WorkerLab
python -m pip install -e ".[dev]"
workerlab smoke
workerlab agents
workerlab live
workerlab live --agent grok,hermes --alive
workerlab live --json
workerlab watch --interval 2
```

## Live monitor

Captures local agents by reading process list + session/log stores (no network):

| Agent | How activity is read |
|-------|----------------------|
| **Grok CLI** | `~/.grok/active_sessions.json`, `sessions/*/chat_history.jsonl`, `logs/unified.jsonl` |
| **Hermes** | `%LOCALAPPDATA%\hermes\state.db`, `logs/agent.log` |
| **Codex** | process + `~/.codex/logs_2.sqlite` |
| Claude / Cursor / OpenCode / Aider / Windsurf / Gemini / Qwen / Copilot / Continue | process name + known home dirs |

Phases: `thinking` · `tool_running` · `waiting_model` · `running` · `responding` · `idle` · `unknown`.

Hermes **alive** window: last message ≤ 20 minutes (older open sessions stay in inventory as idle).

## Job queue

```powershell
workerlab init runs\demo --name demo
workerlab enqueue runs\demo --title "hello job" --instructions "do the work"
workerlab list runs\demo
workerlab run runs\demo --once
workerlab status runs\demo
```

Statuses: `queued | running | ok | error | skipped`.

## Hermes attach

```powershell
powershell -File C:\Dev\WorkerLab\scripts\install.ps1
# chat: /workerlab
# detach: scripts\uninstall.ps1
```

## Layout

```
WorkerLab/
├── workerlab/          # Python package (live + jobs CLI)
│   ├── live.py
│   ├── cli.py
│   └── state.py
├── server.js           # local dashboard API (Node, no deps)
├── public/             # dashboard UI
├── sources/catalog.yaml
├── skills/workerlab/
├── scripts/install.ps1
├── tests/              # pytest
└── test/               # node:test
```

## Tests

```powershell
python -m pip install -e ".[dev]"
python -m pytest tests -q
npm test
workerlab smoke
```

## AgentLab pin

Submodule: `integrations/workerlab` → `C:/Dev/WorkerLab`
