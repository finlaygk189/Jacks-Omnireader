# Sekai Discord helper: shows what you read and watch on your Sekai server as your Discord status,
# without running the whole of Sekai on this computer. Discord only lets apps on the same computer set
# your status, so this small tray app asks your server what you're doing (through the bridge link) and
# passes it to the Discord app here. Launched by "Sekai Discord.vbs" in the main folder.
# If the full Sekai is running on this computer it handles your status itself, and this stays quiet.
param([switch]$Background)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
Add-Type -AssemblyName Microsoft.VisualBasic
[System.Windows.Forms.Application]::EnableVisualStyles()

$app = Split-Path $PSScriptRoot -Parent
$homeFolder = Split-Path $app -Parent
$data = Join-Path $homeFolder 'data'
$configFile = Join-Path $data 'discord.json'
$launcherVbs = Join-Path $homeFolder 'Sekai Discord.vbs'
$iconOn = Join-Path $app 'dist\icons\omnireader.ico'
$iconOff = Join-Path $app 'dist\icons\omnireader-stopped.ico'
$startupLink = Join-Path ([Environment]::GetFolderPath('Startup')) 'Sekai Discord.lnk'
$utf8 = New-Object System.Text.UTF8Encoding($false)

function Write-Log([string]$message) {
    try {
        New-Item -ItemType Directory -Path $data -Force | Out-Null
        Add-Content -LiteralPath (Join-Path $data 'discord-helper.log') -Value ("{0} {1}" -f (Get-Date -Format s), $message)
    } catch { }
}

# ---------- settings (shared with Sekai: data\discord.json) ----------
function Read-Config {
    try { if (Test-Path -LiteralPath $configFile) { return (Get-Content -LiteralPath $configFile -Raw -Encoding UTF8 | ConvertFrom-Json) } } catch { }
    return [pscustomobject]@{}
}
function Save-BridgeLink([string]$link) {
    $m = [regex]::Match($link.Trim(), '^(https://[a-z0-9.-]+(?::\d{2,5})?)/?#sekai-bridge=([a-f0-9]{64})$', 'IgnoreCase')
    if (-not $m.Success) { throw "That isn't a bridge link. On your server open Settings, Discord, Get bridge link, and copy it." }
    $c = Read-Config
    $c | Add-Member -NotePropertyName bridgeUrl -NotePropertyValue $m.Groups[1].Value.ToLower() -Force
    $c | Add-Member -NotePropertyName bridgeToken -NotePropertyValue $m.Groups[2].Value.ToLower() -Force
    New-Item -ItemType Directory -Path $data -Force | Out-Null
    $tmp = "$configFile.tmp"
    [System.IO.File]::WriteAllText($tmp, ($c | ConvertTo-Json -Depth 5 -Compress), $utf8)
    Move-Item -LiteralPath $tmp -Destination $configFile -Force
}

# ---------- is the full Sekai running here? ----------
function Test-LocalSekai {
    $port = 3000
    try {
        $state = Join-Path $data 'launcher-state.json'
        if (Test-Path -LiteralPath $state) { $p = (Get-Content -LiteralPath $state -Raw | ConvertFrom-Json).port; if ($p) { $port = [int]$p } }
    } catch { }
    try {
        $r = Invoke-WebRequest -UseBasicParsing -Uri "http://127.0.0.1:$port/api/health" -TimeoutSec 2
        return $r.StatusCode -eq 200
    } catch { return $false }
}

# ---------- Discord's local pipe ----------
$script:pipe = $null
function Close-Pipe { try { if ($script:pipe) { $script:pipe.Dispose() } } catch { }; $script:pipe = $null }
function Send-Frame([int]$op, $payload) {
    $json = $utf8.GetBytes(($payload | ConvertTo-Json -Depth 8 -Compress))
    $head = New-Object byte[] 8
    [BitConverter]::GetBytes([int32]$op).CopyTo($head, 0)
    [BitConverter]::GetBytes([int32]$json.Length).CopyTo($head, 4)
    $script:pipe.Write($head, 0, 8)
    $script:pipe.Write($json, 0, $json.Length)
    $script:pipe.Flush()
}
function Read-Exactly([int]$count, [int]$ms) {
    $buf = New-Object byte[] $count
    $got = 0
    while ($got -lt $count) {
        $task = $script:pipe.ReadAsync($buf, $got, $count - $got)
        if (-not $task.Wait($ms)) { throw "Discord didn't answer." }
        if ($task.Result -le 0) { throw 'Discord closed the connection.' }
        $got += $task.Result
    }
    return $buf
}
function Read-Frame([int]$ms = 4000) {
    $head = Read-Exactly 8 $ms
    $op = [BitConverter]::ToInt32($head, 0)
    $len = [BitConverter]::ToInt32($head, 4)
    $body = if ($len -gt 0) { $utf8.GetString((Read-Exactly $len $ms)) } else { '' }
    return @{ op = $op; data = $(try { $body | ConvertFrom-Json } catch { $null }) }
}
function Connect-Discord([string]$appId) {
    if ($script:pipe -and $script:pipe.IsConnected) { return }
    Close-Pipe
    for ($n = 0; $n -lt 10; $n++) {
        $p = New-Object System.IO.Pipes.NamedPipeClientStream('.', "discord-ipc-$n", [System.IO.Pipes.PipeDirection]::InOut, [System.IO.Pipes.PipeOptions]::Asynchronous)
        try { $p.Connect(250); $script:pipe = $p; break } catch { $p.Dispose() }
    }
    if (-not $script:pipe) { throw "Discord isn't open on this computer." }
    Send-Frame 0 @{ v = 1; client_id = $appId }
    $ready = Read-Frame
    if ($ready.op -eq 2) { Close-Pipe; throw "Discord refused the connection: $($ready.data.message)" }
    if ($ready.data.evt -ne 'READY') { Close-Pipe; throw "Discord didn't get ready." }
}
function Set-Activity($activity) {
    Send-Frame 1 @{ cmd = 'SET_ACTIVITY'; args = @{ pid = $PID; activity = $activity }; nonce = [guid]::NewGuid().ToString() }
    $reply = Read-Frame
    if ($reply.op -eq 2) { Close-Pipe; throw 'Discord closed the connection.' }
    if ($reply.data.evt -eq 'ERROR') { throw "Discord refused the status: $($reply.data.data.message)" }
}

# ---------- one check: ask the server, pass it on ----------
$script:sent = $null          # JSON of the activity Discord is showing for us
$script:status = 'Starting...'
$script:showing = $false
function Clear-Ours {
    if ($script:pipe) { try { if ($script:sent -and $script:sent -ne 'null') { Set-Activity $null } } catch { }; Close-Pipe }
    $script:sent = $null
}
function Invoke-Check {
    $c = Read-Config
    if (-not $c.bridgeUrl -or -not $c.bridgeToken) { Clear-Ours; $script:showing = $false; $script:status = 'No bridge link yet: right-click, Paste bridge link'; return }
    if (Test-LocalSekai) { Clear-Ours; $script:showing = $false; $script:status = 'Sekai is running here, so it shows your status'; return }
    try {
        $r = Invoke-WebRequest -UseBasicParsing -Uri "$($c.bridgeUrl)/api/discord/bridge" -Headers @{ Authorization = "Bearer $($c.bridgeToken)" } -TimeoutSec 10
        $answer = $r.Content | ConvertFrom-Json
    } catch {
        $code = 0
        if ($_.Exception.Response) { try { $code = [int]$_.Exception.Response.StatusCode } catch { } }
        $script:status = if ($code -eq 401) { "The server didn't accept the bridge link: get a new one" } elseif ($code) { "Your server answered $code" } else { "Can't reach your server. Is Tailscale on?" }
        Clear-Ours; $script:showing = $false
        return
    }
    $appId = if ($c.appId) { [string]$c.appId } else { [string]$answer.appId }
    if (-not $appId) { $script:status = 'Add your Discord Application ID in Sekai on your server (Settings, Discord)'; Clear-Ours; return }
    $activity = $answer.activity
    $json = if ($activity) { $activity | ConvertTo-Json -Depth 8 -Compress } else { 'null' }
    try {
        $fresh = -not ($script:pipe -and $script:pipe.IsConnected)
        if ($fresh -and -not $activity) { $script:status = 'Connected. Nothing playing or open right now'; $script:showing = $false; return }
        Connect-Discord $appId
        if ($fresh -or $json -ne $script:sent) { Set-Activity $activity; $script:sent = $json }
        $script:showing = [bool]$activity
        $script:status = if ($activity) { "Showing: $($activity.details)$(if ($activity.state) { ', ' + $activity.state })" } else { 'Connected. Nothing playing or open right now' }
    } catch {
        Close-Pipe; $script:sent = $null; $script:showing = $false
        $script:status = $_.Exception.Message
    }
}

# ---------- start with Windows ----------
function Set-StartWithWindows([bool]$on) {
    if ($on) {
        $shell = New-Object -ComObject WScript.Shell
        $link = $shell.CreateShortcut($startupLink)
        $link.TargetPath = Join-Path $env:WINDIR 'System32\wscript.exe'
        $link.Arguments = "`"$launcherVbs`" /background"
        $link.WorkingDirectory = $homeFolder
        $link.IconLocation = "$iconOn,0"
        $link.Description = 'Sekai Discord status'
        $link.Save()
    } elseif (Test-Path -LiteralPath $startupLink) { Remove-Item -LiteralPath $startupLink -Force }
}

# ---------- tray ----------
$mutex = New-Object System.Threading.Mutex($false, 'Local\SekaiDiscordHelper')
if (-not $mutex.WaitOne(0)) {
    if (-not $Background) { [System.Windows.Forms.MessageBox]::Show('The Sekai Discord helper is already running. Look for its icon next to the clock.', 'Sekai Discord') | Out-Null }
    exit
}
$tray = $null
try {
    $tray = New-Object System.Windows.Forms.NotifyIcon
    $tray.Icon = New-Object System.Drawing.Icon $iconOff
    $tray.Text = 'Sekai Discord'
    $tray.Visible = $true
    $menu = New-Object System.Windows.Forms.ContextMenuStrip
    $title = $menu.Items.Add('Sekai Discord')
    $title.Enabled = $false
    [void]$menu.Items.Add((New-Object System.Windows.Forms.ToolStripSeparator))
    $pasteItem = $menu.Items.Add('Paste bridge link...')
    $checkItem = $menu.Items.Add('Check now')
    $bootItem = New-Object System.Windows.Forms.ToolStripMenuItem 'Start with Windows'
    $bootItem.CheckOnClick = $true
    [void]$menu.Items.Add($bootItem)
    [void]$menu.Items.Add((New-Object System.Windows.Forms.ToolStripSeparator))
    $exitItem = $menu.Items.Add('Exit')
    $tray.ContextMenuStrip = $menu

    $script:wasShowing = $false
    function Update-Tray {
        $text = $script:status
        $title.Text = $text
        $tray.Text = ('Sekai Discord: ' + $text).Substring(0, [Math]::Min(63, ('Sekai Discord: ' + $text).Length))
        if ($script:showing -ne $script:wasShowing) {
            $tray.Icon.Dispose()
            $tray.Icon = New-Object System.Drawing.Icon $(if ($script:showing) { $iconOn } else { $iconOff })
            $script:wasShowing = $script:showing
        }
    }
    function Invoke-Tick { try { Invoke-Check } catch { $script:status = $_.Exception.Message; Write-Log $_.Exception.Message }; Update-Tray }

    $pasteItem.add_Click({
        $clip = ''
        try { $clip = [System.Windows.Forms.Clipboard]::GetText() } catch { }
        $default = if ($clip -match '#sekai-bridge=') { $clip.Trim() } else { '' }
        $link = [Microsoft.VisualBasic.Interaction]::InputBox("Paste the bridge link from your server (Settings, Discord, Get bridge link).", 'Sekai Discord', $default)
        if (-not $link) { return }
        try { Save-BridgeLink $link; $tray.ShowBalloonTip(3000, 'Sekai Discord', 'Saved. Your status will follow your server.', 'Info'); Invoke-Tick }
        catch { [System.Windows.Forms.MessageBox]::Show($_.Exception.Message, 'Sekai Discord') | Out-Null }
    })
    $checkItem.add_Click({ Invoke-Tick })
    $bootItem.add_Click({
        try { Set-StartWithWindows $bootItem.Checked }
        catch { $bootItem.Checked = -not $bootItem.Checked; [System.Windows.Forms.MessageBox]::Show($_.Exception.Message, 'Sekai Discord') | Out-Null }
    })
    $exitItem.add_Click({
        $timer.Stop()
        Clear-Ours
        $tray.Visible = $false
        [System.Windows.Forms.Application]::Exit()
    })

    $timer = New-Object System.Windows.Forms.Timer
    $timer.Interval = 15000
    $timer.add_Tick({ Invoke-Tick })
    $timer.Start()

    # First run: start with Windows by default, and ask for the bridge link if there isn't one.
    $marker = Join-Path $data 'discord-helper-setup'
    if (-not (Test-Path -LiteralPath $marker)) {
        try { Set-StartWithWindows $true; New-Item -ItemType Directory -Path $data -Force | Out-Null; Set-Content -LiteralPath $marker -Value (Get-Date -Format s) } catch { Write-Log "Startup shortcut: $($_.Exception.Message)" }
    }
    $bootItem.Checked = Test-Path -LiteralPath $startupLink
    $c = Read-Config
    if (-not $c.bridgeUrl -and -not $Background) { $pasteItem.PerformClick() }
    Invoke-Tick
    if (-not $Background) { $tray.ShowBalloonTip(4000, 'Sekai Discord', "$($script:status). Right-click this icon for options.", 'Info') }

    [System.Windows.Forms.Application]::Run()
} catch {
    Write-Log $_.Exception.Message
    [System.Windows.Forms.MessageBox]::Show("Sekai Discord stopped: $($_.Exception.Message)", 'Sekai Discord') | Out-Null
} finally {
    Clear-Ours
    if ($tray) { $tray.Visible = $false; $tray.Dispose() }
    $mutex.ReleaseMutex()
    $mutex.Dispose()
}
