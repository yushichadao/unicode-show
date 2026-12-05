@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0"

echo.
echo [1/4] 检查 Node.js
where node >nul 2>nul
if errorlevel 1 (
  echo 未找到 Node.js。请先安装 Node.js 20 或更高版本： https://nodejs.org/
  pause
  exit /b 1
)

echo [2/4] 检查 Python
set PY=python
set PYA=
python --version >nul 2>nul
if errorlevel 1 (
  py -3 --version >nul 2>nul
  if errorlevel 1 (
    echo 未找到 Python 3。请安装 Python 3.10 或更高版本： https://www.python.org/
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

echo [3/4] 准备依赖
if not exist node_modules (
  call npm ci
  if errorlevel 1 (
    echo 依赖安装失败，请检查网络后重试。
    pause
    exit /b 1
  )
)

echo [4/4] 打开查看器
start "" http://127.0.0.1:8000/
"%PY%" %PYA% tools/serve.py --port 8000
echo.
echo 查看器已停止。关闭此窗口即可。
pause
