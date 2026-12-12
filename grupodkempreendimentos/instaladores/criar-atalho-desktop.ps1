# Cria atalho do SISTEMA DK na Area de Trabalho (Desktop / OneDrive / PT-BR).
param(
  [Parameter(Mandatory = $true)][string]$Launcher,
  [Parameter(Mandatory = $true)][string]$BaseDir,
  [string]$Versao = "2.7"
)

$ErrorActionPreference = "Continue"
if (-not (Test-Path -LiteralPath $Launcher)) {
  Write-Host "ERRO: launcher nao encontrado: $Launcher"
  exit 1
}

function Get-DesktopDirs {
  $list = New-Object System.Collections.Generic.List[string]
  $candidates = New-Object System.Collections.Generic.List[string]

  foreach ($sf in @("Desktop", "CommonDesktopDirectory")) {
    try {
      $p = [Environment]::GetFolderPath($sf)
      if ($p) { [void]$candidates.Add($p) }
    } catch {}
  }

  try {
    $shell = New-Object -ComObject Shell.Application
    $ns = $shell.NameSpace("shell:Desktop")
    if ($ns -and $ns.Self -and $ns.Self.Path) { [void]$candidates.Add([string]$ns.Self.Path) }
  } catch {}

  foreach ($regPath in @(
      "HKCU:\Software\Microsoft\Windows\CurrentVersion\Explorer\User Shell Folders",
      "HKCU:\Software\Microsoft\Windows\CurrentVersion\Explorer\Shell Folders"
    )) {
    try {
      $desk = (Get-ItemProperty -Path $regPath -ErrorAction Stop).Desktop
      if ($desk) {
        $expanded = [Environment]::ExpandEnvironmentVariables([string]$desk)
        if ($expanded) { [void]$candidates.Add($expanded) }
      }
    } catch {}
  }

  $up = [string]$env:USERPROFILE
  $od = @($env:OneDrive, $env:OneDriveConsumer, $env:OneDriveCommercial) | Where-Object { $_ }
  foreach ($root in @($up) + $od) {
    if (-not $root) { continue }
    [void]$candidates.Add((Join-Path $root "Desktop"))
    [void]$candidates.Add((Join-Path $root "Área de Trabalho"))
    [void]$candidates.Add((Join-Path $root "OneDrive\Desktop"))
    [void]$candidates.Add((Join-Path $root "OneDrive\Área de Trabalho"))
  }
  if ($env:PUBLIC) {
    [void]$candidates.Add((Join-Path $env:PUBLIC "Desktop"))
    [void]$candidates.Add((Join-Path $env:PUBLIC "Área de Trabalho"))
  }

  foreach ($c in $candidates) {
    if (-not $c) { continue }
    try {
      $full = [IO.Path]::GetFullPath($c)
    } catch { continue }
    if (-not (Test-Path -LiteralPath $full)) { continue }
    $dup = $false
    foreach ($x in $list) { if ([string]::Equals($x, $full, [StringComparison]::OrdinalIgnoreCase)) { $dup = $true; break } }
    if (-not $dup) { [void]$list.Add($full) }
  }

  if ($list.Count -lt 1) {
    $fallback = Join-Path $up "Desktop"
    New-Item -ItemType Directory -Path $fallback -Force | Out-Null
    [void]$list.Add($fallback)
    Write-Host "AVISO: Desktop criado em $fallback"
  }
  return $list
}

$dirs = Get-DesktopDirs
Write-Host ("Pastas Desktop encontradas: " + $dirs.Count)
foreach ($d in $dirs) { Write-Host ("  - " + $d) }

$names = @(
  "SISTEMA DK",
  "DK Sistema (Rede Interna)"
)
$ok = 0
$ws = New-Object -ComObject WScript.Shell

foreach ($d in $dirs) {
  foreach ($name in $names) {
    try {
      $lnk = Join-Path $d ($name + ".lnk")
      $s = $ws.CreateShortcut($lnk)
      $s.TargetPath = $Launcher
      $s.WorkingDirectory = $BaseDir
      $s.WindowStyle = 1
      $s.Description = "SISTEMA DK VERSAO $Versao"
      $ico = Join-Path $BaseDir "portal\favicon.ico"
      if (Test-Path -LiteralPath $ico) { $s.IconLocation = $ico }
      $s.Save()
      if (Test-Path -LiteralPath $lnk) {
        Write-Host ("ATALHO OK: " + $lnk)
        $ok++
      }
    } catch {
      Write-Host ("FALHA .lnk em " + $d + ": " + $_.Exception.Message)
    }
  }

  # Fallback visivel: .bat (alguns PCs escondem/bloqueiam .lnk)
  try {
    $bat = Join-Path $d "SISTEMA DK.bat"
    $batBody = @(
      "@echo off"
      "chcp 65001 >nul"
      "title SISTEMA DK VERSAO $Versao"
      "start `"`" `"$Launcher`""
    ) -join "`r`n"
    Set-Content -LiteralPath $bat -Value $batBody -Encoding ASCII
    if (Test-Path -LiteralPath $bat) {
      Write-Host ("ATALHO BAT OK: " + $bat)
      $ok++
    }
  } catch {
    Write-Host ("FALHA .bat em " + $d + ": " + $_.Exception.Message)
  }
}

# Menu Iniciar
try {
  $start = Join-Path ([Environment]::GetFolderPath("StartMenu")) "Programs\Grupo DK"
  New-Item -ItemType Directory -Path $start -Force | Out-Null
  $lnk = Join-Path $start "SISTEMA DK.lnk"
  $s = $ws.CreateShortcut($lnk)
  $s.TargetPath = $Launcher
  $s.WorkingDirectory = $BaseDir
  $s.Description = "SISTEMA DK VERSAO $Versao"
  $s.Save()
  Write-Host ("MENU INICIAR OK: " + $lnk)
  $ok++
} catch {
  Write-Host ("FALHA Menu Iniciar: " + $_.Exception.Message)
}

if ($ok -lt 1) {
  Write-Host "AVISO: nenhum atalho criado. Abra manualmente:"
  Write-Host $Launcher
  exit 2
}
Write-Host ("TOTAL atalhos criados: " + $ok)
exit 0
