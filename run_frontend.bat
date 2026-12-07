@echo off
cd /d "%~dp0frontend"
title PersonaAI Next.js App
if not exist node_modules (
  echo Installing frontend dependencies. This may take a few minutes...
  call npm.cmd install
  if errorlevel 1 (
    echo Dependency installation failed. Check that Node.js and npm are installed.
    pause
    exit /b 1
  )
)
echo Starting PersonaAI at http://localhost:3000
call npm.cmd run dev
if errorlevel 1 pause
