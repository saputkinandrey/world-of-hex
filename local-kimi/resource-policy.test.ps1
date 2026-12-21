$ErrorActionPreference='Stop'
. "$PSScriptRoot/resource-policy.ps1"
function New-Sample {
    [pscustomobject]@{availableMiB=4096;pagesIn=0;pagesOut=0;allocationFailure=$false;
        healthResponsive=$true;noProgressSeconds=0;osLowMemory=$false;commitRemainingMiB=4096;monitorDelaySeconds=0}
}
$low=New-Sample; $low.availableMiB=32
if ((Get-KimiResourceDecision $low).criticalEvidence) { throw 'Low available RAM must not terminate inference.' }
$paging=New-Sample; $paging.pagesOut=100000; $paging.pagesIn=100000
if ((Get-KimiResourceDecision $paging).criticalEvidence) { throw 'System paging alone must not terminate inference.' }
$allocation=New-Sample; $allocation.allocationFailure=$true
if ((Get-KimiResourceDecision $allocation).criticalEvidence) { throw 'A handled backend allocation failure must not kill a healthy process.' }
$hang=New-Sample; $hang.healthResponsive=$false; $hang.noProgressSeconds=600
$decision=Get-KimiResourceDecision $hang
if ($decision.criticalEvidence -or 'SuspectedStall' -notin $decision.events) { throw 'A suspected stall must be distinguished from resource exhaustion.' }
$pressure=New-Sample; $pressure.osLowMemory=$true; $pressure.commitRemainingMiB=32
if ((Get-KimiResourceDecision $pressure).criticalEvidence) { throw 'A responsive computing process must not be stopped by memory pressure alone.' }
$critical=New-Sample; $critical.osLowMemory=$true; $critical.commitRemainingMiB=32
$critical.healthResponsive=$false; $critical.noProgressSeconds=60
if (!(Get-KimiResourceDecision $critical).criticalEvidence) { throw 'Corroborated critical exhaustion must retain protection.' }
$delayed=New-Sample; $delayed.monitorDelaySeconds=12
if ((Get-KimiResourceDecision $delayed).criticalEvidence) { throw 'A monitoring delay alone must not stop the server.' }
$unresponsive=New-Sample; $unresponsive.osLowMemory=$true; $unresponsive.monitorDelaySeconds=12; $unresponsive.healthResponsive=$false
if (!(Get-KimiResourceDecision $unresponsive).criticalEvidence) { throw 'OS pressure with scheduler delay and failed probes must retain system-responsiveness protection.' }
'PASS: low RAM, paging, handled allocation failures and stalls are distinct; critical protection retained.'
