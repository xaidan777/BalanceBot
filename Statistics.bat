@echo off
rem BalanceBot statistics dashboard launcher.
rem Works both in the framework (dashboard at engine\dashboard) and after install.mjs (dashboard next to this file).
rem ASCII only on purpose: cmd parses .bat in the OEM codepage and breaks on UTF-8 Cyrillic.
setlocal
pushd %~dp0

set "DASH="
if exist "%~dp0engine\dashboard\package.json" set "DASH=%~dp0engine\dashboard"
if exist "%~dp0dashboard\package.json" set "DASH=%~dp0dashboard"

if not defined DASH (
  echo [BalanceBot] Dashboard folder not found.
  echo [BalanceBot] Expected engine\dashboard\package.json or dashboard\package.json next to this file.
  echo [BalanceBot] If the framework is still being built - wait for it to finish and run again.
  pause
  popd
  exit /b 1
)

where node >nul 2>nul
if errorlevel 1 (
  echo [BalanceBot] Node.js not found. Install Node 20+ from https://nodejs.org/
  pause
  popd
  exit /b 1
)

cd /d "%DASH%"

if not exist node_modules (
  echo [BalanceBot] First run: installing dependencies, this takes a couple of minutes...
  if exist package-lock.json (
    call npm ci
  ) else (
    call npm install
  )
  if errorlevel 1 (
    echo [BalanceBot] npm install failed.
    pause
    popd
    exit /b 1
  )
)

start "" cmd /c "timeout /t 4 >nul & start http://localhost:5180/"

echo.
echo [BalanceBot] Dashboard is starting at http://localhost:5180/
echo [BalanceBot] Press Ctrl+C in this window to stop.
echo.
call npm run dev

popd
endlocal
