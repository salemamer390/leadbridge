@echo off
title LeadBridge (WATCH mode - browsers stay open and visible)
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
rem WATCH MODE - like TEST FAST, but every account browser stays OPEN and VISIBLE
rem so you can watch what happens on screen. To go back to hidden browsers,
rem close this window and run start-test.bat (or start.bat) instead.
rem TEST MODE ONLY - all pacing numbers become seconds, for catching a fault fast.
rem Reverting is automatic: just close this window and run start.bat (or start-debug.bat) instead.
rem   OUTREACH_TEST_FAST=1  -> tick 0.4s, connect/message slot ~0.5-1s, check replies 4-7s, check accepted 5-8s,
rem                            WORK no-op logged every 10s, collection pauses 0.1-0.25s
rem   OUTREACH_IGNORE_HOURS=1 -> schedule window (Mon-Fri 9-19) is ignored, so a night test can run
rem   OUTREACH_LOG=1 -> also print the log to this console window
rem SAFETY CAP: in test mode the engine stops sending after 3 successful sends
rem in this run (OUTREACH_TEST_MAX_SENDS=3), so it is safe to test on a 200-lead
rem campaign - it will send at most 3, then log "TEST cap reached" and stop sending.
rem Change the 3 to a bigger number only if you really want more test sends.
rem Daily limits still apply (25 connects / 30 messages per account per day),
rem and LinkedIn may show a captcha/checkpoint if invites go out that fast.
set OUTREACH_TEST_FAST=1
set OUTREACH_IGNORE_HOURS=1
set OUTREACH_LOG=1
set OUTREACH_TEST_MAX_SENDS=3
set OUTREACH_KEEP_BROWSERS_OPEN=1
echo WATCH MODE - browsers stay open and visible. Max 3 test sends, then it stops.
echo Debug log will be written to: %~dp0data\outreach-debug.log
echo To revert: close this window and run start.bat - no files need to change.
start "" "http://localhost:3300"
node app/server.js
pause
