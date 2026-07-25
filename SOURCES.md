# Sources — WorkerLab

Machine-readable: [`sources/catalog.yaml`](sources/catalog.yaml) · CLI: `workerlab sources`

WorkerLab is a **live coding-agent monitor** (CLI + local dashboard) plus a thin job queue.
External OpenWork / OpenWorker repos are **references only** (not git submodules).

| Upstream | Stars (approx) | License | Integration |
|----------|----------------|---------|-------------|
| [different-ai/openwork](https://github.com/different-ai/openwork) | **~17.1k** | MIT (+ Fair Source `/ee`) | **referenced** — not vendored |
| [andrewyng/openworker](https://github.com/andrewyng/openworker) | ~3.5k | MIT | **referenced** — not vendored |
| [andrewyng/aisuite](https://github.com/andrewyng/aisuite) | — | MIT | referenced |
| [NousResearch/hermes-agent](https://github.com/NousResearch/hermes-agent) | — | MIT | **integrated** — skill + `state.db` live probe |
| Grok CLI (`~/.grok`) | — | proprietary | **integrated** — active_sessions + chat + unified log |

## Rule

> Work is not done because an agent says it is done. It is done when the job status is terminal (`ok|error|skipped`), a result/error is recorded, and the receipt is readable under the project dir.
