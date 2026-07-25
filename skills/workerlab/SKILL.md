---
name: workerlab
description: Durable file-backed worker jobs for Hermes — enqueue, run, track status.
---

# WorkerLab

File-backed worker queue with status lifecycle `queued|running|ok|error|skipped`.

External OpenWork / OpenWorker projects are documentation references only (not submodules).

## When to use

- Background / batch jobs that should survive chat restarts
- Hermes skill `/workerlab` or CLI `workerlab`

## CLI

```powershell
cd C:\Dev\WorkerLab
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

1. One job → one `run_id`
2. Claim then finish (no silent drop)
3. Prefer project dir under `runs/` for local experiments

## Attach

```powershell
powershell -File C:\Dev\WorkerLab\scripts\install.ps1
```
