'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const {createHash} = require('node:crypto');
const {selectVisuals} = require('./engine.cjs');
const articles = require('./article-images.cjs');
const video = require(path.join(require('./paths.cjs').root,'content-hq-pc','youtube-frames.cjs'));
const extensions = {'image/png':'png','image/jpeg':'jpeg','image/webp':'webp'};
const MiB = 1024*1024;

function isVideo(url) {
  try {return ['youtube.com','www.youtube.com','m.youtube.com','youtu.be'].includes(new URL(url).hostname);}
  catch {return false;}
}

async function compose({dir,workspace,topic,input,scenes,exclude=[],videoSource,nearTime,allowVideoFallback=false,progress=()=>{},services={}}) {
  if(scenes.some(s=>s.frames)){
    const combined={matches:[],issues:[],notes:[]}, excluded=[...exclude];
    const count=Math.max(0,...scenes.map(s=>s.frames?.length||0));
    for(let slot=0;slot<count;slot++){
      const targets=scenes.filter(s=>s.frames?.[slot]).map(({frames,photos,...s})=>({...s,frame:frames[slot],visual:photos[slot]+' · 사진 칸 '+frames[slot].join('×')+'px와 같은 비율로 구성. 프레임을 채우고 핵심 피사체와 설명 표시를 안쪽에 둔다.'}));
      const batch=await compose({dir,workspace,topic,input,scenes:targets,exclude:excluded,videoSource,nearTime,allowVideoFallback,progress,services});
      for(const image of batch.matches){combined.matches.push({...image,slot:slot+1});excluded.push(image.digest)}
      combined.issues.push(...batch.issues);combined.notes.push(...batch.notes);
    }
    return combined;
  }
  const select = services.select || selectVisuals;
  const find = services.find || articles.findArticleImages;
  const fetchImage = services.fetchImage || articles.fetchArticleImage;
  const frameCandidates = services.frames || video.getVideoFrameCandidates;
  const search = services.search || ((q,opts)=>require('./image-search.cjs').searchPhotos(q,opts));
  const generate = services.generate || (opts=>require('./codex-image.cjs').generateIllustration(opts));
  const needed = scenes.filter(s=>s.need!=='text');
  const remaining = new Map(needed.map(s=>[s.slide,s]));
  const used = new Set(exclude);
  const matches=[],issues=[],notes=new Set();
  const sourceURLs = videoSource ? [videoSource] : input.mode==='url' ? [input.input] : [...new Set((topic.facts||[]).map(f=>f.url).filter(Boolean))].slice(0,4);
  const staged=new Map();
  let bytesOnDisk=0;
  const scratch=await fs.mkdtemp(path.join(dir,'candidates-'));
  function report(message) {
    notes.add(message);
    progress(message);
  }
  async function stage(asset,kind) {
    const ext=extensions[asset?.mime];
    if(!ext || !Buffer.isBuffer(asset.bytes) || asset.bytes.length>48*MiB || !asset.bytes.length) return;
    const digest=createHash('sha256').update(asset.bytes).digest('hex');
    if(used.has(digest))return;
    const file=path.join(scratch,digest+'.'+ext);
    if(!staged.has(digest)){
      if(bytesOnDisk+asset.bytes.length>192*MiB)return;
      await fs.writeFile(file,asset.bytes);
      bytesOnDisk+=asset.bytes.length;staged.set(digest,file);
    }
    const {source,title,time,width,height,credit,license,licenseUrl,provider,originalUrl}=asset;
    return {path:staged.get(digest),ext,digest,kind,source,title,time,width,height,credit,license,licenseUrl,provider,originalUrl};
  }
  async function choose(candidates,targets) {
    for(let i=0;i<candidates.length;i+=6){
      const unique=new Map(candidates.slice(i,i+6).filter(c=>!used.has(c.digest)).map(c=>[c.digest,c]));
      const batch=[...unique.values()];
      const scenes=targets.filter(s=>remaining.has(s.slide));
      if(!scenes.length)break;
      if(!batch.length)continue;
      const chosen=await select({workspace,scenes,candidates:batch});
      const available=new Set(batch);
      for(const match of chosen){
        const item=batch[match.number-1];
        if(!available.has(item)||!scenes.some(s=>s.slide===match.slide)||!remaining.has(match.slide))continue;
        matches.push({...item,slide:match.slide,slot:1,caption:match.caption.trim().slice(0,300)});
        used.add(item.digest);available.delete(item);remaining.delete(match.slide);
      }
    }
  }
  try {
    if(needed.length)progress('장별 문안과 대조할 원문 사진·영상 장면을 확인합니다.');
    for(const url of sourceURLs){
      if(!remaining.size)break;
      const pool=[];
      let found=0, failures=0;
      const source=(isVideo(url)?'영상 원본':'기사·자료 본문')+' · '+url;
      try {
        if(isVideo(url)){
          const frames=await frameCandidates(url,Math.min(12,Math.max(6,needed.length+3)),nearTime);
          found=frames.length;
          for(const frame of frames){const asset=await stage(frame,'youtube');if(asset)pool.push(asset);}
        } else {
          const candidates=await find(url,{editorialOnly:true});
          found=candidates.length;
          for(const candidate of candidates){
            let asset;
            try{asset=await fetchImage(candidate);}catch{failures++;continue;}
            const item=await stage({...asset,originalUrl:candidate.url},'article');if(item)pool.push(item);
          }
        }
      }catch(e){report(source+' · '+e.message);continue;}
      const before=matches.length;
      await choose(pool,needed);
      report(source+' · 후보 '+found+'장, 파일 읽기 실패 '+failures+'장, 배치 '+(matches.length-before)+'장'+
        (pool.length && before===matches.length?' (장면 검토 후 선택한 사진 없음)':''));
    }
    const originalVideo=input.mode==='url'&&isVideo(input.input);
    if(originalVideo && needed.length && !videoSource && !matches.length){
      throw new Error([...notes].join(' / ')+' · 배치할 실제 영상 장면이 없습니다. 원본 직접 캡처를 첨부하거나 사진 없이 제작하도록 설정을 확인해 주세요.');
    }
    if(originalVideo && !videoSource){
      for(const scene of remaining.values())if(!allowVideoFallback||scene.need==='record'){
        issues.push({slide:scene.slide,kind:'youtube',reason:'적합한 원본 영상 장면을 확보하지 못했습니다. 장을 선택해 다른 장면이나 직접 캡처를 검토하세요.'});
        remaining.delete(scene.slide);
      }
    }
    if(videoSource){
      for(const scene of remaining.values())issues.push({slide:scene.slide,kind:'youtube',reason:'같은 영상에서 조건을 충족하는 다른 장면을 찾지 못했습니다. 기존 장면을 사용하거나 직접 캡처한 이미지를 올려 주세요.'});
      remaining.clear();
    }
    const searchTargets=[...remaining.values()].filter(scene=>!(input.mode==='direct' && !sourceURLs.length && scene.need==='record'));
    for(const scene of searchTargets){
      if(!remaining.has(scene.slide))continue;
      const prefix=scene.slide+'장';
      const query=scene.query;
      let searched=[];
      if(query){
        report(prefix+' 이미지 검색어 · '+query);
        try {searched=await search(query,{onStatus:s=>report(prefix+' · '+s.provider+' · '+s.message)});}
        catch(e){report(prefix+' 이미지 검색 · '+e.message);}
      }
      const pool=[];
      for(const asset of searched){
        if(!asset.source||!asset.license||!asset.credit)continue;
        const item=await stage(asset,'search');if(item)pool.push(item);
      }
      const before=matches.length;
      await choose(pool,searchTargets);
      if(pool.length)report(prefix+' 검색 사진 검토 · 후보 '+pool.length+'장, 배치 '+(matches.length-before)+'장');
    }
    // A later query can supply a suitable photo for an earlier slide.
    for(const scene of [...remaining.values()]){
      const prefix=scene.slide+'장';
      if(scene.need==='record'){
        issues.push({slide:scene.slide,kind:'official',reason:'해당 대상임을 확인할 수 있는 공식 사진이나 실제 영상 장면이 필요합니다.'});
        continue;
      }
      progress(prefix+'에 쓸 설명용 이미지를 Codex로 생성합니다.');
      try {
        const asset=await generate({workspace,prompt:'브랜드 카드뉴스에 넣을 설명용 이미지 한 장. 실제 행사·실존 인물·실제 제품의 기록으로 묘사하지 않는다. 글자·워터마크·로고를 넣지 않는다. 사진에 들어갈 장면: '+scene.visual});
        const item=await stage({...asset,source:'Codex AI 생성',title:scene.visual},'generated');
        if(!item)throw new Error('새 이미지 파일을 확인할 수 없습니다.');
        used.add(item.digest);matches.push({...item,slide:scene.slide,slot:1,caption:''});remaining.delete(scene.slide);
      }catch(e){
        const reason='Codex 이미지 생성 · '+e.message;
        report(prefix+' · '+reason);
        issues.push({slide:scene.slide,kind:'generation',reason});
      }
    }
    // Retain selected assets only. The vision model has already reviewed the candidate files.
    for(const item of matches){
      const target=path.join(dir,'visual-'+item.digest+'.'+item.ext);
      await fs.copyFile(item.path,target);item.path=target;
    }
    return {matches:matches.sort((a,b)=>a.slide-b.slide),issues,notes:[...notes]};
  } finally {await fs.rm(scratch,{recursive:true,force:true});}
}

module.exports={compose};
