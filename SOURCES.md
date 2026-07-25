# Sources — WorkerLab upstream

Machine-readable: [`sources/catalog.yaml`](sources/catalog.yaml) · CLI: `workerlab sources`

WorkerLab **pins and adapts** the highest-star OpenWork / OpenWorker projects as git submodules under `labs/`. Hermes only sees the thin WorkerLab skill/CLI.

| Upstream | Stars (approx) | License | Integration |
|----------|----------------|---------|-------------|
| [different-ai/openwork](https://github.com/different-ai/openwork) | **~17.1k** | MIT (+ Fair Source `/ee`) | **integrated** — `labs/openwork` submodule (desktop + MCP workflows) |
| [andrewyng/openworker](https://github.com/andrewyng/openworker) | ~3.5k | MIT | **integrated** — `labs/openworker` Python engine (`coworker/`), job model + engine probe |
| [andrewyng/aisuite](https://github.com/andrewyng/aisuite) | — | MIT | referenced — OpenWorker agent harness dependency |
| [NousResearch/hermes-agent](https://github.com/NousResearch/hermes-agent) | — | MIT | **integrated** — skill junction host |

## Rule

> Work is not done because an agent says it is done. It is done when the job status is terminal (`ok|error|skipped`), a result/error is recorded, and the receipt is readable under the project dir.

## Init submodules

```powershell
cd C:\Dev\WorkerLab
git submodule update --init --depth 1 labs/openworker labs/openwork
```

Optional full OpenWorker server install (heavy deps):

```powershell
python -m pip install -e ".\labs\openworker"
openworker-server --port 8765
```
