@echo off
setlocal
cd /d "%~dp0"

where node >nul 2>nul || (
  echo ERROR: Node.js 20+ is required for the dashboard.
  echo https://nodejs.org/
  pause
  exit /b 1
)

REM Headless: run.bat headless   OR   set WORKERLAB_HEADLESS=1
if /I "%~1"=="headless" set WORKERLAB_HEADLESS=1
if /I "%~1"=="--headless" set WORKERLAB_HEADLESS=1

if "%WORKERLAB_HEADLESS%"=="1" (
  echo Starting WorkerLab headless on http://127.0.0.1:4173
  echo Logs: %LOCALAPPDATA%\WorkerLab\logs
  node "%~dp0bin\workerlab-dash.mjs" start --headless
  exit /b %ERRORLEVEL%
)

where python >nul 2>nul || (
  echo ERROR: Python 3.11+ is required for live probes.
  pause
  exit /b 1
)

python -c "import workerlab" >nul 2>nul || (
  echo Installing workerlab package...
  python -m pip install -q -e ".[dev]"
  if errorlevel 1 (
    echo ERROR: pip install failed
    pause
    exit /b 1
  )
)

echo Starting WorkerLab dashboard on http://127.0.0.1:4173
echo Logs: %LOCALAPPDATA%\WorkerLab\logs  (per-process, auto-rotate)
start "" http://127.0.0.1:4173
node server.js
if errorlevel 1 pause
