param(
  [Parameter(Mandatory = $true)][string]$ExePath,
  [Parameter(Mandatory = $true)][string]$LogFile
)

$ErrorActionPreference = 'Stop'

$cs = @"
using System;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using Microsoft.Win32.SafeHandles;

public static class AgyConPtyRunner {
  [StructLayout(LayoutKind.Sequential)]
  private struct COORD {
    public short X;
    public short Y;
  }

  [StructLayout(LayoutKind.Sequential)]
  private struct STARTUPINFOEX {
    public STARTUPINFO StartupInfo;
    public IntPtr lpAttributeList;
  }

  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
  private struct STARTUPINFO {
    public int cb;
    public string lpReserved;
    public string lpDesktop;
    public string lpTitle;
    public int dwX;
    public int dwY;
    public int dwXSize;
    public int dwYSize;
    public int dwXCountChars;
    public int dwYCountChars;
    public int dwFillAttribute;
    public int dwFlags;
    public short wShowWindow;
    public short cbReserved2;
    public IntPtr lpReserved2;
    public IntPtr hStdInput;
    public IntPtr hStdOutput;
    public IntPtr hStdError;
  }

  [StructLayout(LayoutKind.Sequential)]
  private struct PROCESS_INFORMATION {
    public IntPtr hProcess;
    public IntPtr hThread;
    public int dwProcessId;
    public int dwThreadId;
  }

  private const uint EXTENDED_STARTUPINFO_PRESENT = 0x00080000;
  private const int STARTF_USESTDHANDLES = 0x00000100;
  private static readonly IntPtr PROC_THREAD_ATTRIBUTE_PSEUDOCONSOLE = (IntPtr)0x00020016;

  [DllImport("kernel32.dll", SetLastError = true)]
  private static extern bool CreatePipe(out SafeFileHandle hReadPipe, out SafeFileHandle hWritePipe, IntPtr lpPipeAttributes, int nSize);

  [DllImport("kernel32.dll", SetLastError = true)]
  private static extern int CreatePseudoConsole(COORD size, SafeFileHandle hInput, SafeFileHandle hOutput, uint dwFlags, out IntPtr phPC);

  [DllImport("kernel32.dll", SetLastError = true)]
  private static extern void ClosePseudoConsole(IntPtr hPC);

  [DllImport("kernel32.dll", SetLastError = true)]
  private static extern bool InitializeProcThreadAttributeList(IntPtr lpAttributeList, int dwAttributeCount, int dwFlags, ref IntPtr lpSize);

  [DllImport("kernel32.dll", SetLastError = true)]
  private static extern bool UpdateProcThreadAttribute(IntPtr lpAttributeList, uint dwFlags, IntPtr Attribute, IntPtr lpValue, IntPtr cbSize, IntPtr lpPreviousValue, IntPtr lpReturnSize);

  [DllImport("kernel32.dll", SetLastError = true)]
  private static extern void DeleteProcThreadAttributeList(IntPtr lpAttributeList);

  [DllImport("kernel32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
  private static extern bool CreateProcessW(
    string lpApplicationName,
    string lpCommandLine,
    IntPtr lpProcessAttributes,
    IntPtr lpThreadAttributes,
    bool bInheritHandles,
    uint dwCreationFlags,
    IntPtr lpEnvironment,
    string lpCurrentDirectory,
    ref STARTUPINFOEX lpStartupInfo,
    out PROCESS_INFORMATION lpProcessInformation
  );

  [DllImport("kernel32.dll", SetLastError = true)]
  private static extern uint WaitForSingleObject(IntPtr hHandle, uint dwMilliseconds);

  [DllImport("kernel32.dll", SetLastError = true)]
  private static extern bool TerminateProcess(IntPtr hProcess, uint uExitCode);

  [DllImport("kernel32.dll", SetLastError = true)]
  private static extern bool CloseHandle(IntPtr hObject);

  [DllImport("kernel32.dll", SetLastError = true)]
  private static extern bool GetExitCodeProcess(IntPtr hProcess, out uint lpExitCode);

  private static readonly Regex AnsiRe = new Regex(
    @"\x1B(?:\[[0-9;?]*[ -/]*[@-~]|\][^\x07\x1B]*(?:\x07|\x1B\\)|[()][A-Za-z0-9]|[@-Z\\-_])",
    RegexOptions.Compiled
  );

  public static int Run(string exePath, string logFile) {
    SafeFileHandle inR = null, inW = null, outR = null, outW = null;
    IntPtr hPC = IntPtr.Zero;
    IntPtr attrList = IntPtr.Zero;
    var pi = new PROCESS_INFORMATION();
    FileStream fsOut = null;
    FileStream fsIn = null;

    try {
      if (!CreatePipe(out inR, out inW, IntPtr.Zero, 0)) throw new Exception("CreatePipe(in) failed");
      if (!CreatePipe(out outR, out outW, IntPtr.Zero, 0)) throw new Exception("CreatePipe(out) failed");

      int hr = CreatePseudoConsole(new COORD { X = 500, Y = 40 }, inR, outW, 0, out hPC);
      if (hr != 0) throw new Exception("CreatePseudoConsole failed hr=" + hr);

      IntPtr lpSize = IntPtr.Zero;
      InitializeProcThreadAttributeList(IntPtr.Zero, 1, 0, ref lpSize);
      attrList = Marshal.AllocHGlobal(lpSize);
      if (!InitializeProcThreadAttributeList(attrList, 1, 0, ref lpSize)) throw new Exception("InitializeProcThreadAttributeList failed");
      if (!UpdateProcThreadAttribute(attrList, 0, PROC_THREAD_ATTRIBUTE_PSEUDOCONSOLE, hPC, (IntPtr)IntPtr.Size, IntPtr.Zero, IntPtr.Zero)) {
        throw new Exception("UpdateProcThreadAttribute failed");
      }

      var si = new STARTUPINFOEX();
      si.StartupInfo.cb = Marshal.SizeOf(typeof(STARTUPINFOEX));
      si.StartupInfo.dwFlags = STARTF_USESTDHANDLES;
      si.lpAttributeList = attrList;

      string cmdLine = "\"" + exePath.Replace("\"", "\\\"") + "\" -p=/usage --print-timeout=0s --log-file=\"" + logFile.Replace("\"", "\\\"") + "\"";
      bool ok = CreateProcessW(
        null,
        cmdLine,
        IntPtr.Zero,
        IntPtr.Zero,
        false,
        EXTENDED_STARTUPINFO_PRESENT,
        IntPtr.Zero,
        Path.GetTempPath(),
        ref si,
        out pi
      );
      if (!ok) throw new Exception("CreateProcessW failed err=" + Marshal.GetLastWin32Error());

      inR.Dispose(); inR = null;
      outW.Dispose(); outW = null;

      fsOut = new FileStream(outR, FileAccess.Read);
      fsIn = new FileStream(inW, FileAccess.Write);
      var stdOut = Console.OpenStandardOutput();
      var utf8 = new UTF8Encoding(false);
      var cancelRequested = 0;

      var outThread = new Thread(() => {
        byte[] buf = new byte[4096];
        try {
          int n;
          while ((n = fsOut.Read(buf, 0, buf.Length)) > 0) {
            string chunk = Encoding.UTF8.GetString(buf, 0, n);
            string clean = AnsiRe.Replace(chunk, "");
            if (clean.Length > 0) {
              byte[] outBytes = utf8.GetBytes(clean);
              lock (stdOut) {
                stdOut.Write(outBytes, 0, outBytes.Length);
                stdOut.Flush();
              }
            }
          }
        } catch {}
      });
      outThread.IsBackground = true;
      outThread.Start();

      var inThread = new Thread(() => {
        try {
          using (var reader = new StreamReader(Console.OpenStandardInput(), Encoding.UTF8, false, 1024, true)) {
            string line;
            while ((line = reader.ReadLine()) != null) {
              if (line == "__AGY_CANCEL__") {
                Interlocked.Exchange(ref cancelRequested, 1);
                try { TerminateProcess(pi.hProcess, 1); } catch {}
                break;
              }
              string trimmed = line.Trim();
              if (trimmed.Length > 0) {
                byte[] data = utf8.GetBytes(trimmed + "\r");
                fsIn.Write(data, 0, data.Length);
                fsIn.Flush();
              }
            }
          }
        } catch {}
      });
      inThread.IsBackground = true;
      inThread.Start();

      WaitForSingleObject(pi.hProcess, 0xFFFFFFFF);
      uint exitCode = 1;
      GetExitCodeProcess(pi.hProcess, out exitCode);

      try { ClosePseudoConsole(hPC); hPC = IntPtr.Zero; } catch {}
      try { outThread.Join(1200); } catch {}

      if (Interlocked.CompareExchange(ref cancelRequested, 0, 0) == 1) {
        return 130;
      }
      return (int)exitCode;
    } finally {
      if (pi.hProcess != IntPtr.Zero) {
        uint ec = 0;
        if (GetExitCodeProcess(pi.hProcess, out ec) && ec == 259) {
          try { TerminateProcess(pi.hProcess, 1); } catch {}
        }
        CloseHandle(pi.hProcess);
      }
      if (pi.hThread != IntPtr.Zero) CloseHandle(pi.hThread);
      if (hPC != IntPtr.Zero) { try { ClosePseudoConsole(hPC); } catch {} }
      if (attrList != IntPtr.Zero) {
        try { DeleteProcThreadAttributeList(attrList); } catch {}
        Marshal.FreeHGlobal(attrList);
      }
      if (fsIn != null) { try { fsIn.Dispose(); } catch {} }
      if (fsOut != null) { try { fsOut.Dispose(); } catch {} }
      if (inR != null) { try { inR.Dispose(); } catch {} }
      if (outW != null) { try { outW.Dispose(); } catch {} }
    }
  }
}
"@

$dllPath = Join-Path ([IO.Path]::GetTempPath()) 'AgyConPtyRunner.v2.dll'
if (-not ('AgyConPtyRunner' -as [type])) {
  $loaded = $false
  if (Test-Path -LiteralPath $dllPath) {
    try {
      Add-Type -Path $dllPath -ErrorAction Stop
      $loaded = $true
    } catch {
      $loaded = $false
    }
  }
  if (-not $loaded) {
    $tmpDll = Join-Path ([IO.Path]::GetTempPath()) ("AgyConPtyRunner.$PID.$([Guid]::NewGuid().ToString('N')).dll")
    try {
      Add-Type -TypeDefinition $cs -OutputAssembly $tmpDll -ErrorAction Stop
      try {
        if (Test-Path -LiteralPath $dllPath) {
          [IO.File]::Replace($tmpDll, $dllPath, [System.Management.Automation.Language.NullString]::Value)
        } else {
          [IO.File]::Move($tmpDll, $dllPath)
        }
        Add-Type -Path $dllPath -ErrorAction Stop
      } catch {
        Add-Type -Path $tmpDll -ErrorAction Stop
      }
    } catch {
      if (Test-Path -LiteralPath $tmpDll) { Remove-Item -LiteralPath $tmpDll -Force -ErrorAction SilentlyContinue }
      Add-Type -TypeDefinition $cs -ErrorAction Stop
    }
  }
}
$code = [AgyConPtyRunner]::Run($ExePath, $LogFile)
exit $code
