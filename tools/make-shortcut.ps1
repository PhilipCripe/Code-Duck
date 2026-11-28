# Creates "Code Duck" shortcuts (Desktop and Start menu) with the duckling icon.
$root = Split-Path -Parent $PSScriptRoot
$exe = Join-Path $root 'node_modules\electron\dist\electron.exe'
$ico = Join-Path $root 'assets\codeduck-logo-2.ico'
if (-not (Test-Path $exe)) { Write-Error "Electron is not installed yet (run npm.cmd install)"; exit 1 }
$ws = New-Object -ComObject WScript.Shell
$targets = @(
  (Join-Path ([Environment]::GetFolderPath('Desktop')) 'Code Duck.lnk'),
  (Join-Path ([Environment]::GetFolderPath('Programs')) 'Code Duck.lnk')
)
foreach ($lnk in $targets) {
  $s = $ws.CreateShortcut($lnk)
  $s.TargetPath = $exe
  $s.Arguments = '"' + $root + '"'
  $s.WorkingDirectory = $root
  $s.IconLocation = $ico + ',0'
  $s.Description = 'Code Duck - local coding agent'
  $s.Save()
  Write-Output "Shortcut: $lnk"
}

