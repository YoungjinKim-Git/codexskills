@echo off
setlocal
cd /d "%~dp0"
if not exist "sites\content-hq-editor\runner\launch-personal.ps1" (
  echo Please extract the complete Content HQ ZIP, then open this file inside that folder.
  start "" "https://github.com/YoungjinKim-Git/codexskills/archive/refs/heads/main.zip"
  pause
  exit /b 1
)
powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File ".\sites\content-hq-editor\runner\launch-personal.ps1" %*
if errorlevel 1 pause
