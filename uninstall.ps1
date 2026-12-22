# CoreMindCode Windows Clean Uninstaller (100% Removal, No Admin Required)
param(
    [string]$InstallDir = "$env:LOCALAPPDATA\coremindcode",
    [switch]$KeepData
)

$ErrorActionPreference = "Stop"

Write-Host "Uninstalling CoreMindCode (clean removal)..." -ForegroundColor Cyan

# Stop any running coremindcode processes
Get-Process -Name "coremindcode" -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
Start-Sleep -Milliseconds 300

# Remove install directory (%LOCALAPPDATA%\coremindcode)
if (Test-Path $InstallDir) {
    Remove-Item -Path $InstallDir -Recurse -Force -ErrorAction SilentlyContinue
    Write-Host "Removed $InstallDir" -ForegroundColor Green
}

# Remove User PATH entry
$binDir = Join-Path $InstallDir "bin"
$userPath = [Environment]::GetEnvironmentVariable("Path", "User")
if ($userPath) {
    $paths = ($userPath -split ";") | Where-Object { $_ -and $_.Trim() -ne "" -and $_.TrimEnd("\") -ne $binDir.TrimEnd("\") }
    $newPath = $paths -join ";"
    if ($newPath -ne $userPath) {
        [Environment]::SetEnvironmentVariable("Path", $newPath, "User")
        Write-Host "Removed $binDir from User PATH." -ForegroundColor Green
    }
}

if (-not $KeepData) {
    $dirs = @(
        (Join-Path $env:USERPROFILE ".config\opencode"),
        (Join-Path $env:USERPROFILE ".local\share\opencode"),
        (Join-Path $env:USERPROFILE ".local\state\opencode"),
        (Join-Path $env:USERPROFILE ".cache\opencode"),
        (Join-Path $env:APPDATA "opencode"),
        (Join-Path $env:LOCALAPPDATA "opencode")
    )
    if ($env:COREMIND_CONFIG_DIR) { $dirs += $env:COREMIND_CONFIG_DIR }
    foreach ($d in ($dirs | Select-Object -Unique)) {
        if ($d -and (Test-Path $d)) {
            Remove-Item -Path $d -Recurse -Force -ErrorAction SilentlyContinue
            Write-Host "Removed $d" -ForegroundColor Green
        }
    }
}

Write-Host "`nCoreMindCode completely uninstalled!" -ForegroundColor Green
