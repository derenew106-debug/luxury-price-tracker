@echo off
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  if exist "C:\Program Files\nodejs\node.exe" (
    set "NODE_BIN=C:\Program Files\nodejs\node.exe"
  ) else (
    echo [ERROR] Node.js not found. Please install Node.js 22+.
    pause
    exit /b 1
  )
) else (
  set "NODE_BIN=node"
)
"%NODE_BIN%" src\open-dashboard.mjs
pause
