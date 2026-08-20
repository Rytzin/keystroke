$startupDir = [Environment]::GetFolderPath('Startup')
$shortcutPath = Join-Path $startupDir 'KeystrokeLogger.lnk'

if (Test-Path $shortcutPath) {
    Remove-Item $shortcutPath
    Write-Host "Removed startup shortcut: $shortcutPath"
} else {
    Write-Host 'No startup shortcut found - nothing to remove.'
}
