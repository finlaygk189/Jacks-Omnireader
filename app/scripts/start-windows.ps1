param([switch]$Stop)
$ErrorActionPreference = 'Stop'
$app = Split-Path $PSScriptRoot -Parent
$homeFolder = $app
if (Test-Path (Join-Path $app 'packaged.json')) { $homeFolder = Split-Path $app -Parent }
$cache = Join-Path $homeFolder 'data/runtime'
$nodeFolder = Join-Path $cache 'node-v24.22.2-win-x64'
$node = Join-Path $nodeFolder 'node.exe'
$privateNode = $node
$nodeHash = '1c331340fa6cac5e4294725959070a143fa0507195a78ad77eed7943f719aac9'
$archiveHash = 'ca1bff5d8ead13c9f2ea404a176db46bd430704d5b5113734049fa365e7799e2'
$window = $null
$lock = $null
$temporary = $null
function Test-PrivateNode {
    return (Test-Path $node) -and ((Get-FileHash $node -Algorithm SHA256).Hash -eq $nodeHash)
}
function Show-Status([string]$message) {
    if ($null -eq $script:window) {
        Add-Type -AssemblyName System.Windows.Forms
        Add-Type -AssemblyName System.Drawing
        $script:window = New-Object System.Windows.Forms.Form
        $script:window.Text = 'OmniReader'
        $script:window.ClientSize = New-Object System.Drawing.Size(430, 110)
        $script:window.StartPosition = 'CenterScreen'
        $script:window.FormBorderStyle = 'FixedDialog'
        $script:window.MaximizeBox = $false
        $script:label = New-Object System.Windows.Forms.Label
        $script:label.Bounds = New-Object System.Drawing.Rectangle(20, 20, 390, 75)
        $script:window.Controls.Add($script:label)
        $script:window.Show()
    }
    $script:label.Text = $message
    [System.Windows.Forms.Application]::DoEvents()
    if (-not $script:window.Visible) { throw 'Setup cancelled. Open Start OmniReader to try again.' }
}
try {
    # Stop never downloads or installs anything.
    if (-not (Test-PrivateNode)) {
        $installed = Get-Command node.exe -ErrorAction SilentlyContinue
        if ($installed) {
            $version = & $installed.Source --version
            if ($LASTEXITCODE -eq 0 -and $version -match '^v(\d+)\.(\d+)\.') {
                if ([int]$Matches[1] -gt 24 -or ([int]$Matches[1] -eq 24 -and [int]$Matches[2] -ge 10)) {
                    $node = $installed.Source
                }
            }
        }
    }
    if ($node -eq $privateNode -and -not (Test-PrivateNode)) {
        if ($Stop) { exit 0 }
        if (-not [Environment]::Is64BitOperatingSystem) { throw 'OmniReader needs 64-bit Windows.' }
        Show-Status "Getting OmniReader ready.`r`nFirst launch needs an internet connection."
        New-Item -ItemType Directory -Path $cache -Force | Out-Null
        $timer = [Diagnostics.Stopwatch]::StartNew()
        while ($null -eq $lock) {
            try { $lock = [IO.File]::Open((Join-Path $cache 'setup.lock'), 'OpenOrCreate', 'ReadWrite', 'None') }
            catch [IO.IOException] {
                if ($timer.Elapsed.TotalMinutes -gt 5) { throw 'Another setup is still running. Close it and try again.' }
                Show-Status "Waiting for OmniReader setup...`r`nYou only need to open Start once."
                Start-Sleep -Milliseconds 200
            }
        }
        if (-not (Test-PrivateNode)) {
            $temporary = Join-Path $cache ('.setup-' + [Guid]::NewGuid().ToString('N'))
            New-Item -ItemType Directory -Path $temporary | Out-Null
            $archive = Join-Path $temporary 'node.zip'
            $client = New-Object Net.WebClient
            try {
                [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
                $task = $client.DownloadFileTaskAsync([Uri]'https://nodejs.org/dist/v24.22.2/node-v24.22.2-win-x64.zip', $archive)
                $timer.Restart()
                while (-not $task.IsCompleted) {
                    if ($timer.Elapsed.TotalMinutes -gt 5) { $client.CancelAsync(); throw 'The download took too long. Check your connection and try Start again.' }
                    Show-Status "Downloading the app runtime...`r`nThis happens once. Close this window to cancel."
                    Start-Sleep -Milliseconds 100
                }
                $task.GetAwaiter().GetResult() | Out-Null
            } finally { $client.Dispose() }
            if ((Get-FileHash $archive -Algorithm SHA256).Hash -ne $archiveHash) { throw 'The runtime download could not be verified. Try Start again.' }
            Show-Status 'Preparing OmniReader...'
            Add-Type -AssemblyName System.IO.Compression.FileSystem
            [IO.Compression.ZipFile]::ExtractToDirectory($archive, $temporary)
            $extracted = Join-Path $temporary 'node-v24.22.2-win-x64'
            if ((Get-FileHash (Join-Path $extracted 'node.exe') -Algorithm SHA256).Hash -ne $nodeHash) { throw 'The runtime could not be verified.' }
            if (Test-Path $nodeFolder) { Remove-Item $nodeFolder -Recurse -Force }
            Move-Item $extracted $nodeFolder
        }
    }
    # npm and child processes must use the same portable runtime, even without Node on PATH.
    $env:PATH = (Split-Path $node -Parent) + ';' + $env:PATH
    $arguments = @((Join-Path $app 'launch-omnireader.mjs'))
    if ($Stop) { $arguments += '--stop' }
    if ($window) { $window.Close(); $window.Dispose(); $window = $null }
    if ($lock) { $lock.Dispose(); $lock = $null }
    if ($temporary -and (Test-Path $temporary)) {
        Remove-Item $temporary -Recurse -Force
        $temporary = $null
    }
    & $node @arguments
    exit $LASTEXITCODE
} catch {
    $message = $_.Exception.Message
    New-Item -ItemType Directory -Path (Join-Path $homeFolder 'data') -Force | Out-Null
    Add-Content -LiteralPath (Join-Path $homeFolder 'data/launcher.log') -Value $message
    Add-Type -AssemblyName System.Windows.Forms
    [System.Windows.Forms.MessageBox]::Show($message, 'OmniReader') | Out-Null
    exit 1
} finally {
    if ($lock) { $lock.Dispose() }
    if ($window) { $window.Dispose() }
    if ($temporary -and (Test-Path $temporary)) { Remove-Item $temporary -Recurse -Force }
}
