@echo off
setlocal
cd /d "%~dp0" || exit /b 1
title Verdant Trading
where node.exe >nul 2>&1
if errorlevel 1 (
  echo Node.js was not found. Install Node.js 22.12 or newer from https://nodejs.org/ with npm and PATH enabled.
  pause
  exit /b 1
)
node.exe "tools\launch.mjs" %*
if errorlevel 1 (
  echo.
  echo Verdant could not start or stopped unexpectedly. See the message above.
  pause
  exit /b 1
)
