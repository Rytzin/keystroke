# Sets up and runs the keystroke logger on Windows.
#
# Targets Windows PowerShell 5.1, so: no '&&' as a statement separator, no
# ternaries, and ASCII-only output (5.1 reads a BOM-less .ps1 as ANSI, so a
# non-ASCII character here would come out as mojibake).

$ErrorActionPreference = 'Stop'

$BranchName = 'feature/active-window-tracking'

# These three ship install scripts, and npm 11 defers install scripts by
# default. Skipping them is silent at install time but fatal later: koffi and
# uiohook-napi never place their native binaries, so the app dies at require()
# instead. esbuild is pulled in by tsx.
$NativePackages = @('koffi', 'uiohook-napi', 'esbuild')

$projectDir = Split-Path -Parent $PSScriptRoot
Set-Location -LiteralPath $projectDir

function Test-CommandExists {
    param([string]$Name)
    return [bool](Get-Command $Name -ErrorAction SilentlyContinue)
}

# PowerShell 5.1 does not turn a non-zero exit from a native command into a
# terminating error, regardless of $ErrorActionPreference, so every native
# call needs its exit code checked by hand.
function Assert-ExitCode {
    param([string]$What)
    if ($LASTEXITCODE -ne 0) {
        throw "$What failed (exit code $LASTEXITCODE)."
    }
}

Write-Host "Project directory: $projectDir"

if ($projectDir -like '\\*') {
    Write-Warning "This is a UNC path (e.g. a \\wsl`$\... share)."
    Write-Warning "Building native modules there is slow and can fail outright."
    Write-Warning "If npm install misbehaves, copy the repo to a local drive such as C:\dev\keystrokes and rerun."
}

if (-not (Test-CommandExists 'node')) {
    throw "node was not found on PATH. Install Node.js from https://nodejs.org and open a NEW terminal."
}
if (-not (Test-CommandExists 'npm')) {
    throw "npm was not found on PATH. Install Node.js from https://nodejs.org and open a NEW terminal."
}
Write-Host ("Node {0} / npm {1}" -f (node --version), (npm --version))

# git is genuinely optional here: the script lives inside the repo, so the
# files are already present. Syncing the branch is a convenience, not a
# prerequisite, and Git for Windows is often simply not installed.
if (Test-CommandExists 'git') {
    Write-Host "Syncing $BranchName ..."
    git fetch origin
    Assert-ExitCode 'git fetch'
    git checkout $BranchName
    Assert-ExitCode 'git checkout'
    git pull
    Assert-ExitCode 'git pull'
} else {
    Write-Host ""
    Write-Warning "git was not found on PATH - skipping the branch sync."
    Write-Warning "Using whatever is already checked out in this directory."
    Write-Warning "To enable syncing: install Git for Windows (https://git-scm.com/download/win),"
    Write-Warning "choose the 'Git from the command line' PATH option, then reopen this terminal."
    Write-Host ""
}

# A node_modules built under WSL holds Linux .so/.node binaries that Windows
# node.exe cannot load, so it has to go before installing.
$nodeModules = Join-Path $projectDir 'node_modules'
if (Test-Path -LiteralPath $nodeModules) {
    Write-Host "Removing node_modules (may hold non-Windows native binaries)..."
    Remove-Item -Recurse -Force -LiteralPath $nodeModules
}

Write-Host "Installing dependencies..."
npm install --no-audit --no-fund
Assert-ExitCode 'npm install'

# Approve the deferred install scripts, then install again so they actually
# run. Older npm has no 'approve-scripts' command and runs install scripts
# unprompted, so a failure here is not necessarily a problem - the preflight
# check below is what decides.
Write-Host "Approving install scripts for native packages..."
npm approve-scripts @NativePackages
if ($LASTEXITCODE -ne 0) {
    Write-Warning "'npm approve-scripts' did not succeed (npm may predate it). Continuing to the preflight check."
} else {
    npm install --no-audit --no-fund
    Assert-ExitCode 'npm install (after approving scripts)'
}

# Load both native modules before touching the keyboard hook, so a missing
# binary reports itself clearly here instead of as a stack trace mid-capture.
Write-Host "Preflight: loading native modules..."
node -e "require('koffi'); require('uiohook-napi'); console.log('  koffi + uiohook-napi loaded OK');"
if ($LASTEXITCODE -ne 0) {
    throw "Native modules failed to load. Try: npm approve-scripts $($NativePackages -join ' ') ; npm install"
}

Write-Host ""
Write-Host "Setup done. Starting keystroke capture."
Write-Host "Alt-tab between a couple of apps so the per-program breakdown has data,"
Write-Host "then press Ctrl+C to stop. Afterwards run: npm run dashboard"
Write-Host ""
npm start
