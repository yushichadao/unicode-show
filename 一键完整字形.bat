@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0"

echo NOTE: This downloads CodeCharts.pdf and BGM, then generates about 700 MB of glyph data.
echo It may take a long time.
echo For viewer only, use the other batch file.
echo.

echo [1/6] Checking Node.js
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js 20+ not found. Download: https://nodejs.org/
  pause
  exit /b 1
)

echo [2/6] Checking Python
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

echo [3/6] Preparing Python environment
if exist ".venv\Scripts\python.exe" (
  echo Python venv already exists.
) else (
  "%PY%" %PYA% -m venv .venv
  if errorlevel 1 (
    echo Failed to create Python venv.
    pause
    exit /b 1
  )
)
set PY=.venv\Scripts\python.exe
set PYA=
set PATH=%CD%\.venv\Scripts;%PATH%

echo [4/6] Preparing dependencies
if not exist node_modules (
  call npm ci
  if errorlevel 1 (
    echo npm ci failed. Check your network and retry.
    pause
    exit /b 1
  )
)
"%PY%" -m pip install -r requirements.txt
if errorlevel 1 (
  echo Python dependency install failed. Check your network and retry.
  pause
  exit /b 1
)

echo [5/6] Downloading UCD, CodeCharts.pdf and BGM
"%PY%" tools/fetch-data.py
if errorlevel 1 (
  echo Data download failed.
  pause
  exit /b 1
)

echo [6/6] Generating PDF glyphs
call npm run data:charts
if errorlevel 1 (
  echo Glyph generation failed.
  pause
  exit /b 1
)

echo.
echo Full glyph data generated. Starting viewer.
for %%F in ("%~dp0*.bat") do if /I not "%%~nxF"=="%~nx0" call "%%~fF"
