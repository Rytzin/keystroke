$projectDir = Split-Path -Parent $PSScriptRoot
$pidFile = Join-Path $projectDir 'keystroke.pid'

if (-not (Test-Path $pidFile)) {
    Write-Host 'Not running (no keystroke.pid found).'
    exit 0
}

$capturedPid = (Get-Content $pidFile -Raw).Trim()

if (-not (Get-Process -Id $capturedPid -ErrorAction SilentlyContinue)) {
    Write-Host "No process with PID $capturedPid — removing stale keystroke.pid."
    Remove-Item $pidFile -ErrorAction SilentlyContinue
    exit 0
}

# Ask first, kill second. The logger buffers up to 50 events (or a second of
# typing) in memory and only writes them out in its shutdown handler, so
# Stop-Process -Force — which is TerminateProcess and delivers no signal —
# silently discarded the tail of every session. taskkill without /F posts a
# close request the process can actually handle.
taskkill /PID $capturedPid | Out-Null

$deadline = (Get-Date).AddSeconds(5)
while ((Get-Date) -lt $deadline) {
    if (-not (Get-Process -Id $capturedPid -ErrorAction SilentlyContinue)) {
        Write-Host "Stopped keystroke logger (PID $capturedPid); final events flushed."
        Remove-Item $pidFile -ErrorAction SilentlyContinue
        exit 0
    }
    Start-Sleep -Milliseconds 200
}

# Still alive after 5s — fall back to the old behaviour rather than leaving a
# second logger running. This loses the buffered tail, but only in the case
# where a graceful stop already failed.
Write-Host "PID $capturedPid did not exit gracefully; forcing."
Stop-Process -Id $capturedPid -Force -ErrorAction SilentlyContinue
Remove-Item $pidFile -ErrorAction SilentlyContinue
Write-Host "Stopped keystroke logger (PID $capturedPid)."
