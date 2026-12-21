param([int]$IdleMinutes=30,[string]$ResumeDirectory)
$ErrorActionPreference='Stop'
$config=Get-Content "$PSScriptRoot/config.json" -Raw|ConvertFrom-Json
$state=Get-Content "$PSScriptRoot/results/server.json" -Raw|ConvertFrom-Json
$process=Get-Process -Id $state.pid -ErrorAction Stop
$baseUrl="http://127.0.0.1:$($config.port)"
if($ResumeDirectory){
    $directory=(Resolve-Path -LiteralPath $ResumeDirectory).Path
    $previous=Get-Content "$directory/server-start.json" -Raw|ConvertFrom-Json
    $previousIdle=Get-Content "$directory/idle.json" -Raw|ConvertFrom-Json
    if($previous.pid -ne $state.pid -or $previous.started -ne $state.started -or !$previousIdle.completed -or $previousIdle.observedSeconds -lt 1800){
        throw 'Resume requires the same native process and a completed 30-minute observed idle interval.'
    }
} else {
    $directory=Join-Path "$PSScriptRoot/results" ('stability-'+(Get-Date -Format 'yyyyMMdd-HHmmss'))
    $null=New-Item -ItemType Directory -Force $directory
    $state|ConvertTo-Json -Depth 6|Set-Content "$directory/server-start.json"
    $config|ConvertTo-Json -Depth 6|Set-Content "$directory/config.json"
}
$conversation=[Collections.Generic.List[object]]::new()
$results=[Collections.Generic.List[object]]::new()
$model=(Invoke-RestMethod "$baseUrl/v1/models").data[0].id
$script:lastProgress=[DateTime]::UtcNow
$script:lastCpu=$process.TotalProcessorTime.TotalSeconds
$script:lastLogLength=0
$script:lastReport=[DateTime]::MinValue
$script:activeLabel='starting'
$script:outputCharacters=0
$script:lastWaitTick=[DateTime]::UtcNow
. "$PSScriptRoot/power-request.ps1"
Initialize-KimiPowerRequest
$powerRequest=[KimiPowerRequest]::new('Kimi stability test needs uninterrupted inference and observed idle measurements.')

function Write-RunStatus {
    param([string]$Phase)
    [pscustomobject]@{time=[DateTime]::UtcNow.ToString('o');phase=$Phase;request=$script:activeLabel;
        outputCharacters=$script:outputCharacters;pid=$process.Id;directory=$directory}|
        ConvertTo-Json|Set-Content "$directory/status.json"
}

function Wait-ProgressTask {
    param($Task)
    while(!$Task.IsCompleted){
        $process.Refresh()
        if($process.HasExited){throw "Native server exited with code $($process.ExitCode); see $PSScriptRoot/results/server.stderr.log"}
        $now=[DateTime]::UtcNow
        if(($now-$script:lastWaitTick).TotalSeconds -gt 10){
            # A scheduler/sleep gap is an observation gap, not proven compute stall.
            "$($now.ToString('o')) observation-gap seconds=$(($now-$script:lastWaitTick).TotalSeconds)"|Add-Content "$directory/observation-gaps.log"
            $script:lastProgress=$now
        }
        $script:lastWaitTick=$now
        $length=(Get-Item "$PSScriptRoot/results/server.stderr.log").Length
        $cpu=$process.TotalProcessorTime.TotalSeconds
        if($length -ne $script:lastLogLength -or $cpu-$script:lastCpu -gt 0.1){
            $script:lastProgress=$now;$script:lastLogLength=$length;$script:lastCpu=$cpu
        }
        if(($now-$script:lastProgress).TotalSeconds -gt 300){
            throw 'No observable server CPU/log/stream progress for 300 seconds. Request failed; process is not force-stopped.'
        }
        if(($now-$script:lastReport).TotalSeconds -ge 30){
            Write-Host "$($script:activeLabel): waiting; output characters=$script:outputCharacters; server CPU=$([math]::Round($cpu,1)) s"
            Write-RunStatus 'request-in-progress';$script:lastReport=$now
        }
        Start-Sleep -Milliseconds 100
    }
    $Task.GetAwaiter().GetResult()
}

function Invoke-SessionRequest {
    param([string]$Label,[object[]]$Messages,[switch]$Cancel)
    $script:activeLabel=$Label;$script:outputCharacters=0;$script:lastProgress=[DateTime]::UtcNow
    Write-RunStatus 'request-started'
    $payload=@{model=$model;messages=$Messages;stream=$true;stream_options=@{include_usage=$true};
        max_tokens=512;temperature=0.7;seed=42;repeat_penalty=1.1;repeat_last_n=256;
        dry_multiplier=0.8;dry_allowed_length=2;reasoning_effort='none';reasoning_budget_tokens=0;timings=$true}
    $payload|ConvertTo-Json -Depth 10|Set-Content "$directory/$Label-request.json"
    $client=[Net.Http.HttpClient]::new()
    # Long requests are monitored by CPU/log/stream progress, not a short wall timer.
    $client.Timeout=[Threading.Timeout]::InfiniteTimeSpan
    $cancelSource=[Threading.CancellationTokenSource]::new()
    $request=[Net.Http.HttpRequestMessage]::new([Net.Http.HttpMethod]::Post,"$baseUrl/v1/chat/completions")
    $request.Content=[Net.Http.StringContent]::new(($payload|ConvertTo-Json -Depth 10 -Compress),[Text.Encoding]::UTF8,'application/json')
    $response=$null;$reader=$null
    $raw=[IO.StreamWriter]::new("$directory/$Label.sse",$false,[Text.UTF8Encoding]::new($false));$raw.AutoFlush=$true
    $content=[Text.StringBuilder]::new();$reasoning=[Text.StringBuilder]::new()
    $record=[ordered]@{label=$Label;started=[DateTime]::UtcNow.ToString('o');cancelTest=[bool]$Cancel;success=$false}
    $clock=[Diagnostics.Stopwatch]::StartNew();$done=$false;$chunks=0
    try {
        $response=Wait-ProgressTask ($client.SendAsync($request,[Net.Http.HttpCompletionOption]::ResponseHeadersRead,$cancelSource.Token))
        $record.httpStatus=[int]$response.StatusCode
        if(!$response.IsSuccessStatusCode){throw $response.Content.ReadAsStringAsync().GetAwaiter().GetResult()}
        $reader=[IO.StreamReader]::new($response.Content.ReadAsStreamAsync().GetAwaiter().GetResult())
        while($true){
            $line=Wait-ProgressTask ($reader.ReadLineAsync($cancelSource.Token).AsTask())
            if($null -eq $line){break}
            $raw.WriteLine($line)
            if(!$line.StartsWith('data: ')){continue}
            $json=$line.Substring(6)
            if($json -eq '[DONE]'){$done=$true;break}
            $packet=$json|ConvertFrom-Json
            if($packet.error){throw ($packet.error|ConvertTo-Json -Compress)}
            foreach($choice in $packet.choices){
                if($choice.delta.content){$null=$content.Append($choice.delta.content);$chunks++}
                if($choice.delta.reasoning_content){$null=$reasoning.Append($choice.delta.reasoning_content);$chunks++}
                if($choice.finish_reason){$record.finishReason=$choice.finish_reason}
            }
            $script:outputCharacters=$content.Length+$reasoning.Length
            if($chunks){$script:lastProgress=[DateTime]::UtcNow}
            if($packet.usage){$record.usage=$packet.usage}
            if($packet.timings){$record.timings=$packet.timings}
            if($Cancel -and $chunks -ge 16){$cancelSource.Cancel();break}
        }
        $record.done=$done
        $record.content=$content.ToString();$record.reasoning=$reasoning.ToString()
        if($Cancel){$record.success=$chunks -ge 16}
        else {
            $record.sufficientLength=$record.usage.completion_tokens -ge 256
            $record.naturalCompletion=$record.finishReason -eq 'stop'
            $record.success=$done -and $record.sufficientLength -and $record.finishReason -in @('stop','length') -and $content.Length -ge 800
        }
    } catch {$record.error=$_.ToString()}
    finally {
        $cancelSource.Cancel()
        if($reader){$reader.Dispose()};if($response){$response.Dispose()}
        $request.Dispose();$client.Dispose();$cancelSource.Dispose();$raw.Dispose()
        $record.seconds=$clock.Elapsed.TotalSeconds
        try {
            $process.Refresh()
            $record.serverAliveAfter=!$process.HasExited
        } catch {
            $record.serverAliveAfter=$false
            $record.serverObservationError=$_.ToString()
        }
        $record|ConvertTo-Json -Depth 12|Set-Content "$directory/$Label-result.json"
    }
    $results.Add([pscustomobject]$record)
    Write-Host "$Label finished: success=$($record.success), tokens=$($record.usage.completion_tokens), finish=$($record.finishReason), seconds=$([math]::Round($record.seconds))"
    if(!$record.success){throw "Stability scenario $Label did not satisfy completion/length/content criteria. See $directory/$Label-result.json"}
    [pscustomobject]@{role='assistant';content=$content.ToString();reasoning_content=$reasoning.ToString()}
}

try {
    if($ResumeDirectory){
        foreach($message in (Get-Content "$directory/conversation.json" -Raw|ConvertFrom-Json)){$conversation.Add($message)}
        foreach($label in @('turn-1-plan','turn-2-review')){$results.Add((Get-Content "$directory/$label-result.json" -Raw|ConvertFrom-Json))}
    } else {
    $conversation.Add(@{role='user';content='Write a practical 260-300 word winter preparation plan for a fictional village of 80 people with two wells, limited firewood, and a single road that may close. Use five numbered sections covering water, heat, food, health, and coordination. Give concrete actions and tradeoffs. Write the full plan, not a summary.'})
    $conversation.Add((Invoke-SessionRequest 'turn-1-plan' $conversation.ToArray()))
    $conversation|ConvertTo-Json -Depth 8|Set-Content "$directory/conversation.json"
    $conversation.Add(@{role='user';content='Critique your previous village plan in 240-280 words. Identify five distinct failure scenarios and one concrete corrective action for each. Refer to decisions you actually proposed. Explain how to prioritize with limited workers.'})
    $conversation.Add((Invoke-SessionRequest 'turn-2-review' $conversation.ToArray()))
    $conversation|ConvertTo-Json -Depth 8|Set-Content "$directory/conversation.json"
    $idleStart=[DateTime]::UtcNow;$idleEnd=$idleStart.AddMinutes($IdleMinutes)
    $idle=[ordered]@{start=$idleStart.ToString('o');plannedEnd=$idleEnd.ToString('o');requestedMinutes=$IdleMinutes;pid=$process.Id}
    $idle|ConvertTo-Json|Set-Content "$directory/idle.json"
    $script:activeLabel='idle';$lastIdleReport=[DateTime]::MinValue
    $observedIdleSeconds=0.0;$lastIdleTick=[DateTime]::UtcNow;$samplingGaps=[Collections.Generic.List[object]]::new()
    $maximumIdleSampleGapSeconds=10
    while($observedIdleSeconds -lt $IdleMinutes*60){
        $idleTick=[DateTime]::UtcNow;$gap=($idleTick-$lastIdleTick).TotalSeconds;$lastIdleTick=$idleTick
        if($gap -le $maximumIdleSampleGapSeconds){$observedIdleSeconds+=$gap}
        else{$samplingGaps.Add([pscustomobject]@{time=$idleTick.ToString('o');seconds=$gap})}
        $process.Refresh();if($process.HasExited){throw 'Server exited during the idle interval.'}
        if(([DateTime]::UtcNow-$lastIdleReport).TotalSeconds -ge 60){
            $health=Invoke-RestMethod "$baseUrl/health" -TimeoutSec 3
            if($health.status -ne 'ok'){throw 'Server unhealthy during idle.'}
            $lastIdleReport=[DateTime]::UtcNow
            Write-RunStatus 'idle'
            Write-Host "Idle observed=$([math]::Round($observedIdleSeconds/60,1))/$IdleMinutes minutes; PID=$($process.Id); health=ok"
        }
        Start-Sleep -Seconds 1
    }
    $idle.actualSeconds=([DateTime]::UtcNow-$idleStart).TotalSeconds;$idle.observedSeconds=$observedIdleSeconds
    $idle.samplingGaps=@($samplingGaps);$idle.completed=$true
    $idle|ConvertTo-Json|Set-Content "$directory/idle.json"
    }
    $conversation.Add(@{role='user';content='Resume the same village discussion. In 240-280 words, write a seven-day implementation schedule that incorporates your earlier corrections. Assign responsibilities, name dependencies and a daily verification step. Do not restart from a different plan.'})
    $resumeLabel=if($ResumeDirectory){'turn-3-after-idle-retry'}else{'turn-3-after-idle'}
    $conversation.Add((Invoke-SessionRequest $resumeLabel $conversation.ToArray()))
    $conversation|ConvertTo-Json -Depth 8|Set-Content "$directory/conversation.json"
    $null=Invoke-SessionRequest 'cancel-generation' @(@{role='user';content='Write a detailed 500-word explanation of how a municipal water supply is kept safe during a prolonged power outage.'}) -Cancel
    $cancelWait=[Diagnostics.Stopwatch]::StartNew()
    do {
        Start-Sleep -Milliseconds 500
        $slots=Invoke-RestMethod "$baseUrl/slots" -TimeoutSec 3
        $busy=@($slots|Where-Object is_processing).Count -gt 0
    } while($busy -and $cancelWait.Elapsed.TotalSeconds -lt 30)
    if($busy){throw 'User-style stream cancellation did not return the slot to idle in 30 seconds.'}
    $results|ConvertTo-Json -Depth 12|Set-Content "$directory/session-results.json"
    Write-RunStatus 'passed'
    Write-Host "SESSION PASSED: $directory"
} catch {
    $_.ToString()|Set-Content "$directory/session-error.txt"
    Write-RunStatus 'failed'
    throw
} finally {$powerRequest.Dispose()}
