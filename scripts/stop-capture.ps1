$projectDir = Split-Path -Parent $PSScriptRoot
$pidFile = Join-Path $projectDir 'keystroke.pid'

if (-not (Test-Path $pidFile)) {
    Write-Host 'Not running (no keystroke.pid found).'
    exit 0
}

$capturedPid = (Get-Content $pidFile -Raw).Trim()

Stop-Process -Id $capturedPid -Force -ErrorAction SilentlyContinue
Remove-Item $pidFile -ErrorAction SilentlyContinue
Write-Host "Stopped keystroke logger (PID $capturedPid)."
