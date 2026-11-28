@echo off
setlocal
where node.exe >nul 2>nul
if errorlevel 1 (
    echo Node.js 24 is required. Install it and reopen this launcher.
    pause
    exit /b 1
)
node.exe "%~dp0drive\server.mjs" --open
if errorlevel 1 pause
