@echo off
title Install BusinessOS
powershell.exe -NoLogo -NoProfile -ExecutionPolicy Bypass -File "%~dp0files\install.ps1"
set "result=%errorlevel%"
if not defined BUSINESSOS_PACK_NO_PAUSE pause
exit /b %result%
