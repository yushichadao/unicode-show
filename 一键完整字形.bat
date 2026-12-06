@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0"

echo 注意：这一步会下载 CodeCharts.pdf 和通用 BGM，并生成约 700 MB 字形数据，可能需要较长时间。
echo 只需要看页面效果时，请改用“一键启动.bat”。
echo.

echo [1/6] 检查 Node.js
where node >nul 2>nul
if errorlevel 1 (
  echo 未找到 Node.js。请先安装 Node.js 20 或更高版本： https://nodejs.org/
  pause
  exit /b 1
)

echo [2/6] 检查 Python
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

echo [3/6] 准备 Python 环境
if not exist ".venv\Scripts\python.exe" (
  "%PY%" %PYA% -m venv .venv
  if errorlevel 1 (
    echo 创建 Python 环境失败。
    pause
    exit /b 1
  )
)
set PY=.venv\Scripts\python.exe
set PYA=
set PATH=%CD%\.venv\Scripts;%PATH%

echo [4/6] 准备依赖
if not exist node_modules (
  call npm ci
  if errorlevel 1 (
    echo Node 依赖安装失败，请检查网络后重试。
    pause
    exit /b 1
  )
)
"%PY%" -m pip install -r requirements.txt
if errorlevel 1 (
  echo Python 依赖安装失败，请检查网络后重试。
  pause
  exit /b 1
)

echo [5/6] 下载 UCD、CodeCharts.pdf 与通用 BGM
"%PY%" tools/fetch-data.py
if errorlevel 1 (
  echo 数据下载失败。
  pause
  exit /b 1
)

echo [6/6] 生成 PDF 字形
call npm run data:charts
if errorlevel 1 (
  echo 字形生成失败。
  pause
  exit /b 1
)

echo.
echo 完整字形已生成。正在启动查看器。
call "%~dp0一键启动.bat"
