@echo off
setlocal
set ROOT=%~dp0..
cd /d "%ROOT%"
where node >nul 2>&1
if errorlevel 1 (
  echo [DK] Node.js nao encontrado no PATH
  exit /b 3
)
node "scripts\dk-backup-pc-servidor.mjs" --serve
exit /b %ERRORLEVEL%
