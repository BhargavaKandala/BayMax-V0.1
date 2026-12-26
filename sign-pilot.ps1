[CmdletBinding()]
param(
    [Parameter(Mandatory)][string]$Apk,
    [string]$Sdk = 'D:\MedSocieteBuild\sdk',
    [string]$Jdk = 'D:\MedSocieteBuild\jdk',
    [string]$ApiUrl='http://127.0.0.1:8083/api/v1'
)
$ErrorActionPreference='Stop'
$dir = Join-Path $env:LOCALAPPDATA 'MedSociete\pilot'
$file = Get-Item -LiteralPath $Apk
$signer = "$Sdk\build-tools\36.0.0\apksigner.bat"
$out = Join-Path $file.DirectoryName 'pilot-signed.apk'
$old=$env:MS_KEY_PASSWORD
$java=$env:JAVA_HOME
try {
    $env:JAVA_HOME=$Jdk
    $cert = & "$PSScriptRoot\pilot-key.ps1" -Jdk $Jdk
    $fingerprint = (($cert | Where-Object { $_ -match '^SHA256:' }) -replace '^SHA256:\s*','') -replace ':',''
    if ($fingerprint -notmatch '^[a-fA-F0-9]{64}$') { throw 'Cannot identify the pilot certificate.' }
    $secret = ConvertTo-SecureString (Get-Content -LiteralPath "$dir\signer.dpapi" -Raw).Trim()
    $env:MS_KEY_PASSWORD=[System.Net.NetworkCredential]::new('', $secret).Password
    & $signer sign --ks "$dir\medsociete.p12" --ks-key-alias pilot --ks-pass env:MS_KEY_PASSWORD --out $out $file.FullName
    if ($LASTEXITCODE) {throw 'Android pilot signing failed.'}
    $env:MS_KEY_PASSWORD=$old
    $result = & $signer verify --print-certs $out
    if ($LASTEXITCODE -or -not ($result -match "certificate SHA-256 digest: $fingerprint")) {throw 'The APK signer does not match the pilot.'}
    & "$PSScriptRoot\verify-apk.ps1" -Apk $out -Sdk $Sdk -Jdk $Jdk -FirebaseApi $ApiUrl
    Copy-Item -LiteralPath $out -Destination "$PSScriptRoot\BayMax-Firebase-arm64.apk"
} finally {
    $env:MS_KEY_PASSWORD=$old
    $env:JAVA_HOME=$java
}
