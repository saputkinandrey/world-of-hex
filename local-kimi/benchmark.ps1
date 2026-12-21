param(
    [int[]]$PromptSizes = @(512, 2048, 4096, 8192),
    [int[]]$ThreadCounts = @(8, 4),
    [string[]]$CaseNames = @('A-cpu-moe', 'B-hybrid', 'C-standard', 'D-expert-cache'),
    [int]$GeneratedTokens = 64,
    [int]$RequestTimeoutSeconds = 300,
    [int]$MinimumAvailableMiB = 768
)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Net.Http
$config = Get-Content "$PSScriptRoot/config.json" -Raw | ConvertFrom-Json
if (!(Test-Path "$PSScriptRoot/models/$($config.model)")) { throw 'Verified GGUF missing. Run ./setup.ps1 first.' }
if (Test-Path "$PSScriptRoot/results/server.json") {
    $existingState = Get-Content "$PSScriptRoot/results/server.json" -Raw | ConvertFrom-Json
    $existingProcess = Get-Process -Id $existingState.pid -ErrorAction SilentlyContinue
    if ($existingProcess -and $existingProcess.StartTime.ToUniversalTime() -eq ([datetime]$existingState.started).ToUniversalTime()) {
        throw 'Stop the existing managed server before benchmarking.'
    }
}
$baseUrl = "http://127.0.0.1:$($config.port)"
$runDirectory = Join-Path "$PSScriptRoot/results" (Get-Date -Format 'yyyyMMdd-HHmmss')
$null = New-Item -ItemType Directory -Force $runDirectory
$cases = @(
    @{ name = 'A-cpu-moe'; mode = 'cpu-moe'; layers = 99; cpu = 24; cache = 0 },
    @{ name = 'B-hybrid'; mode = 'hybrid'; layers = 99; cpu = 18; cache = 0 },
    @{ name = 'C-standard'; mode = 'standard'; layers = 12; cpu = 0; cache = 0 },
    @{ name = 'D-expert-cache'; mode = 'cpu-moe'; layers = 99; cpu = 24; cache = 512 },
    @{ name = 'E-cache-2048'; mode = 'cpu-moe'; layers = 99; cpu = 24; cache = 2048 },
    @{ name = 'F-cache-4096'; mode = 'cpu-moe'; layers = 99; cpu = 24; cache = 4096 }
)
$knownNames = @($cases | ForEach-Object name)
foreach ($name in $CaseNames) { if ($name -notin $knownNames) { throw "Unknown benchmark case: $name" } }
$cases = @($cases | Where-Object name -In $CaseNames)

function Get-MemorySample {
    param([int]$ServerPid, [string]$Phase)
    $memory = Get-CimInstance Win32_PerfFormattedData_PerfOS_Memory
    $process = Get-Process -Id $ServerPid -ErrorAction Stop
    $gpu = @(Get-CimInstance Win32_PerfFormattedData_GPUPerformanceCounters_GPUProcessMemory |
        Where-Object Name -Like "pid_${ServerPid}_*")
    $disk = Get-CimInstance Win32_PerfFormattedData_PerfDisk_PhysicalDisk | Where-Object Name -eq '_Total'
    $vram = & nvidia-smi --query-gpu=memory.used --format=csv,noheader,nounits
    if ($LASTEXITCODE -ne 0) { throw 'nvidia-smi sampling failed.' }
    [pscustomobject]@{
        time = [DateTime]::UtcNow.ToString('o'); phase = $Phase
        availableMiB = [int64]$memory.AvailableMBytes
        workingSetMiB = $process.WorkingSet64 / 1MB; privateMiB = $process.PrivateMemorySize64 / 1MB
        gpuTotalMiB = [double]$vram
        gpuDedicatedMiB = ($gpu | Measure-Object DedicatedUsage -Sum).Sum / 1MB
        gpuSharedMiB = ($gpu | Measure-Object SharedUsage -Sum).Sum / 1MB
        pagesInPerSec = [int64]$memory.PagesInputPersec; pagesOutPerSec = [int64]$memory.PagesOutputPersec
        diskReadBytesPerSec = [int64]$disk.DiskReadBytesPersec
    }
}

function Assert-MemoryBudget {
    param($Sample)
    if ($Sample.availableMiB -lt $MinimumAvailableMiB) {
        throw "Safety stop: only $($Sample.availableMiB) MiB available RAM."
    }
}

function Invoke-StreamMeasurement {
    param([int[]]$Tokens, [int]$ServerPid, [string]$SampleFile)
    $client = [System.Net.Http.HttpClient]::new()
    $cancel = [System.Threading.CancellationTokenSource]::new([TimeSpan]::FromSeconds($RequestTimeoutSeconds))
    $clock = [System.Diagnostics.Stopwatch]::StartNew()
    $samples = [System.Collections.Generic.List[object]]::new()
    $firstToken = $null
    $result = $null
    $pagingSince = $null
    $response = $null
    $reader = $null
    try {
        $body = @{ prompt = $Tokens; n_predict = $GeneratedTokens; temperature = 0; seed = 42;
            stream = $true; cache_prompt = $false; ignore_eos = $true } | ConvertTo-Json -Compress -Depth 4
        $request = [System.Net.Http.HttpRequestMessage]::new([System.Net.Http.HttpMethod]::Post, "$baseUrl/completion")
        $request.Content = [System.Net.Http.StringContent]::new($body, [Text.Encoding]::UTF8, 'application/json')
        $pending = $client.SendAsync($request, [System.Net.Http.HttpCompletionOption]::ResponseHeadersRead, $cancel.Token)
        while (!$pending.IsCompleted) {
            $sample = Get-MemorySample $ServerPid 'prefill'
            $samples.Add($sample)
            Assert-MemoryBudget $sample
            Start-Sleep -Milliseconds 250
        }
        $response = $pending.GetAwaiter().GetResult()
        $null = $response.EnsureSuccessStatusCode()
        $reader = [IO.StreamReader]::new($response.Content.ReadAsStreamAsync().GetAwaiter().GetResult())
        $nextSample = 0
        while ($true) {
            $lineTask = $reader.ReadLineAsync($cancel.Token).AsTask()
            while (!$lineTask.IsCompleted) {
                if ($clock.Elapsed.TotalSeconds -ge $nextSample) {
                    $phase = if ($null -eq $firstToken) { 'prefill' } else { 'generation' }
                    $sample = Get-MemorySample $ServerPid $phase
                    $samples.Add($sample)
                    Assert-MemoryBudget $sample
                    if ($phase -eq 'generation' -and ($sample.pagesInPerSec -gt 1024 -or $sample.pagesOutPerSec -gt 256)) {
                        if ($null -eq $pagingSince) { $pagingSince = $clock.Elapsed.TotalSeconds }
                        if ($clock.Elapsed.TotalSeconds - $pagingSince -ge 8) { throw 'Safety stop: sustained paging during generation.' }
                    } else { $pagingSince = $null }
                    $nextSample = $clock.Elapsed.TotalSeconds + 1
                }
                Start-Sleep -Milliseconds 10
            }
            $line = $lineTask.GetAwaiter().GetResult()
            if ($null -eq $line) { break }
            if (!$line.StartsWith('data: ')) { continue }
            $json = $line.Substring(6)
            if ($json -eq '[DONE]') { break }
            $chunk = $json | ConvertFrom-Json
            if ($chunk.error) { throw ($chunk.error | ConvertTo-Json -Compress) }
            if ($null -eq $firstToken -and $chunk.content.Length -gt 0) { $firstToken = $clock.Elapsed.TotalSeconds }
            if ($chunk.stop) { $result = $chunk; break }
        }
        if (!$result.timings) { throw 'No final timings in SSE response.' }
        [pscustomobject]@{ ttftSeconds = $firstToken; elapsedSeconds = $clock.Elapsed.TotalSeconds;
            timings = $result.timings; predicted = $result.tokens_predicted;
            minimumAvailableMiB = ($samples | Measure-Object availableMiB -Minimum).Minimum;
            peakWorkingSetMiB = ($samples | Measure-Object workingSetMiB -Maximum).Maximum;
            peakGpuTotalMiB = ($samples | Measure-Object gpuTotalMiB -Maximum).Maximum;
            peakGpuSharedMiB = ($samples | Measure-Object gpuSharedMiB -Maximum).Maximum }
    } finally {
        $samples | ConvertTo-Json -Depth 4 | Set-Content $SampleFile
        $cancel.Cancel()
        if ($reader) { $reader.Dispose() }
        if ($response) { $response.Dispose() }
        $client.Dispose(); $cancel.Dispose()
    }
}

$hardware = @{ os = Get-CimInstance Win32_OperatingSystem | Select-Object Caption,Version,TotalVisibleMemorySize,FreePhysicalMemory;
    cpu = Get-CimInstance Win32_Processor | Select-Object Name,NumberOfCores,NumberOfLogicalProcessors;
    gpu = & nvidia-smi; config = $config }
$hardware | ConvertTo-Json -Depth 5 | Set-Content "$runDirectory/hardware.json"
foreach ($case in $cases) {
    foreach ($threadCount in $ThreadCounts) {
        foreach ($size in $PromptSizes) {
            $name = "$($case.name)-t$threadCount-p$size"
            $record = [ordered]@{ name = $name; case = $case; threads = $threadCount; promptTokens = $size;
                generatedTokens = $GeneratedTokens; status = 'failed' }
            $telemetry = [System.Collections.Generic.List[object]]::new()
            try {
                Write-Host "Testing $name"
                $loadClock = [System.Diagnostics.Stopwatch]::StartNew()
                & "$PSScriptRoot/start.ps1" -Mode $case.mode -Context ([math]::Max($config.context, $size + $GeneratedTokens + 64)) `
                    -Threads $threadCount -GpuLayers $case.layers -CpuMoeLayers $case.cpu -MoeCacheMiB $case.cache -NoBrowser -NoWait
                $state = Get-Content "$PSScriptRoot/results/server.json" -Raw | ConvertFrom-Json
                while ($true) {
                    $sample = Get-MemorySample $state.pid 'load'
                    $telemetry.Add($sample)
                    Assert-MemoryBudget $sample
                    try { $health = Invoke-RestMethod "$baseUrl/health" -TimeoutSec 2 }
                    catch [System.Net.Http.HttpRequestException] { $health = $null }
                    if ($health.status -eq 'ok') { break }
                    if ($loadClock.Elapsed.TotalSeconds -gt 300) { throw 'Loading timeout.' }
                    Start-Sleep -Milliseconds 500
                }
                $record.loadSeconds = $loadClock.Elapsed.TotalSeconds
                $text = ('The local experiment compares inference speed and memory. Explain the tradeoffs in detail. ' * ($size + 1))
                $tokenized = Invoke-RestMethod "$baseUrl/tokenize" -Method Post -ContentType 'application/json' `
                    -Body (@{ content = $text; add_special = $true } | ConvertTo-Json -Compress)
                $tokens = @($tokenized.tokens | Select-Object -First $size)
                if ($tokens.Count -ne $size) { throw 'Token count mismatch.' }
                $tokens | ConvertTo-Json -Compress | Set-Content "$runDirectory/prompt-$size.json"
                $record.cold = Invoke-StreamMeasurement $tokens $state.pid "$runDirectory/$name-cold-memory.json"
                $record.warm = Invoke-StreamMeasurement $tokens $state.pid "$runDirectory/$name-warm-memory.json"
                $record.status = 'measured'
            } catch {
                $record.error = $_.ToString()
                Write-Warning "$name`: $_"
            } finally {
                $telemetry | ConvertTo-Json -Depth 4 | Set-Content "$runDirectory/$name-load-memory.json"
                $record | ConvertTo-Json -Depth 8 | Set-Content "$runDirectory/$name.json"
                Copy-Item "$PSScriptRoot/results/server.stderr.log" "$runDirectory/$name.log" -ErrorAction Stop
                & "$PSScriptRoot/stop.ps1" -ForceAfterTimeout
            }
            # Do not increase context after a safety stop in this configuration.
            if ($record.error -like '*Safety stop*') { break }
        }
    }
}
Write-Host "Measurements: $runDirectory"
