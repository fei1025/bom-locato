param([string]$Page)
$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath (Split-Path -Parent $PSScriptRoot)
if (-not $Page) {
  Add-Type -AssemblyName System.Windows.Forms
  $dialog = New-Object System.Windows.Forms.OpenFileDialog
  $dialog.Title = 'PCBLink - Share a trusted BOM page on your LAN'
  $dialog.Filter = 'BOM HTML (*.html;*.htm)|*.html;*.htm'
  $dialog.InitialDirectory = Join-Path $HOME Downloads
  if ($dialog.ShowDialog() -ne 'OK') { exit 0 }
  $Page = $dialog.FileName
}
if (-not (Test-Path -LiteralPath 'node_modules/@vue/compiler-sfc')) {
  npm.cmd ci
  if ($LASTEXITCODE) { exit $LASTEXITCODE }
}
npm.cmd run build
if ($LASTEXITCODE) { exit $LASTEXITCODE }
node dist/cli.js serve $Page --lan --open
exit $LASTEXITCODE
