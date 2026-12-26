@echo off
setlocal
cd /d "%~dp0"
if not exist "NTM_Update.exe" (
  echo Missing updater. Download the complete portable ZIP.
  pause
  exit /b 1
)
echo Finish translations and close NTM_Start.exe before restoring.
set "ntmtemp=%TEMP%\NTMRollback-%RANDOM%-%RANDOM%.exe"
copy /b "NTM_Update.exe" "%ntmtemp%" >nul
if errorlevel 1 goto fail
"%ntmtemp%" --root "%CD%" --rollback
set "result=%ERRORLEVEL%"
del "%ntmtemp%" >nul 2>&1
pause
exit /b %result%
:fail
echo Cannot stage rollback.
pause
exit /b 1
