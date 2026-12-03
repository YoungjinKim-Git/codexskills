import {loadCatalog,renderFrame} from './templates.js';
import {captureCard,zipCards,downloadBlob} from './export.js';

const el=id=>document.getElementById(id);
const imageKeys=['image_url','second','image3_url'];
const requiredDetails={
  'content-badge':['badge_text'],'content-stat':['emphasis'],'content-highlight':['emphasis'],
  'content-bigdata':['bigdata_number'],'content-steps':['step1','step2','step3'],
  'content-list':['item1','item2','item3'],'content-split':['left_title','left_body','right_title','right_body'],
  'content-grid':['grid1_title','grid2_title','grid3_title','grid4_title'],
  'content-fullimage':['badge_text','badge2_text','body2']
};
const labels={
  headline:'제목',body:'본문',subtext:'보조 문구',emphasis:'강조 문구',cta_text:'행동 유도 문구',
  headline_label:'제목 라벨',badge_number:'번호',badge_text:'배지 문구',badge2_text:'두 번째 배지',body2:'두 번째 본문',
  left_title:'왼쪽 제목',left_body:'왼쪽 설명',right_title:'오른쪽 제목',right_body:'오른쪽 설명',
  bigdata_number:'강조할 숫자',bigdata_unit:'단위',body_intro:'도입 문장',emoji:'이모지',
  caption1:'첫 번째 사진 설명',caption2:'두 번째 사진 설명',callout_text:'주석 문구',memo_title:'메모 제목'
};
let active=null,opening=0,setup=false;
function make(tag,content,className) {
  const node=document.createElement(tag);
  if(content!=null) node.textContent=content;
  if(className) node.className=className;
  return node;
}
function button(text,action,className) {
  const node=make('button',text,className);
  node.type='button';
  node.addEventListener('click',action);
  return node;
}
function details(title) {
  const node=make('details');
  node.append(make('summary',title));
  return node;
}
function fieldName(key) {
  if(labels[key]) return labels[key];
  const simple=key.match(/^(item|step|tag|message)(\d+)$/);
  if(simple) return ({item:'목록 항목',step:'단계',tag:'태그',message:'말풍선'})[simple[1]]+' '+simple[2];
  const grid=key.match(/^grid(\d+)_(icon|title|desc)$/);
  if(grid) return grid[1]+'번째 칸 '+({icon:'아이콘',title:'제목',desc:'설명'})[grid[2]];
  const annotation=key.match(/^box(\d+)_text$/);
  return annotation?'사진 주석 '+annotation[1]:key;
}
function report(s,error) {
  if(active!==s) return;
  const message=error?.message || String(error);
  el('edit-notice').textContent=message;
  s.onError?.(message);
}
function notice(s,message) {
  if(active===s) el('edit-notice').textContent=message;
}
function save(s) {
  s.dirty=true;
  if(s.saving || !s.save) return;
  s.saving=true;
  (async()=>{
    try {
      while(s.dirty) {
        s.dirty=false;
        await s.save(structuredClone(s.deck));
      }
    } catch(error) {
      s.dirty=true;
      report(s,error);
    } finally { s.saving=false; }
  })();
}
function slideType(s,index) {
  const type=s.deck.slides[index].type;
  if(type) return type;
  if(index===0) return 'cover';
  if(index===s.deck.slides.length-1 && s.layouts.cta) return 'cta';
  return s.layouts.content?'content':'inner-1';
}
function photoLimit(s,type) {
  if(!s.deck.style.startsWith('mypet_') && !['cover','cta','content-image','content-fullimage'].includes(type)) return 0;
  return s.layouts[type].maxPhotos;
}
function slideView(s,slide,type) {
  const limit=photoLimit(s,type);
  const view={...slide,type};
  if(limit<3) view.image3_url='';
  if(limit<2) {view.second='';view.image2_url='';}
  if(limit<1) view.image_url='';
  return view;
}
function options(s,index) {
  const {style,account,hideAccount,overlay,opacity,accent}=s.deck;
  return {style,account,hideAccount,overlay,opacity,accent,index,total:s.deck.slides.length};
}
function fit() {
  const space=el('frame-space'),wrap=el('canvas-wrap'),canvas=el('canvas');
  const width=Math.min(space.clientWidth,space.clientHeight*4/5);
  if(width>0) {
    wrap.style.width=width+'px';
    wrap.style.height=(width*1.25)+'px';
    canvas.style.transform='scale('+width/1080+')';
  }
  const sample=el('layout-frame'),box=sample.parentElement;
  if(box.clientWidth) sample.style.transform='scale('+box.clientWidth/1080+')';
}
function initialSetup() {
  if(setup) return;
  setup=true;
  const observer=new ResizeObserver(fit);
  observer.observe(el('frame-space'));
  observer.observe(el('layout-frame').parentElement);
  el('prev').onclick=()=>select(active,active.index-1);
  el('next').onclick=()=>select(active,active.index+1);
  el('single').onclick=()=>exportFile(active,false);
  el('all').onclick=()=>exportFile(active,true);
  el('apply-layout').onclick=applyLayout;
  const dialog=el('layout-dialog');
  dialog.querySelectorAll('[data-close="layout-dialog"]').forEach(node=>node.onclick=()=>dialog.close());
  dialog.addEventListener('close',()=>{if(active) active.candidate=null;});
  document.addEventListener('keydown',event=>{
    if(!active || el('editor').hidden || dialog.open || event.altKey || event.ctrlKey || event.metaKey) return;
    if(event.target.closest('textarea,input,button,select,[contenteditable],summary')) return;
    if(event.key==='ArrowLeft'||event.key==='ArrowRight'){
      event.preventDefault();
      select(active,active.index+(event.key==='ArrowLeft'?-1:1));
    }
  });
}
function list(s) {
  el('slide-count').textContent=s.deck.slides.length+'장';
  const nodes=s.deck.slides.map((slide,index)=>{
    const node=button('',()=>select(s,index),'slide-btn');
    const headline=slide.headline || s.layouts[slideType(s,index)].label;
    node.setAttribute('aria-label',(index+1)+'장 '+headline);
    node.setAttribute('aria-current',String(index===s.index));
    node.append(make('b',String(index+1).padStart(2,'0')),make('span',headline));
    return node;
  });
  el('slide-list').replaceChildren(...nodes);
}
function typed(s,index,key,value,fromCanvas) {
  const slide=s.deck.slides[index],previous=slide[key];
  if(previous===value) return;
  if(key==='body' && slide.subtext===previous && index===s.index &&
      el('canvas').contentDocument?.querySelector('[data-field="body"][data-alias-field="subtext"]')) {
    slide.subtext=value;
    const alias=s.inputs.get('subtext');
    if(alias) alias.value=value;
  }
  slide[key]=value;
  if(index===s.index) {
    const input=s.inputs.get(key);
    if(fromCanvas && input) input.value=value;
    if(key==='headline') {
      const node=el('slide-list').children[index];
      if(node) {
        const title=value || s.layouts[slideType(s,index)].label;
        node.lastElementChild.textContent=title;
        node.setAttribute('aria-label',(index+1)+'장 '+title);
      }
    }
  }
  save(s);
}
function paint(s) {
  const index=s.index,slide=s.deck.slides[index],type=slideType(s,index);
  s.paint=renderFrame(el('canvas'),slideView(s,slide,type),{
    ...options(s,index),editable:true,onEdit:(field,value)=>typed(s,index,field,value,true)
  }).then(doc=>{
    if(doc && s===active && s.index===index) {
      doc.addEventListener('keydown',event=>{
        if(event.key==='Escape' && event.target.closest('[contenteditable]')) {
          event.target.blur();
          el('page').tabIndex=-1;
          el('page').focus({preventScroll:true});
        }
      });
    }
    return doc;
  });
  s.paint.catch(error=>report(s,error));
  return s.paint;
}
function layoutsForSlide(s) {
  if(s.index===0) return ['cover'];
  if(s.layouts.cta && s.index===s.deck.slides.length-1) return ['cta'];
  return Object.keys(s.layouts).filter(type=>type!=='cover'&&type!=='cta');
}
function readPhoto(slide,index) {
  return index===1?slide.second || slide.image2_url:slide[imageKeys[index]];
}
function mediaMessage(s,slide,type) {
  const max=photoLimit(s,type);
  const min=s.layouts[type].minPhotos;
  const visible=imageKeys.slice(0,max).filter((_,i)=>readPhoto(slide,i)).length;
  const hidden=imageKeys.slice(max).filter((_,i)=>readPhoto(slide,max+i)).length;
  const notes=[];
  if(min>visible) notes.push('이 속지에는 사진 '+min+'장이 필요합니다. 사진 '+(min-visible)+'장을 추가해 주세요.');
  if(hidden) notes.push('이 속지에서 쓰지 않는 사진 '+hidden+'장은 편집본에 보관됩니다.');
  const needed=(requiredDetails[type] || []).filter(key=>s.layouts[type].fields.includes(key)&&!String(slide[key]||'').trim());
  if(needed.length) notes.push('문구와 출처에서 '+needed.map(fieldName).join(', ')+' 항목을 채워 주세요.');
  return notes.join(' ');
}
function textPanel(s) {
  const slide=s.deck.slides[s.index],type=slideType(s,s.index);
  const section=details('문구와 출처');
  s.inputs=new Map();
  const fields=s.layouts[type].fields;
  for(const key of [...fields,'credits']){
    const label=make('label',key==='credits'?'출처 · 한 줄에 하나씩':fieldName(key));
    const input=make('textarea');
    input.rows=key==='headline'?2:3;
    input.dataset.field=key;
    input.value=key==='credits'?(Array.isArray(slide.credits)?slide.credits.join('\n'):''):slide[key]??'';
    s.inputs.set(key,input);
    const index=s.index;
    input.addEventListener('input',()=>{
      const value=key==='credits'?input.value.split(/\r?\n/).filter(line=>line.trim()):input.value;
      typed(s,index,key,value,false);
      if(s===active && s.index===index) paint(s);
    });
    label.append(input);
    section.append(label);
  }
  el('field-options').replaceChildren(section);
}
function readFile(file) {
  return new Promise((resolve,reject)=>{
    const reader=new FileReader();
    reader.onload=()=>resolve(reader.result);
    reader.onerror=()=>reject(new Error('사진을 읽을 수 없습니다.'));
    reader.readAsDataURL(file);
  });
}
function mediaPanel(s) {
  const slide=s.deck.slides[s.index],type=slideType(s,s.index),limit=photoLimit(s,type);
  const section=details('사진');
  for(const [slot,key] of imageKeys.entries()){
    const present=!!readPhoto(slide,slot);
    // Extra slots can be prepared before selecting a layout that requires them.
    const item=make('label','사진 '+(slot+1)+(present?' · 등록됨':'')+(slot>=limit?' · 이 속지에서 숨김':''));
    const input=make('input');
    input.type='file';
    input.accept='image/png,image/jpeg,image/webp';
    input.dataset.slot=String(slot+1);
    const index=s.index;
    input.addEventListener('change',async()=>{
      const file=input.files[0];
      if(!file) return;
      try {
        if(!['image/png','image/jpeg','image/webp'].includes(file.type)) throw new Error('PNG, JPG 또는 WebP 사진을 선택해 주세요.');
        const url=await readFile(file);
        const image=new Image();
        image.src=url;
        await image.decode();
        slide[key]=url;
        if(slot===1 && Object.hasOwn(slide,'image2_url')) slide.image2_url=url;
        slide.photoKinds=[...(slide.photoKinds||[])];
        slide.photoKinds[slot]='upload';
        save(s);
        if(s===active && index===s.index) {
          await paint(s);
          mediaPanel(s);
          el('media-options').firstElementChild.open=true;
          notice(s,mediaMessage(s,slide,type) || '사진을 변경했습니다.');
        }
      } catch(error){report(s,error);}
    });
    item.append(input);
    section.append(item);
  }
  el('media-options').replaceChildren(section);
}
function panels(s) {
  const slide=s.deck.slides[s.index],type=slideType(s,s.index),label=s.layouts[type].label;
  el('stage-label').textContent=(s.index+1)+'장 · '+label;
  el('type-label').textContent=s.deck.style;
  el('page').textContent=(s.index+1)+' / '+s.deck.slides.length;
  el('prev').disabled=s.index===0;
  el('next').disabled=s.index===s.deck.slides.length-1;
  const name=make('p',label,'layout-name');
  name.append(make('small',type));
  const children=[name];
  if(layoutsForSlide(s).length>1) children.push(button('이 장의 속지 변경',()=>showLayout(s),'secondary'));
  el('layout-options').replaceChildren(...children);
  textPanel(s);
  mediaPanel(s);
  notice(s,mediaMessage(s,slide,type));
}
async function select(s,index) {
  if(s!==active || !Number.isInteger(index) || index<0 || index>=s.deck.slides.length) return;
  s.index=index;
  list(s);
  panels(s);
  fit();
  await paint(s).catch(()=>{});
}
async function preview(s,type) {
  const index=s.index,slide=s.deck.slides[index];
  const next={index,type,ready:false};
  s.candidate=next;
  el('apply-layout').disabled=true;
  for(const node of el('layout-grid').children) node.setAttribute('aria-pressed',String(node.dataset.type===type));
  const msg=el('layout-message');
  msg.textContent='미리보기를 불러오는 중…';
  try {
    const doc=await renderFrame(el('layout-frame'),slideView(s,slide,type),options(s,index));
    if(!doc || s!==active || s.candidate!==next) return;
    next.ready=true;
    msg.textContent=mediaMessage(s,slide,type);
    el('apply-layout').disabled=type===slideType(s,index);
  } catch(error) {
    if(s.candidate===next) msg.textContent=error.message;
  }
}
function showLayout(s) {
  const list=layoutsForSlide(s).map(type=>{
    const node=button(s.layouts[type].label,()=>preview(s,type));
    node.dataset.type=type;
    return node;
  });
  el('layout-grid').replaceChildren(...list);
  el('layout-dialog').showModal();
  fit();
  preview(s,slideType(s,s.index));
}
function applyLayout() {
  const s=active,candidate=s?.candidate;
  if(!candidate?.ready || candidate.index!==s.index) return;
  const slide=s.deck.slides[s.index];
  slide.type=candidate.type;
  save(s);
  el('layout-dialog').close();
  select(s,s.index);
}
function offscreenFrame() {
  const node=make('iframe');
  node.setAttribute('sandbox','allow-same-origin');
  node.setAttribute('aria-hidden','true');
  node.tabIndex=-1;
  node.style.cssText='position:fixed;left:-200vw;top:0;width:1080px;height:1350px;opacity:0;pointer-events:none';
  document.body.append(node);
  return node;
}
async function exportFile(s,all) {
  if(!s || s.busy) return;
  s.busy=true;
  const single=el('single'),batch=el('all');
  single.disabled=batch.disabled=true;
  const frame=offscreenFrame();
  try {
    const snapshot={...s,deck:structuredClone(s.deck)};
    const filename=String(s.deck.title || '카드뉴스').replace(/[\\/:*?"<>|\u0000-\u001f]/g,' ').trim().slice(0,75) || '카드뉴스';
    const entries=[];
    const indices=all?snapshot.deck.slides.map((_,i)=>i):[s.index];
    for(const index of indices) {
      const type=slideType(snapshot,index);
      notice(s,(index+1)+'장 PNG를 준비하고 있습니다.');
      await renderFrame(frame,slideView(snapshot,snapshot.deck.slides[index],type),options(snapshot,index));
      const blob=await captureCard(frame);
      entries.push({name:filename+'_'+String(index+1).padStart(2,'0')+'.png',blob});
    }
    if(all) downloadBlob(await zipCards(entries),filename+'.zip');
    else downloadBlob(entries[0].blob,entries[0].name);
    notice(s,all?entries.length+'장의 ZIP을 다운로드했습니다.':'현재 장 PNG를 다운로드했습니다.');
  } catch(error){report(s,error);}
  finally {
    frame.remove();
    s.busy=false;
    if(s===active) single.disabled=batch.disabled=false;
  }
}
export async function openEditor(deck,{save:onSave,onError}={}) {
  const revision=++opening;
  if(!Array.isArray(deck?.slides) || !deck.slides.length) throw new Error('편집할 카드가 없습니다.');
  const catalog=await loadCatalog();
  if(revision!==opening) return;
  const style=deck.style || 'clean';
  if(!Object.hasOwn(catalog,style)) throw new Error('이 편집본의 템플릿 세트를 확인해 주세요.');
  const state={deck:{...deck,style,slides:deck.slides.map(slide=>({...slide}))},layouts:catalog[style].layouts,
    save:onSave,onError,index:0,inputs:new Map(),busy:false};
  for(const [index,slide] of state.deck.slides.entries()) {
    if(slide.type && !Object.hasOwn(state.layouts,slide.type)) throw new Error((index+1)+'장의 속지를 찾을 수 없습니다.');
  }
  initialSetup();
  if(el('layout-dialog').open) el('layout-dialog').close();
  active=state;
  el('deck-title').textContent=deck.title || '카드뉴스';
  el('single').disabled=el('all').disabled=false;
  await select(state,0);
}
export function getCurrentDeck() {return active?.deck || null;}
