---
name: workerlab
description: OpenWorker-backed durable worker jobs for Hermes — enqueue, run, track status from highest-star OpenWork/OpenWorker sources.
---

# WorkerLab

File-backed worker queue aligned with **OpenWorker** automation `TaskRun` models.

Upstream (pinned under `labs/`):

1. **different-ai/openwork** (~17k★) — desktop / MCP workflows
2. **andrewyng/openworker** (~3.5k★) — Python engine (`coworker/`)

## When to use

- Background / batch jobs that should survive chat restarts
- OpenWorker-shaped status lifecycle: `queued|running|ok|error|skipped`
- Hermes skill `/workerlab` or CLI `workerlab`

## CLI

```powershell
cd C:\Dev\WorkerLab
git submodule update --init --depth 1
python -m pip install -e .
workerlab smoke
workerlab sources
workerlab init runs\demo --name demo
workerlab enqueue runs\demo --title "do work" --instructions "finish deliverable" --payload "{\"step\":1}"
workerlab list runs\demo
workerlab run runs\demo --once
workerlab status runs\demo
```

## Rules

1. One job → one `run_id` (OpenWorker TaskRun style)
2. Claim then finish (no silent drop)
3. Prefer project dir under `runs/` for local experiments

## Attach

```powershell
powershell -File C:\Dev\WorkerLab\scripts\install.ps1
```
