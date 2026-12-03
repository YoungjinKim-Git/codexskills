[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)][string]$Site,
    [switch]$PrivateSite
)
$ErrorActionPreference = 'Stop'
if (-not $env:HQ_RUNNER_TOKEN) {
    $pairing = Read-Host '관리자가 발급한 PC 실행 키' -AsSecureString
    $env:HQ_RUNNER_TOKEN = [System.Net.NetworkCredential]::new('', $pairing).Password
}
if ($PrivateSite -and -not $env:HQ_SITE_SERVICE_TOKEN) {
    $service = Read-Host '사이트 관리자가 제공한 서비스 접근 토큰' -AsSecureString
    $env:HQ_SITE_SERVICE_TOKEN = [System.Net.NetworkCredential]::new('', $service).Password
}
try {
    & node (Join-Path $PSScriptRoot 'start.cjs') --site $Site
    $status = $LASTEXITCODE
} finally {
    Remove-Item Env:HQ_RUNNER_TOKEN -ErrorAction SilentlyContinue
    Remove-Item Env:HQ_SITE_SERVICE_TOKEN -ErrorAction SilentlyContinue
}
exit $status
