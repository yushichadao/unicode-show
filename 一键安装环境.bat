@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0"

echo UNICODE SHOW / INSTALL ENVIRONMENT
echo This prepares the local toolchain only. It does not render a video or generate glyphs.
echo Step 1: npm dependencies (Playwright library)
echo Step 2: Playwright Chromium (headless browser for frame capture)
echo Step 3: Python venv + requirements.txt (PDF glyph dependencies)
echo Step 4: ffmpeg / ffprobe (video encoding and verification)
echo Each step prints what it does and verifies the result before setup finishes.
echo.
node tools/bootstrap.mjs setup
if errorlevel 1 (
  echo.
  echo SETUP FAILED. Run "node tools/bootstrap.mjs doctor" for details.
  pause
  exit /b 1
)
echo.
echo ==========================================
echo SETUP FINISHED.
echo Review any WARNINGS above, then run "一键GUI.bat" to start the render GUI.
echo ==========================================
pause
