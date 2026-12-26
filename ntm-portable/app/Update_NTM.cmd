@echo off
setlocal
cd /d "%~dp0"
if not exist "NTM_Update.exe" (
  echo Missing updater. Download the complete portable ZIP.
  pause
  exit /b 1
)
echo Finish all translations and close NTM_Start.exe before updating.
set "ntmtemp=%TEMP%\NTMUpdater-%RANDOM%-%RANDOM%.exe"
copy /b "NTM_Update.exe" "%ntmtemp%" >nul
if errorlevel 1 goto fail
"%ntmtemp%" --root "%CD%"
set "result=%ERRORLEVEL%"
del "%ntmtemp%" >nul 2>&1
if not "%result%"=="0" echo Update failed. See the message above.
pause
exit /b %result%
:fail
echo Cannot stage updater.
pause
exit /b 1
