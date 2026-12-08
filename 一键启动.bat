@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0"

echo UNICODE SHOW / VIEWER + RENDER GUI
echo This checks the environment, prepares minimal data, then starts both local servers.
echo.
node tools/bootstrap.mjs all
if errorlevel 1 (
  echo.
  echo SETUP OR LAUNCH FAILED. Run "node tools/bootstrap.mjs doctor" for details.
  pause
  exit /b 1
)
pause
