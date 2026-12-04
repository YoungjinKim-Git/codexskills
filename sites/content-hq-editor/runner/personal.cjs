'use strict';
const fs=require('node:fs/promises');
const path=require('node:path');
const {existsSync}=require('node:fs');
const {randomBytes,createHash}=require('node:crypto');
const {setTimeout:delay}=require('node:timers/promises');
const {cardRoot}=require('./paths.cjs');
const {execute}=require('./start.cjs');
const site='https://content-hq-card-editor.foellie2.chatgpt.site';
async function deviceKey(dir){
 const file=path.join(dir,'device.key');
 try{await fs.writeFile(file,randomBytes(32).toString('hex'),{flag:'wx',mode:0o600})}catch(e){if(e.code!=='EEXIST')throw e}
 return fs.readFile(file,'utf8');
}
async function main(){
 const dir=path.join(process.env.LOCALAPPDATA,'ContentHQEditorRunner','personal');
 await fs.mkdir(dir,{recursive:true});
 const device=await deviceKey(dir);
 const puppeteer=require(require.resolve('puppeteer',{paths:[cardRoot]}));
 const exe=[process.env.PROGRAMFILES,process.env['PROGRAMFILES(X86)'],process.env.LOCALAPPDATA].filter(Boolean).flatMap(base=>['Microsoft/Edge/Application/msedge.exe','Google/Chrome/Application/chrome.exe'].map(name=>path.join(base,name))).find(existsSync);
 const browser=await puppeteer.launch({headless:false,executablePath:exe,userDataDir:path.join(dir,'browser'),defaultViewport:null});
 const page=(await browser.pages())[0]||await browser.newPage();
 const controller=new AbortController();
 browser.on('disconnected',()=>controller.abort());
 page.on('close',()=>controller.abort());
 async function request(route,data){
   const reply=await page.evaluate(async({site,route,data,device})=>{
     if(location.origin!==site)throw Error('사이트 로그인을 완료해 주세요.');
     const response=await fetch('/api/'+route,{method:'POST',redirect:'error',headers:{'Content-Type':'application/json','X-HQ-Device':device},body:JSON.stringify(data),signal:AbortSignal.timeout(90000)});
     return {status:response.status,data:await response.json()};
   },{site,route,data,device});
   if(reply.status>=400)throw Object.assign(Error(reply.data.error||'연결을 확인해 주세요.'),{status:reply.status});
   return reply.data;
 }
 try{
 await page.goto(site,{waitUntil:'domcontentloaded'});
 const api=(route,data)=>request('runner/'+route,data);
 while(!controller.signal.aborted){
  try{
   if(new URL(page.url()).origin===site){
    const consent=await page.evaluate(()=>{if(!window.hqPersonalDevice){window.hqPersonalDevice=true;window.dispatchEvent(new Event('hq-device-ready'))}const accepted=window.hqDeviceConsent===true;window.hqDeviceConsent=false;return accepted});
    if(consent){
     try{await request('device/connect',{device});await page.evaluate(()=>window.dispatchEvent(new CustomEvent('hq-device-result',{detail:'연결되었습니다.'})))}
     catch(e){await page.evaluate(detail=>window.dispatchEvent(new CustomEvent('hq-device-result',{detail})),e.message);throw e}
    }
    const paired=(await api('status',{})).paired;
    await page.evaluate(value=>{if(window.hqThisDevice!==value){window.hqThisDevice=value;window.dispatchEvent(new Event('hq-device-ready'))}},paired);
    if(paired){
     const {job}=await api('claim',{});
     if(job)await execute({job,site:site+'/'+createHash('sha256').update(device).digest('hex'),api,signal:controller.signal,historyKey:createHash('sha256').update(device).digest('hex')});
    }
   }
  }catch(e){if(!controller.signal.aborted)console.log(e.message)}
  await delay(2500);
 }
 }finally{await browser.close()}
}
main().catch(e=>{console.error(e.message);process.exitCode=1});

