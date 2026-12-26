# Connect an already-authorized phone to the local BayMax test server over USB.
[CmdletBinding()]
param([string]$Serial, [switch]$Disconnect, [string]$Adb, [switch]$Firebase)

$ErrorActionPreference = 'Stop'
$port = if ($Firebase) { 8083 } else { 8082 }
$socket = "tcp:$port"
if (-not $Adb) {
    $paths = @(
        "$env:ANDROID_HOME\platform-tools\adb.exe"
        "$env:ANDROID_SDK_ROOT\platform-tools\adb.exe"
        "$env:LOCALAPPDATA\Android\Sdk\platform-tools\adb.exe"
        "D:\MedSocieteBuild\sdk\platform-tools\adb.exe"
    )
    $Adb = $paths | Where-Object { Test-Path -LiteralPath $_ -PathType Leaf } | Select-Object -First 1
    if (-not $Adb) { $Adb = (Get-Command adb.exe -ErrorAction Stop).Source }
}
if (-not $Disconnect) {
    $health = Invoke-RestMethod -Uri "http://127.0.0.1:$port/health" -TimeoutSec 5
    if ($health.status -ne 'ok') { throw 'Start the matching local API before connecting a phone.' }
    if ($Firebase -and $health.firebase_project -ne 'baymax-3a087') { throw 'Expected the BayMax Firebase pilot.' }
}
$devices = @(& $Adb devices | ForEach-Object {
    if ($_ -match '^(\S+)\s+device\s*$') { $Matches[1] }
})
if ($LASTEXITCODE -ne 0) { throw 'Could not list Android devices.' }
if (-not $Serial) {
    if ($devices.Count -ne 1) {
        throw 'Connect one authorized phone with USB debugging enabled or supply -Serial from adb devices.'
    }
    $Serial = $devices[0]
}
if ($Serial -notin $devices) { throw 'This device is unavailable or requires USB authorization.' }
$rules = @(& $Adb -s $Serial reverse --list)
if ($LASTEXITCODE -ne 0) { throw 'Could not inspect USB forwarding.' }
$match = $rules | Where-Object { $_ -match "\b$socket\s+\S+\s*$" }
if ($match -and $match -notmatch "\b$socket\s+$socket\s*$") {
    throw "Another service uses port $port on the device. Its mapping was left unchanged."
}
if ($Disconnect) {
    if ($match) {
        & $Adb -s $Serial reverse --remove $socket
        if ($LASTEXITCODE -ne 0) { throw 'Could not remove port forwarding.' }
    }
    Write-Host 'The preview port is disconnected.'
} else {
    if (-not $match) {
        & $Adb -s $Serial reverse --no-rebind $socket $socket
        if ($LASTEXITCODE -ne 0) { throw 'Could not forward the preview port.' }
    }
    if ($Firebase) { Write-Host 'Firebase pilot connected. Only use authorized test numbers.' }
    else { Write-Host 'USB preview connected. Use fictional phone numbers and code 123456 in the test APK.' }
}
