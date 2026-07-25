# WorkerLab

Hermes-facing **worker lab** built on the highest-star OpenWork / OpenWorker sources:

| Upstream | Stars | Role in WorkerLab |
|----------|------:|-------------------|
| [different-ai/openwork](https://github.com/different-ai/openwork) | **~17.1k** | `labs/openwork` — desktop / MCP workflow monorepo (most stars) |
| [andrewyng/openworker](https://github.com/andrewyng/openworker) | ~3.5k | `labs/openworker` — Python coworker engine (TaskRun, Scheduler, TurnEngine) |

SoT: `C:\Dev\WorkerLab`. Hermes attaches via **skill junction only**.

See [SOURCES.md](./SOURCES.md) and `workerlab sources`.

## Quick start

```powershell
cd C:\Dev\WorkerLab
git submodule update --init --depth 1 labs/openworker labs/openwork
python -m pip install -e ".[dev]"
workerlab smoke
workerlab sources
workerlab upstream
workerlab init runs\demo --name demo
workerlab enqueue runs\demo --title "hello job" --instructions "do the work"
workerlab list runs\demo
workerlab run runs\demo --once
workerlab status runs\demo
```

## Job model (from OpenWorker)

Queue jobs follow OpenWorker `TaskRun` shape (`labs/openworker/coworker/automation/models.py`):

- `run_id` (`run-…`)
- `status`: `queued | running | ok | error | skipped`
- `trigger`: `manual | schedule | catchup`
- `instructions`, `result_text`, `artifacts`, `session_id`

Local runner is lightweight (no LLM). Optional full engine:

```powershell
python -m pip install -e ".\labs\openworker"
# openworker-server --port 8765
```

## Hermes attach

```powershell
powershell -File C:\Dev\WorkerLab\scripts\install.ps1
# chat: /workerlab
# detach: scripts\uninstall.ps1
```

## Layout

```
WorkerLab/
├── labs/openwork/      # submodule different-ai/openwork (★ most)
├── labs/openworker/    # submodule andrewyng/openworker (engine)
├── workerlab/          # thin CLI + adapter
├── sources/catalog.yaml
├── skills/workerlab/
└── scripts/install.ps1
```

## AgentLab pin

Submodule: `integrations/workerlab` → `C:/Dev/WorkerLab`
