import http from 'node:http';
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, writeFile, rename, readdir } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { processJob } from '../runner/jobs.cjs';
import paths from '../runner/paths.cjs';

const client=fileURLToPath(new URL('../dist/client/',import.meta.url));
const port=Number(process.env.HQ_EDITOR_PORT || 43192);
const origin='http://127.0.0.1:'+port;
const base=path.join(process.env.LOCALAPPDATA || os.tmpdir(),'ContentHQEditorRunner','local-jobs');
const mime={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json','.webp':'image/webp','.txt':'text/plain; charset=utf-8','.woff2':'font/woff2','.ttf':'font/ttf'};
const jobId=/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/;
let queue=Promise.resolve();
const response=(res,status,value)=>{res.writeHead(status,{'content-type':'application/json; charset=utf-8','cache-control':'no-store'});res.end(JSON.stringify(value));};
const record=id=>path.join(base,id+'.json');
async function update(id,data) {
  const temp=path.join(base,id+'.'+randomUUID()+'.tmp');
  await writeFile(temp,JSON.stringify(data));
  await rename(temp,record(id));
}
function schedule(job) {
  queue=queue.then(async()=>{
    await update(job.id,{status:'running',job});
    try{
      const result=await paths.session.run({historyKey:'local-editor'},()=>processJob(job,origin));
      await update(job.id,{status:'done',result});
    }catch(error){await update(job.id,{status:'failed',error:error.message});}
  }).catch(error=>console.error('작업 저장 실패',error.message));
}
async function handle(req,res) {
  if(req.headers.host!=='127.0.0.1:'+port || (req.headers.origin && req.headers.origin!==origin))return response(res,403,{error:'작업 PC의 편집기 주소를 사용하세요.'});
  const url=new URL(req.url,origin);
  if(req.method==='GET' && url.pathname==='/api/session')return response(res,200,{paired:true,online:true});
  if(req.method==='GET' && url.pathname==='/api/health')return response(res,200,{app:'content-hq-editor',mode:'pc'});
  if(req.method==='POST' && url.pathname==='/api/jobs') {
    if(!String(req.headers['content-type']).startsWith('application/json'))return response(res,415,{error:'JSON 요청만 받을 수 있습니다.'});
    let length=0;const chunks=[];
    for await(const chunk of req){length+=chunk.length;if(length>24*1024*1024)return response(res,413,{error:'자료를 24MB 이하로 줄여 주세요.'});chunks.push(chunk);}
    let job;
    try{job=JSON.parse(Buffer.concat(chunks).toString());}catch{return response(res,400,{error:'입력을 확인해 주세요.'});}
    if(!jobId.test(job?.id)||!['brief','produce'].includes(job.kind)||!job.input)return response(res,400,{error:'작업 내용을 확인해 주세요.'});
    try{await writeFile(record(job.id),JSON.stringify({status:'pending',job}),{flag:'wx'});schedule(job);}catch(error){if(error.code!=='EEXIST')throw error;}
    return response(res,202,{id:job.id});
  }
  const id=url.pathname.slice('/api/jobs/'.length);
  if(req.method==='GET' && url.pathname.startsWith('/api/jobs/') && jobId.test(id)) {
    const {status,error,result}=JSON.parse(await readFile(record(id),'utf8'));
    return response(res,200,{status,error,result});
  }
  if(!['GET','HEAD'].includes(req.method))return response(res,405,{error:'지원하지 않는 요청입니다.'});
  const requested=decodeURIComponent(url.pathname==='/'?'index.html':url.pathname.slice(1));
  const filename=path.resolve(client,requested);
  if(!filename.startsWith(path.resolve(client)+path.sep) || !Object.hasOwn(mime,path.extname(filename)))return response(res,404,{error:'경로를 확인해 주세요.'});
  const bytes=await readFile(filename);
  res.writeHead(200,{'content-type':mime[path.extname(filename)],'content-length':bytes.length,'cache-control':'no-cache','x-content-type-options':'nosniff'});
  res.end(req.method==='HEAD'?null:bytes);
}
await mkdir(base,{recursive:true});
const server=http.createServer((req,res)=>{handle(req,res).catch(error=>response(res,error.code==='ENOENT'?404:500,{error:error.code==='ENOENT'?'파일이나 작업을 찾을 수 없습니다.':'요청을 완료하지 못했습니다.'}));});
server.on('error',error=>{console.error(error.code);process.exit(1);});
server.listen(port,'127.0.0.1',async()=>{
  console.log(origin);
  for(const name of (await readdir(base)).filter(x=>x.endsWith('.json')).sort()){
    try{const item=JSON.parse(await readFile(path.join(base,name),'utf8'));if(item.status==='pending' && item.job)schedule(item.job);
      if(item.status==='running' && item.job)await update(item.job.id,{status:'failed',error:'제작 중 작업 PC가 재시작되었습니다. 같은 브리프에서 다시 제작해 주세요.'});}catch(error){console.error('작업 복구 상태를 확인하세요.',error.code);}
  }
});
