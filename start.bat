@echo off
title LeadBridge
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
start "" "http://localhost:3300"
node app/server.js
pause
