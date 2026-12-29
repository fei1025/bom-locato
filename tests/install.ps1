# Windows PowerShell 5.1 / .NET Framework. This is an opt-in real install.
param([switch]$InstallAndRemove, [string]$Ra6Directory, [switch]$UpgradeFromT095, [switch]$Lease, [switch]$SkipEda)
$ErrorActionPreference = "Stop"
if (!$InstallAndRemove) { throw "Requires explicit -InstallAndRemove on a clean test account." }
Set-Location -LiteralPath (Split-Path -Parent $PSScriptRoot)
Add-Type -AssemblyName System.Security
$package = (Resolve-Path -LiteralPath 'output/M3/scan/PCBLinkHelper.exe').Path
$hash = (Get-FileHash -LiteralPath $package).Hash
if (!(Select-String -LiteralPath 'output/M3/scan/SHA256SUMS.txt' -Pattern "^$hash  PCBLinkHelper\.exe$")) { throw 'Package hash mismatch' }
$initial = $package
$initialHash = $hash
if ($UpgradeFromT095) {
  $initial = (Resolve-Path -LiteralPath 'output/M3/T09.5/PCBLinkHelper.exe').Path
  $initialHash = (Get-FileHash -LiteralPath $initial).Hash
  if (!(Select-String -LiteralPath 'output/M3/T09.5/SHA256SUMS.txt' -Pattern "^$initialHash  PCBLinkHelper\.exe$")) { throw 'Old package hash mismatch' }
  $old = [Reflection.AssemblyName]::GetAssemblyName($initial).Version
  $new = [Reflection.AssemblyName]::GetAssemblyName($package).Version
  if ($old -ne [version]'0.5.0.0' -or $new -le $old) { throw 'Expected an upgrade from T09.5' }
}
[void][Reflection.Assembly]::Load([IO.File]::ReadAllBytes($package))
$runKey = 'HKEY_CURRENT_USER\Software\Microsoft\Windows\CurrentVersion\Run'
function Get-ScanStartup { [Microsoft.Win32.Registry]::GetValue($runKey,'PCBLinkScan',$null) }
function Get-ScanPorts { @(Get-NetTCPConnection -State Listen -ErrorAction Stop | Where-Object LocalPort -eq 49785) }
$scheme = 'Registry::HKEY_CLASSES_ROOT\pcblink-scan'
if ((Test-Path -LiteralPath ([Installation]::Root)) -or $null -ne (Get-ScanStartup) -or (Get-ScanPorts) -or (Test-Path -LiteralPath $scheme)) {
  throw 'Existing installation, protocol, startup entry, or port in use. Refusing to modify.'
}
function Get-TestHelper {
  Get-Process -Name PCBLinkHelper -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq [Installation]::Installed }
}
function Assert-TestExit {
  for ($i=0; $i -lt 30 -and (Get-TestHelper); $i++) { Start-Sleep -Milliseconds 100 }
  if ((Get-TestHelper) -or (Get-ScanPorts) -or $null -ne (Get-ScanStartup)) { throw 'Helper did not fully exit or created startup item' }
}
function Start-TestWake {
  Start-Process -FilePath 'pcblink-scan://start' -WindowStyle Hidden
  for ($i=0;$i -lt 20;$i++) {
    Start-Sleep -Milliseconds 250
    $process = Get-TestHelper
    if (!$process) { continue }
    $ports = @(Get-NetTCPConnection -OwningProcess $process.Id -State Listen -ErrorAction SilentlyContinue)
    if (!$ports.Count) { continue }
    if ($ports.Count -ne 1 -or $ports[0].LocalAddress -ne '127.0.0.1' -or $ports[0].LocalPort -ne 49785) { throw 'Unexpected listener' }
    return
  }
  throw 'Protocol wake timeout'
}
$installedByTest = $false
try {
  if ($UpgradeFromT095) {
    # Fixture for an older opt-out install. Never create a real login startup item.
    [void][IO.Directory]::CreateDirectory([Installation]::Root)
    $installedByTest = $true
    [IO.File]::Copy($initial,[Installation]::Installed)
    [void][Installation]::Key()
    $pairHash = (Get-FileHash -LiteralPath ([Installation]::Secret)).Hash
  }
  [Installation]::Apply($package,$false)
  $installedByTest = $true
  Assert-TestExit
  $command = (Get-Item -LiteralPath "$scheme\shell\open\command").GetValue('')
  if ($command -cne ('"' + [Installation]::Installed + '" --wake')) { throw 'Unsafe protocol handler' }
  if ((Get-FileHash -LiteralPath ([Installation]::Installed)).Hash -ne $hash) { throw 'Updated binary mismatch' }
  if (!$UpgradeFromT095) { $pairHash = (Get-FileHash -LiteralPath ([Installation]::Secret)).Hash }
  [Installation]::Apply($package,$false)
  if ((Get-FileHash -LiteralPath ([Installation]::Secret)).Hash -ne $pairHash) { throw 'Pairing changed' }
  $bytes = [Security.Cryptography.ProtectedData]::Unprotect([IO.File]::ReadAllBytes([Installation]::Secret),$null,[Security.Cryptography.DataProtectionScope]::CurrentUser)
  $cases = @('verify','stop','stop')
  if ($Lease) {
    Start-TestWake
    Start-Sleep -Seconds 31
    Assert-TestExit
    Write-Output 'Unauthenticated wake expired.'
    $cases += 'lease'
  }
  foreach ($case in $cases) {
    Start-TestWake
    $first = Get-TestHelper
    Start-Process -FilePath 'pcblink-scan://start' -WindowStyle Hidden
    Start-Sleep -Milliseconds 1050
    if (@(Get-TestHelper).Count -ne 1 -or $first.HasExited) { throw 'Single instance check failed' }
    [Text.Encoding]::ASCII.GetString($bytes) | node tests/wake.mjs $case
    if ($LASTEXITCODE) { throw "Wake failed: $case" }
    Assert-TestExit
  }
  if (!$SkipEda) {
    $options = @('tests/scan-live.mjs','--installed')
    if ($Ra6Directory) { $options += @('--ra6',$Ra6Directory) }
    [Text.Encoding]::ASCII.GetString($bytes) | node @options
    if ($LASTEXITCODE) { throw 'EDA publication failed' }
    Assert-TestExit
  }
} finally {
  if ($installedByTest) {
    foreach ($helper in (Get-TestHelper)) {
      $helper.Kill()
      if (!$helper.WaitForExit(5000)) { throw 'Test helper did not exit' }
    }
    [Installation]::Apply($package,$true)
    if ((Test-Path -LiteralPath ([Installation]::Root)) -or $null -ne (Get-ScanStartup) -or (Get-ScanPorts) -or (Test-Path -LiteralPath $scheme)) { throw 'Cleanup failed' }
    Write-Output 'Uninstalled. Protocol, install directory, pair file, startup entry and listener absent.'
  }
}
