param([ValidateSet('prepare','export','verify','preview','editor','regression','report')][string]$Action='editor')
$ErrorActionPreference='Stop'
$repo=(Resolve-Path (Join-Path $PSScriptRoot '../../../../..')).Path
$project=Join-Path $repo 'godot'
$python='C:/Users/Public/motionbricks-runtime/motionbricks/.venv/Scripts/python.exe'
if ($Action -eq 'report') {
    & $python -B (Join-Path $PSScriptRoot 'report.py')
    if ($LASTEXITCODE -ne 0) { throw 'Measured report / final preview verification failed; original error above' }
    return
}
if ($Action -eq 'prepare') {
    & $python -B (Join-Path $PSScriptRoot 'prepare.py')
    if ($LASTEXITCODE -ne 0) { throw 'Flexible Skin preparation failed; original error above' }
    & $python -B (Join-Path $PSScriptRoot 'scene.py')
    if ($LASTEXITCODE -ne 0) { throw 'Static scene authoring failed; original error above' }
    return
}
if ($Action -in @('verify','preview')) {
    & $python -B (Join-Path $PSScriptRoot 'measure.py') $Action
    if ($LASTEXITCODE -ne 0) { throw 'Flexible Skin analysis failed; original error above' }
    return
}
if ($Action -eq 'regression') {
    & $python -B (Join-Path $PSScriptRoot 'regression.py')
    if ($LASTEXITCODE -ne 0) { throw 'Regression verification failed; see report and original output' }
    return
}
$engine=Join-Path $repo '_tools/godot-workbench/godot.exe'
$stdout=Join-Path $PSScriptRoot ($Action+'-stdout.log')
$stderr=Join-Path $PSScriptRoot ($Action+'-stderr.log')
$engineArgs=@('--path',('"'+$project+'"'),'--rendering-method','gl_compatibility','--windowed','--resolution','1600x1000','res://modules/character-rigging-editor/experiments/flexible-skin/experiment.tscn')
if ($Action -eq 'export') { $engineArgs+=@('--','--export') }
$process=Start-Process -FilePath $engine -ArgumentList $engineArgs -WorkingDirectory $project -WindowStyle Hidden -PassThru -RedirectStandardOutput $stdout -RedirectStandardError $stderr
if ($Action -eq 'editor') { $process.WaitForExit() }
else {
    $deadline=[DateTime]::UtcNow.AddMinutes(10)
    while (-not $process.WaitForExit(1000)) {
        if ((Select-String -LiteralPath $stderr -Pattern 'SCRIPT ERROR:|ERROR:' -Quiet) -or [DateTime]::UtcNow -gt $deadline) {
            Stop-Process -Id $process.Id
            Get-Content -LiteralPath $stdout,$stderr
            throw "Godot Flexible Skin $Action failed; process stopped"
        }
    }
}
$process.WaitForExit()
Get-Content -LiteralPath $stdout,$stderr
if ($process.ExitCode -ne 0) { throw "Godot Flexible Skin failed: $($process.ExitCode)" }
if (Select-String -LiteralPath $stderr -Pattern 'SCRIPT ERROR:|ERROR:' -Quiet) { throw 'Godot reported errors; original logs above' }
if ($Action -eq 'export') {
    & $python -B (Join-Path $PSScriptRoot 'measure.py') pack
    if ($LASTEXITCODE -ne 0) { throw 'Lossless export metadata packing failed; original error above' }
}
