# Start the local-only preview on a Windows development machine.
param([switch]$Rebuild)
$ErrorActionPreference = "Stop"
Set-Location -LiteralPath $PSScriptRoot
if (-not (Test-Path 'backend/.venv/Scripts/python.exe')) {
    python -m venv backend/.venv
    if ($LASTEXITCODE) { throw "Unable to create the Python environment" }
}
if (-not (Test-Path 'backend/.venv/Lib/site-packages/reportlab')) {
    & backend/.venv/Scripts/python.exe -m pip install -r backend/requirements.txt
    if ($LASTEXITCODE) { throw "Unable to install backend dependencies" }
}
if ($Rebuild -or -not (Test-Path 'mobile/dist/index.html')) {
    Push-Location mobile
    try {
        if (-not (Test-Path 'node_modules/.bin/expo.cmd')) {
            npm ci
            if ($LASTEXITCODE) { throw "Unable to install mobile dependencies" }
        }
        $env:EXPO_PUBLIC_DEV_OTP = "123456"
        $env:EXPO_PUBLIC_API_URL = "/api/v1"
        $env:EXPO_PUBLIC_FIREBASE_ENABLED = "false"
        npm run build
        if ($LASTEXITCODE) { throw "Unable to build the preview" }
    } finally { Pop-Location }
}
Write-Host "BayMax local preview at http://127.0.0.1:8082"
& backend/.venv/Scripts/python.exe backend/preview.py
