'use strict';
const fs=require('node:fs');
const path=require('node:path');
const site='https://content-hq-card-editor.foellie2.chatgpt.site';
const file=path.join(process.env.LOCALAPPDATA,'ContentHQEditorRunner','shared','runner.key');
if(!fs.existsSync(file)){console.error('공용 작업 PC에서만 실행할 수 있습니다. 팀원은 일반 브라우저에서 콘텐츠 HQ를 열어 주세요.');process.exit(1)}
process.env.HQ_RUNNER_TOKEN=fs.readFileSync(file,'utf8').trim();
require('./start.cjs').main(['--site',site,...process.argv.slice(2)]).catch(e=>{console.error(e.message);process.exitCode=1});
