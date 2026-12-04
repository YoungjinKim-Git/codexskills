param([switch]$CheckOnly)
$ErrorActionPreference='Stop'
try {
    $root=(Resolve-Path (Join-Path $PSScriptRoot '../../..')).Path
    Set-Location -LiteralPath $root
    $cardRoot=Join-Path $root 'instagram-card-news'
    $ready=Test-Path (Join-Path $cardRoot 'node_modules/puppeteer/package.json')
    $node=$null
    $candidates=@((Get-Command node.exe -ErrorAction SilentlyContinue).Source, "$env:ProgramFiles\nodejs\node.exe", "$env:USERPROFILE\.cache\codex-runtimes\codex-primary-runtime\dependencies\node\bin\node.exe")
    foreach($candidate in $candidates){
        if($candidate -and (Test-Path -LiteralPath $candidate)){
            $major=& $candidate -p 'process.versions.node.split(".")[0]'
            if([int]$major -ge 22){$node=$candidate;break}
        }
    }
    $npm=(Get-Command npm.cmd -ErrorAction SilentlyContinue).Source
    if(!$npm -and (Test-Path "$env:ProgramFiles\nodejs\npm.cmd")){$npm="$env:ProgramFiles\nodejs\npm.cmd"}
    if(!$node -or (!$ready -and !$npm)){
        if($CheckOnly){throw 'Node.js 22 이상과 npm 설치가 필요합니다.'}
        Write-Host '이 PC에는 처음 한 번 Node.js와 npm 설치가 필요합니다.'
        if((Read-Host '설치하려면 Y를 입력하고 Enter를 누르세요') -ne 'Y'){exit 1}
        & winget.exe install --id OpenJS.NodeJS.LTS --exact --accept-source-agreements --accept-package-agreements
        if(!(Test-Path "$env:ProgramFiles\nodejs\npm.cmd")){throw 'Node.js 설치를 마친 뒤 이 파일을 다시 열어 주세요.'}
        $node="$env:ProgramFiles\nodejs\node.exe"
        $npm="$env:ProgramFiles\nodejs\npm.cmd"
    }
    $codex=(Get-Command codex.exe -ErrorAction SilentlyContinue).Source
    if(!$codex){$codex=(Get-ChildItem "$env:LOCALAPPDATA\OpenAI\Codex\bin" -Filter codex.exe -File -Recurse -ErrorAction SilentlyContinue | Sort-Object LastWriteTime -Descending | Select-Object -First 1).FullName}
    if(!$codex){throw 'Codex 앱을 설치하고 한 번 실행한 뒤 다시 열어 주세요.'}
    $env:HQ_CODEX_EXE=$codex
    $env:Path=(Split-Path $node)+';'+(Split-Path $codex)+';'+$env:Path
    if($CheckOnly){Write-Host 'Node.js 및 Codex 실행 경로를 확인했습니다.';exit 0}
    if(!$ready){
        Write-Host '처음 실행에 필요한 파일을 설치합니다. 잠시 기다려 주세요.'
        & $npm ci --prefix $cardRoot
        if($LASTEXITCODE){throw '필요한 파일을 받지 못했습니다. 인터넷 연결을 확인해 주세요.'}
    }
    & $codex login status
    if($LASTEXITCODE){& $codex login;if($LASTEXITCODE){throw 'Codex 로그인을 완료한 뒤 다시 열어 주세요.'}}
    & $node (Join-Path $PSScriptRoot 'personal.cjs')
    exit $LASTEXITCODE
} catch {Write-Host $_.Exception.Message;exit 1}
