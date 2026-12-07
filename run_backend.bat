@echo off
cd /d "%~dp0"
title PersonaAI Next.js Serverless Routes
echo The API now runs through Next.js serverless route handlers.
echo Starting the Next.js app for local development...
call "%~dp0run_frontend.bat"
