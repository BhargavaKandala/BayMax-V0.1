# Launch only after Firebase registration. Use existing Application Default Credentials.
[CmdletBinding()]
param([switch]$UseFirebaseCli, [string[]]$Review)
$ErrorActionPreference='Stop'
$dir=Join-Path $env:LOCALAPPDATA 'MedSociete\pilot'
if (-not (Test-Path -LiteralPath "$dir\google-services.json")) {
    throw 'Run setup-firebase.ps1 to register the Android application first.'
}
$python = "$PSScriptRoot\backend\.venv\Scripts\python.exe"
if (-not (Test-Path -LiteralPath $python)) {throw 'Install the backend and requirements-firebase.txt before running the pilot.'}
$file=Join-Path $dir 'doctrace.dpapi'
$previous=$env:DOCTRACE_API_KEY
try {
    if (!$previous -and (Test-Path -LiteralPath $file)) {
        $key = Get-Content -LiteralPath $file | ConvertTo-SecureString
        try {
            $env:DOCTRACE_API_KEY = ([pscredential]::new('pilot',$key)).GetNetworkCredential().Password
        } finally { $key.Dispose() }
    }
    if ($Review) {
        & $python "$PSScriptRoot\backend\pilot.py" --review @Review
    } elseif ($UseFirebaseCli) {
        & $python "$PSScriptRoot\backend\pilot.py" --firebase-cli
    } else {
        & $python "$PSScriptRoot\backend\pilot.py"
    }
} finally {
    $env:DOCTRACE_API_KEY=$previous
}
if ($LASTEXITCODE) {throw 'Pilot command failed.'}
