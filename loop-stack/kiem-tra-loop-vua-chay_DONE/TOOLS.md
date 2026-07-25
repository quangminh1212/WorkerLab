# Discovered Tools

## Status
READY

## Global Tool Registry
- Expected: `loop-stack/.global/TOOLS.md`
- Result: not found; no global entries available for freshness/reuse checks.

## Audit Toolchain

### Git 2.55.0.windows.2
Purpose: verify commit, working tree, history, and audit-only scope.

```powershell
git status --short
git log -1 --format=fuller
git show --stat --oneline HEAD
git diff -- loop-stack/kiem-tra-loop-vua-chay
git diff --check
```

### Python 3.11.15 + pytest 9.1.1
Purpose: verify Python behavior without changing source.

```powershell
python -m pytest tests -q
python -m workerlab live --json
python -m workerlab context --json
workerlab smoke
```

Project contract: Python `>=3.11`; pytest tests under `tests/`.

### Node.js 22.20.0 + npm 11.17.0
Purpose: verify dashboard/server behavior without changing source.

```powershell
npm test
npm start
```

Project contract: Node.js `>=20`; `npm test` runs `node --test`; `npm start` runs `node server.js`.

### PowerShell / HTTP health probe
Purpose: inspect local process/port and health endpoint.

```powershell
Get-NetTCPConnection -LocalPort 4173 -ErrorAction SilentlyContinue
Invoke-RestMethod http://127.0.0.1:4173/api/health
```

Constraint: use loopback only. Do not expose the diagnostic endpoint remotely.

## Primary Local References
- `PLAN.md`: audit goal, stop condition, budget, Git integration.
- `STATUS.md`: loop state, task progress, results, blockers.
- `MEMORY.md`: accumulated loop findings.
- `RESEARCH.md`: research evidence.
- `AGENTS.md`: specialized-agent registry.
- `RUNBOOK.md`: canonical probes, recovery, backup, rollback.
- `pyproject.toml`: Python dependencies and test configuration.
- `package.json`: Node scripts and engine requirement.

## Resource-Scout Notes
- Existing installed tools satisfy the audit; no dependency installation needed.
- Audit should prefer read-only inspection and existing test/probe commands.
- Source files must not be modified.
