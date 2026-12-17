' Sekai Discord: shows what you read and watch on your Sekai server as your Discord status,
' without running the whole of Sekai on this computer. Double-click to start it (it sits next to
' the clock). /background starts it quietly (used by "Start with Windows").
Option Explicit
Dim shell, files, folder, script, command, extra
Set shell = CreateObject("WScript.Shell")
Set files = CreateObject("Scripting.FileSystemObject")
folder = files.GetParentFolderName(WScript.ScriptFullName)
script = folder & "\app\scripts\discord-helper.ps1"
extra = ""
If WScript.Arguments.Count > 0 Then
  If LCase(WScript.Arguments(0)) = "/background" Then extra = " -Background"
End If
command = "powershell.exe -NoProfile -STA -ExecutionPolicy Bypass -WindowStyle Hidden -File """ & script & """" & extra
On Error Resume Next
shell.Run command, 0, False
If Err.Number <> 0 Then MsgBox "Sekai Discord could not open Windows PowerShell. Check Windows Security or your administrator's app restrictions.", 48, "Sekai Discord"
