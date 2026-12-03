export const labels={cards:'카드뉴스',blog:'블로그 원문',press:'보도자료'};
const names={마이펫닥터:'pet',아토앤오투:'ato',포엘리에:'foellie'};
export const displayBrand=value=>value==='브랜드 없음'?'공통':value||'브랜드 미기록';
export function badge(text,tone=''){
  const span=document.createElement('span');span.className='tag '+tone;span.textContent=text;return span;
}
export function tags(channels,brand){
  const node=document.createElement('span');node.className='tags';
  for(const channel of channels)node.append(badge(labels[channel]||channel,channel));
  node.append(badge(displayBrand(brand),names[brand]||'neutral'));return node;
}
export function shortTitle(raw){
  try{
    const url=new URL(raw);if(!['http:','https:'].includes(url.protocol))return raw;
    const pieces=decodeURIComponent(url.pathname).split('/').filter(Boolean);
    const name=pieces.find(s=>/[가-힣]/.test(s))||pieces.at(-1)||'원문';
    return url.hostname+' · '+name.slice(0,48);
  }catch{return raw;}
}
export function urlCopy(raw,notice){
  let url;try{url=new URL(raw)}catch{return null}
  if(!['https:','http:'].includes(url.protocol))return null;
  const btn=document.createElement('button');btn.type='button';btn.className='url-copy';btn.textContent='URL 복사';
  btn.onclick=async()=>{try{await navigator.clipboard.writeText(raw);notice('원문 URL을 복사했습니다.');}catch{notice('브라우저의 클립보드 권한을 확인하세요.');}};return btn;
}
const get=id=>document.getElementById(id);
const db=new Promise((resolve,reject)=>{
  const req=indexedDB.open('hq-writing-drafts',1);
  req.onupgradeneeded=()=>req.result.createObjectStore('documents',{keyPath:'id'});
  req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);
});
async function drafts(mode,fn){
  const tx=(await db).transaction('documents',mode),req=fn(tx.objectStore('documents'));
  return new Promise((resolve,reject)=>{tx.oncomplete=()=>resolve(req.result);tx.onabort=tx.onerror=()=>reject(tx.error);});
}
const node=(tag,cls,text)=>{const n=document.createElement(tag);n.className=cls;n.textContent=text;return n;};
export function createHub(notice){
  let decks=[],jobs=[],docs=[],filter='all',brand='*',editing=null;
  const channelNames={all:'전체',...labels};
  function items(){
    const entries=new Map();
    for(const e of jobs)for(const o of e.outputs||[]){
      const item={...o,brand:e.brand,updated:e.when,open:()=>e.open(o.channel)};
      entries.set(o.id,item);
    }
    for(const d of decks){const prior=entries.get(d.id);entries.set(d.id,{...d,brand:d.brand||prior?.brand,updated:Math.max(d.updated||0,prior?.updated||0)});}
    for(const d of docs)entries.set(d.id,{...d,amount:d.body.length.toLocaleString()+'자',open:()=>openDocument(d)});
    return [...entries.values()].sort((a,b)=>(b.updated||0)-(a.updated||0)||a.title.localeCompare(b.title));
  }
  function openDocument(original){
    editing=docs.find(d=>d.id===original.id)||original;
    get('writing-title').textContent=editing.title;get('writing-tags').replaceChildren(tags([editing.channel],editing.brand));
    get('writing-body').value=editing.body;get('writing-count').textContent=editing.body.length.toLocaleString()+'자 · 공백 포함';get('writing-state').textContent='';
    get('writing-dialog').showModal();
  }
  get('writing-body').oninput=e=>{get('writing-count').textContent=e.target.value.length.toLocaleString()+'자 · 공백 포함';get('writing-state').textContent='수정 중';};
  get('writing-save').onclick=async()=>{
    if(!editing)return;const updated={...editing,body:get('writing-body').value,updated:Date.now()};delete updated.open;delete updated.amount;
    try{await drafts('readwrite',s=>s.put(updated));docs=await drafts('readonly',s=>s.getAll());editing=updated;get('writing-state').textContent='이 기기에 저장됨';draw();}catch{notice('원고를 저장하지 못했습니다. 브라우저 저장 공간을 확인하세요.');}
  };
  get('writing-copy').onclick=async()=>{try{await navigator.clipboard.writeText(get('writing-body').value);notice('원고를 복사했습니다.');}catch{notice('클립보드 권한을 확인하세요.');}};
  get('writing-download').onclick=()=>{
    const uri=URL.createObjectURL(new Blob([get('writing-body').value],{type:'text/markdown;charset=utf-8'})),a=document.createElement('a');
    a.href=uri;a.download=(editing.title||labels[editing.channel]).replace(/[\\/:*?"<>|]/g,' ').slice(0,72)+'.md';a.click();setTimeout(()=>URL.revokeObjectURL(uri),30000);
  };
  function closeWriting(){if(!editing||editing.body===get('writing-body').value||confirm('저장하지 않은 수정을 닫을까요?'))get('writing-dialog').close();}
  get('writing-close').onclick=closeWriting;get('writing-dialog').oncancel=e=>{e.preventDefault();closeWriting();};
  function row(item,compact){
    const b=node('button','hub-row','');b.type='button';const symbol=node('span','channel-icon '+item.channel,({cards:'▧',blog:'¶',press:'▤'})[item.channel]);
    symbol.setAttribute('aria-hidden','true');const content=node('span','row-main','');
    content.append(tags([item.channel],item.brand),node('strong','row-title',shortTitle(item.title)));
    const time=item.updated?new Intl.DateTimeFormat('ko-KR',{month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'}).format(item.updated):'날짜 미기록';
    const meta=node('span','row-meta',item.amount+' · '+time);if(compact)content.append(meta);
    b.append(symbol,content);if(!compact)b.append(meta);b.append(node('span','row-arrow','›'));
    b.onclick=()=>Promise.resolve(item.open()).catch(e=>notice(e.message));return b;
  }
  function draw(){
    const all=items();const counts=get('hub-counts'),tabs=get('library-tabs');counts.replaceChildren();tabs.replaceChildren();
    for(const [id,name] of Object.entries(channelNames)){
      const pending=jobs.filter(e=>!['done','missing','failed'].includes(e.status));
      const count=id==='all'?all.length+pending.reduce((n,e)=>n+(e.channels?.length||1),0):all.filter(i=>i.channel===id).length+pending.filter(e=>e.channels?.includes(id)).length;
      counts.append(badge(name+' '+count,id));
      const btn=node('button','filter-tab',name);btn.type='button';btn.setAttribute('aria-pressed',String(filter===id));btn.onclick=()=>{filter=id;draw()};tabs.append(btn);
    }
    const select=get('brand-filter'),brands=[...new Set(all.map(i=>displayBrand(i.brand)))].sort();select.replaceChildren(new Option('모든 브랜드','*'),...brands.map(v=>new Option(v,v)));
    if(brand!=='*'&&!brands.includes(brand))brand='*';select.value=brand;select.onchange=()=>{brand=select.value;draw()};
    const recent=get('hub-recent');recent.replaceChildren();
    const featured=Object.keys(labels).map(ch=>all.find(x=>x.channel===ch)).filter(Boolean);
    const latest=[...new Set([...featured,...all])].slice(0,4).sort((a,b)=>b.updated-a.updated);
    for(const i of latest)recent.append(row(i,true));
    if(!latest.length)recent.append(node('p','empty-state','완성한 카드뉴스와 원고가 여기에 표시됩니다.'));
    const shown=all.filter(i=>(filter==='all'||filter===i.channel)&&(brand==='*'||displayBrand(i.brand)===brand));
    const list=get('deck-list');list.replaceChildren(...shown.map(i=>row(i,false)));
    if(!shown.length)list.append(node('p','empty-state',all.length?'이 조건에 맞는 편집본이 없습니다.':'저장한 편집본이 없습니다.'));
  }
  draw();drafts('readonly',s=>s.getAll()).then(v=>{docs=v;draw()}).catch(()=>notice('저장된 원고를 읽을 수 없습니다.'));
  return {setDecks(v){decks=v;draw()},setJobs(v){jobs=v;draw()},openDocument};
}
