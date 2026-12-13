# Sekai: moves the app folder to a new place (run from %TEMP% by "Rename folder to Sekai.vbs").
# Stops Sekai and its tray icon, moves the folder, removes the empty old outer folder,
# then starts Sekai from the new place (the tray repoints the shortcuts).
param([Parameter(Mandatory)][string]$Old, [Parameter(Mandatory)][string]$New)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms
try {
    if (Test-Path -LiteralPath $New) { throw "A folder called $New already exists. Rename or move it, then try again." }
    # Stop Sekai the normal way.
    $stop = Join-Path $Old 'app\scripts\start-windows.ps1'
    $p = Start-Process powershell.exe -ArgumentList @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-File', "`"$stop`"", '-Stop') -WorkingDirectory $env:TEMP -WindowStyle Hidden -PassThru
    [void]$p.WaitForExit(30000)
    # Close the tray icon and anything else still running from the old folder.
    Get-CimInstance Win32_Process | Where-Object {
        $_.ProcessId -ne $PID -and $_.Name -in @('powershell.exe', 'pwsh.exe', 'node.exe', 'java.exe', 'javaw.exe', 'wscript.exe', 'cscript.exe') -and
        ($_.ExecutablePath -like "$Old\*" -or $_.CommandLine -like "*$Old*")
    } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
    Start-Sleep -Seconds 2
    for ($i = 0; ; $i++) {
        try { Move-Item -LiteralPath $Old -Destination $New; break }
        catch { if ($i -ge 9) { throw "Windows is still using a file in the folder (close any File Explorer or command windows open there). $($_.Exception.Message)" }; Start-Sleep -Seconds 2 }
    }
    $parent = Split-Path -Parent $Old
    if ((Split-Path -Leaf $parent) -eq (Split-Path -Leaf $Old) -and -not (Get-ChildItem -LiteralPath $parent -Force)) { Remove-Item -LiteralPath $parent }
    Start-Process wscript.exe -ArgumentList "`"$(Join-Path $New 'Sekai.vbs')`"" -WorkingDirectory $New
} catch {
    [System.Windows.Forms.MessageBox]::Show("Sekai's folder couldn't be moved: $($_.Exception.Message)`r`n`r`nOpen Sekai.vbs to start Sekai again from where it is.", 'Sekai') | Out-Null
}
