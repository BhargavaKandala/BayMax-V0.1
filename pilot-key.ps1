# Create a dedicated Android pilot signer. Only the current Windows user can unprotect its password.
[CmdletBinding()]
param([string]$Jdk='D:\MedSocieteBuild\jdk')
$ErrorActionPreference='Stop'
$homeDir = Join-Path $env:LOCALAPPDATA 'MedSociete\pilot'
$key = Join-Path $homeDir 'medsociete.p12'
$pw = Join-Path $homeDir 'signer.dpapi'
$keytool = Join-Path $Jdk 'bin\keytool.exe'
if (-not (Test-Path -LiteralPath $keytool)) {throw 'JDK keytool not found'}
New-Item -ItemType Directory -Path $homeDir -Force | Out-Null
$old = $env:MS_KEY_PASSWORD
try {
    if ((Test-Path -LiteralPath $key) -and -not (Test-Path -LiteralPath $pw)) {
        throw 'Restore the existing signing password before continuing.'
    }
    if (-not (Test-Path -LiteralPath $pw)) {
        $random = [byte[]]::new(32)
        [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($random)
        $secure = ConvertTo-SecureString ([Convert]::ToBase64String($random)) -AsPlainText -Force
        ConvertFrom-SecureString $secure | Set-Content -LiteralPath $pw -Encoding ASCII
    }
    $secure = ConvertTo-SecureString (Get-Content -LiteralPath $pw -Raw).Trim()
    $env:MS_KEY_PASSWORD = [System.Net.NetworkCredential]::new('', $secure).Password
    if (-not (Test-Path -LiteralPath $key)) {
        & $keytool -genkeypair -alias pilot -storetype PKCS12 -keystore $key -storepass:env MS_KEY_PASSWORD -keyalg RSA -keysize 3072 -validity 10950 -dname 'CN=Med-Societe Android Pilot' -noprompt
        if ($LASTEXITCODE) {throw 'Could not create the pilot signing certificate.'}
    }
    $summary = & $keytool '-J-Duser.language=en' -list -v -keystore $key -storepass:env MS_KEY_PASSWORD -alias pilot
    if ($LASTEXITCODE) { throw 'Unable to read signing certificate.' }
    $summary | Select-String -Pattern '^\s*SHA(1|256):' | ForEach-Object { $_.Line.Trim() }
} finally { $env:MS_KEY_PASSWORD = $old }
