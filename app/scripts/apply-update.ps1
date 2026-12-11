param(
  [Parameter(Mandatory=$true)][string]$ReadyFile,
  [Parameter(Mandatory=$true)][string]$InstallRoot,
  [Parameter(Mandatory=$true)][string]$Archive,
  [Parameter(Mandatory=$true)][string]$Version,
  [Parameter(Mandatory=$true)][string]$ExpectedHash,
  [Parameter(Mandatory=$true)][int]$ServerProcessId,
  [Parameter(Mandatory=$true)][int]$LauncherProcessId
)
$ErrorActionPreference = 'Stop'
$stageRoot = Split-Path $Archive -Parent
$log = Join-Path $stageRoot 'updater.log'
$extract = Join-Path $stageRoot ('unpacked-' + $Version)
$backup = Join-Path $stageRoot ('backup-' + $Version)
$items = @('app', 'Start OmniReader.vbs', 'Stop OmniReader.vbs', 'LICENSE', 'README.md')
$old = @()
$new = @()
$processesStopped = $false
function Log([string]$message) {
  Add-Content -LiteralPath $log -Value ((Get-Date -Format o) + ' ' + $message)
}
try {
  if ($Version -notmatch '^\d+\.\d+\.\d+$' -or $ExpectedHash -notmatch '^[a-fA-F0-9]{64}$') { throw 'Invalid update metadata.' }
  $InstallRoot = [IO.Path]::GetFullPath($InstallRoot)
  $Archive = [IO.Path]::GetFullPath($Archive)
  if (-not (Test-Path -LiteralPath (Join-Path $InstallRoot 'app\packaged.json'))) { throw 'The current installation is not a packaged OmniReader copy.' }
  if (-not ([IO.Path]::GetFullPath($Archive)).StartsWith(([IO.Path]::GetFullPath($PSScriptRoot)) + [IO.Path]::DirectorySeparatorChar, [StringComparison]::OrdinalIgnoreCase)) { throw 'Unexpected update location.' }
  if ((Get-FileHash -LiteralPath $Archive -Algorithm SHA256).Hash -ne $ExpectedHash) { throw 'The downloaded ZIP failed integrity verification.' }
  if ([IO.Path]::GetDirectoryName([IO.Path]::GetFullPath($ReadyFile)) -ne [IO.Path]::GetFullPath($stageRoot)) { throw 'Unexpected readiness file location.' }
  # Windows cannot move app/ while this installer holds it as its working directory.
  Set-Location -LiteralPath $stageRoot
  [Environment]::CurrentDirectory = $stageRoot
  Log ('Preparing OmniReader v' + $Version)
  [IO.File]::WriteAllText($ReadyFile, 'ready')
  # The script runs independently of the server and the launcher. Never replace live code.
  foreach ($id in @($ServerProcessId, $LauncherProcessId)) {
    if ($id -le 0) { continue }
    try {
      $process = Get-Process -Id $id -ErrorAction Stop
      if (-not $process.WaitForExit(45000)) { throw ('OmniReader process ' + $id + ' did not stop.') }
    } catch [Microsoft.PowerShell.Commands.ProcessCommandException] {
      # The process has already exited.
    }
  }
  $processesStopped = $true
  Add-Type -AssemblyName System.IO.Compression
  Add-Type -AssemblyName System.IO.Compression.FileSystem
  $zip = [IO.Compression.ZipFile]::OpenRead($Archive)
  try {
    $prefix = 'OmniReader-v' + $Version + '/'
    $totalSize = [long]0
    foreach ($entry in $zip.Entries) {
      $name = $entry.FullName.Replace('\', '/')
      if (-not $name.StartsWith($prefix, [StringComparison]::Ordinal) -or
          $name.Contains('../') -or $name.Contains('/./') -or
          $name.Contains(':') -or $name.StartsWith('/') -or
          $name -match '[\x00-\x1f]') { throw ('Unsafe ZIP path: ' + $name) }
      $relative = $name.Substring($prefix.Length)
      if ($relative -and -not ($relative -eq 'app' -or $relative.StartsWith('app/') -or $relative -eq 'Start OmniReader.vbs' -or $relative -eq 'Stop OmniReader.vbs' -or $relative -eq 'LICENSE' -or $relative -eq 'README.md')) {
        throw ('Unexpected file in update: ' + $relative)
      }
      # ZIP Unix mode stores symlink permission bits in the upper 16 bits.
      $unixMode = ($entry.ExternalAttributes -shr 16) -band 0xF000
      if ($unixMode -eq 0xA000) { throw 'ZIP symlinks are not permitted.' }
      $totalSize += $entry.Length
      if ($totalSize -gt 3GB) { throw 'The extracted update is unexpectedly large.' }
    }
  } finally { $zip.Dispose() }
  if (Test-Path -LiteralPath $extract) { Remove-Item -LiteralPath $extract -Force -Recurse }
  [IO.Compression.ZipFile]::ExtractToDirectory($Archive, $extract)
  $content = Join-Path $extract ('OmniReader-v' + $Version)
  $package = Join-Path $content 'app\package.json'
  if (-not (Test-Path -LiteralPath $package) -or
      -not (Test-Path -LiteralPath (Join-Path $content 'app\packaged.json')) -or
      -not (Test-Path -LiteralPath (Join-Path $content 'app\scripts\start-windows.ps1'))) {
    throw 'The update is missing required application files.'
  }
  foreach ($required in @('app\launch-omnireader.mjs', 'app\package-lock.json', 'app\dist\index.html', 'app\server\index.ts')) { if (-not (Test-Path -LiteralPath (Join-Path $content $required))) { throw ('Missing update file: ' + $required) } }
  if ((Get-Content -LiteralPath $package -Raw | ConvertFrom-Json).version -ne $Version) { throw 'The update version does not match its release.' }
  if ((Get-Content -LiteralPath (Join-Path $content 'app\packaged.json') -Raw | ConvertFrom-Json).version -ne $Version) { throw 'The packaged version does not match.' }
  foreach ($item in $items) {
    if (-not (Test-Path -LiteralPath (Join-Path $content $item))) { throw ('Missing update file: ' + $item) }
  }
  if (Test-Path -LiteralPath $backup) { Remove-Item -LiteralPath $backup -Recurse -Force }
  New-Item -ItemType Directory -Path $backup | Out-Null
  foreach ($item in $items) {
    $from = Join-Path $InstallRoot $item
    if (Test-Path -LiteralPath $from) {
      Move-Item -LiteralPath $from -Destination (Join-Path $backup $item)
      $old += $item
    }
  }
  foreach ($item in $items) {
    Move-Item -LiteralPath (Join-Path $content $item) -Destination (Join-Path $InstallRoot $item)
    $new += $item
  }
  Log ('Installed OmniReader v' + $Version + '. User data remained untouched.')
  # Keep one prior application in data/app-updates/backup-* for manual recovery.
  & wscript.exe (Join-Path $InstallRoot 'Start OmniReader.vbs')
} catch {
  Log ('FAILED: ' + $_.Exception.Message)
  if ($old.Count -gt 0) {
    try {
      foreach ($item in $new) {
        $file = Join-Path $InstallRoot $item
        if (Test-Path -LiteralPath $file) { Remove-Item -LiteralPath $file -Recurse -Force }
      }
      foreach ($item in $old) {
        Move-Item -LiteralPath (Join-Path $backup $item) -Destination (Join-Path $InstallRoot $item)
      }
      Log 'Restored the previous application files.'
      & wscript.exe (Join-Path $InstallRoot 'Start OmniReader.vbs')
    } catch { Log ('Rollback FAILED: ' + $_.Exception.Message) }
  }
  if ($processesStopped -and $old.Count -eq 0) {
    try {
      & wscript.exe (Join-Path $InstallRoot 'Start OmniReader.vbs')
      Log 'Restarted the unchanged installation after update preparation failed.'
    } catch { Log ('Restart FAILED: ' + $_.Exception.Message) }
  }
  Add-Type -AssemblyName System.Windows.Forms
  [System.Windows.Forms.MessageBox]::Show('The update could not be installed. Your library is safe. See data\app-updates\updater.log for details.', 'OmniReader update') | Out-Null
  exit 1
} finally {
  if (Test-Path -LiteralPath $extract) { Remove-Item -LiteralPath $extract -Force -Recurse -ErrorAction SilentlyContinue }
}
