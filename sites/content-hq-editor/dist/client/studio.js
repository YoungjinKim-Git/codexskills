import {labels as channels,shortTitle,urlCopy,tags} from './hub.js';
const storeKey='hq.studio.jobs.v1', draftKey='hq.studio.settings.v1';
const get=id=>document.getElementById(id);

function el(tag,attrs={},...children){
  const node=document.createElement(tag);
  for(const [key,value] of Object.entries(attrs)){
    if(value===undefined||value===null)continue;
    if(key==='class')node.className=value;
    else if(key==='action')node.addEventListener('click',value);
    else if(key in node)node[key]=value;
    else node.setAttribute(key,value);
  }
  node.append(...children.filter(x=>x!==undefined&&x!==null));
  return node;
}
function button(label,action,style='secondary'){return el('button',{type:'button',class:style,action},label);}
function input(label,node){return el('label',{},el('span',{},label),node);}
function field(name,value='',attrs={}){return el('input',{name,value,...attrs});}
function choice(name,value,options){
  const sel=el('select',{name});
  for(const [id,label] of options)sel.append(el('option',{value:id},label));
  sel.value=value;
  if(sel.selectedIndex<0)sel.selectedIndex=0;
  return sel;
}
function toggle(label,name,checked){return el('label',{},field(name,'on',{type:'checkbox',checked}),label);}
function stored(key,def,store=localStorage){try{return JSON.parse(store.getItem(key))??def;}catch{return def;}}
function save(key,data,store=localStorage){try{store.setItem(key,JSON.stringify(data));}catch{}}
function safeLink(value){
  try{const url=new URL(value);return ['https:','http:'].includes(url.protocol)&&!url.username&&!url.password?url.href:null;}catch{return null;}
}
async function api(path,body){
  const res=await fetch('/api/'+path,{method:body===undefined?'GET':'POST',credentials:'same-origin',cache:'no-store',headers:body===undefined?{}:{'Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)});
  let json;
  try{json=await res.json();}catch{throw new Error('작업 서버에 연결할 수 없습니다. 사이트 로그인을 확인해 주세요.');}
  if(!res.ok){const err=new Error(json.error || '작업 서버 응답 '+res.status);err.status=res.status;throw err;}
  return json;
}
function readImage(file){
  return new Promise((resolve,reject)=>{
    const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=()=>reject(new Error(file.name+' 파일을 읽을 수 없습니다.'));reader.readAsDataURL(file);
  });
}
async function fingerprint(data){
  const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(data)));
  return Array.from(new Uint8Array(hash).slice(0,12),n=>n.toString(16).padStart(2,'0')).join('');
}

export function initStudio({catalog,openDeck,notice,hub}){
  const form=get('brief-form'),workspace=get('work-results'),status=get('job-status');
  const dialog=get('conn-dialog'),pairForm=get('pair-form');
  const history=stored(storeKey,[]).filter(x=>x?.id);
  const values=stored(draftKey,{},sessionStorage);
  const results=new Map(),progress=new Map();
  let mode=values.mode==='daily'?'daily':'keyword',selected=null,connected=null,submitting=false,refreshing=false;
  let choosing=false;
  let productionSettings=null,failures=0,pairingError='';
  status.classList.add('progress');

  function remember(){
    const archived=history.filter(entry=>['done','failed','missing'].includes(entry.status));
    const expired=new Set(archived.slice(0,-20).map(entry=>entry.id));
    for(let i=history.length-1;i>=0;i--)if(expired.has(history[i].id)){results.delete(history[i].id);history.splice(i,1);}
    save(storeKey,history);
  }
  function stash(){save(draftKey,values,sessionStorage);}
  function showStatus(text){workspace.hidden=false;status.textContent=text;}
  function notify(message){if(notice)notice(message);else showStatus(message);}
  function showDialog(){
    get('pair-code').value='';
    if(!dialog.open)dialog.showModal();
    get('pair-code').focus();
  }

  const details=el('details',{class:'brief-settings'},el('summary',{},'독자와 제작 목적'));
  const reader=field('audience',values.audience,{placeholder:'예: 반려견 보호자'});
  const purpose=field('memo',values.memo,{placeholder:'이번 콘텐츠에서 다룰 내용'});
  details.append(el('div',{class:'settings-grid'},input('독자',reader),input('목적 또는 요청',purpose)));
  form.querySelector('.compose-foot').before(details);
  const topic=get('topic'),brand=get('brand');
  topic.value=values.topic || '';brand.value=values.brand || '';
  function setMode(next){
    mode=next;values.mode=next;stash();
    form.querySelectorAll('[data-mode]').forEach(btn=>btn.setAttribute('aria-pressed',String(btn.dataset.mode===next)));
    get('topic-label').textContent=next==='daily'?'관심 분야 (선택)':'주제 또는 원문 링크';
    topic.placeholder=next==='daily'?'비워 두면 최근 국내 생활·소비·정책·문화 이슈를 살펴봅니다.':'어떤 주제를 다룰까요? 기사나 영상 링크도 좋아요.';
    topic.required=next!=='daily';
    topic.value=next==='daily'?(values.daily || ''):(values.topic || '');
  }
  form.querySelectorAll('[data-mode]').forEach(btn=>btn.addEventListener('click',()=>setMode(btn.dataset.mode)));
  setMode(mode);
  form.addEventListener('input',()=>{values[mode==='daily'?'daily':'topic']=topic.value;values.brand=brand.value;values.audience=reader.value;values.memo=purpose.value;stash();});

  function connectionText(){
    const controls=get('connection');controls.replaceChildren();
    const text=connected?.online?'작업 PC 연결됨':connected?.paired?'작업 PC 대기 중':connected?'작업 PC 미연결':'작업 PC 연결 확인 중';
    controls.append(el('span',{},text));
    if(!connected?.paired)controls.append(button('PC 연결',showDialog,'subtle'));
  }
  async function checkConnection(){
    try{connected=await api('session');connectionText();}
    catch(e){get('connection').replaceChildren(el('span',{},e.message),button('다시 확인',checkConnection,'subtle'));}
  }
  async function connect(code){
    const result=await api('connect',{code});
    if(result.paired!==true)throw new Error('연결 코드를 확인해 주세요.');
    get('pair-code').value='';if(dialog.open)dialog.close();
    await checkConnection();notify('작업 PC가 연결되었습니다.');refresh();
  }
  const pairFeedback=el('p',{role:'status',class:'hint'});pairForm.append(pairFeedback);
  pairForm.addEventListener('submit',async e=>{
    e.preventDefault();const submit=pairForm.querySelector('button');submit.disabled=true;pairFeedback.textContent='';
    try{await connect(get('pair-code').value.trim());}
    catch(err){pairFeedback.textContent=err.message;}finally{submit.disabled=false;}
  });
  if(/^#connect=/.test(location.hash)){
    let code='';try{code=decodeURIComponent(location.hash.slice(9));}catch{}
    window.history.replaceState(null,'',location.pathname+location.search+'#studio');
    if(code)connect(code).catch(e=>{pairingError=e.message;pairFeedback.textContent=pairingError;showDialog();});
  }

  async function queue(kind,data,title){
    if(submitting)return false;
    submitting=true;
    try{
      if(!connected?.paired){await checkConnection();if(connected&&!connected.paired){showDialog();throw new Error('작업 PC를 연결한 뒤 다시 요청해 주세요.');}}
      const signature=await fingerprint({kind,data});
      const previous=stored('hq.studio.submit',null,sessionStorage);
      const id=previous?.signature===signature?previous.id:crypto.randomUUID();
      save('hq.studio.submit',{signature,id},sessionStorage);
      await api('jobs',{kind,input:data,id});choosing=false;
      if(!history.some(entry=>entry.id===id))history.push({id,kind,title,brand:data.brand,channels:data.channels,when:Date.now()});
      remember();save('hq.studio.submit',null,sessionStorage);
      showStatus('작업이 접수되었습니다.');await refresh();return true;
    }catch(e){showStatus(e.message);return false;}
    finally{submitting=false;}
  }
  form.addEventListener('submit',async e=>{
    e.preventDefault();
    const query=topic.value.trim();
    const effective=mode==='daily'?'daily':safeLink(query)?'url':'keyword';
    if(mode!=='daily'&&!query){topic.focus();return;}
    const submit=form.querySelector('[type=submit]');submit.disabled=true;
    try{
      await queue('brief',{mode:effective,query:mode==='daily'?'':query,brand:brand.value || '브랜드 없음',audience:reader.value.trim(),memo:[purpose.value.trim(),mode==='daily'&&query?'관심 분야 '+query:''].filter(Boolean).join('\n')},mode==='daily'?'데일리 추천':query);
    }finally{submit.disabled=false;}
  });

  function topicCard(t,index,entry){
    const note=[t.audience,t.reason].filter(Boolean).join(' · ');
    const summary=el('article',{class:'result-box brief-box'},tags(['채널 선택 전'],t.sourceInput?.brand||entry.brand),el('h3',{},shortTitle(t.title)),el('p',{class:'summary-lines'},shortTitle(note)));
    const copy=urlCopy(t.sourceInput?.input,notify);if(copy)summary.append(copy);
    if(t.keywords?.length)summary.append(el('p',{class:'hint'},t.keywords.join(' · ')));
    const source=el('details',{class:'sources'},el('summary',{},'상세 조사 기록 보기'),el('p',{},note));
    for(const f of t.facts || []){
      const url=safeLink(f.url),line=el('p',{},f.text);
      const label=[f.issuer,f.date].filter(Boolean).join(' · ');
      line.append(url?el('a',{href:url,target:'_blank',rel:'noopener noreferrer'},label || '원문 열기'):el('small',{},label));
      if(url)line.append(urlCopy(url,notify));source.append(line);
    }
    for(const d of t.directions || [])source.append(el('p',{},(channels[d.channel] || d.channel)+' · '+d.direction));
    if(t.checks?.length)source.append(el('p',{},'배포 전 확인 · '+t.checks.join(' / ')));
    summary.append(source,button('이 주제로 제작',()=>chooseTopic(entry,index,true)));
    return summary;
  }

  function listBriefs(){
    const host=get('briefs');host.replaceChildren();
    const briefs=history.filter(entry=>entry.kind==='brief'&&results.get(entry.id)?.result).reverse();
    if(!briefs.length)return;
    const picked=briefs.find(entry=>entry.id===values.openBrief) || briefs[0];
    if(briefs.length>1){
      const picker=choice('savedBrief',picked.id,briefs.map(entry=>[entry.id,shortTitle(entry.title)]));
      picker.addEventListener('change',()=>{values.openBrief=picker.value;stash();selected=null;get('production').replaceChildren();listBriefs();});
      host.append(input('내 브리프',picker));
    }
    const r=results.get(picked.id).result;
    host.append(el('h3',{class:'group-heading'},'브리프 확인'));
    const copy=urlCopy(picked.title,notify);if(copy)host.append(copy);
    if(r.note)host.append(el('details',{class:'research-log'},el('summary',{},'상세 조사 기록 보기',el('span',{class:'summary-lines'},shortTitle(r.note))),el('p',{},r.note)));
    (r.topics || []).forEach((t,i)=>host.append(topicCard(t,i,picked)));
    if(!selected&&values.selection?.id===picked.id&&r.topics?.[values.selection.index])chooseTopic(picked,values.selection.index,false);
  }

  function chooseTopic(entry,index,focus){
    const topic=results.get(entry.id)?.result?.topics?.[index];if(!topic)return;
    const key=entry.id+'/'+index;
    if(selected?.key!==key)productionSettings=values.draft?.key===key?{...values.draft}:null;
    selected={key,topic};values.selection={id:entry.id,index};stash();
    if(focus)choosing=true;renderProduction();setStep(2);
    if(focus)get('production').scrollIntoView({block:'start',behavior:'smooth'});
  }

  function renderProduction(){
    const area=get('production');area.replaceChildren();
    if(!selected)return;
    const t=selected.topic;
    const def=productionSettings || {};
    const build=el('form',{class:'setup',noValidate:true},el('span',{class:'group-heading'},'채널·양식 선택'),el('h3',{},shortTitle(t.title)));
    const brands=Array.from(brand.options,o=>[o.value || '브랜드 없음',o.textContent]);
    const brandSel=choice('brand',def.brand || t.sourceInput?.brand || brand.value || '브랜드 없음',brands);
    const audience=field('audience',def.audience ?? t.audience);
    const memo=field('memo',def.memo || '',{placeholder:'강조하거나 수정할 내용'});
    build.append(el('div',{class:'settings-grid'},input('발행 브랜드',brandSel),input('독자',audience),input('추가 요청',memo)));
    const selectedChannels=def.channels || [];
    const picks=el('div',{class:'checks'});
    Object.entries(channels).forEach(([id,label])=>picks.append(toggle(label,id,selectedChannels.includes(id))));
    const pressType=choice('pressType',def.pressType || '자동 추천',['자동 추천','제품 발표형','정보 제공형'].map(x=>[x,x]));
    const pressPart=input('보도자료 유형',pressType);build.append(el('b',{},'제작할 채널'),picks,pressPart);
    const card=el('fieldset',{class:'card-settings'},el('legend',{},'카드뉴스 제작 설정'));
    const style=choice('style',def.style || 'clean',Object.entries(catalog).map(([id,s])=>[id,(s.label || id)+' · '+id]));
    const count=field('count',def.count || 7,{type:'number',min:5,max:12,step:1,required:true});
    const tone=field('tone',def.tone ?? '간결하고 친근한 설명',{required:true});
    const account=field('account',def.account || '',{placeholder:'@계정명'});
    const hide=toggle('계정명 미표시','hideAccount',def.hideAccount!==false);
    const images=choice('images',def.images || 'auto',[['auto','자동 구성'],['text','텍스트 전용'],['upload','직접 첨부']]);
    const overlay=toggle('표지 오버레이 사용','overlay',def.overlay===true);
    const opacity=field('opacity',def.opacity ?? 0.35,{type:'number',step:0.01,min:0,max:1});
    const opacityWrap=input('표지 불투명도 (0–1)',opacity);
    const autoFallback=toggle('영상 원본 장면이 부족하면 대체 이미지 허용','videoFallback',def.videoFallback===true);
    const file=field('photos','',{type:'file',accept:'image/png,image/jpeg,image/webp',multiple:true});
    const assignments=el('div');let photos=[];
    const uploads=el('div',{},input('첨부할 사진',file),assignments);
    file.addEventListener('change',()=>{
      photos=[];assignments.replaceChildren();
      Array.from(file.files).forEach((f,i)=>{
        const slide=field('slide',Math.min(i+1,Number(count.value)),{type:'number',min:1,max:Number(count.value),step:1});
        const slot=field('slot',1,{type:'number',min:1,max:style.value==='mypet_01'?3:2,step:1});
        const credit=field('credit','',{placeholder:'선택'});
        photos.push({file:f,slide,slot,credit});
        assignments.append(el('p',{},f.name),el('div',{class:'settings-grid'},input('장 번호',slide),input('장 안의 사진 순서',slot),input('사진 크레딧',credit)));
      });
    });
    card.append(el('div',{class:'settings-grid'},input('템플릿 스타일',style),input('장수',count),input('톤',tone),input('계정명',account),input('이미지 방식',images),opacityWrap),el('div',{class:'checks'},hide,overlay),autoFallback,uploads);
    const confirm=toggle('위 설정으로 카드뉴스 제작을 확인합니다.','confirmed',false);
    card.append(el('div',{class:'checks'},confirm));
    const submit=el('button',{class:'primary',type:'submit'},'선택한 채널 제작');
    const feedback=el('p',{role:'status',class:'hint'});
    build.append(card,submit,feedback);area.append(build);
    const val=name=>build.elements.namedItem(name);
    const channelList=()=>Object.keys(channels).filter(ch=>val(ch).checked);
    function sync(){
      pressPart.hidden=!val('press').checked;
      card.hidden=card.disabled=!val('cards').checked;
      account.disabled=val('hideAccount').checked;
      account.required=!account.disabled;
      opacityWrap.hidden=opacity.disabled=!val('overlay').checked;
      autoFallback.hidden=!(images.value==='auto'&&t.sourceInput?.mode==='url'&&/youtu(?:\.be|be\.com)/i.test(t.sourceInput.input || t.sourceInput.query || ''));
      uploads.hidden=images.value!=='upload';
      file.disabled=uploads.hidden;
      for(const p of photos){p.slide.max=count.value;p.slot.max=style.value==='mypet_01'?3:2;p.slide.disabled=p.slot.disabled=p.credit.disabled=uploads.hidden;}
      submit.disabled=!channelList().length;
      productionSettings={key:selected.key,brand:brandSel.value,audience:audience.value,memo:memo.value,pressType:pressType.value,channels:channelList(),style:style.value,count:count.valueAsNumber,tone:tone.value,account:account.value,hideAccount:val('hideAccount').checked,images:images.value,overlay:val('overlay').checked,opacity:opacity.valueAsNumber,videoFallback:val('videoFallback').checked};
      values.draft=productionSettings;stash();
    }
    build.addEventListener('input',e=>{if(!['confirmed','press','blog','cards'].includes(e.target.name))val('confirmed').checked=false;sync();});
    sync();
    build.addEventListener('submit',async e=>{
      e.preventDefault();const selectedCh=channelList();
      if(!selectedCh.length)return;
      const confirmed=val('confirmed').checked;
      if(selectedCh.length===1&&selectedCh[0]==='cards'&&!confirmed){feedback.textContent='카드뉴스 제작 설정을 확인해 주세요.';val('confirmed').focus();return;}
      if(selectedCh.includes('cards')&&confirmed&&!build.reportValidity())return;
      const data={topic:t,channels:selectedCh,brand:brandSel.value,audience:audience.value.trim(),memo:memo.value.trim(),pressType:pressType.value};
      submit.disabled=true;feedback.textContent='';
      try{
        if(selectedCh.includes('cards')){
          data.card={confirmed,style:style.value,count:count.valueAsNumber,tone:tone.value.trim(),account:account.value.trim(),hideAccount:val('hideAccount').checked,images:images.value,overlay:val('overlay').checked,opacity:opacity.valueAsNumber,videoFallback:!autoFallback.hidden&&val('videoFallback').checked};
          if(confirmed&&images.value==='upload'){
            if(!photos.length)throw new Error('첨부할 사진을 선택해 주세요.');
            if(photos.reduce((n,p)=>n+p.file.size,0)>17*1024*1024)throw new Error('사진의 전체 크기를 17MB 이하로 줄여 주세요.');
            const occupied=new Set();
            for(const p of photos){
              if(p.file.size>15*1024*1024 || !['image/png','image/jpeg','image/webp'].includes(p.file.type))throw new Error('사진 한 장당 최대 15MB의 PNG, JPEG, WebP 파일을 첨부해 주세요.');
              const pos=p.slide.value+'/'+p.slot.value;if(occupied.has(pos))throw new Error('같은 장의 사진 위치가 겹칩니다.');occupied.add(pos);
            }
            data.attachments=await Promise.all(photos.map(async p=>({name:p.file.name,slide:p.slide.valueAsNumber,slot:p.slot.valueAsNumber,credit:p.credit.value.trim(),dataUrl:await readImage(p.file)})));
          }
        }
        if(await queue('produce',data,t.title)){
          feedback.textContent='선택한 채널을 작업 PC에 전달했습니다.';
          if(selectedCh.includes('cards')&&!confirmed){for(const ch of ['press','blog'])val(ch).checked=false;sync();feedback.textContent='원고를 요청했습니다. 카드뉴스 설정을 확인하면 별도로 제작할 수 있습니다.';}
        }
      }catch(err){feedback.textContent=err.message;}finally{submit.disabled=false;}
    });
  }

  function downloadDocument(doc){
    const blob=new Blob([doc.body],{type:'text/markdown;charset=utf-8'});
    const url=URL.createObjectURL(blob);
    const link=el('a',{href:url,download:(doc.title || channels[doc.channel]).replace(/[\\/:*?"<>|]/g,' ').slice(0,72)+'.md'});
    document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);
  }
  async function loadArchived(entry){
    try{
      const job=await api('jobs/'+entry.id);
      results.set(entry.id,job);
      if(job.result&&entry.kind==='produce'){entry.outputs=contents(entry,job.result);remember();}
      if(entry.kind==='brief'){values.openBrief=entry.id;stash();selected=null;get('production').replaceChildren();listBriefs();}
      listOutputs();
    }catch(e){showStatus(e.message);}
  }
  function setStep(step){
    [...get('work-steps').children].forEach((n,i)=>{if(i===step-1)n.setAttribute('aria-current','step');else n.removeAttribute('aria-current');n.classList.toggle('finished',i<step-1);});
  }
  function contents(entry,result){
    const out=(result.documents||[]).map(doc=>({id:entry.id+'/'+doc.channel,channel:doc.channel,title:doc.title||entry.title,amount:doc.body.length.toLocaleString()+'자'}));
    if(result.deck)out.unshift({id:entry.id,channel:'cards',title:result.deck.title||entry.title,amount:result.deck.slides.length+'장'});
    return out;
  }
  async function enter(entry,channel){
    const info=results.get(entry.id)||await api('jobs/'+entry.id);
    const result=info.result;if(!result)throw Error('완성된 제작본을 찾을 수 없습니다.');
    if(channel==='cards')return openDeck({...result.deck,id:entry.id,brand:entry.brand});
    const doc=result.documents?.find(d=>d.channel===channel);
    if(!doc)throw Error('원고를 찾을 수 없습니다.');
    hub.openDocument({...doc,id:entry.id+'/'+channel,brand:entry.brand,updated:entry.when});
  }
  function publishList(){
    hub.setJobs(history.filter(e=>e.kind==='produce').map(e=>({...e,open:channel=>enter(e,channel)})));
  }
  function listOutputs(){
    const host=get('outputs');host.replaceChildren();publishList();
    for(const entry of [...history].reverse()){
      const job=results.get(entry.id);
      if(!job){
        if(entry.status==='done'){
          const label=entry.kind==='brief'?'이전 브리프 · ':'이전 제작 결과 · ';
          const row=el('div',{class:'archive-row'},tags(entry.channels||[entry.kind==='brief'?'채널 선택 전':'제작 결과'],entry.brand),button(label+shortTitle(entry.title),()=>loadArchived(entry),'workrow'));
          const copy=urlCopy(entry.title,notify);if(copy)row.append(copy);host.append(row);
        }
        continue;
      }
      if(job.status==='failed'){
        host.append(el('section',{class:'result-box'},tags(entry.channels||['작업 기록'],entry.brand),el('h3',{},shortTitle(entry.title)),el('p',{},job.error || '작업을 완료하지 못했습니다.')));continue;
      }
      if(entry.kind!=='produce'||!job.result)continue;
      if(!host.querySelector('.output-heading'))host.append(el('h3',{class:'group-heading output-heading'},'채널별 제작 결과'));
      const result=job.result,box=el('section',{class:'result-box output-box'},tags(contents(entry,result).map(o=>o.channel),entry.brand),el('h3',{},shortTitle(entry.title)));
      const copyUrl=urlCopy(entry.title,notify);if(copyUrl)box.append(copyUrl);
      for(const doc of result.documents || []){
        const text=el('pre',{class:'doc-copy'},doc.body);
        const copy=button('원고 복사',async()=>{try{await navigator.clipboard.writeText(doc.body);notify('원고를 복사했습니다.');}catch{notify('원고를 선택해 복사할 수 있습니다.');}});
        box.append(el('div',{class:'output-action'},tags([doc.channel],entry.brand),button(channels[doc.channel]+' 편집하기',()=>enter(entry,doc.channel).catch(e=>notify(e.message)),'primary')),el('details',{},el('summary',{},'제작 원본 보기'),text,copy,button('원고 다운로드',()=>downloadDocument(doc))));
      }
      if(result.deck){
        box.append(button('카드 '+result.deck.slides.length+'장 편집하기',async()=>{
          try{await openDeck({...result.deck,id:entry.id,brand:entry.brand});}
          catch(e){notify(e.message);}
        },'primary'));
      }
      if(result.notes?.length){
        const note=el('details',{},el('summary',{},'제작 메모'));
        note.append(...result.notes.map(n=>el('p',{},n)));box.append(note);
      }
      host.append(box);
    }
  }

  function showPending(){
    const pending=history.filter(x=>!['done','failed','missing'].includes(x.status));
    const latest=history.at(-1);
    const picking=selected && (choosing||latest?.kind==='brief');
    setStep(pending.some(e=>e.kind==='produce')?3:pending.length?1:picking?2:latest?.kind==='produce'&&latest.status==='done'?4:selected?2:1);
    const records=get('pending-rows');records.replaceChildren();
    for(const entry of pending){
      const row=el('div',{class:'archive-row'},tags(entry.channels||['채널 선택 전'],entry.brand),el('strong',{class:'row-title'},shortTitle(entry.title)),el('small',{class:'row-meta'},progress.get(entry.id)==='running'?'작업 중':'대기 중'));
      const copy=urlCopy(entry.title,notify);if(copy)row.append(copy);records.append(row);
    }
    if(!pending.length){status.textContent=history.length?'작업 기록':' ';return;}
    const running=pending.filter(x=>progress.get(x.id)==='running');
    status.textContent=[running.length?'PC에서 조사·제작 중 '+running.length+'건':'',pending.length>running.length?'PC 작업 대기 '+(pending.length-running.length)+'건':''].filter(Boolean).join(' · ');
  }
  async function refresh(){
    if(refreshing)return;
    refreshing=true;
    try{
      let update=false;
      const latestBrief=history.filter(e=>e.kind==='brief').at(-1);
      const latestResult=history.filter(e=>e.kind==='produce').at(-1);
      const watch=history.filter(e=>e.status!=='missing'&&!results.has(e.id)&&(!['done','failed'].includes(e.status)||[latestBrief?.id,latestResult?.id,values.openBrief].includes(e.id)));
      for(const entry of watch){
        let info;
        try{info=await api('jobs/'+entry.id);}
        catch(e){if(e.status!==404)throw e;entry.status='missing';update=true;continue;}
        if(info.status==='done'||info.status==='failed'){
          const firstCompletion=!['done','failed'].includes(entry.status);
          entry.status=info.status;results.set(entry.id,info);update=true;
          if(entry.kind==='produce'&&info.result)entry.outputs=contents(entry,info.result);
          if(entry.kind==='brief'&&info.result)entry.brand ||= info.result.topics?.[0]?.sourceInput?.brand;
          if(firstCompletion && entry.kind==='produce' && info.result?.deck && latestResult?.id===entry.id){await openDeck({...info.result.deck,id:entry.id,brand:entry.brand});}
          if(firstCompletion&&entry.kind==='brief'&&info.result){
            values.openBrief=entry.id;selected=null;values.selection=null;get('production').replaceChildren();stash();
          }
        }else{entry.status=info.status;progress.set(entry.id,info.status);publishList();}
      }
      if(update){remember();listBriefs();listOutputs();}
      if(history.length){workspace.hidden=false;showPending();}
      failures=0;
    }catch(e){
      failures++;
      if(history.length)showStatus('작업 상태를 다시 확인하고 있습니다. '+e.message);
    }finally{refreshing=false;}
  }
  let timer;
  async function tick(){
    if(document.visibilityState!=='hidden'){await refresh();await checkConnection();}
    const waiting=history.some(x=>!['done','failed','missing'].includes(x.status));
    timer=setTimeout(tick,failures?Math.min(30000,4000*failures):waiting?4500:25000);
  }
  document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible'){clearTimeout(timer);tick();}});
  async function indexHistory(){
    for(const e of [...history].reverse()){
      if(e.kind!=='produce'||e.status!=='done'||e.outputs)continue;
      try{const info=await api('jobs/'+e.id);if(info.result){e.outputs=contents(e,info.result);remember();publishList();}}catch{}
    }
  }
  connectionText();listOutputs();tick().then(indexHistory);
}
