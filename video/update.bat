@echo off
rem Gets the newest version, then opens the editor. One block, because this file may itself be replaced by the update.
cd /d "%~dp0"
title Ahhbode Video
(
  echo   Getting the newest version. Please close the editor first if it is open.
  git pull --ff-only || (echo   The update did not work. The current version was not changed. & pause & exit /b 1)
  call start.bat
  exit /b
)
