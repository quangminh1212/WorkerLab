---
name: workerlab
description: Live monitor for coding agents on this machine (thinking/tools/phase), local dashboard, plus durable file-backed jobs.
---

# WorkerLab

1. **Live monitor** — who is thinking, doing, calling which tools (Grok CLI, Hermes, Codex, Claude, Cursor, …).
2. **Dashboard** — local UI at `http://127.0.0.1:4173` (`npm start` or `run.bat`).
3. **Job queue** — file-backed `queued|running|ok|error|skipped` for batch work.

## When to use

- User asks “agent nào đang chạy / đang call tool gì / đang nghĩ gì”
- Multi-agent desktop: Grok + Hermes side by side
- Background jobs that should survive chat restarts
- Quick visual board of live workflows

## CLI

```powershell
cd C:\Dev\WorkerLab
python -m pip install -e .
workerlab smoke
workerlab agents
workerlab live
workerlab live --agent grok,hermes --alive
workerlab watch --interval 2
workerlab init runs\demo --name demo
workerlab enqueue runs\demo --title "do work" --instructions "finish deliverable"
workerlab run runs\demo --once
workerlab status runs\demo
```

## Dashboard

```powershell
cd C:\Dev\WorkerLab
npm start
# GET /api/health | /api/agents | /api/workflows | /api/summary
```

## Rules

1. Live data is **local only** (sessions/logs/process) — no cloud scrape
2. Prefer `workerlab live --agent grok,hermes` for the two hosts on this machine
3. One job → one `run_id`; claim then finish
4. Dashboard is a thin view over `workerlab live --json` — do not invent network scrapers

## Attach

```powershell
powershell -File C:\Dev\WorkerLab\scripts\install.ps1
```
