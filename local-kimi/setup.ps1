$ErrorActionPreference = 'Stop'
$config = Get-Content "$PSScriptRoot/config.json" -Raw | ConvertFrom-Json
foreach ($directory in 'models', 'runtime', 'downloads', 'results') {
    $null = New-Item -ItemType Directory -Force "$PSScriptRoot/$directory"
}

function Get-VerifiedFile {
    param([string]$Url, [string]$Path, [string]$Sha256)
    if (Test-Path -LiteralPath $Path) {
        if ((Get-FileHash -LiteralPath $Path -Algorithm SHA256).Hash -eq $Sha256) {
            Write-Host "Verified existing: $Path"
            return
        }
        throw "SHA-256 mismatch: $Path. Preserve and inspect this file before retrying."
    }
    $partial = "$Path.part"
    & curl.exe --fail --location --retry 5 --retry-delay 3 --continue-at - --output $partial $Url
    if ($LASTEXITCODE -ne 0) { throw "Download failed ($LASTEXITCODE): $Url. Run setup again to resume." }
    if ((Get-FileHash -LiteralPath $partial -Algorithm SHA256).Hash -ne $Sha256) {
        throw "SHA-256 mismatch: $partial. Preserve and inspect this file before retrying."
    }
    Move-Item -LiteralPath $partial -Destination $Path
}

$assets = @(
    @('llama-b12948-bin-win-cuda-12.4-x64.zip', 'c1425ca9f93cf0a344a31f34cee2c860ca6aca0c3d654ea869bffe6a118ec130'),
    @('cudart-llama-bin-win-cuda-12.4-x64.zip', '8c79a9b226de4b3cacfd1f83d24f962d0773be79f1e7b75c6af4ded7e32ae1d6')
)
foreach ($asset in $assets) {
    $archive = "$PSScriptRoot/downloads/$($asset[0])"
    Get-VerifiedFile "https://github.com/ggml-org/llama.cpp/releases/download/$($config.version)/$($asset[0])" $archive $asset[1]
    $marker = "$PSScriptRoot/runtime/$($asset[0]).installed"
    if (!(Test-Path -LiteralPath $marker)) {
        Expand-Archive -LiteralPath $archive -DestinationPath "$PSScriptRoot/runtime" -Force
        Set-Content -LiteralPath $marker -Value $asset[1]
    }
}
$server = Get-ChildItem "$PSScriptRoot/runtime" -Filter llama-server.exe -Recurse | Select-Object -First 1
if (!$server) { throw 'Official archive did not contain llama-server.exe.' }
& $server.FullName --version
if ($LASTEXITCODE -ne 0) { throw "llama-server version check failed: $LASTEXITCODE" }
& $server.FullName --help 2>&1 | Set-Content "$PSScriptRoot/results/server-help.txt"
if ($LASTEXITCODE -ne 0) { throw "llama-server help failed: $LASTEXITCODE" }
Get-VerifiedFile "https://huggingface.co/$($config.modelRepository)/resolve/$($config.modelRevision)/$($config.model)" "$PSScriptRoot/models/$($config.model)" $config.modelSha256
Write-Host 'Setup complete. Run ./start.ps1'
