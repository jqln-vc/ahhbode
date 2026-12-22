@echo off
rem Opens the editor. The first start gets Python into this folder and then everything else, with a progress window.
rem Nothing is installed on the computer. Deleting this folder removes the editor.
cd /d "%~dp0"
title Ahhbode Video
set "PYTHONHOME="
set "PYTHONPATH="
set "TOOLS=%SystemRoot%\System32"

rem Until December 2026 the video editor was at the top of the repository. Bring the projects from there, once.
rem What is already here is never replaced.
if exist "..\.git" for %%F in ("data" "Finished videos" "tools" ".venv" "gpu" "models") do (
  if exist "..\%%~F\" if not exist "%%~F\" (move "..\%%~F" "%%~F" >nul || goto busy)
)
if exist "tools\python\pythonw.exe" goto open

echo.
echo   Getting the editor ready. This happens only once.
echo   Another window opens in a moment.
echo.
if not exist tools mkdir tools
rem Python's own package for use inside one folder: https://docs.python.org/3/using/windows.html
"%TOOLS%\curl.exe" -fsSL --retry 3 -o tools\python.zip https://www.nuget.org/api/v2/package/python/3.13.17 || goto failed
"%TOOLS%\certutil.exe" -hashfile tools\python.zip SHA256 | "%TOOLS%\findstr.exe" /i dce409744b088f94c6e37ba41f8100c384c27e029e843237364c602d30d475e5 >nul || goto failed
if exist tools\new rmdir /s /q tools\new
mkdir tools\new
"%TOOLS%\tar.exe" -xf tools\python.zip -C tools\new || goto failed
move tools\new\tools tools\python >nul || goto failed
rmdir /s /q tools\new
del tools\python.zip

:open
rem The start page only needs Python.
if "%~1"=="python" exit /b 0
start "" "tools\python\pythonw.exe" desktop.py
exit /b 0

:busy
echo   Your projects could not be moved to the new folder. Close the editor, then open start.bat again.
pause
exit /b 1

:failed
echo   Python could not be downloaded. Check the internet connection, then open start.bat again.
pause
exit /b 1
