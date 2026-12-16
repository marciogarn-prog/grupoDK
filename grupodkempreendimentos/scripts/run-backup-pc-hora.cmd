@echo off
REM Grupo DK — esta PC: puxa backup do almox (só se rede 192.168.1.x)
setlocal
set ROOT=%~dp0..
cd /d "%ROOT%"
where node >nul 2>&1
if errorlevel 1 (
  echo [DK] Node.js nao encontrado no PATH
  exit /b 3
)
node "scripts\dk-backup-pc-servidor.mjs" --once
exit /b %ERRORLEVEL%
