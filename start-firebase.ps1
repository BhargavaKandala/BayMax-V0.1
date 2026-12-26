# Launch only after Firebase registration. Use existing Application Default Credentials.
[CmdletBinding()]
param()
$ErrorActionPreference='Stop'
$dir=Join-Path $env:LOCALAPPDATA 'MedSociete\pilot'
if (-not (Test-Path -LiteralPath "$dir\google-services.json")) {
    throw 'Run setup-firebase.ps1 to register the Android application first.'
}
$python = "$PSScriptRoot\backend\.venv\Scripts\python.exe"
if (-not (Test-Path -LiteralPath $python)) {throw 'Install the backend and requirements-firebase.txt before running the pilot.'}
& $python "$PSScriptRoot\backend\pilot.py"
if ($LASTEXITCODE) {throw 'Firebase pilot did not start.'}
