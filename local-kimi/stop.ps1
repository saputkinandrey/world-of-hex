param([switch]$SignalWorker, [switch]$ForceAfterTimeout)
$ErrorActionPreference = 'Stop'
$stateFile = "$PSScriptRoot/results/server.json"
if (!(Test-Path $stateFile)) { Write-Host 'No managed server.'; return }
if (!$SignalWorker) {
    # Console attachment is process-wide: never detach the caller's console.
    $workerArguments = @('-NoProfile', '-File', "`"$PSCommandPath`"", '-SignalWorker')
    if ($ForceAfterTimeout) { $workerArguments += '-ForceAfterTimeout' }
    $worker = Start-Process -FilePath (Get-Process -Id $PID).Path -ArgumentList $workerArguments `
        -WindowStyle Hidden -Wait -PassThru `
        -RedirectStandardOutput "$PSScriptRoot/results/stop.stdout.log" `
        -RedirectStandardError "$PSScriptRoot/results/stop.stderr.log"
    if ($worker.ExitCode -ne 0) {
        throw "Stop failed ($($worker.ExitCode)): $(Get-Content "$PSScriptRoot/results/stop.stderr.log" -Raw)"
    }
    Get-Content "$PSScriptRoot/results/stop.stdout.log" | Write-Host
    return
}
$state = Get-Content $stateFile -Raw | ConvertFrom-Json
$process = Get-Process -Id $state.pid -ErrorAction SilentlyContinue
if (!$process) { Remove-Item -LiteralPath $stateFile; Write-Host 'Server already stopped.'; return }
if ($process.StartTime.ToUniversalTime() -ne ([datetime]$state.started).ToUniversalTime() -or $process.Path -ne $state.executable) {
    throw 'PID identity mismatch; refusing to signal another process.'
}
if (!('KimiConsoleSignal' -as [type])) {
    Add-Type @'
using System;
using System.Runtime.InteropServices;
public static class KimiConsoleSignal {
    [DllImport("kernel32.dll", SetLastError=true)] public static extern bool FreeConsole();
    [DllImport("kernel32.dll", SetLastError=true)] public static extern bool AttachConsole(uint pid);
    [DllImport("kernel32.dll", SetLastError=true)] public static extern bool SetConsoleCtrlHandler(IntPtr handler, bool add);
    [DllImport("kernel32.dll", SetLastError=true)] public static extern bool GenerateConsoleCtrlEvent(uint signal, uint group);
}
'@
}
# Start-Process creates a separate hidden console. Signal that console only.
$null = [KimiConsoleSignal]::FreeConsole()
if (![KimiConsoleSignal]::AttachConsole($process.Id)) {
    throw "Cannot attach to managed server console: $([Runtime.InteropServices.Marshal]::GetLastWin32Error())"
}
try {
    $null = [KimiConsoleSignal]::SetConsoleCtrlHandler([IntPtr]::Zero, $true)
    if (![KimiConsoleSignal]::GenerateConsoleCtrlEvent(0, 0)) {
        throw "Cannot send CTRL_C: $([Runtime.InteropServices.Marshal]::GetLastWin32Error())"
    }
    if (!$process.WaitForExit(30000)) {
        if (!$ForceAfterTimeout) { throw 'Graceful shutdown timed out; server was not force killed.' }
        Write-Warning 'Graceful shutdown timed out; force stopping the verified managed process for memory safety.'
        Stop-Process -Id $process.Id
        $process.WaitForExit()
    }
} finally {
    $null = [KimiConsoleSignal]::FreeConsole()
    $null = [KimiConsoleSignal]::AttachConsole([uint32]::MaxValue)
}
Remove-Item -LiteralPath $stateFile
Write-Host 'Server stopped; process memory released.'
