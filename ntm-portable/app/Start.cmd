@echo off
cd /d "%~dp0"
if not exist "NTM_Start.exe" (
  echo Missing NTM_Start.exe. Download the built portable ZIP from GitHub Releases.
  pause
  exit /b 1
)
"NTM_Start.exe"
pause
