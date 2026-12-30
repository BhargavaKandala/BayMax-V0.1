# Windows pilot only. Never pass a key on the command line.
[CmdletBinding()]
param([switch]$CheckOnly)
$ErrorActionPreference='Stop'
if ($env:OS -ne 'Windows_NT') { throw 'Use DOCTRACE_API_KEY in your server secret manager on other platforms.' }
if ($env:DOCTOR_REGISTRY_FILE) { throw 'Choose one registry source. A registry export is configured.' }
$dir=Join-Path $env:LOCALAPPDATA 'MedSociete\pilot'
$file=Join-Path $dir 'doctrace.dpapi'
$health = curl.exe -q --silent --show-error --fail --max-time 20 'https://api.doctrace.scangeni.us/healthz' | ConvertFrom-Json
if ($LASTEXITCODE -or $health.ok -ne $true) { throw 'DocTrace health check failed.' }
Write-Host 'DocTrace health check passed. No registration lookup or key validation performed.'
if ($env:DOCTRACE_API_KEY) {
    Write-Host 'Pilot will use the current environment key.'
    return
}
if ($CheckOnly) {
    if (Test-Path -LiteralPath $file) {
        $key = Get-Content -LiteralPath $file | ConvertTo-SecureString
        if (!$key.Length) { throw 'Empty DocTrace key.' }
        $key.Dispose()
        Write-Host 'Pilot key decrypts under this Windows account.'
    } else {
        Write-Host 'No pilot key found in the environment or Windows key file.'
    }
    return
}
$key = Read-Host 'Enter the DocTrace key without the Bearer prefix' -AsSecureString
try {
    if (!$key.Length -or ([pscredential]::new('pilot',$key)).GetNetworkCredential().Password -match '[^!-~]') {
        throw 'Expected a non-empty API key without whitespace.'
    }
    New-Item -ItemType Directory -Path $dir -Force | Out-Null
    $key | ConvertFrom-SecureString | Set-Content -LiteralPath $file -Encoding ASCII
} finally {
    $key.Dispose()
}
Write-Host 'Key encrypted for this Windows account. Restart the Firebase pilot to use it.'
