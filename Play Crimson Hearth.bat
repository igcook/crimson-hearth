@echo off
title Crimson Hearth
cd /d "%~dp0"

echo.
echo   ======================================
echo             CRIMSON HEARTH
echo   ======================================
echo.

where node >nul 2>nul
if errorlevel 1 (
    echo [ERROR] Node.js is not installed or not in PATH.
    echo Please install Node.js from https://nodejs.org/ and try again.
    echo.
    pause
    exit /b 1
)

if not exist "node_modules" (
    echo Installing dependencies ^(first run only^)...
    call npm.cmd install
    if errorlevel 1 (
        echo.
        echo [ERROR] Failed to install dependencies.
        pause
        exit /b 1
    )
    echo.
)

echo Starting Crimson Hearth...
echo Close this window whenever you are done playing.
echo.

call npm.cmd run dev -- --host 127.0.0.1 --open
if errorlevel 1 (
    echo.
    echo [ERROR] Game server exited with an error.
    pause
)
