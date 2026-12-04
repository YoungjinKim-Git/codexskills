'use strict';

const fs=require('node:fs/promises');
const path=require('node:path');
const os=require('node:os');
const {createHash}=require('node:crypto');
const {root,activeSignal,session}=require('./paths.cjs');
const {research,editorialPlan,visualOutline,writeChannel,publicUrl}=require('./engine.cjs');
const {styles,imageType,projectSlides,fitTransfer}=require('./cards.cjs');
const channels=['press','blog','cards'];
const digest=value=>createHash('sha256').update(value).digest('hex');
const clean=(value,max=300)=>typeof value==='string'?value.trim().slice(0,max):'';
const strings=(arr,max)=>Array.isArray(arr)?arr.slice(0,max).map(s=>clean(s)).filter(Boolean):[];
const options=(opts,choices)=>choices.includes(opts)?opts:undefined;
const day=()=>new Date().toLocaleDateString('sv-SE',{timeZone:'Asia/Seoul'});

function sourceInput(o={}){
  const mode=options(o.mode,['url','keyword','daily','direct']);
  const query=clean(o.query || o.input,mode==='direct'?24000:2400);
  if(!mode || (mode!=='daily'&&!query) || (mode==='url'&&!publicUrl(query)))throw new Error('데일리 추천, 공개 원문 URL 또는 키워드를 확인해 주세요.');
  return {mode,input:query,brand:clean(o.brand,80) || '브랜드 없음',audience:clean(o.audience),memo:clean(o.memo,2500)};
}

function selectedTopic(topic={}){
  if(!clean(topic.title))throw new Error('제작할 브리프를 선택해 주세요.');
  const input=topic.sourceInput?sourceInput(topic.sourceInput):sourceInput({mode:'keyword',query:topic.title});
  const facts=(Array.isArray(topic.facts)?topic.facts:[]).slice(0,24).map(f=>({text:clean(f?.text,1800),issuer:clean(f?.issuer),date:clean(f?.date,60),url:clean(f?.url,2500)})).filter(f=>f.text&&f.issuer&&(publicUrl(f.url)||(input.mode==='direct'&&!f.url)));
  if(!facts.length)throw new Error('확인한 출처가 있는 주제를 선택해 주세요.');
  return {title:clean(topic.title),reason:clean(topic.reason,1500),audience:clean(topic.audience),keywords:strings(topic.keywords,12),facts,checks:strings(topic.checks,20),directions:(Array.isArray(topic.directions)?topic.directions:[]).filter(d=>channels.includes(d?.channel)).map(d=>({channel:d.channel,direction:clean(d.direction,1500)})),pressType:options(topic.pressType,['제품 발표형','정보 제공형']),sourceInput:input,providedMaterial:input.mode==='direct'};
}

async function settings(o,topic){
  const allowedBrands=(await fs.readdir(path.join(root,'브랜드자료'),{withFileTypes:true})).filter(item=>item.isDirectory()).map(item=>item.name);
  const brand=clean(o.brand || topic.sourceInput?.brand,80);
  if(brand&&!['공통','브랜드 없음',...allowedBrands].includes(brand))throw new Error('등록된 발행 브랜드를 선택해 주세요.');
  const selected=[...new Set(o.channels || [])];
  if(!selected.length || selected.some(c=>!channels.includes(c)))throw new Error('제작할 채널을 선택해 주세요.');
  const selection={brand:!brand || brand==='공통'?'브랜드 없음':brand,channels:selected,audience:clean(o.audience || topic.audience),memo:clean(o.memo,2500),pressType:options(o.pressType,['제품 발표형','정보 제공형','자동 추천']) || '자동 추천'};
  if(selected.includes('cards')&&o.card?.confirmed===true){
    const c=o.card;
    if(!styles.includes(c.style)||!Number.isInteger(c.count)||c.count<5||c.count>12||!options(c.images,['auto','text','upload'])||!Number.isFinite(c.opacity)||c.opacity<0||c.opacity>1)throw new Error('카드 세트·장수·이미지 방식·표지 설정을 확인해 주세요.');
    selection.card={style:c.style,count:c.count,tone:clean(c.tone),account:c.hideAccount?'':clean(c.account,80).replace(/^@/,''),hideAccount:Boolean(c.hideAccount),overlay:Boolean(c.overlay),opacity:c.opacity,imageMode:c.images,videoFallback:c.videoFallback===true,placements:[]};
  }
  return selection;
}

async function userImages(list,dir,card){
  if(!Array.isArray(list) || !list.length || list.length>card.count*3)throw new Error('첨부할 사진과 배치할 장을 확인해 주세요.');
  const images=[],slots=new Set();
  let size=0;
  for(const [i,item] of list.entries()){
    const slide=item.slide??i+1,slot=item.slot??1;
    if(!Number.isInteger(slide)||slide<1||slide>card.count||!Number.isInteger(slot)||slot<1||slot>(card.style==='mypet_01'?3:2)||slots.has(slide+'/'+slot))throw new Error('첨부 사진의 장과 위치를 확인해 주세요.');
    slots.add(slide+'/'+slot);
    const match=/^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z\d+/]+={0,2})$/.exec(item.dataUrl || '');
    if(!match || match[2].length>20*1024*1024)throw new Error('사진당 최대 15MB의 PNG, JPEG, WebP를 첨부해 주세요.');
    const bytes=Buffer.from(match[2],'base64');size+=bytes.length;
    if(size>48*1024*1024 || imageType(bytes)!==match[1])throw new Error('사진의 형식과 전체 첨부 용량을 확인해 주세요.');
    const filename='upload-'+digest(bytes)+'.'+match[1].slice(6);
    const file=path.join(dir,filename);
    await fs.writeFile(file,bytes);
    images.push({path:file,slide,slot,kind:'upload',source:'사용자 제공 사진',credit:clean(item.credit),caption:clean(item.name,120),digest:digest(bytes)});
  }
  for(const p of images)if(p.slot>1&&!slots.has(p.slide+'/'+(p.slot-1)))throw new Error('사진은 첫 번째 위치부터 순서대로 배치해 주세요.');
  return images;
}

function publicPlacement({slide,slot,kind,source,credit,license,licenseUrl,caption,time}){
  return {slide,slot,kind,source,credit,license,licenseUrl,caption,time};
}

async function processJob(job,site,progress=()=>{},artifactRoot=path.join(root,'콘텐츠-HQ')){
  if(!['brief','produce'].includes(job.kind))throw new Error('지원하지 않는 콘텐츠 HQ 요청입니다.');
  const work=await fs.mkdtemp(path.join(os.tmpdir(),'content-hq-edit-'));
  try{
    activeSignal();
    const o=job.input||{}, key=digest(site+' '+job.id).slice(0,16);
    const input=job.kind==='brief'?sourceInput(o):undefined;
    const selected=job.kind==='produce'?selectedTopic(o.topic):null;
    const dir=path.join(artifactRoot,day(),(job.kind==='brief'?'브리프':selected.title.replace(/[^가-힣a-z\d _-]/gi,'').slice(0,32) || '제작')+'-'+key);
    await fs.mkdir(dir,{recursive:true});
    if(input){
      const previous=Array.isArray(o.previous)?o.previous.slice(0,12).map(p=>clean(typeof p==='string'?p:p?.title)):[];
      const historyKey=session.getStore()?.historyKey;
      const historyDir=path.join(process.env.LOCALAPPDATA || os.tmpdir(),'ContentHQEditorRunner','daily-history');
      const historyPath=input.mode==='daily'&&historyKey?path.join(historyDir,digest(historyKey+' '+input.brand)+'.json'):null;
      if(historyPath){
        try{
          const saved=JSON.parse(await fs.readFile(historyPath,'utf8'));
          if(Date.now()-Date.parse(saved.at)<7*86400000)previous.push(...strings(saved.titles,15));
        }catch(e){if(e.code!=='ENOENT')throw e;}
      }
      const r=await require('./trace.cjs').traced('research',input.input||input.mode,()=>research(input,work,progress,undefined,previous),r=>r.topics.map(t=>t.title).join(' · ')||r.note);
      const topics=r.topics.slice(0,input.mode==='daily'?3:1).map(t=>({...t,sourceInput:input}));
      const result={topics,note:r.note,asOf:r.at};
      const name=input.mode==='daily'?'데일리-브리프':'주제-분석';
      const report=[name,r.at,r.note,...topics.flatMap((t,i)=>['## '+(i+1)+'. '+t.title,t.audience,t.reason,t.keywords.join(', '),...t.facts.map(f=>[f.text,f.issuer,f.date,f.url].filter(Boolean).join(' · ')),...t.directions.map(d=>d.channel+' · '+d.direction),...t.checks])];
      await fs.writeFile(path.join(dir,name+'.md'),report.join('\n\n'));
      await fs.writeFile(path.join(dir,'brief.json'),JSON.stringify(result,null,2));
      if(historyPath&&topics.length){
        await fs.mkdir(historyDir,{recursive:true});
        const latest=path.join(historyDir,key+'.tmp');
        await fs.writeFile(latest,JSON.stringify({at:r.at,titles:[...new Set([...topics.map(t=>t.title),...previous])].slice(0,15)}));
        await fs.rename(latest,historyPath);
      }
      return result;
    }
    const selection=await settings(o,selected);
    if(selection.card)require('./trace.cjs').event('message','cards','','카드 설정 확인 · '+[selection.card.style,selection.card.count+'장',selection.card.tone].join(' · '));
    const pendingCard=selection.channels.includes('cards')&&!selection.card;
    if(pendingCard)selection.channels=selection.channels.filter(c=>c!=='cards');
    const result={documents:[],notes:[],...(pendingCard?{pendingCard:true}:{})};
    if(pendingCard)require('./trace.cjs').event('message','cards','','카드뉴스 설정 답변 대기 · 템플릿, 장수, 톤, 계정, 이미지, 표지');
    if(pendingCard)result.notes.push('카드뉴스는 템플릿·장수·톤·계정·이미지·표지 설정을 확인한 뒤 제작합니다.');
    if(!selection.channels.length)return result;
    const plan=await editorialPlan(selected,selection,work,selected.sourceInput.brand);
    selection.pressType=plan.pressType;
    await fs.writeFile(path.join(dir,'제작안.json'),JSON.stringify({topic:selected,plan,selection},null,2));
    for(const {key:channel,direction} of plan.channels){
      activeSignal();
      try{
      const ctx=session.getStore();if(ctx)ctx.channel={press:'보도자료',blog:'공식 블로그',cards:'카드뉴스'}[channel];
      let images=[],scenes=[],pendingImages=[];
      if(channel==='cards'){
        const card=selection.card;
        if(card.imageMode==='auto'){
          scenes=await visualOutline({topic:selected,input:selected.sourceInput,selection,workspace:work,channelPlan:direction});
          if(scenes.some(s=>s.frames))await fs.writeFile(path.join(dir,'사진-배치계획.json'),JSON.stringify(scenes,null,2));
          const media=await require('./auto-media.cjs').compose({dir,workspace:work,topic:selected,input:selected.sourceInput,scenes,allowVideoFallback:card.videoFallback,progress});
          images=media.matches; pendingImages=media.issues;
          result.notes.push(...media.notes,...pendingImages.map(i=>i.slide+'장 · '+i.reason));
        }else if(card.imageMode==='upload')images=await userImages(o.attachments,dir,card);
        images=await fitTransfer(images,dir);
        card.placements=images.map(publicPlacement);
      }
      const made=await require('./trace.cjs').traced('writeChannel',selected.title+' · '+direction,()=>writeChannel({channel,selection,topic:selected,workspace:work,outputDir:dir,images,scenes,pendingImages,channelPlan:direction,related:result.documents.map(d=>({channel:d.channel,text:d.body})),progress}),r=>r.files?.map(f=>f.name).join(', ')||r.text?.slice(0,180)||'원고 반환');
      if(channel==='cards'){
        const {style,account,hideAccount,overlay,opacity}=selection.card;
        const slides=await projectSlides({style,slides:made.slides,images,sourceLabels:made.sourceLabels});
        result.deck={title:selected.title,style,account,hideAccount,overlay,opacity,slides,sourceNote:made.sourceNote,media:images.map(publicPlacement)};
        result.notes.push(...(made.review?.blockers || []),...(made.review?.notes || []));
        await fs.writeFile(path.join(dir,'deck.json'),JSON.stringify(result.deck));
      }else result.documents.push({channel,title:made.text.split(/\r?\n/).find(x=>x.trim())?.replace(/^#+\s*/,'') || selected.title,body:made.text});
      }catch(e){
        activeSignal();
        if(plan.channels.length===1)throw e;
        const label={press:'보도자료',blog:'공식 블로그',cards:'카드뉴스'}[channel];
        result.notes.push(label+' 제작 보류 · '+(e.code?'PC의 작업 자료를 확인해 주세요.':String(e.message).slice(0,500)));
      }
    }
    return result;
  }finally{
    if(path.dirname(path.resolve(work))===path.resolve(os.tmpdir()) && path.basename(work).startsWith('content-hq-edit-'))await fs.rm(work,{recursive:true,force:true});
  }
}
module.exports={processJob,settings,selectedTopic,sourceInput,userImages};

