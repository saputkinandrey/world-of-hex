function Initialize-KimiPowerRequest {
    if ('KimiPowerRequest' -as [type]) { return }
    Add-Type @'
using System;
using System.ComponentModel;
using System.Runtime.InteropServices;
public sealed class KimiPowerRequest : IDisposable {
    [StructLayout(LayoutKind.Sequential)] private struct PowerStatus {
        public byte acLineStatus, batteryFlag, batteryPercent, systemFlag;
        public uint batteryLifeSeconds, batteryFullLifeSeconds;
    }
    [DllImport("kernel32.dll", SetLastError=true)] private static extern bool GetSystemPowerStatus(out PowerStatus status);
    public static int AcLineStatus() {
        PowerStatus status;
        if (!GetSystemPowerStatus(out status)) throw new Win32Exception(Marshal.GetLastWin32Error());
        return status.acLineStatus;
    }
    [StructLayout(LayoutKind.Sequential, CharSet=CharSet.Unicode)]
    private struct ReasonContext {
        public uint version, flags;
        [MarshalAs(UnmanagedType.LPWStr)] public string reason;
    }
    [DllImport("kernel32.dll", SetLastError=true)] private static extern IntPtr PowerCreateRequest(ref ReasonContext context);
    [DllImport("kernel32.dll", SetLastError=true)] private static extern bool PowerSetRequest(IntPtr handle, int kind);
    [DllImport("kernel32.dll", SetLastError=true)] private static extern bool PowerClearRequest(IntPtr handle, int kind);
    [DllImport("kernel32.dll", SetLastError=true)] private static extern bool CloseHandle(IntPtr handle);
    private IntPtr handle;
    private bool systemRequired, executionRequired;
    public KimiPowerRequest(string reason) {
        var context = new ReasonContext { version=0, flags=1, reason=reason };
        handle = PowerCreateRequest(ref context);
        if (handle == new IntPtr(-1)) { handle=IntPtr.Zero; throw new Win32Exception(Marshal.GetLastWin32Error()); }
        try {
            if (!PowerSetRequest(handle, 1)) throw new Win32Exception(Marshal.GetLastWin32Error());
            systemRequired=true;
            if (!PowerSetRequest(handle, 3)) throw new Win32Exception(Marshal.GetLastWin32Error());
            executionRequired=true;
        } catch { Dispose(); throw; }
    }
    public void Dispose() {
        if (handle == IntPtr.Zero) return;
        try {
            if (executionRequired && !PowerClearRequest(handle, 3)) throw new Win32Exception(Marshal.GetLastWin32Error());
            if (systemRequired && !PowerClearRequest(handle, 1)) throw new Win32Exception(Marshal.GetLastWin32Error());
        } finally { CloseHandle(handle); handle=IntPtr.Zero; }
    }
}
'@
}
