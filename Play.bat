@echo off
setlocal
cd /d "%~dp0"
title Crimson Hearth

where npm >nul 2>nul
if errorlevel 1 goto nonode

if not exist "node_modules\three\" (
  echo Installing game dependencies - first run only...
  call npm install --no-audit --no-fund
  if errorlevel 1 goto installfail
)

echo.
echo  Starting Crimson Hearth - A Gothic Tower Defense...
echo  Your browser should open automatically. If it does not, open:
echo      http://127.0.0.1:5173
echo  Keep this window open while playing. Close it to stop the game server.
echo.
call npm run dev -- --open
if errorlevel 1 goto devfail
goto end

:nonode
echo.
echo  Node.js / npm was not found.
echo  Install Node.js 18 or newer from https://nodejs.org and run Play.bat again.
echo.
pause
exit /b 1

:installfail
echo.
echo  Dependency installation failed. Check your internet connection and try again.
echo.
pause
exit /b 1

:devfail
echo.
echo  The game server stopped unexpectedly. Run "npm run dev" in this folder to see details.
echo.
pause
exit /b 1

:end
endlocal
