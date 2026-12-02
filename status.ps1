# Shows the state of every Agen 007 component. Read-only.
. (Join-Path $PSScriptRoot 'scripts\ps\common.ps1')
Set-Location $Root
$ports = Get-Ports

Write-Step 'Container'
try {
  Use-Docker
  docker compose ps --format 'table {{.Service}}\t{{.Status}}\t{{.Ports}}'
} catch { Write-Warn2 $_.Exception.Message }

Write-Step 'Proses aplikasi'
$pids = Get-Pids
foreach ($name in 'api', 'worker', 'web') {
  if (-not $pids) { Write-Warn2 "$name : tidak dijalankan lewat start.ps1"; continue }
  $processId = [int]$pids.$name
  if (Test-Pid $processId) { Write-Ok "$name : berjalan (PID $processId)" } else { Write-Warn2 "$name : mati (PID $processId)" }
}

Write-Step 'Health'
$checks = [ordered]@{
  api    = "http://127.0.0.1:$($ports.Api)/api/health"
  worker = "http://127.0.0.1:$($ports.Worker)/health"
  web    = "http://127.0.0.1:$($ports.Web)/"
}
foreach ($name in $checks.Keys) {
  $code = Test-Http $checks[$name]
  if ($code -eq 200) { Write-Ok "$name : $code" } elseif ($code -eq 0) { Write-Warn2 "$name : tidak menjawab" } else { Write-Warn2 "$name : $code (degraded)" }
}

Write-Step 'Database'
npm run --silent db:verify
