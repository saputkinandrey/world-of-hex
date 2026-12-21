. "$PSScriptRoot/resource-policy.ps1"
. "$PSScriptRoot/power-request.ps1"

function Initialize-KimiMemoryProbe {
    if ('KimiResourceProbe' -as [type]) { return }
    Add-Type @'
using System;
using System.ComponentModel;
using System.Runtime.InteropServices;
public sealed class KimiMemorySnapshot {
    public ulong availableMiB;
    public ulong totalMiB;
    public ulong commitRemainingMiB;
    public ulong commitLimitMiB;
    public bool osLowMemory;
}
public sealed class KimiResourceProbe : IDisposable {
    [StructLayout(LayoutKind.Sequential)] private struct MemoryStatus {
        public uint length, load;
        public ulong totalPhysical, availablePhysical, totalCommit, availableCommit;
        public ulong totalVirtual, availableVirtual, availableExtendedVirtual;
    }
    [DllImport("kernel32.dll", SetLastError=true)] private static extern bool GlobalMemoryStatusEx(ref MemoryStatus status);
    [DllImport("kernel32.dll", SetLastError=true)] private static extern IntPtr CreateMemoryResourceNotification(int kind);
    [DllImport("kernel32.dll", SetLastError=true)] private static extern bool QueryMemoryResourceNotification(IntPtr handle, out bool signaled);
    [DllImport("kernel32.dll", SetLastError=true)] private static extern bool CloseHandle(IntPtr handle);
    private IntPtr notification;
    public KimiResourceProbe() {
        notification = CreateMemoryResourceNotification(0);
        if (notification == IntPtr.Zero) throw new Win32Exception(Marshal.GetLastWin32Error());
    }
    public KimiMemorySnapshot Read() {
        var status = new MemoryStatus();
        status.length = (uint)Marshal.SizeOf<MemoryStatus>();
        if (!GlobalMemoryStatusEx(ref status)) throw new Win32Exception(Marshal.GetLastWin32Error());
        bool low;
        if (!QueryMemoryResourceNotification(notification, out low)) throw new Win32Exception(Marshal.GetLastWin32Error());
        return new KimiMemorySnapshot { availableMiB=status.availablePhysical/1048576,
            totalMiB=status.totalPhysical/1048576, commitRemainingMiB=status.availableCommit/1048576,
            commitLimitMiB=status.totalCommit/1048576, osLowMemory=low };
    }
    public void Dispose() {
        if (notification != IntPtr.Zero) { CloseHandle(notification); notification=IntPtr.Zero; }
    }
}
'@
}

function Get-KimiMemoryTelemetry {
    param([Diagnostics.Process]$Process, $Probe, [switch]$Detailed)
    $memory=$Probe.Read()
    $Process.Refresh()
    $sample=[ordered]@{time=[DateTime]::UtcNow.ToString('o');pid=$Process.Id;
        availableMiB=$memory.availableMiB;totalMiB=$memory.totalMiB;
        commitRemainingMiB=$memory.commitRemainingMiB;commitLimitMiB=$memory.commitLimitMiB;
        osLowMemory=$memory.osLowMemory;workingSetMiB=$Process.WorkingSet64/1MB;
        privateCommitMiB=$Process.PrivateMemorySize64/1MB;cpuSeconds=$Process.TotalProcessorTime.TotalSeconds;
        pagesIn=$null;pagesOut=$null;telemetryErrors=@()}
    try {
        $counters=Get-CimInstance Win32_PerfFormattedData_PerfOS_Memory -ErrorAction Stop
        $sample.pagesIn=[long]$counters.PagesInputPersec
        $sample.pagesOut=[long]$counters.PagesOutputPersec
        if ($Detailed) {
            $pagefile=Get-CimInstance Win32_PageFileUsage -ErrorAction Stop
            $sample.pagefileUsedMiB=($pagefile|Measure-Object CurrentUsage -Sum).Sum
            $gpu=@(Get-CimInstance Win32_PerfFormattedData_GPUPerformanceCounters_GPUProcessMemory -ErrorAction Stop|
                Where-Object Name -Like "pid_$($Process.Id)_*")
            $sample.gpuDedicatedMiB=($gpu|Measure-Object DedicatedUsage -Sum).Sum/1MB
            $sample.gpuSharedMiB=($gpu|Measure-Object SharedUsage -Sum).Sum/1MB
            $vram=& nvidia-smi --query-gpu=memory.used,utilization.gpu --format=csv,noheader,nounits
            if($LASTEXITCODE -ne 0){throw "nvidia-smi exited with $LASTEXITCODE"}
            $values=$vram -split ','
            $sample.adapterVramMiB=[double]$values[0]
            $sample.gpuUtilization=[double]$values[1]
            $disk=Get-CimInstance Win32_PerfFormattedData_PerfDisk_PhysicalDisk -ErrorAction Stop|Where-Object Name -eq '_Total'
            $sample.diskReadBytesPerSecond=[long]$disk.DiskReadBytesPersec
        }
    } catch { $sample.telemetryErrors=@($_.ToString()) }
    [pscustomobject]$sample
}

function Watch-KimiServer {
    param([Diagnostics.Process]$Process, [Collections.IDictionary]$State, [string]$Root,
        [int]$Port, [switch]$Diagnostic, [switch]$NoBrowser)
    Initialize-KimiMemoryProbe
    Initialize-KimiPowerRequest
    $powerRequest=$null
    $probe=[KimiResourceProbe]::new()
    $client=[Net.Http.HttpClient]::new()
    $client.Timeout=[TimeSpan]::FromSeconds(3)
    $intervalSeconds=2
    $criticalDurationSeconds=30
    $started=[DateTime]::UtcNow
    $lastTick=$started
    $lastProgress=$started
    $lastLogLength=-1
    $lastSlotSignature=''
    $lastEvents=''
    $lastWarning=[DateTime]::MinValue
    $criticalSince=$null
    $ready=$false
    $telemetryPath="$Root/results/session-$($Process.Id).jsonl"
    $State.telemetry=$telemetryPath
    $State.diagnostic=[bool]$Diagnostic
    $State|ConvertTo-Json -Depth 5|Set-Content "$Root/results/server.json"
    $writer=[IO.StreamWriter]::new($telemetryPath,$true,[Text.UTF8Encoding]::new($false))
    $writer.AutoFlush=$true
    try {
        while ($true) {
            $Process.Refresh()
            if($Process.HasExited){break}
            $tick=[DateTime]::UtcNow
            $sample=Get-KimiMemoryTelemetry $Process $probe -Detailed:$Diagnostic
            $sample|Add-Member monitorDelaySeconds ([math]::Max(0,($tick-$lastTick).TotalSeconds-$intervalSeconds))
            $lastTick=$tick
            $response=$null
            $responsive=$false
            $phase=if($ready){'unknown'}else{'loading'}
            $probeError=$null
            $roundTrip=[Diagnostics.Stopwatch]::StartNew()
            try {
                $response=$client.GetAsync("http://127.0.0.1:$Port/slots").GetAwaiter().GetResult()
                $responsive=$true
                if($response.IsSuccessStatusCode){
                    $slots=@($response.Content.ReadAsStringAsync().GetAwaiter().GetResult()|ConvertFrom-Json)
                    $phase=if(@($slots|Where-Object is_processing).Count){'processing'}else{'idle'}
                    $signature=($slots|Select-Object id,is_processing,n_past,n_decoded,n_prompt_tokens_processed|ConvertTo-Json -Compress)
                    if($signature -ne $lastSlotSignature){$lastProgress=$tick;$lastSlotSignature=$signature}
                    if(!$ready){
                        $ready=$true
                        $State.loadSeconds=($tick-$started).TotalSeconds
                        $State|ConvertTo-Json -Depth 5|Set-Content "$Root/results/server.json"
                        Write-Host "Ready: http://127.0.0.1:$Port. Memory observations do not terminate requests."
                        if(!$NoBrowser){Start-Process "http://127.0.0.1:$Port"}
                    }
                } elseif([int]$response.StatusCode -ne 503){$probeError="Slots HTTP $([int]$response.StatusCode)"}
            } catch { $probeError=$_.ToString() }
            finally {if($response){$response.Dispose()}}
            $roundTrip.Stop()
            if($phase -in @('loading','processing')){
                if(!$powerRequest){$powerRequest=[KimiPowerRequest]::new('Kimi inference or model loading is in progress.')}
            } elseif($phase -eq 'idle' -and $powerRequest){$powerRequest.Dispose();$powerRequest=$null}
            $log=Get-Item "$Root/results/server.stderr.log"
            if($log.Length -ne $lastLogLength){$lastProgress=$tick;$lastLogLength=$log.Length}
            $tail=(Get-Content "$Root/results/server.stderr.log" -Tail 8)-join "`n"
            $allocationFailure=$tail -match '(?i)out of memory|bad_alloc|failed to allocate|allocation failed|CUDA error.*memory'
            $sample|Add-Member healthResponsive $responsive
            $sample|Add-Member phase $phase
            $sample|Add-Member probeMilliseconds $roundTrip.Elapsed.TotalMilliseconds
            $sample|Add-Member probeError $probeError
            $sample|Add-Member noProgressSeconds ($tick-$lastProgress).TotalSeconds
            $sample|Add-Member allocationFailure ([bool]$allocationFailure)
            if($allocationFailure){$sample|Add-Member allocationErrorExcerpt $tail}
            $decision=Get-KimiResourceDecision $sample
            $sample|Add-Member events $decision.events
            if($decision.criticalEvidence){if($null -eq $criticalSince){$criticalSince=$tick}}else{$criticalSince=$null}
            $sample|Add-Member criticalEvidenceSeconds $(if($null -eq $criticalSince){0}else{($tick-$criticalSince).TotalSeconds})
            $writer.WriteLine(($sample|ConvertTo-Json -Compress -Depth 6))
            $events=$decision.events -join ','
            if($sample.telemetryErrors.Count -or $probeError){$events+=',ObservationError'}
            $urgent='BackendAllocationFailure' -in $decision.events -or 'CriticalResourceEvidence' -in $decision.events -or 'SuspectedStall' -in $decision.events
            if($events -and (($tick-$lastWarning).TotalSeconds -ge 60 -or ($urgent -and $events -ne $lastEvents))){
                Write-Warning "[$phase] $events; available=$($sample.availableMiB) MiB; commit remaining=$($sample.commitRemainingMiB) MiB; probe=$([math]::Round($sample.probeMilliseconds)) ms. See $telemetryPath"
                $lastWarning=$tick
            }
            $lastEvents=$events
            if($null -ne $criticalSince -and ($tick-$criticalSince).TotalSeconds -ge $criticalDurationSeconds){
                $reason="CriticalResourceExhaustion: OS low-memory=$($sample.osLowMemory), commit remaining=$($sample.commitRemainingMiB) MiB, allocation failure=$allocationFailure, probe responsive=$responsive, monitor delay=$($sample.monitorDelaySeconds) s; evidence=$telemetryPath"
                "$([DateTime]::UtcNow.ToString('o')) [LAUNCHER] emergency-stop pid=$($Process.Id) reason=$reason"|Add-Content "$Root/results/launcher.events.log"
                & "$Root/stop.ps1" -ForceAfterTimeout
                throw $reason
            }
            Start-Sleep -Seconds $intervalSeconds
        }
        if($Process.ExitCode -ne 0){
            throw "llama-server exited with code $($Process.ExitCode). Native log: $((Get-Content "$Root/results/server.stderr.log" -Tail 12)-join "`n")"
        }
        Write-Host 'Managed server exited normally.'
    } finally {
        try {if($powerRequest){$powerRequest.Dispose()}}
        finally {$writer.Dispose();$client.Dispose();$probe.Dispose()}
    }
}
