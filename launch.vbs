Set shell = CreateObject("WScript.Shell")
scriptDir = CreateObject("Scripting.FileSystemObject").GetParentFolderName(WScript.ScriptFullName)
cmd = "powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -STA -File """ & scriptDir & "\launch.ps1"""
If WScript.Arguments.Count = 1 Then
  Set validKey = New RegExp
  validKey.Pattern = "^[A-Za-z0-9_-]{1,80}$"
  key = WScript.Arguments.Item(0)
  If Not validKey.Test(key) Then WScript.Quit 1
  cmd = cmd & " -ShortcutKey " & key
End If
shell.Run cmd, 0, False
