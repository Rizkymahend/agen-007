# Shared helpers for start/stop/status/backup/restore-check. Dot-source only.
$ErrorActionPreference = 'Stop'
$Root = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
$RunDir = Join-Path $Root '.run'
$LogDir = Join-Path $Root 'logs'
$PidFile = Join-Path $RunDir 'pids.json'

function Write-Step([string]$Message) { Write-Host "==> $Message" -ForegroundColor Cyan }
function Write-Ok([string]$Message) { Write-Host "    OK  $Message" -ForegroundColor Green }
function Write-Warn2([string]$Message) { Write-Host "    !!  $Message" -ForegroundColor Yellow }

# Docker Desktop may be installed per-user and missing from PATH in older shells.
function Use-Docker {
  if (Get-Command docker -ErrorAction SilentlyContinue) { return }
  $candidate = Join-Path $env:LOCALAPPDATA 'Programs\DockerDesktop\resources\bin'
  if (Test-Path (Join-Path $candidate 'docker.exe')) { $env:Path = "$candidate;$env:Path"; return }
  throw 'Docker tidak ditemukan. Pasang dan jalankan Docker Desktop.'
}

# Reads KEY=value from .env without executing anything; strips surrounding quotes.
function Get-EnvValue([string]$Key, [string]$Default) {
  $envFile = Join-Path $Root '.env'
  if (-not (Test-Path $envFile)) { return $Default }
  foreach ($line in Get-Content $envFile) {
    if ($line -match "^\s*$Key\s*=\s*(.*)$") {
      $value = $Matches[1].Trim().Trim("'").Trim('"')
      if ($value) { return $value }
    }
  }
  return $Default
}

function Get-Pids {
  if (-not (Test-Path $PidFile)) { return $null }
  return Get-Content $PidFile -Raw | ConvertFrom-Json
}

function Test-Pid([int]$ProcessId) {
  return [bool](Get-Process -Id $ProcessId -ErrorAction SilentlyContinue)
}

function Test-Http([string]$Url) {
  try {
    $response = Invoke-WebRequest -Uri $Url -UseBasicParsing -TimeoutSec 3
    return [int]$response.StatusCode
  } catch [System.Net.WebException] {
    if ($_.Exception.Response) { return [int]$_.Exception.Response.StatusCode }
    return 0
  }
}

function Get-Ports {
  return [pscustomobject]@{
    Api    = [int](Get-EnvValue 'API_PORT' '3001')
    Worker = [int](Get-EnvValue 'WORKER_HEALTH_PORT' '3002')
    Web    = [int](Get-EnvValue 'WEB_PORT' '5173')
  }
}

# Runs a native command line through cmd.exe so its stderr (warnings) cannot become
# PowerShell error records; success is judged only by the exit code.
function Invoke-Native([string]$CommandLine, [string]$LogFile) {
  if ($LogFile) { cmd /c "$CommandLine > `"$LogFile`" 2>&1" } else { cmd /c "$CommandLine >nul 2>&1" }
  return $LASTEXITCODE
}
