# Jacks-Omnireader: system tray icon.
# Starts Sekai in the background and gives it a tray icon (next to the clock) with
# Open, Restart, Stop and "Start with Windows". The icon is coloured while Sekai is
# running and grey while it's stopped. Launched by "Sekai.vbs" in the main folder.
param([switch]$Background)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
[System.Windows.Forms.Application]::EnableVisualStyles()

$app = Split-Path $PSScriptRoot -Parent
$homeFolder = $app
if (Test-Path (Join-Path $app 'packaged.json')) { $homeFolder = Split-Path $app -Parent }
$data = Join-Path $homeFolder 'data'
$stateFile = Join-Path $data 'launcher-state.json'
$startScript = Join-Path $PSScriptRoot 'start-windows.ps1'
$launcherVbs = Join-Path $homeFolder 'Sekai.vbs'
$iconOn = Join-Path $app 'dist\icons\omnireader.ico'
$iconOff = Join-Path $app 'dist\icons\omnireader-stopped.ico'
$startupLink = Join-Path ([Environment]::GetFolderPath('Startup')) 'Sekai.lnk'

function Write-Log([string]$message) {
    try {
        New-Item -ItemType Directory -Path $data -Force | Out-Null
        Add-Content -LiteralPath (Join-Path $data 'tray.log') -Value ("{0} {1}" -f (Get-Date -Format s), $message)
    } catch { }
}

# ---------- status ----------
function Get-ReaderPort {
    try {
        $state = Get-Content -LiteralPath $stateFile -Raw | ConvertFrom-Json
        $port = [int]$state.port
        if ($port -ge 3000 -and $port -le 3010) { return $port }
    } catch { }
    return $null
}
function Test-Reader {
    $port = Get-ReaderPort
    if (-not $port) { return $null }
    try {
        $request = [Net.WebRequest]::Create("http://127.0.0.1:$port/api/health")
        $request.Timeout = 1200
        $request.Proxy = $null
        $response = $request.GetResponse()
        $ok = [int]$response.StatusCode -eq 200
        $response.Close()
        if ($ok) { return $port }
    } catch { }
    return $null
}

# ---------- start / stop ----------
function Invoke-Launcher([string]$extra, [bool]$openBrowser) {
    $psi = New-Object Diagnostics.ProcessStartInfo 'powershell.exe'
    $psi.Arguments = "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$startScript`" $extra"
    $psi.UseShellExecute = $false
    $psi.CreateNoWindow = $true
    if ($openBrowser) { [void]$psi.EnvironmentVariables.Remove('OMNIREADER_NO_BROWSER') }
    else { $psi.EnvironmentVariables['OMNIREADER_NO_BROWSER'] = '1' }
    return [Diagnostics.Process]::Start($psi)
}
function Open-Reader {
    $port = Test-Reader
    if ($port) { Start-Process "http://127.0.0.1:$port/" }
    else { Start-Reader $true }
}
function Start-Reader([bool]$openBrowser) {
    if (Test-Reader) { if ($openBrowser) { Open-Reader }; return }
    $script:starting = $true
    $script:openWhenReady = $openBrowser
    Update-Status
    [void](Invoke-Launcher '' $false)
    Write-Log 'Start requested'
}
function Stop-Reader {
    if (-not (Test-Reader)) { return }
    $script:stopping = $true
    Update-Status
    $p = Invoke-Launcher '-Stop' $false
    [void]$p.WaitForExit(15000)
    for ($i = 0; $i -lt 40 -and (Test-Reader); $i++) { Start-Sleep -Milliseconds 250 }
    $script:stopping = $false
    Write-Log 'Stopped'
    Update-Status
}
function Restart-Reader {
    Stop-Reader
    Start-Reader $false
    $script:restartNotice = $true
}

# ---------- start with Windows ----------
function New-Shortcut([string]$path, [string]$arguments) {
    $shell = New-Object -ComObject WScript.Shell
    $link = $shell.CreateShortcut($path)
    $link.TargetPath = Join-Path $env:WINDIR 'System32\wscript.exe'
    $link.Arguments = "`"$launcherVbs`" $arguments".Trim()
    $link.WorkingDirectory = $homeFolder
    $link.IconLocation = "$iconOn,0"
    $link.Description = 'Sekai'
    $link.Save()
}
function Set-StartWithWindows([bool]$on) {
    if ($on) { New-Shortcut $startupLink '/background' }
    elseif (Test-Path -LiteralPath $startupLink) { Remove-Item -LiteralPath $startupLink -Force }
}
# A Start menu entry and a desktop shortcut, made once on first run.
# The app was renamed from OmniReader to Sekai: old shortcuts are swapped for new ones once.
function Add-Shortcuts {
    $marker = Join-Path $data 'tray-shortcuts-created'
    $renamed = Join-Path $data 'tray-shortcuts-sekai'
    # If the folder was moved or renamed, point the existing Sekai shortcuts at this copy.
    try {
        $shell = New-Object -ComObject WScript.Shell
        foreach ($pair in @(@('Programs', ''), @('Desktop', ''), @('Startup', '/background'))) {
            $lnk = Join-Path ([Environment]::GetFolderPath($pair[0])) 'Sekai.lnk'
            if ((Test-Path -LiteralPath $lnk) -and ($shell.CreateShortcut($lnk).Arguments -notlike "*$launcherVbs*")) { New-Shortcut $lnk $pair[1] }
        }
    } catch { Write-Log "Shortcut refresh: $($_.Exception.Message)" }
    if (Test-Path -LiteralPath $renamed) { return }
    try {
        $firstRun = -not (Test-Path -LiteralPath $marker)
        foreach ($folder in 'Programs', 'Desktop') {
            $dir = [Environment]::GetFolderPath($folder)
            $old = Join-Path $dir 'OmniReader.lnk'
            $had = Test-Path -LiteralPath $old
            if ($had) { Remove-Item -LiteralPath $old -Force }
            if ($firstRun -or $had) { New-Shortcut (Join-Path $dir 'Sekai.lnk') '' }
        }
        $oldStartup = Join-Path ([Environment]::GetFolderPath('Startup')) 'OmniReader.lnk'
        if (Test-Path -LiteralPath $oldStartup) { Remove-Item -LiteralPath $oldStartup -Force; Set-StartWithWindows $true }
        New-Item -ItemType Directory -Path $data -Force | Out-Null
        Set-Content -LiteralPath $marker -Value (Get-Date -Format s)
        Set-Content -LiteralPath $renamed -Value (Get-Date -Format s)
    } catch { Write-Log "Shortcuts: $($_.Exception.Message)" }
}

# One-time tidy-up after the rename: old launchers and superseded bundle files go to the Recycle Bin.
function Remove-OldFiles {
    $marker = Join-Path $data 'tray-cleanup-1'
    if (Test-Path -LiteralPath $marker) { return }
    try {
        Add-Type -AssemblyName Microsoft.VisualBasic
        $old = @('OmniReader.vbs', 'Start OmniReader.vbs', 'Stop OmniReader.vbs', 'Rename folder to Sekai.vbs', 'app\scripts\move-folder.ps1',
            'app\dist\assets\AppUpdatePanel-C8zDA2nW.js', 'app\dist\assets\AppUpdatePanel-jacks01.js', 'app\dist\assets\PdfReader-D1jX9dOJ.js', 'app\dist\assets\PdfReader-jacks01.js',
            'app\dist\assets\index-DjGp3Qm5.js', 'app\dist\assets\index-DjGp3Qm5.js.bak', 'app\dist\assets\index-jacks01.js', 'app\dist\assets\index-jacks02.js', 'app\dist\assets\index-jacks03.js')
        foreach ($name in $old) {
            $path = Join-Path $homeFolder $name
            if (Test-Path -LiteralPath $path) { [Microsoft.VisualBasic.FileIO.FileSystem]::DeleteFile($path, 'OnlyErrorDialogs', 'SendToRecycleBin') }
        }
        Set-Content -LiteralPath $marker -Value (Get-Date -Format s)
        Write-Log 'Old files moved to the Recycle Bin'
    } catch { Write-Log "Tidy-up: $($_.Exception.Message)" }
}

# ---------- single instance ----------
$created = $false
$mutex = New-Object Threading.Mutex($true, 'Local\JacksOmniReaderTray', [ref]$created)
if (-not $created) {
    # The tray is already running: just open (or start) Sekai.
    if (-not $Background) {
        $port = Test-Reader
        if ($port) { Start-Process "http://127.0.0.1:$port/" } else { [void](Invoke-Launcher '' $true) }
    }
    exit 0
}

try {
    # ---------- tray icon and menu ----------
    $script:starting = $false; $script:stopping = $false; $script:openWhenReady = $false
    $script:restartNotice = $false; $script:wasRunning = $null; $script:startedAt = Get-Date
    $tray = New-Object System.Windows.Forms.NotifyIcon
    $tray.Icon = New-Object System.Drawing.Icon $iconOff
    $tray.Text = 'Sekai'
    $tray.Visible = $true

    $menu = New-Object System.Windows.Forms.ContextMenuStrip
    $title = $menu.Items.Add('Sekai'); $title.Enabled = $false
    [void]$menu.Items.Add((New-Object System.Windows.Forms.ToolStripSeparator))
    $openItem = $menu.Items.Add('Open Sekai')
    $openItem.Font = New-Object System.Drawing.Font($openItem.Font, [System.Drawing.FontStyle]::Bold)
    $startItem = $menu.Items.Add('Start')
    $restartItem = $menu.Items.Add('Restart')
    $stopItem = $menu.Items.Add('Stop')
    [void]$menu.Items.Add((New-Object System.Windows.Forms.ToolStripSeparator))
    $bootItem = New-Object System.Windows.Forms.ToolStripMenuItem 'Start with Windows'
    $bootItem.CheckOnClick = $true
    $bootItem.Checked = Test-Path -LiteralPath $startupLink
    [void]$menu.Items.Add($bootItem)
    $folderItem = $menu.Items.Add('Open Sekai folder')
    [void]$menu.Items.Add((New-Object System.Windows.Forms.ToolStripSeparator))
    $exitItem = $menu.Items.Add('Exit (stop Sekai)')
    $tray.ContextMenuStrip = $menu

    function Update-Status {
        $port = Test-Reader
        $running = [bool]$port
        if ($running) { $script:starting = $false }
        $label = if ($script:stopping) { 'stopping...' } elseif ($script:starting) { 'starting...' } elseif ($running) { "running on port $port" } else { 'stopped' }
        $title.Text = "Sekai: $label"
        $tray.Text = "Sekai: $label"
        $openItem.Enabled = -not $script:stopping
        $startItem.Enabled = -not $running -and -not $script:starting -and -not $script:stopping
        $restartItem.Enabled = $running -and -not $script:stopping
        $stopItem.Enabled = $running -and -not $script:stopping
        if ($running -ne $script:wasRunning) {
            $tray.Icon.Dispose()
            $tray.Icon = New-Object System.Drawing.Icon $(if ($running) { $iconOn } else { $iconOff })
            if ($running -and $script:wasRunning -eq $false) {
                $tray.ShowBalloonTip(3000, 'Sekai', $(if ($script:restartNotice) { 'Restarted and ready.' } else { 'Running. Right-click this icon for options.' }), 'Info')
                $script:restartNotice = $false
            }
            $script:wasRunning = $running
        }
        if ($running -and $script:openWhenReady) { $script:openWhenReady = $false; Start-Process "http://127.0.0.1:$port/" }
        # Give up the "starting" state if nothing came up in 3 minutes (first run installs packages).
        if ($script:starting -and ((Get-Date) - $script:startedAt).TotalMinutes -gt 3) { $script:starting = $false }
    }

    $openItem.add_Click({ Open-Reader })
    $tray.add_MouseDoubleClick({ param($s, $e) if ($e.Button -eq [System.Windows.Forms.MouseButtons]::Left) { Open-Reader } })
    $startItem.add_Click({ $script:startedAt = Get-Date; Start-Reader $true })
    $restartItem.add_Click({ $script:startedAt = Get-Date; Restart-Reader })
    $stopItem.add_Click({ Stop-Reader })
    $bootItem.add_Click({
        try { Set-StartWithWindows $bootItem.Checked }
        catch { $bootItem.Checked = -not $bootItem.Checked; [System.Windows.Forms.MessageBox]::Show($_.Exception.Message, 'Sekai') | Out-Null }
    })
    $folderItem.add_Click({ Start-Process explorer.exe "`"$homeFolder`"" })
    $exitItem.add_Click({
        Stop-Reader
        $timer.Stop()
        $tray.Visible = $false
        [System.Windows.Forms.Application]::Exit()
    })

    $timer = New-Object System.Windows.Forms.Timer
    $timer.Interval = 3000
    $timer.add_Tick({ Update-Status })
    $timer.Start()

    Add-Shortcuts
    Remove-OldFiles
    $bootItem.Checked = Test-Path -LiteralPath $startupLink
    Update-Status
    if (Test-Reader) { if (-not $Background) { Open-Reader } }
    else { Start-Reader (-not $Background) }

    [System.Windows.Forms.Application]::Run()
} catch {
    Write-Log $_.Exception.Message
    [System.Windows.Forms.MessageBox]::Show("The Sekai tray icon stopped: $($_.Exception.Message)", 'Sekai') | Out-Null
} finally {
    if ($tray) { $tray.Visible = $false; $tray.Dispose() }
    $mutex.ReleaseMutex()
    $mutex.Dispose()
}
