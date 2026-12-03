$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$url = 'http://127.0.0.1:43192'
function Test-Editor {
    try { return (Invoke-RestMethod "$url/api/health" -TimeoutSec 2).app -eq 'content-hq-editor' } catch { return $false }
}
if (-not (Test-Editor)) {
    $child = Start-Process -FilePath (Get-Command node).Source -ArgumentList 'asset/desktop.mjs' -WorkingDirectory $root -WindowStyle Hidden -PassThru
    for ($i=0; $i -lt 20 -and -not (Test-Editor) -and -not $child.HasExited; $i++) {Start-Sleep -Milliseconds 200}
}
if (-not (Test-Editor)) { throw '콘텐츠 HQ를 시작하지 못했습니다. 43192 포트와 Node.js 설치를 확인하세요.' }
Start-Process $url
