@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0"

echo UNICODE SHOW / RENDER GUI ONLY
echo Open http://127.0.0.1:8787/video-config.html after startup.
echo.
node tools/bootstrap.mjs gui
if errorlevel 1 (
  echo.
  echo GUI LAUNCH FAILED. Run "node tools/bootstrap.mjs doctor" for details.
  pause
  exit /b 1
)
echo.
echo RENDER GUI SESSION ENDED.
pause
