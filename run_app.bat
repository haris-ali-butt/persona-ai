@echo off
cd /d "%~dp0"
start "PersonaAI Next.js" "%ComSpec%" /k ""%~dp0run_frontend.bat""
timeout /t 5 /nobreak >nul
start "" http://localhost:3000
