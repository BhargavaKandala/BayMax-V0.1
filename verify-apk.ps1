# Validate a demo or Firebase pilot package with Android build tools and a JDK.
[CmdletBinding()]
param(
    [string]$Apk = "$PSScriptRoot\BayMax-Stage1-arm64.apk",
    [string]$Sdk = $env:ANDROID_HOME,
    [string]$Jdk = $env:JAVA_HOME,
    [string]$FirebaseApi
)
$ErrorActionPreference = 'Stop'
if (-not $Sdk) { $Sdk = 'D:\MedSocieteBuild\sdk' }
if (-not $Jdk) { $Jdk = 'D:\MedSocieteBuild\jdk' }
$tools = Join-Path $Sdk 'build-tools\36.0.0'
$file = Get-Item -LiteralPath $Apk
$previous = $env:JAVA_HOME
try {
    $env:JAVA_HOME = $Jdk
    & "$tools\apksigner.bat" verify --verbose $file.FullName
    if ($LASTEXITCODE -ne 0) { throw 'APK signature verification failed.' }
} finally { $env:JAVA_HOME = $previous }
$meta = & "$tools\aapt.exe" dump badging $file.FullName
if ($LASTEXITCODE -ne 0) { throw 'Cannot read package metadata.' }
$meta | Select-String -Pattern '^(package:|native-code:|sdkVersion:|targetSdkVersion:|application-label:|launchable-activity:)' | ForEach-Object Line
if (-not ($meta -match "^package: name='in\.medsociete\.companion'")) { throw 'Unexpected package.' }
if (-not ($meta -match "^native-code: 'arm64-v8a'\s*$")) { throw 'Expected only ARM64.' }
if (-not ($meta -match "^launchable-activity:")) { throw 'Missing launch activity.' }
if ($meta -match 'application-debuggable') { throw 'A release variant is required.' }
$permissions = & "$tools\aapt.exe" dump permissions $file.FullName
if ($LASTEXITCODE -ne 0) { throw 'Cannot read application permissions.' }
foreach ($key in @('RECORD_AUDIO','CAMERA','SYSTEM_ALERT_WINDOW','READ_EXTERNAL_STORAGE','WRITE_EXTERNAL_STORAGE','SEND_SMS','CALL_PHONE','ACCESS_BACKGROUND_LOCATION','BLUETOOTH_SCAN','BLUETOOTH_ADVERTISE')) {
    if ($permissions -match "android\.permission\.$key\b") { throw "Unexpected permission $key" }
}
foreach ($key in @('POST_NOTIFICATIONS','SCHEDULE_EXACT_ALARM','RECEIVE_BOOT_COMPLETED','BLUETOOTH_CONNECT')) {
    if (-not ($permissions -match "android\.permission\.$key\b")) { throw "Missing $key" }
}
Add-Type -AssemblyName System.IO.Compression.FileSystem
$zip = [System.IO.Compression.ZipFile]::OpenRead($file.FullName)
try {
    foreach ($entry in @('assets/index.android.bundle','classes.dex','lib/arm64-v8a/libhermes.so')) {
        if (-not $zip.GetEntry($entry)) { throw "Missing APK content $entry" }
    }
    $reader = New-Object System.IO.StreamReader($zip.GetEntry('assets/index.android.bundle').Open(), [System.Text.Encoding]::ASCII)
    try { $bundle = $reader.ReadToEnd() } finally { $reader.Dispose() }
    $required = @('all-meds?manage=new', 'hasAlarmPermission', 'VitalBluetooth', '/doctor/credential', '/doctor/preview')
    if ($FirebaseApi) {
        $required += @($FirebaseApi, 'firebase_id_token', 'phoneConsent', '/inbox/')
        if ($bundle.Contains('127.0.0.1:8082/api/v1')) { throw 'Demo endpoint present in pilot.' }
        $resources = & "$tools\aapt2.exe" dump resources $file.FullName
        if (-not ($resources -match 'baymax-3a087') -or -not ($resources -match '1:551474206367:android:')) {
            throw 'Firebase project resources missing.'
        }
    } else {
        $required += @('demo-on-this-device','127.0.0.1:8082/api/v1','123456')
    }
    foreach ($marker in $required) {
        if (-not $bundle.Contains($marker)) { throw "Missing app setting $marker" }
    }
    # Expo's stock precompiled speech module lacks the offline voice filter.
    $voiceFilter = $false
    $bluetooth = $false
    foreach ($dex in $zip.Entries) {
        if ($dex.FullName -notmatch '^classes\d*\.dex$') { continue }
        $stream = New-Object System.IO.StreamReader($dex.Open(), [System.Text.Encoding]::ASCII)
        try { $code = $stream.ReadToEnd() } finally { $stream.Dispose() }
        if ($code.Contains('Lin/medsociete/companion/VitalBluetooth;')) { $bluetooth = $true }
        if ($code.Contains('isNetworkConnectionRequired') -and $code.Contains('Lexpo/modules/speech/SpeechModule;')) {
            $voiceFilter = $true
        }
        if ($voiceFilter -and $bluetooth) { break }
    }
    if (-not $voiceFilter) { throw 'Check the Expo Speech buildFromSource setting and postinstall patch.' }
    if (-not $bluetooth) { throw 'Missing Android Bluetooth module.' }
    Write-Host 'The app bundle and offline speech filter are present. Permission checks passed.'
} finally { $zip.Dispose() }
Write-Host ('Verified APK, {0:N2} MB' -f ($file.Length / 1000000))
if ($file.Length -ge 40000000) { Write-Warning 'The APK exceeds the 40 MB target.' }
Get-FileHash -Algorithm SHA256 -LiteralPath $file.FullName | Format-List Hash, Path
