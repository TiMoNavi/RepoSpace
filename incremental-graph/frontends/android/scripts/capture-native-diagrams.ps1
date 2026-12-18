[CmdletBinding()]
param(
    [string]$Serial = 'emulator-5572',
    [ValidateSet('Dark', 'Light')]
    [string]$Theme = 'Dark',
    [string]$OutputDirectory = (Join-Path $PSScriptRoot 'latest-native-diagrams')
)

$ErrorActionPreference = 'Stop'
$adbCommand = Get-Command adb -CommandType Application -ErrorAction Stop
$adbPath = $adbCommand.Source

function Invoke-CodeGraphAdb {
    param([Parameter(Mandatory)][string[]]$Arguments)

    $output = & $script:adbPath -s $script:Serial @Arguments
    if ($LASTEXITCODE -ne 0) {
        throw "adb failed with exit code $LASTEXITCODE. Arguments: $($Arguments -join ' ')"
    }
    return $output
}

$script:Serial = $Serial
$state = Invoke-CodeGraphAdb @('get-state')
if ($state -notcontains 'device') {
    throw "Android target '$Serial' is not ready. adb get-state returned '$state'."
}

$sizeLines = @(Invoke-CodeGraphAdb @('shell', 'wm', 'size'))
$sizeLine = $sizeLines | Where-Object { $_ -match '(\d+)x(\d+)' } | Select-Object -Last 1
if ($sizeLine -notmatch '(\d+)x(\d+)') {
    throw "Could not read the Android display size. Output: $($sizeLines -join ' ')"
}
$screenWidth = [int]$Matches[1]
$screenHeight = [int]$Matches[2]
if ($screenWidth -lt $screenHeight) {
    throw "The code graph browser expects a landscape tablet display. Current size is ${screenWidth}x${screenHeight}."
}

$referenceWidth = 2560.0
$referenceHeight = 1600.0
function Tap-CodeGraphReferencePoint {
    param([double]$X, [double]$Y)

    $actualX = [int][Math]::Round($X * $script:screenWidth / $script:referenceWidth)
    $actualY = [int][Math]::Round($Y * $script:screenHeight / $script:referenceHeight)
    Invoke-CodeGraphAdb @('shell', 'input', 'tap', "$actualX", "$actualY") | Out-Null
}

New-Item -ItemType Directory -Force -Path $OutputDirectory | Out-Null
$absoluteOutputDirectory = (Resolve-Path -LiteralPath $OutputDirectory).Path

# The app loads its current Archify catalog when it starts. This reverse mapping
# keeps the local Android emulator connected to the existing development service.
Invoke-CodeGraphAdb @('reverse', 'tcp:4173', 'tcp:4173') | Out-Null
Invoke-CodeGraphAdb @('shell', 'am', 'force-stop', 'com.example.codegraphandroid') | Out-Null
Invoke-CodeGraphAdb @('shell', 'am', 'start', '-n', 'com.example.codegraphandroid/.MainActivity') | Out-Null
Start-Sleep -Seconds 3

# Each launch uses the saved light theme. Switch explicitly so every run is reproducible.
if ($Theme -eq 'Dark') {
    Tap-CodeGraphReferencePoint -X 2330 -Y 145
    Start-Sleep -Milliseconds 700
}

$screens = @(
    @{ Name = '01-architecture'; Y = 333 },
    @{ Name = '02-file-tree'; Y = 426 },
    @{ Name = '03-sequence'; Y = 519 },
    @{ Name = '04-workflow'; Y = 610 },
    @{ Name = '05-dataflow'; Y = 702 },
    @{ Name = '06-lifecycle'; Y = 793 },
    @{ Name = '07-erd'; Y = 885 },
    @{ Name = '08-class'; Y = 976 },
    @{ Name = '09-timeline'; Y = 1068 },
    @{ Name = '10-waterfall'; Y = 1160 }
)

foreach ($screen in $screens) {
    Tap-CodeGraphReferencePoint -X 185 -Y $screen.Y
    Start-Sleep -Milliseconds 850
    $devicePath = '/sdcard/codegraph-visual-check.png'
    $outputPath = Join-Path $absoluteOutputDirectory "$($Theme.ToLowerInvariant())-$($screen.Name).png"
    Invoke-CodeGraphAdb @('shell', 'screencap', '-p', $devicePath) | Out-Null
    Invoke-CodeGraphAdb @('pull', $devicePath, $outputPath) | Out-Null
    $file = Get-Item -LiteralPath $outputPath
    Write-Output "$($file.Name) $($file.Length) bytes"
}
