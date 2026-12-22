@echo off
rem Opens the start page, where the person chooses an app. The first start gets Python, which all apps use, into video\tools.
rem Nothing is installed on the computer. Deleting this folder removes everything.
call "%~dp0video\start.bat" python || exit /b 1
cd /d "%~dp0"
start "" "video\tools\python\pythonw.exe" shared\desk.py home %*
exit /b 0
