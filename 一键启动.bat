@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0"

echo.
echo [1/4] Checking Node.js
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js 20+ not found. Download: https://nodejs.org/
  pause
  exit /b 1
)

echo [2/4] Checking Python
set PY=python
set PYA=
python --version >nul 2>nul
if errorlevel 1 (
  py -3 --version >nul 2>nul
  if errorlevel 1 (
    echo Python 3.10+ not found. Download: https://www.python.org/
    pause
    exit /b 1
  )
  set PY=py
  set PYA=-3
)
if exist ".venv\Scripts\python.exe" (
  set PY=.venv\Scripts\python.exe
  set PYA=
)

echo [3/4] Preparing dependencies
if not exist node_modules (
  call npm ci
  if errorlevel 1 (
    echo npm ci failed. Check your network and retry.
    pause
    exit /b 1
  )
)

echo [4/4] Opening viewer
start "" http://127.0.0.1:8000/
"%PY%" %PYA% tools/serve.py --port 8000
echo.
echo Viewer stopped. Close this window.
pause
