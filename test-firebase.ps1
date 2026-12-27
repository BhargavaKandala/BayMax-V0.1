# Runs an isolated two-person sign-in and notification test. No live project required.
[CmdletBinding()]
param([string]$FirebaseCli = 'D:\MedSocieteBuild\firebase-cli\node_modules\.bin\firebase.cmd')
$ErrorActionPreference = 'Stop'
$python = if ($env:OS -eq 'Windows_NT') { 'backend\.venv\Scripts\python.exe' } else { 'backend/.venv/bin/python' }
$previous = $env:FIREBASE_CLI_DISABLE_UPDATE_CHECK
Push-Location -LiteralPath $PSScriptRoot
try {
    if (-not (Test-Path -LiteralPath $FirebaseCli -PathType Leaf)) {
        throw 'Install firebase-tools or supply -FirebaseCli with its path. See FIREBASE.md.'
    }
    if (-not (Test-Path -LiteralPath $python -PathType Leaf)) {
        throw 'Create the backend virtual environment first. See backend/README.md.'
    }
    $env:FIREBASE_CLI_DISABLE_UPDATE_CHECK = 'true'
    & $FirebaseCli emulators:exec --only auth --project demo-medsociete --config firebase.json "$python backend/verify_firebase.py" |
        ForEach-Object { $_ -replace '[0-9]{6,}', '[hidden]' }
    if ($LASTEXITCODE -ne 0) { throw 'The Firebase emulator check failed.' }
} finally {
    $env:FIREBASE_CLI_DISABLE_UPDATE_CHECK = $previous
    Pop-Location
}
