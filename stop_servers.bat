@echo off
title Stop PersonaAI
echo Stopping the local Next.js app on port 3000...
powershell -NoProfile -ExecutionPolicy Bypass -Command "$ids = Get-NetTCPConnection -State Listen -LocalPort 3000 -ErrorAction SilentlyContinue | Select-Object -ExpandProperty OwningProcess -Unique; foreach ($processId in $ids) { taskkill /PID $processId /T /F }"
echo Done.
pause
