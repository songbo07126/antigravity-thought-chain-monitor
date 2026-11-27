@echo off
chcp 65001 >nul
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
    echo [ERROR] Node.js not found on PATH. Please install Node.js 18+ first.
    pause
    exit /b 1
)

node "%~dp0install.cjs"
echo.
pause
