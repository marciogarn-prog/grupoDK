# Instala nesta PC: daemon backup (HTTP 17850 + pull horário) via Pasta Inicial.
# (schtasks pode estar bloqueado sem admin — usamos Startup + loop interno do daemon)
$ErrorActionPreference = "Continue"
$portal = Split-Path $PSScriptRoot -Parent
$node = (Get-Command node -ErrorAction SilentlyContinue).Source
if (-not $node) { throw "Node.js nao encontrado no PATH" }

$backupDir = "C:\DK-BACKUP"
$binDir = Join-Path $backupDir "bin"
New-Item -ItemType Directory -Path $backupDir -Force | Out-Null
New-Item -ItemType Directory -Path (Join-Path $backupDir "almox") -Force | Out-Null
New-Item -ItemType Directory -Path $binDir -Force | Out-Null

$daemonWrap = Join-Path $binDir "run-daemon.cmd"
@(
  "@echo off",
  "cd /d `"$portal`"",
  "node `"scripts\dk-backup-pc-servidor.mjs`""
) | Set-Content -Path $daemonWrap -Encoding ASCII

$startup = [Environment]::GetFolderPath("Startup")
$vbs = Join-Path $startup "DK-Backup-PC-Daemon.vbs"
@"
Set sh = CreateObject("WScript.Shell")
sh.Run "cmd /c ""$daemonWrap""", 0, False
"@ | Set-Content $vbs -Encoding ASCII
Write-Host "STARTUP_VBS=$vbs"

Get-CimInstance Win32_Process -Filter "Name='node.exe'" -ErrorAction SilentlyContinue |
  Where-Object { $_.CommandLine -and $_.CommandLine -like "*dk-backup-pc-servidor.mjs*" } |
  ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }

Start-Process -FilePath $node -ArgumentList @("$portal\scripts\dk-backup-pc-servidor.mjs") -WorkingDirectory $portal -WindowStyle Hidden
Start-Sleep -Seconds 2
curl.exe -s -m 8 "http://127.0.0.1:17850/status"
Write-Host ""
Write-Host "INSTALL_OK dir=$backupDir"
