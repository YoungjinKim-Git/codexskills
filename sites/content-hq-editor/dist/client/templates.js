import { runTemplate, visibleCredit } from './templates-data/native.js';

const resources=new Map();
const frameRevisions=new WeakMap();
const frameWork=new WeakMap();
const fontRoot=new URL('./fonts/',import.meta.url).href;
const token=/\{\{(\w+)\}\}/g;
const photos=new Set(['image_url','second','image2_url','image3_url']);
const readonly=new Set(['account_name','slide_number','total_slides','accent_color']);

function resource(name) {
  if (!resources.has(name)) {
    const url=new URL('./templates-data/'+encodeURIComponent(name)+'.json',import.meta.url);
    const pending=fetch(url).then(response=>{
      if(!response.ok) throw new Error('템플릿을 불러오지 못했습니다.');
      return response.json();
    }).catch(error=>{resources.delete(name);throw error;});
    resources.set(name,pending);
  }
  return resources.get(name);
}
export function loadCatalog() { return resource('catalog'); }

function imageSource(raw) {
  if(typeof raw!=='string' || !raw) return '';
  if(/^data:image\/(png|jpe?g|webp|gif|avif);base64,[A-Za-z0-9+/=\s]+$/i.test(raw)) return raw;
  try {
    const url=new URL(raw,location.href);
    if (url.origin===location.origin && /^(blob:|https?:)$/.test(url.protocol)) return url.href;
  } catch {}
  return '';
}

function appendCopy(el, value) {
  const doc=el.ownerDocument;
  el.replaceChildren();
  const lines=String(value??'').replace(/\r\n?/g,'\n').split('\n');
  lines.forEach((line,i)=>{
    if(i) el.append(doc.createElement('br'));
    if(line) el.append(doc.createTextNode(line));
  });
}

function resolveText(key,data,slide,hasBody) {
  if(key==='headline_top' || key==='headline_bottom'){
    const lines=String(data.headline||'').split('\n');
    const part=key==='headline_top'?'top':'bottom';
    return {key:'headline',part,value:part==='top'?lines[0]:lines.slice(1).join('\n')};
  }
  if(key==='subtext' && !hasBody && (!slide.subtext || slide.subtext===slide.body)) {
    return {key:'body',value:data.body||'',alias:slide.subtext?'subtext':''};
  }
  return {key,value:data[key]??''};
}

function bindSlot(el, slot) {
  appendCopy(el,slot.value);
  if(readonly.has(slot.key)) return;
  el.dataset.field=slot.key;
  if(slot.part) el.dataset.headlinePart=slot.part;
  if(slot.alias) el.dataset.aliasField=slot.alias;
}

function populate(parsed,data,slide,hideAccount) {
  const hasBody=parsed.body.textContent.includes('{{body}}');
  const walker=parsed.createTreeWalker(parsed.body,NodeFilter.SHOW_TEXT);
  const nodes=[];
  while(walker.nextNode()) if(walker.currentNode.data.includes('{{')) nodes.push(walker.currentNode);
  for(const textNode of nodes) {
    const el=textNode.parentElement;
    if(!el || el.closest('script,style')) continue;
    const original=textNode.data;
    const only=original.trim().match(/^\{\{(\w+)\}\}$/);
    if(only && el.childNodes.length===1){
      bindSlot(el,resolveText(only[1],data,slide,hasBody));
      continue;
    }
    const fragment=parsed.createDocumentFragment();
    const content=hideAccount?original.replace(/@?\{\{account_name\}\}/g,''):original;
    let offset=0;
    for(const match of content.matchAll(token)) {
      fragment.append(content.slice(offset,match.index));
      const slot=resolveText(match[1],data,slide,hasBody);
      if(readonly.has(slot.key)) fragment.append(String(slot.value));
      else {
        const span=parsed.createElement('span');
        bindSlot(span,slot);
        fragment.append(span);
      }
      offset=match.index+match[0].length;
    }
    fragment.append(content.slice(offset));
    textNode.replaceWith(fragment);
  }
  if(!parsed.body.querySelector('[data-field="headline"]')){
    const title=parsed.body.querySelector('h1,.headline,h2,.top-title');
    if(title) bindSlot(title,{key:'headline',value:data.headline||title.textContent});
  }
  if(!parsed.body.querySelector('[data-field="body"]') && slide.body){
    const heading=parsed.body.querySelector('[data-field="headline"]');
    if(heading){
      const paragraph=parsed.createElement('p');
      paragraph.className='rendered-card-body';
      paragraph.style.cssText='position:relative;z-index:1;white-space:pre-line;word-break:keep-all;overflow-wrap:anywhere;font:500 27px/1.5 Pretendard,sans-serif;text-align:inherit;margin:16px auto;max-width:90%;flex-shrink:0';
      bindSlot(paragraph,{key:'body',value:slide.body});
      heading.after(paragraph);
    }
  }
}

function getCopy(el) {
  // Preserve intentional line breaks and consecutive spaces. contenteditable
  // inserts text, BRs, or block children depending on the browser / IME.
  return el.innerText.replace(/\r\n?/g,'\n').replace(/\u00a0/g,' ');
}

function enableEditing(doc,onEdit) {
  const css=doc.createElement('style');
  css.dataset.editorOnly='';
  css.textContent='[data-field]{cursor:text;caret-color:currentColor}[data-field]:focus{outline:2px dashed #5782d7;outline-offset:3px}[data-field]:empty:focus{min-width:1ch;min-height:1em}';
  doc.head.append(css);
  doc.querySelectorAll('[data-field]').forEach(el=>{
    el.contentEditable='plaintext-only';
    el.spellcheck=false;
    el.setAttribute('role','textbox');
    el.setAttribute('aria-multiline','true');
    el.addEventListener('input',()=>{
      const key=el.dataset.field;
      let value=getCopy(el);
      if(el.dataset.headlinePart) {
        const top=doc.querySelector('[data-headline-part="top"]');
        const bottom=doc.querySelector('[data-headline-part="bottom"]');
        const tail=bottom?getCopy(bottom):'';
        value=(top?getCopy(top):'')+(tail?'\n'+tail:'');
      }
      for(const peer of doc.querySelectorAll('[data-field]')) {
        if(peer!==el && peer.dataset.field===key && !peer.dataset.headlinePart && !el.dataset.headlinePart) appendCopy(peer,value);
      }
      onEdit?.(key,value);
    });
  });
}

function escapeAttr(text) {
  return String(text).replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
}

export function renderFrame(iframe,slide,options={}) {
  const revision=(frameRevisions.get(iframe)||0)+1;
  frameRevisions.set(iframe,revision);
  const previous=frameWork.get(iframe) || Promise.resolve();
  const pending=previous.catch(()=>{}).then(()=>{
    if(frameRevisions.get(iframe)!==revision) return null;
    return paintFrame(iframe,slide,options,revision);
  });
  frameWork.set(iframe,pending);
  return pending;
}

async function paintFrame(iframe,slide,options,revision) {
  const {style='clean',index=0,total=1,hideAccount=false}=options;
  const catalog=await loadCatalog();
  if(!Object.hasOwn(catalog,style)) throw new Error('등록된 템플릿 세트를 선택해 주세요.');
  const available=catalog[style].layouts;
  const type=slide.type || (index===0?'cover':Object.keys(available).find(t=>t!=='cover'&&t!=='cta'));
  if(!Object.hasOwn(available,type)) throw new Error('이 세트에서 제공하는 속지를 선택해 주세요.');
  const bundle=await resource(style);
  if(frameRevisions.get(iframe)!==revision) return null;

  const account=hideAccount?'':String(options.account??'').replace(/^@/,'');
  const accent=/^#[a-f\d]{6}$/i.test(options.accent||'')?options.accent:catalog[style].defaultAccent;
  const data={...slide,account_name:account,slide_number:String(index+1).padStart(2,'0'),total_slides:String(total).padStart(2,'0'),accent_color:accent};
  if(style.startsWith('mypet_')) data.body ||= slide.subtext || '';
  else for(const name of ['caption1','caption2']) data[name]=visibleCredit(slide[name]);
  for(const name of photos) data[name]=imageSource(slide[name]);
  data.image2_url ||= data.second;
  data.second ||= data.image2_url;
  const template=bundle[type];
  // Fill only structural tokens at this stage; editable copy is inserted via
  // text nodes below. Quotation marks, tags and braces in copy remain literal.
  const safeAttr=(key)=>{
    if(photos.has(key)) return escapeAttr(data[key]);
    if(key==='accent_color') return accent;
    if(key==='image_fit') return ['cover','contain'].includes(data[key])?data[key]:'';
    if(key==='gradient_mode') return data[key]==='white'?'white':'';
    if(key==='emoji_visible' && data[key]==null) return '';
    if(['photoFirst','emoji_visible'].includes(key)) return data[key]===true || data[key]==='true'?'true':'false';
    if(/^(?:zoom_(?:x|y|scale)|box[1-3]_[xy]|emoji_size)$/.test(key)) return Number.isFinite(Number(data[key]))?String(Number(data[key])):'';
    return '{{'+key+'}}';
  };
  const html=template.replaceAll('__FONT_ROOT__',fontRoot).replace(token,(_,key)=>safeAttr(key));
  const parsed=new DOMParser().parseFromString(html,'text/html');
  for(const img of parsed.querySelectorAll('img[src=""]')) img.removeAttribute('src');
  populate(parsed,data,slide,hideAccount||!account);
  const doc=iframe.contentDocument;
  if(!doc) throw new Error('카드 편집 프레임을 열 수 없습니다.');
  doc.open();
  doc.write('<!doctype html><html lang="ko"><head></head><body></body></html>');
  doc.close();
  doc.documentElement.replaceWith(doc.importNode(parsed.documentElement,true));
  // Prevent remote requests and frame navigation, including review-time edits.
  const csp=doc.createElement('meta');
  csp.httpEquiv='Content-Security-Policy';
  csp.content="default-src 'none'; style-src 'unsafe-inline'; img-src data: blob: 'self'; font-src data: 'self'; form-action 'none'; base-uri 'none'";
  doc.head.prepend(csp);
  doc.body.getBoundingClientRect();
  await doc.fonts.ready;
  await Promise.all([...doc.images].filter(img=>img.hasAttribute('src')).map(img=>img.decode()));
  if(frameRevisions.get(iframe)!==revision) return null;
  const dataPhotos=[data.image_url,data.second];
  const media=dataPhotos.flatMap((photo,slot)=>!photo?[]:[{data:photo,framing:slide.crop?.find(c=>c.slot===slot+1),preservePortrait:['youtube','upload'].includes(slide.photoKinds?.[slot])}]);
  await runTemplate(doc,style,type,{
    photos:media,cover:type==='cover',middle:type==='content-image',crop:slide.crop||[],
    overlay:!!options.overlay,opacity:options.opacity??.35,account,dark:style==='magazine(dark)',
    nativePair:media.length===2 && template.includes('class="pair"'),
    keepTogether:Array.isArray(slide.keepTogether)?slide.keepTogether:[],
    credits:(Array.isArray(slide.credits)?slide.credits:[]).map(visibleCredit).filter(Boolean),creditColor:slide.creditColor,
    pageLabel:data.slide_number+' / '+data.total_slides
  });
  const body=doc.querySelector('.subtext[data-field="body"]');
  const heading=doc.querySelector('.headline,h1,h2');
  if(body && heading && !slide.subtext && slide.body) body.style.color=doc.defaultView.getComputedStyle(heading).color;
  const added=doc.querySelector('.rendered-card-body');
  if(added) {
    const reference=[...doc.querySelectorAll('.body-text,.description,.card-body,.subtext,.headline')].find(el=>el.innerText.trim());
    if(reference) added.style.color=doc.defaultView.getComputedStyle(reference).color;
  }
  if(frameRevisions.get(iframe)!==revision) return null;
  if(options.editable) enableEditing(doc,options.onEdit);
  return doc;
}
