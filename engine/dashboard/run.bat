@echo off
setlocal
pushd %~dp0

where node >nul 2>nul
if errorlevel 1 (
  echo [balancebot] Node.js not found. Install Node 20+ from https://nodejs.org/
  pause
  popd
  exit /b 1
)

if not exist node_modules (
  echo [balancebot] Installing dependencies...
  if exist package-lock.json (
    call npm ci
  ) else (
    call npm install
  )
  if errorlevel 1 (
    echo [balancebot] npm install failed.
    pause
    popd
    exit /b 1
  )
)

start "" cmd /c "timeout /t 3 >nul & start http://localhost:5180/"

call npm run dev

popd
endlocal
