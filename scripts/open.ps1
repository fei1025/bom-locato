param([string]$Project, [switch]$CurrentPCB, [switch]$SharePCB)
$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath (Split-Path -Parent $PSScriptRoot)
Add-Type -AssemblyName System.Windows.Forms
$lastProject = Join-Path $PWD '.local/assistant-project.txt'
if ($SharePCB -and !$Project -and (Test-Path -LiteralPath $lastProject)) {
  $saved = [IO.File]::ReadAllText($lastProject)
  if (Test-Path -LiteralPath $saved -PathType Leaf) { $Project = $saved }
}
if (-not $Project) {
  $dialog = New-Object System.Windows.Forms.OpenFileDialog
  $dialog.Title = 'PCBLink - Open an EasyEDA Pro project'
  $dialog.Filter = 'EasyEDA Pro project (*.eprj3)|*.eprj3'
  if ($dialog.ShowDialog() -ne 'OK') { exit 0 }
  $Project = $dialog.FileName
}
if (-not (Test-Path -LiteralPath 'node_modules/@vue/compiler-sfc')) {
  npm.cmd ci
  if ($LASTEXITCODE) { exit $LASTEXITCODE }
}
npm.cmd run build
if ($LASTEXITCODE) { exit $LASTEXITCODE }
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
if ($SharePCB) {
  $Project = (Resolve-Path -LiteralPath $Project).Path
  [void][IO.Directory]::CreateDirectory((Split-Path -Parent $lastProject))
  [IO.File]::WriteAllText($lastProject, $Project)
  node dist/cli.js assistant $Project --stay
  exit $LASTEXITCODE
}
if ($CurrentPCB) {
  node dist/cli.js connect $Project --auto
  exit $LASTEXITCODE
}
$raw = node dist/cli.js boards $Project
if ($LASTEXITCODE) { exit $LASTEXITCODE }
$parsed = ConvertFrom-Json -InputObject $raw
$boards = @($parsed)
if (!$boards.Count) { throw 'No PCB found' }
$choice = 0
if ($boards.Count -gt 1) {
  $form = New-Object Windows.Forms.Form
  $form.Text = 'PCBLink - Select PCB'
  $form.StartPosition = 'CenterScreen'
  $form.ClientSize = New-Object Drawing.Size(430,250)
  $list = New-Object Windows.Forms.ListBox
  $list.SetBounds(12,12,405,190)
  foreach ($item in $boards) { [void]$list.Items.Add($item.name + '   (' + $item.uuid + ')') }
  $list.SelectedIndex = 0
  $ok = New-Object Windows.Forms.Button
  $ok.SetBounds(310,207,105,32)
  $ok.Text = 'Open'
  $ok.DialogResult = 'OK'
  $form.Controls.AddRange(@($list,$ok))
  $form.AcceptButton = $ok
  if ($form.ShowDialog() -ne 'OK') { exit 0 }
  $choice = $list.SelectedIndex
}
node dist/cli.js open $Project --board $boards[$choice].uuid
exit $LASTEXITCODE
