@echo off
cd /d "%~dp0"
start "Keystroke Dashboard Server" cmd /k npm run dashboard
timeout /t 2 /nobreak >nul
start "" http://localhost:5347/
