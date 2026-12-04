@echo off
chcp 65001 >nul
cd /d "%~dp0"
where node >nul 2>&1 || (echo Node.js 22 이상을 먼저 설치해 주세요. & pause & exit /b 1)
where codex >nul 2>&1 || (echo Codex CLI를 먼저 설치해 주세요. & pause & exit /b 1)
call codex login status >nul 2>&1 || call codex login
if errorlevel 1 (pause & exit /b 1)
if not exist "instagram-card-news\node_modules\puppeteer\package.json" (
 call npm ci --prefix instagram-card-news
 if errorlevel 1 (pause & exit /b 1)
)
node sites\content-hq-editor\runner\personal.cjs
if errorlevel 1 pause
