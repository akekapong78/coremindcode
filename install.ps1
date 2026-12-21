# CoreMindCode Windows Installer (User-space, No Admin Rights Required)
param(
    [string]$Repo = "akekapong78/coremindcode",
    [string]$InstallDir = "$env:LOCALAPPDATA\coremindcode\bin",
    [switch]$SkipSetup
)

$ErrorActionPreference = "Stop"
[Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12

Write-Host "Installing CoreMindCode to $InstallDir (user-space, no admin needed)..." -ForegroundColor Cyan
New-Item -ItemType Directory -Force -Path $InstallDir | Out-Null

$targetExe = Join-Path $InstallDir "coremindcode.exe"
$localExe = if ($PSScriptRoot) { Join-Path $PSScriptRoot "packages\cli\dist\cli-windows-x64\bin\coremindcode.exe" } else { $null }

if ($localExe -and (Test-Path $localExe)) {
    Write-Host "Using local build: $localExe"
    Copy-Item $localExe $targetExe -Force
} else {
    $releaseUrl = "https://github.com/$Repo/releases/latest/download/coremindcode-windows-x64.exe"
    Write-Host "Downloading from $releaseUrl..."
    Invoke-WebRequest -Uri $releaseUrl -OutFile $targetExe -UseBasicParsing
}

# Add to User PATH (never touches Machine/System PATH)
$userPath = [Environment]::GetEnvironmentVariable("Path", "User")
$paths = ($userPath -split ";") | Where-Object { $_ -and $_.Trim() -ne "" }
if ($paths -notcontains $InstallDir) {
    $newPath = ($paths + $InstallDir) -join ";"
    [Environment]::SetEnvironmentVariable("Path", $newPath, "User")
    $env:Path = "$env:Path;$InstallDir"
    Write-Host "Added $InstallDir to User PATH." -ForegroundColor Green
} else {
    Write-Host "$InstallDir is already in User PATH."
}

Write-Host "`nCoreMindCode installed successfully!" -ForegroundColor Green
if (-not $SkipSetup) {
    Write-Host "Starting CoreMind API Key setup..." -ForegroundColor Cyan
    & $targetExe setup
} else {
    Write-Host "Run 'coremindcode' or 'coremindcode setup' to configure your CoreMind API Key."
}
