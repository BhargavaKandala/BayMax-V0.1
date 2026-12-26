# Configure the existing BayMax Cloud project without touching billing or sending a message.
[CmdletBinding()]
param([switch]$CheckOnly,[string]$BuildRoot='D:\MedSocieteBuild',[string]$Account)
$ErrorActionPreference='Stop'
$cli=Join-Path $BuildRoot 'firebase-cli'
$old=$env:MS_FIREBASE_CLI_DIR
$previousAccount=$env:MS_FIREBASE_ACCOUNT
try {
    $env:MS_FIREBASE_CLI_DIR=$cli
    $env:MS_FIREBASE_ACCOUNT=$Account
    if (-not (Test-Path -LiteralPath "$cli\node_modules\firebase-tools\lib\apiv2.js")) {
        throw 'Install the Firebase CLI using npm.cmd install --prefix D:\MedSocieteBuild\firebase-cli firebase-tools@16.0.1'
    }
    $env:MS_SHA1=$null
    $env:MS_SHA256=$null
    if (-not $CheckOnly -or (Test-Path -LiteralPath "$env:LOCALAPPDATA\MedSociete\pilot\medsociete.p12")) {
        $cert=& "$PSScriptRoot\pilot-key.ps1" -Jdk "$BuildRoot\jdk"
        $env:MS_SHA1=($cert | Where-Object {$_ -match '^SHA1:'}) -replace '^SHA1:\s*',''
        $env:MS_SHA256=($cert | Where-Object {$_ -match '^SHA256:'}) -replace '^SHA256:\s*',''
    }
    $mode=if($CheckOnly){'check'}else{'configure'}
    node.exe "$PSScriptRoot\firebase\connect.cjs" $mode
    if($LASTEXITCODE -eq 2){Write-Warning 'SMS billing is not verified. The setup script does not change billing.'; return}
    if($LASTEXITCODE -ne 0){throw 'Firebase setup still needs attention. Review the messages above.'}
} finally {
    $env:MS_FIREBASE_CLI_DIR=$old
    $env:MS_FIREBASE_ACCOUNT=$previousAccount
    $env:MS_SHA1=$null
    $env:MS_SHA256=$null
}
