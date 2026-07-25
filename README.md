# WorkerLab

Durable **worker jobs** for Hermes / local agents: enqueue work, run workers, track status, ship receipts.

SoT lives here (`C:\Dev\WorkerLab`). Hermes attaches via **skill junction only** — no `hermes-agent` source edits.

## Quick start

```powershell
cd C:\Dev\WorkerLab
python -m pip install -e ".[dev]"
workerlab smoke
workerlab init runs\demo --name demo
workerlab enqueue runs\demo --title "hello job"
workerlab list runs\demo
workerlab run runs\demo --once
workerlab status runs\demo
```

## Hermes attach

```powershell
powershell -File C:\Dev\WorkerLab\scripts\install.ps1
# chat: /workerlab
# detach: scripts\uninstall.ps1
```

## Rules

1. One job has one `job_id` and one status lifecycle
2. Workers claim jobs atomically (file-state under the project dir)
3. Complete when queue is empty (or all jobs `done|failed|skipped`)

## Layout

- `workerlab/` — CLI + queue + state
- `skills/workerlab/` — Hermes skill
- `scripts/` — attach / detach junctions
- `runs/` — local job projects (git-ignored contents)
- `tests/` — unit smoke

## AgentLab pin

Submodule: `integrations/workerlab` → `C:/Dev/WorkerLab`
