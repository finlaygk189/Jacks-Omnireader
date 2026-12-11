' Jacks-Omnireader: opens OmniReader with its tray icon (next to the clock).
' Double-click to start OmniReader and open it. Add /background to start without opening
' a browser window (used by "Start with Windows").
Option Explicit
Dim shell, files, folder, script, command, extra
Set shell = CreateObject("WScript.Shell")
Set files = CreateObject("Scripting.FileSystemObject")
folder = files.GetParentFolderName(WScript.ScriptFullName)
script = folder & "\app\scripts\tray.ps1"
extra = ""
If WScript.Arguments.Count > 0 Then
  If LCase(WScript.Arguments(0)) = "/background" Then extra = " -Background"
End If
command = "powershell.exe -NoProfile -STA -ExecutionPolicy Bypass -WindowStyle Hidden -File """ & script & """" & extra
On Error Resume Next
shell.Run command, 0, False
If Err.Number <> 0 Then MsgBox "OmniReader could not open Windows PowerShell. Check Windows Security or your administrator's app restrictions.", 48, "OmniReader"
