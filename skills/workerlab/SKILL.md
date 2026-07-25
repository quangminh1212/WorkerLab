---
name: workerlab
description: Durable worker jobs — enqueue, run, track status for Hermes / local agents.
---

# WorkerLab

File-backed worker queue for long-running or batch agent work.

## When to use

- Background / batch jobs that should survive chat restarts
- Simple local queue with status (`queued|running|done|failed|skipped`)
- Hermes skill `/workerlab` or CLI `workerlab`

## CLI

```powershell
cd C:\Dev\WorkerLab
python -m pip install -e .
workerlab smoke
workerlab init runs\demo --name demo
workerlab enqueue runs\demo --title "do work" --payload "{\"step\":1}"
workerlab list runs\demo
workerlab run runs\demo --once
workerlab status runs\demo
```

## Rules

1. One job → one `job_id`
2. Claim then finish (no silent drop)
3. Prefer project dir under `runs/` for local experiments

## Attach

```powershell
powershell -File C:\Dev\WorkerLab\scripts\install.ps1
```
