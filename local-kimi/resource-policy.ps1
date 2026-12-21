function Get-KimiResourceDecision {
    param([psobject]$Sample)
    $events = [Collections.Generic.List[string]]::new()
    if ($Sample.availableMiB -lt 1024) { $events.Add('LowAvailableRam') }
    if ($Sample.pagesIn -gt 1024 -or $Sample.pagesOut -gt 256) { $events.Add('SystemPagingActivity') }
    if ($Sample.allocationFailure) { $events.Add('BackendAllocationFailure') }
    if (!$Sample.healthResponsive -and $Sample.noProgressSeconds -ge 180) { $events.Add('SuspectedStall') }
    # Three independent observations: Windows pressure signal, almost no commit
    # capacity, and loss of responsiveness/progress. RAM or paging alone never stops.
    $commitReserveMiB = 128
    $schedulerDelaySeconds = 10
    $noProgressLimitSeconds = 30
    $unresponsive = (!$Sample.healthResponsive -and $Sample.noProgressSeconds -ge $noProgressLimitSeconds) -or
        $Sample.monitorDelaySeconds -ge $schedulerDelaySeconds
    $commitExhaustion = $Sample.commitRemainingMiB -lt $commitReserveMiB -and
        ($Sample.osLowMemory -or $Sample.allocationFailure) -and $unresponsive
    $systemUnresponsive = $Sample.osLowMemory -and $Sample.monitorDelaySeconds -ge $schedulerDelaySeconds -and !$Sample.healthResponsive
    $critical = $commitExhaustion -or $systemUnresponsive
    if ($critical) { $events.Add('CriticalResourceEvidence') }
    [pscustomobject]@{ events=@($events); criticalEvidence=[bool]$critical }
}
