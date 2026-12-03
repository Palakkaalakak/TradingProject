@echo off
setlocal
cd /d "%~dp0" || exit /b 1
title Update Verdant Trading
where git.exe >nul 2>&1
if errorlevel 1 (
  echo Git was not found. Install Git for Windows from https://git-scm.com/download/win.
  goto :failed
)
set "BRANCH="
for /f "delims=" %%B in ('git branch --show-current') do set "BRANCH=%%B"
if not "%BRANCH%"=="main" (
  echo Run this updater from a Git checkout on the main branch.
  goto :failed
)
set "DIRTY="
for /f "delims=" %%S in ('git status --porcelain') do set "DIRTY=1"
if defined DIRTY (
  echo There are uncommitted changes. Commit or set them aside before updating.
  echo This updater will not stash, overwrite, or delete your work.
  goto :failed
)
if /i "%~1"=="--github-setup" (
  where node.exe >nul 2>&1
  if errorlevel 1 (
    echo Node.js 22.12 or newer is required for GitHub token setup.
    goto :failed
  )
  node.exe "tools\github-setup.mjs" || goto :failed
) else (
  git fetch origin main || (
    echo If GitHub requires credentials, run "Update Trading.bat" --github-setup.
    goto :failed
  )
)
git merge-base --is-ancestor HEAD FETCH_HEAD || (
  echo Local main has commits not in origin/main. Resolve them manually before updating.
  goto :failed
)
git merge --ff-only FETCH_HEAD || goto :failed
echo.
git log -1 --format="Updated to %%h - %%s"
echo Close any running Trading window. Shared workspace users can open their existing HTTPS link.
echo Local server operators should run "Start Trading.bat" --owner-server to build and migrate.
pause
exit /b 0

:failed
echo Update stopped. Review the message above.
pause
exit /b 1
