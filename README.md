# 콘텐츠 HQ

팀원 각자의 PC에서 Codex로 주제를 조사하고 보도자료, 공식 블로그, 인스타그램 카드뉴스를 제작합니다.

## 사이트에서 제작하기

팀원은 평소 사용하는 브라우저에서 [콘텐츠 HQ](https://content-hq-card-editor.foellie2.chatgpt.site/)를 열고 로그인해 제작을 요청합니다. 지정된 공용 작업 PC가 처리합니다. 시작 프로그램은 공용 작업 PC에서만 실행합니다. 각자 Codex에서 직접 스킬을 사용할 수도 있습니다.

## 처음 사용하는 팀원

1. 이 저장소 전체를 복제하거나 GitHub의 **Code → Download ZIP**으로 내려받아 압축을 풉니다. 숨김 폴더인 `.agents`를 포함해 폴더 구조를 유지하세요.
2. Codex에서 `AGENTS.md`가 있는 저장소 최상위 폴더를 프로젝트로 열고 본인의 계정으로 로그인합니다. 최신 자료 조사에는 웹 검색을 사용합니다.
3. 새 채팅에서 **$content-hq 오늘의 이슈 추천해 줘** 또는 **$content-hq 이 링크를 분석해 줘**라고 요청합니다. 브리프를 받은 뒤 **1번 공식 블로그와 카드뉴스**처럼 선택합니다.
4. 결과물은 이 프로젝트의 `콘텐츠-HQ/YYYY-MM-DD/`에서 확인합니다.

## 카드뉴스를 처음 만드는 PC

Node.js 22 이상과 npm을 준비하고 저장소 최상위 폴더에서 아래 명령을 한 번 실행합니다. 설치 중 인터넷 연결이 필요합니다.

```sh
npm ci --prefix instagram-card-news
```

Puppeteer가 내려받은 브라우저를 사용합니다. 기존 Chrome이나 Edge를 사용하려면 환경 변수 `PUPPETEER_EXECUTABLE_PATH`에 그 PC의 실제 브라우저 실행 파일 경로를 지정하세요. 유튜브 원본 영상 캡처를 사용할 Windows PC에서는 PowerShell에서 `.\content-hq-pc\setup-video-tools.ps1`을 한 번 실행합니다.

마이펫닥터의 Codex 스타일 이름은 `mypet_01`, `mypet_02`, `mypet_03`입니다. 기존 Windows 카드 편집기는 `sites/content-hq-editor/작업실 열기.cmd`로 엽니다. 편집기에서 새 제작을 요청할 때는 해당 PC에 Codex CLI를 설치하고 로그인하세요. 

## 업데이트

Git으로 복제한 팀원은 프로젝트 폴더에서 `git pull --ff-only`를 실행하고 새 Codex 채팅을 엽니다. 의존성 잠금 파일이 바뀌면 카드뉴스 설치 명령을 다시 실행하세요. ZIP을 사용한다면 새 버전을 별도 폴더에 풉니다.


