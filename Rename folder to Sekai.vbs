' Sekai: renames this folder to "Sekai" (C:\...\Downloads\OmniReader-v3.0.8\OmniReader-v3.0.8 becomes C:\...\Downloads\Sekai).
' Stops Sekai first, then starts it again from the new folder; shortcuts follow automatically.
Option Explicit
Dim shell, files, folder, parent, target, temp, script
Set shell = CreateObject("WScript.Shell")
Set files = CreateObject("Scripting.FileSystemObject")
folder = files.GetParentFolderName(WScript.ScriptFullName)
parent = files.GetParentFolderName(folder)
' The ZIP unpacked into a folder inside a folder of the same name: replace both.
If LCase(files.GetFileName(parent)) = LCase(files.GetFileName(folder)) Then parent = files.GetParentFolderName(parent)
target = parent & "\Sekai"
If LCase(folder) = LCase(target) Then
  MsgBox "This folder is already called Sekai.", 64, "Sekai"
  WScript.Quit
End If
If MsgBox("Move Sekai to:" & vbCrLf & target & vbCrLf & vbCrLf & "Sekai will close for a few seconds and open again from there. Your library and settings come with it.", 49, "Sekai") <> 1 Then WScript.Quit
temp = shell.ExpandEnvironmentStrings("%TEMP%")
script = temp & "\sekai-move-folder.ps1"
files.CopyFile folder & "\app\scripts\move-folder.ps1", script, True
shell.CurrentDirectory = temp
shell.Run "powershell.exe -NoProfile -STA -ExecutionPolicy Bypass -WindowStyle Hidden -File """ & script & """ -Old """ & folder & """ -New """ & target & """", 0, False
