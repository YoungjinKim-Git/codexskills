$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$install = Join-Path $env:LOCALAPPDATA 'ContentHQPC\video-tools'
$stage = Join-Path ([IO.Path]::GetTempPath()) ('content-hq-tools-' + [guid]::NewGuid().ToString('N'))
[IO.Directory]::CreateDirectory($stage) | Out-Null
function Download-Verified($Url, $Name, $Expected) {
    $file = Join-Path $stage $Name
    Invoke-WebRequest -UseBasicParsing -Uri $Url -OutFile $file -TimeoutSec 180
    if ((Get-FileHash -LiteralPath $file -Algorithm SHA256).Hash -ne $Expected) {
        throw "Checksum mismatch: $Name"
    }
    return $file
}
try {
    $yt = Download-Verified 'https://github.com/yt-dlp/yt-dlp/releases/download/2026.11.23/yt-dlp.exe' 'yt-dlp.exe' '622ed48023cac1daa52a3bf3a6ac38f03514de214b5f0fa069389fd0f6d17e5c'
    $wheel = Download-Verified 'https://files.pythonhosted.org/packages/d9/07/73b19acba7237928a8199c5526d9370b842bf51db457c4cbe835d7d2b9cd/imageio_ffmpeg-0.8.2-py3-none-win_amd64.whl' 'ffmpeg.whl' 'c5d528e1daa9c17c71d7a600c31e1a0983ca739a20dd014159b2b7431b0b1ea7'
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    $zip = [IO.Compression.ZipFile]::OpenRead($wheel)
    $ff = Join-Path $stage 'ffmpeg.exe'
    try {
        $entries = @($zip.Entries | Where-Object { $_.FullName -match '^imageio_ffmpeg/binaries/ffmpeg[^/]*\.exe$' })
        if ($entries.Count -ne 1) { throw 'Expected one Windows ffmpeg binary in the verified wheel.' }
        [IO.Compression.ZipFileExtensions]::ExtractToFile($entries[0], $ff)
    } finally { $zip.Dispose() }
    [IO.Directory]::CreateDirectory($install) | Out-Null
    Copy-Item -LiteralPath $yt -Destination (Join-Path $install 'yt-dlp.exe') -Force
    Copy-Item -LiteralPath $ff -Destination (Join-Path $install 'ffmpeg.exe') -Force
    Write-Output "Installed verified media tools in $install"
} finally {
    # Only remove literal files created in this script's private staging folder.
    foreach ($name in 'yt-dlp.exe','ffmpeg.whl','ffmpeg.exe') {
        $candidate = Join-Path $stage $name
        if ([IO.File]::Exists($candidate)) { [IO.File]::Delete($candidate) }
    }
    [IO.Directory]::Delete($stage)
}
