param(
    [ValidateSet('cpu-moe', 'hybrid', 'standard')][string]$Mode,
    [int]$Context,
    [int]$Threads,
    [int]$GpuLayers = -1,
    [int]$CpuMoeLayers = -1,
    [int]$MoeCacheMiB = -1,
    [switch]$Diagnostic,
    [switch]$NoBrowser,
    [switch]$NoWait
)
$ErrorActionPreference = 'Stop'
if ($Diagnostic -and $NoWait) { throw '-Diagnostic requires the foreground monitor; omit -NoWait.' }
$config = Get-Content "$PSScriptRoot/config.json" -Raw | ConvertFrom-Json
if (!$Mode) { $Mode = $config.mode }
if (!$Context) { $Context = $config.context }
if (!$Threads) { $Threads = $config.threads }
if ($GpuLayers -lt 0) { $GpuLayers = $config.gpuLayers }
if ($CpuMoeLayers -lt 0) { $CpuMoeLayers = $config.cpuMoeLayers }
if ($MoeCacheMiB -lt 0) { $MoeCacheMiB = $config.moeCacheMiB }
$stateFile = "$PSScriptRoot/results/server.json"
$launcherLog = "$PSScriptRoot/results/launcher.events.log"
if (Test-Path $stateFile) {
    $old = Get-Content $stateFile -Raw | ConvertFrom-Json
    $existing = Get-Process -Id $old.pid -ErrorAction SilentlyContinue
    if ($existing -and $existing.StartTime.ToUniversalTime() -eq ([datetime]$old.started).ToUniversalTime()) {
        throw 'Server is already running. Run ./stop.ps1 first.'
    }
}
$listener = [System.Net.Sockets.TcpListener]::new([System.Net.IPAddress]::Loopback, $config.port)
try { $listener.Start() } finally { $listener.Stop() }
$server = Get-ChildItem "$PSScriptRoot/runtime" -Filter llama-server.exe -Recurse | Select-Object -First 1
if (!$server) { throw 'Run ./setup.ps1 first.' }
$model = Join-Path "$PSScriptRoot/models" $config.model
if (!(Test-Path $model)) { throw 'GGUF missing. Run ./setup.ps1 first.' }
$helpText = Get-Content "$PSScriptRoot/results/server-help.txt" -Raw
foreach ($flag in '--flash-attn', '--cpu-moe', '--n-cpu-moe', '--moe-cache-mib', '--load-mode', '--cache-ram', '--ctx-checkpoints', '--jinja') {
    if (!$helpText.Contains($flag)) { throw "Pinned backend does not support $flag" }
}
$arguments = @('-m', "`"$model`"", '-ngl', $GpuLayers, '-c', $Context, '-np', 1,
    '-b', $config.batch, '-ub', $config.microbatch, '-t', $Threads,
    '--host', '127.0.0.1', '--port', $config.port, '--flash-attn', 'auto', '--load-mode', $config.loadMode,
    '--cache-ram', $config.promptCacheMiB, '--ctx-checkpoints', $config.contextCheckpoints, '--jinja')
if ($Mode -eq 'cpu-moe') { $arguments += '--cpu-moe' }
if ($Mode -eq 'hybrid') { $arguments += @('--n-cpu-moe', $CpuMoeLayers) }
if ($MoeCacheMiB -gt 0) { $arguments += @('--moe-cache-mib', $MoeCacheMiB) }
if ($config.noHost) { $arguments += '--no-host' }
$process = Start-Process -FilePath $server.FullName -ArgumentList $arguments -WindowStyle Hidden -PassThru `
    -RedirectStandardOutput "$PSScriptRoot/results/server.stdout.log" `
    -RedirectStandardError "$PSScriptRoot/results/server.stderr.log"
$process.PriorityClass = 'BelowNormal'
$state = [ordered]@{ pid = $process.Id; started = $process.StartTime.ToUniversalTime().ToString('o');
    executable = $server.FullName; mode = $Mode; context = $Context; threads = $Threads;
    gpuLayers = $GpuLayers; cpuMoeLayers = $CpuMoeLayers; moeCacheMiB = $MoeCacheMiB; arguments = $arguments }
$state | ConvertTo-Json -Depth 4 | Set-Content $stateFile
"$([DateTime]::UtcNow.ToString('o')) [LAUNCHER] started pid=$($process.Id) mode=$Mode context=$Context loadMode=$($config.loadMode) noHost=$($config.noHost)" | Add-Content $launcherLog
if ($NoWait) { return }
try {
    . "$PSScriptRoot/monitor.ps1"
    Watch-KimiServer -Process $process -State $state -Root $PSScriptRoot -Port $config.port -Diagnostic:$Diagnostic -NoBrowser:$NoBrowser
} catch {
    "$([DateTime]::UtcNow.ToString('o')) [LAUNCHER] monitor-ended pid=$($process.Id) reason=$($_.ToString())" | Add-Content $launcherLog
    Write-Warning "Monitor ended. Inspect the original error and server log; use ./stop.ps1 for manual shutdown."
    throw
}
