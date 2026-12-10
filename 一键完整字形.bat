@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0"

echo UNICODE SHOW / FULL PDF GLYPHS
echo This downloads CodeCharts.pdf and BGM, then generates the full glyph layer.
echo It can take a long time and needs about 700 MB of free space.
echo.
node tools/bootstrap.mjs fonts
if errorlevel 1 (
  echo.
  echo GLYPH BUILD FAILED. Run "node tools/bootstrap.mjs doctor" for details.
  pause
  exit /b 1
)
echo.
echo ==========================================
echo FULL GLYPH BUILD FINISHED.
echo Full glyph data is ready. Run "一键启动.bat" for the viewer or "一键GUI.bat" for the render GUI.
echo ==========================================
pause
