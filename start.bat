@echo off
cd /d "%~dp0"
set "RUN=python"
where py >nul 2>nul && set "RUN=py"
%RUN% server.py
pause
