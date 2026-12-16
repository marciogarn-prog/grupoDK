@echo off
REM Grupo DK — 02:00: e-mail backup completo do almox → marciogarn@gmail.com
setlocal
cd /d C:\DK-SERVER\portal
if not exist "scripts\dk-backup-email-madrugada.mjs" (
  echo [DK] Falta scripts\dk-backup-email-madrugada.mjs
  exit /b 2
)
where node >nul 2>&1
if errorlevel 1 (
  echo [DK] Node.js nao encontrado no PATH
  exit /b 3
)
node "scripts\dk-backup-email-madrugada.mjs"
exit /b %ERRORLEVEL%
