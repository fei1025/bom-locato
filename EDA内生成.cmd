@echo off
setlocal
cd /d "%~dp0"
powershell.exe -NoProfile -STA -ExecutionPolicy Bypass -File "%~dp0scripts\open.ps1" -CurrentPCB -Project "%~1"
if errorlevel 1 pause
