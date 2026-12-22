@echo off
rem Get the newest version, then start. One block, because this file may itself be replaced by the update.
cd /d "%~dp0"
set "RUN=python"
where py >nul 2>nul && set "RUN=py"
(
  git pull --ff-only || (echo The update did not work. The current version was not changed. & pause & exit /b 1)
  %RUN% -m pip install -q -r requirements.txt
  %RUN% server.py
  pause
  exit /b
)
