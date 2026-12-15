@echo off
title LeadBridge (debug log)
cd /d "%~dp0"
if not exist node_modules (
  echo Installing dependencies...
  call npm install
  if errorlevel 1 (
    echo Installation failed!
    pause
    exit /b 1
  )
)
set OUTREACH_LOG=1
echo Debug log will be written to: %~dp0data\outreach-debug.log
start "" "http://localhost:3300"
node app/server.js
pause
