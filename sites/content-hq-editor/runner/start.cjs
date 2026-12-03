'use strict';

const fs=require('node:fs/promises');
const path=require('node:path');
const os=require('node:os');
const {createHash,randomUUID}=require('node:crypto');
const {setTimeout:delay}=require('node:timers/promises');
const {session}=require('./paths.cjs');
const {processJob}=require('./jobs.cjs');

function settings(argv,env=process.env){
  const positional=[];
  let once=false,site=env.HQ_SITE_URL,token=env.HQ_RUNNER_TOKEN;
  for(let i=0;i<argv.length;i++){
    if(argv[i]==='--site')site=argv[++i];
    else if(argv[i]==='--token')token=argv[++i];
    else if(argv[i]==='--once')once=true;
    else positional.push(argv[i]);
  }
  if(positional.length || !site || !token)throw new Error('사용법: node sites/content-hq-editor/runner/start.cjs --site <웹 주소>. 연결 코드는 HQ_RUNNER_TOKEN으로 전달하세요.');
  const url=new URL(site);
  const loopback=['127.0.0.1','[::1]','localhost'].includes(url.hostname);
  if(url.username||url.password||url.search||url.hash||url.pathname!=='/'||!(url.protocol==='https:'||(loopback&&url.protocol==='http:')))throw new Error('HTTPS 사이트의 첫 화면 주소를 입력해 주세요.');
  const serviceToken=env.HQ_SITE_SERVICE_TOKEN;
  return {site:url.origin,token,serviceToken,once};
}

function connection({site,token,serviceToken}){
  return async(endpoint,payload,{timeout=35000}={})=>{
    const headers={'Content-Type':'application/json',Authorization:'Bearer '+token};
    if(serviceToken)headers['OAI-Sites-Authorization']='Bearer '+serviceToken;
    const response=await fetch(site+'/api/runner/'+endpoint,{method:'POST',redirect:'error',headers,body:JSON.stringify(payload),signal:AbortSignal.timeout(timeout)});
    if(!response.ok){
      const error=new Error('작업 연결 응답 '+response.status);
      error.status=response.status; throw error;
    }
    if(endpoint!=='claim')return;
    if(!response.headers.get('content-type')?.includes('application/json'))throw new Error('사이트가 작업 응답을 주지 않았습니다. 사이트 주소와 접근용 서비스 자격을 확인해 주세요.');
    return response.json();
  };
}

function cacheFile(site,id){
  const cache=path.join(process.env.LOCALAPPDATA || path.join(os.homedir(),'.local','state'),'ContentHQEditorRunner','results');
  const hash=createHash('sha256').update(site+':'+id).digest('hex');
  return path.join(cache,hash+'.json');
}

async function remember(filename,payload){
  await fs.mkdir(path.dirname(filename),{recursive:true,mode:0o700});
  const temp=filename+'.'+randomUUID()+'.tmp';
  try{
    await fs.writeFile(temp,JSON.stringify(payload),{flag:'wx',mode:0o600});
    await fs.rename(temp,filename);
  }finally{await fs.unlink(temp).catch(()=>{});}
}

async function execute({job,site,api,handle=processJob,signal,cache=cacheFile,historyKey}){
  if(!job?.id || !job?.lease || !job.kind)throw new Error('작업 번호와 임대를 확인할 수 없습니다.');
  const {id,lease}=job,controller=new AbortController(),key={id,lease};
  const active=signal?AbortSignal.any([controller.signal,signal]):controller.signal;
  const trace=[];
  let busy=false,lastRenew=Date.now(),step='요청을 확인하고 있습니다.';
  const tick=async()=>{
    if(busy||active.aborted)return;
    busy=true;
    try{await api('renew',{...key,progress:step,trace:trace.slice(-400)},{timeout:18000});lastRenew=Date.now();}
    catch(e){if([401,403,404,409,410].includes(e.status)||Date.now()-lastRenew>110000)controller.abort(new Error('작업 임대가 만료됐습니다.'));}
    finally{busy=false;}
  };
  const ticker=setInterval(tick,30000);
  const file=cache(site,String(id));
  try{
    let payload;
    try{payload=JSON.parse(await fs.readFile(file,'utf8'));}catch(e){if(e.code!=='ENOENT')throw e;}
    if(!payload){
      try{
        const result=await session.run({signal:active,historyKey,trace},()=>handle(job,site,detail=>{step=String(detail || '').slice(0,260);}));
        active.throwIfAborted();
        payload={result};
      }catch(e){
        active.throwIfAborted();
        const reason=String(e.message || '작업 중 오류가 발생했습니다.');
        payload={error:/(?:ENOENT|EACCES|EPERM|[A-Za-z]:[\\/]|[\\/]Users[\\/])/.test(reason)?'PC에서 공통 스킬·템플릿 또는 작업 파일을 열 수 없습니다. 실행 프로그램과 자료 폴더를 확인해 주세요.':reason.slice(0,900)};
      }
      if(trace.length)payload.trace=trace.slice(-400);
      await remember(file,payload);
    }
    active.throwIfAborted();
    try{await api('finish',{...key,...payload},{timeout:90000});}
    catch(e){
      if(e.status!==413||!payload.result)throw e;
      await api('finish',{...key,error:'이미지 합계가 서버의 전송 용량을 초과했습니다. PC 작업 폴더에 원본을 보관했습니다. 더 작은 사진을 선택해 새로 요청해 주세요.'});
    }
    return true;
  }finally{clearInterval(ticker);}
}

async function main(argv){
  const opts=settings(argv);
  delete process.env.HQ_RUNNER_TOKEN;
  delete process.env.HQ_SITE_SERVICE_TOKEN;
  const api=connection(opts),cancel=new AbortController();
  const historyKey=createHash('sha256').update(opts.site+' '+opts.token).digest('hex');
  process.once('SIGINT',()=>cancel.abort());
  process.once('SIGTERM',()=>cancel.abort());
  console.log('콘텐츠 HQ 연결 · '+opts.site+' · 종료 Ctrl+C');
  let failures=0;
  for(;;){
    if(cancel.signal.aborted)break;
    try{
      const {job}=await api('claim',{});
      if(job){
        console.log('작업 시작 · '+job.kind);
        await execute({job,site:opts.site,api,signal:cancel.signal,historyKey});
        console.log('작업 결과 전송 완료');
      }
      failures=0;
      if(opts.once)break;
      if(job)continue;
    }catch(e){
      if(cancel.signal.aborted)break;
      if([401,403].includes(e.status))throw new Error('PC 연결 코드 또는 사이트 서비스 자격이 만료되었거나 거부되었습니다. 연결 설정을 확인하세요.');
      if(opts.once)throw e;
      failures++;
      console.error('연결 재시도 · '+(e.status?'응답 '+e.status:e.message));
    }
    await delay(Math.min(30000,3000*Math.max(1,failures)),undefined,{signal:cancel.signal}).catch(()=>{});
  }
}
module.exports={connection,execute,settings,main};
if(require.main===module)main(process.argv.slice(2)).catch(e=>{console.error(e.message);process.exitCode=1;});
