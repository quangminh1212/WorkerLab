# WorkerLab

Hermes-facing **worker lab**: thin file-backed job queue + skill attach.

SoT: `C:\Dev\WorkerLab`. Hermes attaches via **skill junction only**.

Third-party projects (OpenWork / OpenWorker) are **referenced only** in `sources/catalog.yaml` — not vendored as submodules.

See [SOURCES.md](./SOURCES.md) and `workerlab sources`.

## Quick start

```powershell
cd C:\Dev\WorkerLab
python -m pip install -e ".[dev]"
workerlab smoke
workerlab sources
workerlab init runs\demo --name demo
workerlab enqueue runs\demo --title "hello job" --instructions "do the work"
workerlab list runs\demo
workerlab run runs\demo --once
workerlab status runs\demo
```

## Job model

Queue jobs:

- `run_id` (`run-…`)
- `status`: `queued | running | ok | error | skipped`
- `trigger`: `manual | schedule | catchup`
- `instructions`, `result_text`, `artifacts`, `session_id`

Local runner is lightweight (no LLM, no third-party engine).

## Hermes attach

```powershell
powershell -File C:\Dev\WorkerLab\scripts\install.ps1
# chat: /workerlab
# detach: scripts\uninstall.ps1
```

## Layout

```
WorkerLab/
├── workerlab/          # thin CLI + adapter
├── sources/catalog.yaml
├── skills/workerlab/
└── scripts/install.ps1
```

## AgentLab pin

Submodule: `integrations/workerlab` → `C:/Dev/WorkerLab`
