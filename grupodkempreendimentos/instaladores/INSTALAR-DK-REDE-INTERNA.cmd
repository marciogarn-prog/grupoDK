@echo off
chcp 65001 >nul
title SISTEMA DK VERSAO 2.7 — instalacao rede interna
setlocal EnableExtensions

set "SERVIDOR=http://192.168.1.107:3000"
set "BASE=%LOCALAPPDATA%\GrupoDK\SistemaRedeInterna"
set "PORTAL=%BASE%\portal"
set "ZIP=%BASE%\dk-portal-offline.zip"
set "LAUNCHER=%BASE%\DK-Sistema-Local-Launcher.exe"
set "VER=2.7"

echo.
echo  SISTEMA DK VERSAO %VER% — rede interna
echo  Servidor: %SERVIDOR%
echo.

echo A encerrar copia antiga do launcher (se existir)...
taskkill /F /IM DK-Sistema-Local-Launcher.exe >nul 2>&1

mkdir "%PORTAL%" 2>nul
mkdir "%BASE%" 2>nul

echo [1/4] A descarregar a programacao...
powershell -NoProfile -ExecutionPolicy Bypass -Command ^
  "try { [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12; Invoke-WebRequest -Uri '%SERVIDOR%/instaladores/dk-portal-offline.zip' -OutFile '%ZIP%' -UseBasicParsing; exit 0 } catch { Write-Host $_.Exception.Message; exit 1 }"
if errorlevel 1 (
  echo FALHA ao descarregar o ZIP. Confirme a rede do almoxarifado.
  pause
  exit /b 1
)

echo [2/4] A extrair neste PC...
powershell -NoProfile -ExecutionPolicy Bypass -Command ^
  "Add-Type -AssemblyName System.IO.Compression.FileSystem; if (Test-Path '%PORTAL%') { Get-ChildItem '%PORTAL%' -Force | Remove-Item -Recurse -Force -ErrorAction SilentlyContinue }; [IO.Compression.ZipFile]::ExtractToDirectory('%ZIP%', '%PORTAL%')"
if errorlevel 1 (
  echo FALHA ao extrair.
  pause
  exit /b 1
)

echo [3/4] A descarregar o launcher...
powershell -NoProfile -ExecutionPolicy Bypass -Command ^
  "try { Invoke-WebRequest -Uri '%SERVIDOR%/instaladores/DK-Sistema-Local-Launcher.exe' -OutFile '%LAUNCHER%' -UseBasicParsing; Unblock-File -Path '%LAUNCHER%' -ErrorAction SilentlyContinue; exit 0 } catch { Write-Host $_.Exception.Message; exit 1 }"
if errorlevel 1 (
  echo FALHA ao descarregar o launcher.
  pause
  exit /b 1
)

echo [4/4] A criar atalho na Area de Trabalho...
REM Baixa o script de atalho do servidor (sempre a versao nova) e executa localmente.
set "ATALHO_PS=%BASE%\criar-atalho-desktop.ps1"
powershell -NoProfile -ExecutionPolicy Bypass -Command ^
  "try { Invoke-WebRequest -Uri '%SERVIDOR%/instaladores/criar-atalho-desktop.ps1' -OutFile '%ATALHO_PS%' -UseBasicParsing; exit 0 } catch { exit 1 }"
if exist "%ATALHO_PS%" (
  powershell -NoProfile -ExecutionPolicy Bypass -File "%ATALHO_PS%" -Launcher "%LAUNCHER%" -BaseDir "%BASE%" -Versao "%VER%"
) else if exist "%~dp0criar-atalho-desktop.ps1" (
  powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0criar-atalho-desktop.ps1" -Launcher "%LAUNCHER%" -BaseDir "%BASE%" -Versao "%VER%"
) else (
  echo AVISO: script de atalho nao encontrado. A criar atalho basico...
  powershell -NoProfile -ExecutionPolicy Bypass -Command ^
    "$d=[Environment]::GetFolderPath('Desktop'); if(-not $d){$d=Join-Path $env:USERPROFILE 'Desktop'; New-Item -ItemType Directory -Force -Path $d|Out-Null}; $ws=New-Object -ComObject WScript.Shell; $lnk=Join-Path $d 'SISTEMA DK.lnk'; $s=$ws.CreateShortcut($lnk); $s.TargetPath='%LAUNCHER%'; $s.WorkingDirectory='%BASE%'; $s.Description='SISTEMA DK VERSAO %VER%'; $s.Save(); Write-Host ('ATALHO OK: '+$lnk)"
)
if errorlevel 1 (
  echo.
  echo AVISO: atalho pode nao ter sido criado.
  echo Pode abrir o sistema por:
  echo   %LAUNCHER%
  echo.
)

> "%BASE%\config.json" (
  echo {
  echo   "dataServerUrl": "http://192.168.1.107:3000",
  echo   "modo": "local-codigo-offline",
  echo   "portalDir": "%PORTAL:\=\\%",
  echo   "versao": "%VER%"
  echo }
)

echo.
echo Instalacao concluida — SISTEMA DK VERSAO %VER%
echo Procure na Area de Trabalho:
echo   - SISTEMA DK
echo   - SISTEMA DK.bat
echo   - DK Sistema (Rede Interna)
echo Se nao aparecer, abra:
echo   %LAUNCHER%
echo.
echo A abrir o SISTEMA DK...
start "" "%LAUNCHER%"
echo.
pause
