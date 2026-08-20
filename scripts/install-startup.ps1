$ErrorActionPreference = 'Stop'

$projectDir = Split-Path -Parent $PSScriptRoot
$vbsPath = Join-Path $PSScriptRoot 'run-hidden.vbs'
$startupDir = [Environment]::GetFolderPath('Startup')
$shortcutPath = Join-Path $startupDir 'KeystrokeLogger.lnk'

$shell = New-Object -ComObject WScript.Shell
$shortcut = $shell.CreateShortcut($shortcutPath)
$shortcut.TargetPath = 'wscript.exe'
$shortcut.Arguments = '"' + $vbsPath + '"'
$shortcut.WorkingDirectory = $projectDir
$shortcut.Description = 'Keystroke Logger (hidden background capture)'
$shortcut.Save()

Write-Host "Installed startup shortcut: $shortcutPath"
Write-Host "It will launch automatically next time you log in."
Write-Host "To start it right now without logging out, run:"
Write-Host "  wscript.exe `"$vbsPath`""
