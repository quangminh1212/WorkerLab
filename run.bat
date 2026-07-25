@echo off
cd /d "%~dp0"

echo === WorkerLab ===
echo.

:: check venv
if exist .venv\Scripts\python.exe (
    set PY=.venv\Scripts\python.exe
) else (
    set PY=python
)

:: ensure installed
%PY% -c "import workerlab" 2>nul
if errorlevel 1 (
    echo [install] pip install -e ".[dev]" ...
    %PY% -m pip install -q -e ".[dev]"
    echo.
)

:: smoke check first
echo [smoke] ...
%PY% -m workerlab smoke
if errorlevel 1 (
    echo WARNING: smoke check failed -- starting anyway
    echo.
)

:: run live monitor (default)
echo.
echo [watch] live coding-agent monitor (Ctrl+C to stop)
echo.
%PY% -m workerlab watch --interval 3
