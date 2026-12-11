Option Explicit
Dim shell, files, folder, script, command
Set shell = CreateObject("WScript.Shell")
Set files = CreateObject("Scripting.FileSystemObject")
folder = files.GetParentFolderName(WScript.ScriptFullName)
script = folder & "\scripts\start-windows.ps1"
If files.FileExists(folder & "\app\packaged.json") Then script = folder & "\app\scripts\start-windows.ps1"
command = "powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File """ & script & """" & " -Stop"
On Error Resume Next
shell.Run command, 0, False
If Err.Number <> 0 Then MsgBox "OmniReader could not open Windows PowerShell. Check Windows Security or your administrator's app restrictions.", 48, "OmniReader"
