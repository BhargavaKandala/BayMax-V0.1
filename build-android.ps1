# Build either the local demo or a separately signed Firebase pilot.
[CmdletBinding()]
param(
    [string]$BuildRoot = 'D:\MedSocieteBuild',
    [string]$Sdk,
    [string]$Jdk,
    [string]$FirebaseConfig,
    [string]$ApiUrl='http://127.0.0.1:8083/api/v1'
)
$ErrorActionPreference = 'Stop'
$BuildRoot = [System.IO.Path]::GetFullPath($BuildRoot)
if (-not $Sdk) { $Sdk = "$BuildRoot\sdk" }
if (-not $Jdk) { $Jdk = "$BuildRoot\jdk" }
$Sdk = (Resolve-Path -LiteralPath $Sdk).Path
$Jdk = (Resolve-Path -LiteralPath $Jdk).Path
if ($FirebaseConfig) {
    $FirebaseConfig = (Resolve-Path -LiteralPath $FirebaseConfig).Path
    $config = Get-Content -LiteralPath $FirebaseConfig -Raw | ConvertFrom-Json
    $client = @($config.client | Where-Object { $_.client_info.android_client_info.package_name -eq 'in.medsociete.companion' })
    if ($config.project_info.project_id -ne 'baymax-3a087' -or $config.project_info.project_number -ne '551474206367' -or
        $client.Count -ne 1 -or $client[0].client_info.mobilesdk_app_id -notmatch '^1:551474206367:android:[0-9a-f]+$' -or
        -not $client[0].api_key[0].current_key) {
        throw 'Use the Android client configuration registered for BayMax.'
    }
    if ($ApiUrl -ne 'http://127.0.0.1:8083/api/v1' -and $ApiUrl -notmatch '^https://[^/?#@\s]+(?:/[^?#\s]*)?/api/v1$') {
        throw 'Specify the HTTPS API URL or the loopback pilot address.'
    }
}
foreach ($item in @("$Jdk\bin\javac.exe", "$Sdk\ndk\27.1.12297006\source.properties",
    "$Sdk\platforms\android-36\android.jar", "$Sdk\build-tools\36.0.0\aapt.exe",
    "$Sdk\cmake\3.22.1\bin\cmake.exe")) {
    if (-not (Test-Path -LiteralPath $item)) { throw "Install the required Android build dependency $item" }
}
$source = (Resolve-Path -LiteralPath "$PSScriptRoot\mobile").Path
if (($BuildRoot+'\').StartsWith(($source+'\'),[StringComparison]::OrdinalIgnoreCase)) {
    throw 'Choose a build directory outside the mobile source tree.'
}
$app = Join-Path $BuildRoot ('ms-' + [guid]::NewGuid().ToString('N').Substring(0,8))
New-Item -ItemType Directory -Path $app -Force | Out-Null
Write-Host "Preparing a clean build in $app"
robocopy.exe $source $app /E /XD node_modules android ios .expo dist .git /XF *.dat *.log .env* *.keystore *.jks google-services.json /NFL /NDL /NJH /NJS /R:1 /W:1
if ($LASTEXITCODE -ge 8) { throw 'Unable to stage Android sources.' }
$vars = @{
    JAVA_HOME=$Jdk; ANDROID_HOME=$Sdk; ANDROID_SDK_ROOT=$Sdk
    PATH="$Jdk\bin;$Sdk\platform-tools;$env:PATH"; GRADLE_USER_HOME="$BuildRoot\gradle"
    CI='1'; EXPO_NO_DOTENV='1'; EXPO_OFFLINE='1'; NODE_ENV='production'
    EXPO_PUBLIC_DEV_OTP='123456'; EXPO_PUBLIC_API_URL='http://127.0.0.1:8082/api/v1'
    EXPO_PUBLIC_FIREBASE_ENABLED='false'
}
$before = @{}
if ($FirebaseConfig) {
    $vars.EXPO_PUBLIC_DEV_OTP=$null
    $vars.EXPO_PUBLIC_FIREBASE_ENABLED='true'
    $vars.EXPO_PUBLIC_API_URL=$ApiUrl
    Copy-Item -LiteralPath $FirebaseConfig -Destination "$app\google-services.json"
}
Push-Location -LiteralPath $app
try {
    foreach ($key in $vars.Keys) {
        $before[$key] = [Environment]::GetEnvironmentVariable($key, 'Process')
        [Environment]::SetEnvironmentVariable($key,$vars[$key],'Process')
    }
    npm.cmd ci --include=dev --no-audit --no-fund
    if ($LASTEXITCODE -ne 0) { throw 'npm ci failed.' }
    & '.\node_modules\.bin\expo.cmd' prebuild --platform android --no-install
    if ($LASTEXITCODE -ne 0) { throw 'Expo prebuild failed.' }
    Set-Location -LiteralPath "$app\android"
    $gradle = "$BuildRoot\tools\gradle-8.14.3\bin\gradle.bat"
    if (-not (Test-Path -LiteralPath $gradle)) { $gradle = "$app\android\gradlew.bat" }
    $options = @(':app:assembleRelease','--console=plain','--max-workers=4',
        '-Pandroid.builder.sdkDownload=false','-PreactNativeArchitectures=arm64-v8a',
        '-Pandroid.enableBundleCompression=true','-Pexpo.useLegacyPackaging=true','-Dorg.gradle.internal.http.connectionTimeout=120000',
        '-Dorg.gradle.internal.http.socketTimeout=180000',
        '-Dorg.gradle.jvmargs=-Xmx3072m -XX:MaxMetaspaceSize=768m -Dfile.encoding=UTF-8')
    & $gradle @options
    if ($LASTEXITCODE -ne 0) { throw 'The Android build failed.' }
    $output = "$app\android\app\build\outputs\apk\release\app-release.apk"
    if ($FirebaseConfig) {
        & "$PSScriptRoot\sign-pilot.ps1" -Apk $output -Sdk $Sdk -Jdk $Jdk -ApiUrl $ApiUrl
    } else {
        & "$PSScriptRoot\verify-apk.ps1" -Apk $output -Sdk $Sdk -Jdk $Jdk
        Copy-Item -LiteralPath $output -Destination "$PSScriptRoot\BayMax-Stage1-arm64.apk"
    }
    Write-Host 'The verified APK is in the project root.'
} finally {
    Pop-Location
    foreach ($key in $before.Keys) {
        [Environment]::SetEnvironmentVariable($key,$before[$key],'Process')
    }
}
