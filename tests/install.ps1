# Windows PowerShell 5.1 / .NET Framework. This is an opt-in real install.
param([switch]$InstallAndRemove, [string]$Ra6Directory)
$ErrorActionPreference = "Stop"
if (!$InstallAndRemove) { throw "Requires explicit -InstallAndRemove on a clean test account." }
Set-Location -LiteralPath (Split-Path -Parent $PSScriptRoot)
Add-Type -AssemblyName System.Security
$package = (Resolve-Path -LiteralPath 'output/M3/scan/PCBLinkHelper.exe').Path
$hash = (Get-FileHash -LiteralPath $package).Hash
if (!(Select-String -LiteralPath 'output/M3/scan/SHA256SUMS.txt' -Pattern "^$hash  PCBLinkHelper\.exe$")) { throw 'Package hash mismatch' }
[void][Reflection.Assembly]::Load([IO.File]::ReadAllBytes($package))
$runKey = 'HKEY_CURRENT_USER\Software\Microsoft\Windows\CurrentVersion\Run'
function Get-ScanStartup { [Microsoft.Win32.Registry]::GetValue($runKey,'PCBLinkScan',$null) }
function Get-ScanPorts { @(Get-NetTCPConnection -State Listen -ErrorAction Stop | Where-Object LocalPort -eq 49785) }
if ((Test-Path -LiteralPath ([Installation]::Root)) -or $null -ne (Get-ScanStartup) -or (Get-ScanPorts)) {
  throw 'Existing installation, startup entry, or port in use. Refusing to modify.'
}
$helper = $null
function Start-RegisteredHelper {
  $cmd = Get-ScanStartup
  if ($cmd -cne ('"' + [Installation]::Installed + '" --tray')) { throw 'Unexpected startup command' }
  $script:helper = Start-Process -FilePath ([Installation]::Installed) -ArgumentList '--tray' -WindowStyle Hidden -PassThru
  for ($i=0;$i -lt 12;$i++) {
    Start-Sleep -Milliseconds 400
    if ($helper.HasExited) { throw 'Helper exited' }
    $ports = @(Get-NetTCPConnection -OwningProcess $helper.Id -State Listen -ErrorAction SilentlyContinue)
    if (!$ports.Count) { continue }
    if ($ports.Count -ne 1 -or $ports[0].LocalAddress -ne '127.0.0.1' -or $ports[0].LocalPort -ne 49785) { throw 'Unexpected listener' }
    return
  }
  throw 'Helper startup timeout'
}
function Stop-TestHelper {
  if ($helper -and !$helper.HasExited) {
    $helper.Kill()
    if (!$helper.WaitForExit(5000)) { throw 'Test helper did not exit' }
  }
}
$installedByTest = $false
try {
  [Installation]::Apply($package,$false)
  $installedByTest = $true
  if ((Get-FileHash -LiteralPath ([Installation]::Installed)).Hash -ne $hash) { throw 'Installed binary mismatch' }
  Start-RegisteredHelper
  Write-Output 'Installed. Run item matches. Only the loopback control port is listening.'
  $pairHash = (Get-FileHash -LiteralPath ([Installation]::Secret)).Hash
  $second = Start-Process -FilePath ([Installation]::Installed) -ArgumentList '--tray' -WindowStyle Hidden -PassThru
  if (!$second.WaitForExit(5000) -or $helper.HasExited) { throw 'Single instance check failed' }
  Stop-TestHelper
  [Installation]::AutoStart($false)
  [Installation]::Apply($package,$false)
  if ($null -ne (Get-ScanStartup)) { throw 'Repair lost opt-out' }
  [Installation]::AutoStart($true)
  [Installation]::Apply($package,$false)
  Start-RegisteredHelper
  if ((Get-FileHash -LiteralPath ([Installation]::Secret)).Hash -ne $pairHash) { throw 'Pairing changed on restart' }
  Write-Output 'Single instance, opt-out, in-place repair, startup cold launch and pairing persistence passed.'
  # Only the credential created during this test, delivered via stdin. No plaintext file or CLI argument.
  $bytes = [Security.Cryptography.ProtectedData]::Unprotect([IO.File]::ReadAllBytes([Installation]::Secret),$null,[Security.Cryptography.DataProtectionScope]::CurrentUser)
  $options = @('tests/scan-live.mjs','--installed')
  if ($Ra6Directory) { $options += @('--ra6',$Ra6Directory) }
  [Text.Encoding]::ASCII.GetString($bytes) | node @options
  if ($LASTEXITCODE) { throw 'EDA publication failed' }
} finally {
  Stop-TestHelper
  if ($installedByTest) {
    [Installation]::Apply($package,$true)
    if ((Test-Path -LiteralPath ([Installation]::Root)) -or $null -ne (Get-ScanStartup) -or (Get-ScanPorts)) { throw 'Cleanup failed' }
    Write-Output 'Uninstalled. Install directory, pair file, startup entry and control listener absent.'
  }
}
