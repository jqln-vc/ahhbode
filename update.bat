@echo off
rem Gets the newest version of all apps, then opens the start page. One block, because this file may itself be replaced by the update.
rem The shortcut does the same without this window. This file shows why an update did not work.
cd /d "%~dp0"
title Ahhbode
(
  echo   Getting the newest version. Please close all apps first if they are open.
  git pull --ff-only || (echo   The update did not work. The current version was not changed. & pause & exit /b 1)
  call start.bat --updated
  exit /b
)
