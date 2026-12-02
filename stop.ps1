# Stops Agen 007 application processes gracefully. Database data is never deleted.
# Usage: .\stop.ps1              (add -StopDocker to also stop Postgres/Redis containers)
param([switch]$StopDocker)
. (Join-Path $PSScriptRoot 'scripts\ps\common.ps1')
Set-Location $Root

$pids = Get-Pids
if (-not $pids) {
  Write-Warn2 'Tidak ada .run\pids.json - aplikasi tidak dijalankan lewat start.ps1.'
} else {
  # API and worker watch .run\stop-<name> and run their normal graceful shutdown.
  foreach ($name in 'api', 'worker') {
    $processId = [int]$pids.$name
    if (-not (Test-Pid $processId)) { Write-Ok "$name sudah berhenti"; continue }
    Write-Step "Menghentikan $name (PID $processId) dengan rapi"
    New-Item -ItemType File -Force (Join-Path $RunDir "stop-$name") | Out-Null
    for ($i = 0; $i -lt 25 -and (Test-Pid $processId); $i++) { Start-Sleep -Seconds 1 }
    if (Test-Pid $processId) {
      Write-Warn2 "$name tidak berhenti dalam 25 detik; dihentikan paksa (PID $processId)"
      Stop-Process -Id $processId -Force
    } else {
      Write-Ok "$name berhenti"
    }
  }
  # The dashboard preview server holds no state.
  $webPid = [int]$pids.web
  if (Test-Pid $webPid) { Stop-Process -Id $webPid -Force; Write-Ok 'web berhenti' } else { Write-Ok 'web sudah berhenti' }
  Remove-Item $PidFile -Force
}

if ($StopDocker) {
  Use-Docker
  Write-Step 'Menghentikan container (stop, bukan down -v: data tetap ada)'
  docker compose stop postgres redis
}
Write-Host 'Selesai.' -ForegroundColor Green
