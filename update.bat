@echo off
rem Gets the newest version of all apps, then opens the video editor. One line, because this file may itself be replaced by the update.
call "%~dp0video\update.bat" & exit /b
