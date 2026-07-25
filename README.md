# WorkerLab

**Live coding-agent activity monitor** for this machine: see who is thinking,
what they are doing, and which tools they are calling — plus a thin file-backed
job queue for Hermes.

SoT: `C:\Dev\WorkerLab`. Hermes attaches via **skill junction only**.

Third-party OpenWork / OpenWorker projects are **references only** in
`sources/catalog.yaml` — not vendored as submodules.

## Quick start

```powershell
cd C:\Dev\WorkerLab
python -m pip install -e ".[dev]"
workerlab smoke
workerlab agents          # inventory
workerlab live            # snapshot: phase / thinking / tools
workerlab live --agent grok,hermes
workerlab live --alive --json
workerlab watch --interval 2
```

## Live monitor (main feature)

Captures local agents by reading process list + session/log stores (no network):

| Agent | How activity is read |
|-------|----------------------|
| **Grok CLI** | `~/.grok/active_sessions.json`, `sessions/*/chat_history.jsonl` (reasoning + tool_calls), `logs/unified.jsonl` (phase) |
| **Hermes** | `%LOCALAPPDATA%\hermes\state.db` (sessions + messages.reasoning/tool_*), `logs/agent.log` |
| **Codex** | process + `~/.codex/logs_2.sqlite` |
| Claude / Cursor / OpenCode / Aider / Windsurf / Gemini / Qwen / Copilot / Continue | process name + known home dirs |

Phases: `thinking` · `tool_running` · `waiting_model` · `running` · `idle` · `unknown`.

```powershell
workerlab live --agent grok,hermes
# [Grok CLI] ALIVE phase=tool_running
#   tools.now=run_terminal_command
#   thinking: …
# [Hermes] ALIVE phase=waiting_model
#   tools.recent=terminal,read_file,web_search
```

## Job queue (secondary)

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
├── workerlab/
│   ├── live.py     # agent discovery + activity probes
│   ├── cli.py
│   └── state.py    # file-backed jobs
├── sources/catalog.yaml
├── skills/workerlab/
└── scripts/install.ps1
```

## AgentLab pin

Submodule: `integrations/workerlab` → `C:/Dev/WorkerLab`
