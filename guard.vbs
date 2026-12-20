Set shell = CreateObject("WScript.Shell")
scriptDir = CreateObject("Scripting.FileSystemObject").GetParentFolderName(WScript.ScriptFullName)
cmd = "powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -STA -File """ & scriptDir & "\guard.ps1"""
If WScript.Arguments.Count = 1 Then
  arg = WScript.Arguments.Item(0)
  If arg = "-SkipInitialRunning" Then
    cmd = cmd & " -SkipInitialRunning"
  End If
End If
shell.Run cmd, 0, False
