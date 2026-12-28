@echo off
setlocal
cd /d "%~dp0"
powershell.exe -NoProfile -STA -ExecutionPolicy Bypass -File "%~dp0scripts\open.ps1" -SharePCB -Project "%~1"
if errorlevel 1 pause
