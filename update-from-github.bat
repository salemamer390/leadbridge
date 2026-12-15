@echo off
setlocal
cd /d "%~dp0"
echo Checking GitHub for LeadBridge updates...
git pull --ff-only origin main
if errorlevel 1 (
  echo.
  echo Update was not applied. Review the Git message above.
  pause
  exit /b 1
)
echo.
echo LeadBridge is up to date. Your local data folder was not changed.
pause
