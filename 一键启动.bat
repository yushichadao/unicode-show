@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0"

echo UNICODE SHOW / LOCAL VIEWER ONLY
echo This prepares minimal data, then starts http://127.0.0.1:8000/
echo For the render GUI, use "一键GUI.bat".
echo.
node tools/bootstrap.mjs viewer
if errorlevel 1 (
  echo.
  echo VIEWER LAUNCH FAILED. Run "node tools/bootstrap.mjs doctor" for details.
  pause
  exit /b 1
)
echo.
echo VIEWER SESSION ENDED.
pause
