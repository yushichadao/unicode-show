@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0"

echo UNICODE SHOW / INSTALL ENVIRONMENT
echo This installs npm dependencies, Playwright Chromium and Python requirements.
echo ffmpeg / ffprobe need a system package manager; this script prints the exact command if they are missing.
echo.
node tools/bootstrap.mjs setup
if errorlevel 1 (
  echo.
  echo SETUP FAILED. Run "node tools/bootstrap.mjs doctor" for details.
  pause
  exit /b 1
)
pause
