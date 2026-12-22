@echo off
rem Run once after cloning. Safe to run again.
cd /d "%~dp0"
set "RUN=python"
where py >nul 2>nul && set "RUN=py"
%RUN% --version || (echo Install Python first: https://www.python.org/downloads/windows/ & pause & exit /b 1)
where ffmpeg >nul 2>nul || winget install --id Gyan.FFmpeg -e --accept-source-agreements --accept-package-agreements
%RUN% -m pip install -r requirements.txt
where claude >nul 2>nul || echo The chat needs Claude Code: https://code.claude.com/docs/en/setup
echo.
echo Setup finished. Close this window, then open start.bat.
pause
