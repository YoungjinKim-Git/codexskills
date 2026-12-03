# 콘텐츠 HQ 작업 PC 연결

팀원의 웹 요청을 이 PC의 ChatGPT 로그인과 프로젝트에 있는 콘텐츠 HQ 스킬로 처리한다. 같은 프로젝트 버전의 `.agents/skills`, `instagram-card-news`, `content-hq-pc/youtube-frames.cjs`, `브랜드자료`가 필요하다. PC는 작업을 기다리는 동안 사이트로 HTTPS 요청을 보낸다. 카드 편집과 다운로드는 브라우저에서 처리한다.

## Windows에서 시작

1. 이 프로젝트를 내려받고 Node.js 22 이상과 Chrome 또는 Edge를 준비한다. 최초 설치 시 `npm ci --prefix instagram-card-news`로 기존 렌더러의 의존성을 설치한다.
2. `codex login status`에서 `Logged in using ChatGPT`를 확인한다. 로그인 전이라면 PC에서 `codex login`을 실행한다. PC의 계정에 적용되는 사용량과 웹 검색·이미지 생성 기능을 사용한다.
3. 사이트 관리자가 발급한 PC 실행 키를 준비한다. 아래 명령의 웹 주소를 실제 사이트 주소로 바꾸고, 입력창에 키를 붙여 넣는다. 비공개 Sites는 관리자가 제공한 서비스 접근 토큰도 입력한다. 웹의 ‘PC 연결’에는 관리자가 별도로 발급한 웹 연결 코드를 입력하거나 전달받은 연결 링크를 연다.

```powershell
.\sites\content-hq-editor\runner\connect.ps1 -Site "https://실제-사이트-주소" -PrivateSite
```

4. 창을 열어 두고 웹에서 주제나 URL을 입력한다. 같은 PC에서 주제 조사, 채널별 초안 작성과 검수, 카드 PNG 검수가 차례로 실행된다. 종료는 Ctrl+C다. PC가 오프라인일 때 제출한 작업은 연결을 다시 시작하면 처리한다.

이미 환경변수로 `HQ_RUNNER_TOKEN`과 비공개 사이트의 `HQ_SITE_SERVICE_TOKEN`을 공급하는 관리자 실행 환경은 `node sites/content-hq-editor/runner/start.cjs --site https://실제-사이트-주소`를 사용한다. `--once`는 대기 중인 작업 한 건을 확인하고 끝낸다. 실행 경로가 PATH에 없는 경우 `HQ_CODEX_EXE`에 Codex 실행 파일의 절대 경로를 지정한다. 사용자 로그인 자격은 PC의 Codex가 관리한다.

## 원고와 카드

- 데일리는 최근 24시간부터 최대 7일까지 조사한다. URL·키워드 분석은 원문 발행처와 링크를 확인해 브리프를 돌려준다.
- 보도자료와 공식 블로그는 각 스킬의 원고·검토 절차를 거친다. 카드 설정을 기다리는 동안 선택한 다른 채널의 원고를 만들 수 있다.
- 사진 자동 구성은 원문 자료, 원본 영상의 장면, 사용 조건이 확인된 검색 사진과 설명용 생성 이미지를 장별로 확인한다. YouTube 장면 사용은 기존 프로젝트의 yt-dlp 및 ffmpeg 설치를 사용한다. 확보하지 못한 증빙 사진과 남은 검토 사항은 결과 메모에 적힌다.
- 카드 제작은 선택한 세트의 원본 HTML·폰트와 1080×1350 렌더러로 미리보기를 만든 다음 실제 PNG를 검수한다. 완성 원고·출처와 검수한 카드 데이터를 웹으로 돌려준다. 큰 사진은 전체 전송량을 넘을 때만 편집용 사본을 만든다. 같은 사본이 검수 PNG와 편집기 양쪽에 쓰인다.
- PC에 보관하는 결과는 `콘텐츠-HQ/한국날짜/주제-작업번호` 안에 저장한다. 완료 응답은 네트워크 재시도를 위해 사용자 계정의 `%LOCALAPPDATA%/ContentHQEditorRunner/results`에도 보관한다.
