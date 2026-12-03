/* Generated from official card templates and rendering functions. */
const scripts=[function(document, window){

    const el = document.getElementById('headline');
    const raw = el.innerHTML;
    const lines = raw.split(/<br\s*\/?>/i);
    el.innerHTML = lines.map((line, i) => {
      if (i === 0) return '<span class="line-accent">' + line.trim() + '</span>';
      return '<span class="line-white">' + line.trim() + '</span>';
    }).join('<br>');

    const bgEl = document.getElementById('bgImage');
    const bgUrl = bgEl.style.backgroundImage || window.getComputedStyle(bgEl).backgroundImage;
    if (!bgUrl || bgUrl === 'none' || bgUrl.includes("''") || bgUrl.includes('""')) {
      bgEl.style.display = 'none';
    }
  
},
function(document, window){

    // Hide placeholder if image_url is set (non-empty, not the literal placeholder text)
    (function() {
      var area = document.querySelector('.image-area');
      var bg = area.style.backgroundImage;
      var placeholder = document.getElementById('placeholder');
      if (bg && bg !== 'none' && bg !== "url('')" && !bg.includes('{{image_url}}')) {
        placeholder.style.display = 'none';
      }
    })();
  
},
function(document, window){

    // Headline per-line coloring: first line accent, rest white
    const el = document.getElementById('headline');
    const raw = el.innerHTML;
    const lines = raw.split(/<br\s*\/?>/i);
    el.innerHTML = lines.map((line, i) => {
      if (i === 0) return '<span class="line-accent">' + line.trim() + '</span>';
      return '<span class="line-white">' + line.trim() + '</span>';
    }).join('<br>');

    // Hide bg-image div if no image_url provided
    const bgEl = document.getElementById('bgImage');
    const bgUrl = bgEl.style.backgroundImage || window.getComputedStyle(bgEl).backgroundImage;
    if (!bgUrl || bgUrl === 'none' || bgUrl.includes("''") || bgUrl.includes('""')) {
      bgEl.style.display = 'none';
    }
  
},
function(document, window){

    // Split headline by <br> and apply per-line styling
    const el = document.getElementById('headline');
    const raw = el.innerHTML;
    const lines = raw.split(/<br\s*\/?>/i);
    const total = lines.length;

    el.innerHTML = lines.map((line, i) => {
      const trimmed = line.trim();
      if (total === 1) {
        // Single line: bar-highlight
        return '<span class="line-highlight">' + trimmed + '</span>';
      } else if (total === 2) {
        // 2 lines: first dark, last bar-highlight
        if (i === 0) return '<span class="line-dark">' + trimmed + '</span>';
        return '<span class="line-highlight">' + trimmed + '</span>';
      } else {
        // 3+ lines: first dark, middle accent, last bar-highlight
        if (i === 0) return '<span class="line-dark">' + trimmed + '</span>';
        if (i === total - 1) return '<span class="line-highlight">' + trimmed + '</span>';
        return '<span class="line-accent">' + trimmed + '</span>';
      }
    }).join('<br>');

    // Position cursor icon near the bar-highlight element
    const highlight = el.querySelector('.line-highlight');
    const cursor = document.getElementById('cursorIcon');
    if (highlight && cursor) {
      const rect = highlight.getBoundingClientRect();
      cursor.style.left = (rect.right - 10) + 'px';
      cursor.style.top = (rect.bottom - 16) + 'px';
      cursor.style.display = 'block';
    }
  
},
function(document, window){
function fit(){for(const el of document.querySelectorAll('.headline span')){let n=84;el.style.fontSize=n+'px';while(el.scrollWidth>el.clientWidth&&n>16)el.style.fontSize=--n+'px';}}
document.fonts.ready.then(fit);

},
function(document, window){

(()=>{
const card=document.querySelector('.card'), grid=card.querySelector('.photo-grid');
if(/^#[0-9a-f]{6}$/i.test(card.dataset.accent||''))card.style.setProperty('--accent',card.dataset.accent);
const missing=v=>!v||!v.trim()||/^\{\{[^}]+\}\}$/.test(v.trim());
let count=0;for(const [i,frame] of [...grid.children].entries()){
 const img=frame.querySelector('img'),src=img.getAttribute('src');
 if(i>0&&missing(src)){frame.hidden=true;img.removeAttribute('src');continue;}
 count++;const ph=frame.querySelector('.image-placeholder');
 const fail=()=>{img.hidden=true;ph.hidden=false};const ok=()=>{img.hidden=false;ph.hidden=true};
 img.addEventListener('error',fail);img.addEventListener('load',ok);
 if(missing(src)){img.removeAttribute('src');fail()}else if(img.complete){img.naturalWidth?ok():fail()}
}
grid.dataset.count=String(count||1);
if((!grid.dataset.fit || /^\{\{/.test(grid.dataset.fit)) && count>1) grid.dataset.fit='cover';
for(const el of card.querySelectorAll('.annotation')){if(missing(el.textContent)){el.hidden=true;continue;}for(const [k,p] of [['x','left'],['y','top']]){const v=el.dataset[k];if(!missing(v)&&Number.isFinite(Number(v)))el.style[p]=Math.max(0,Math.min(90,Number(v)))+'%';}const x=Math.max(0,Math.min(grid.clientWidth-el.offsetWidth,el.offsetLeft));const y=Math.max(0,Math.min(grid.clientHeight-el.offsetHeight,el.offsetTop));el.style.left=x+'px';el.style.top=y+'px';}
for(const el of card.querySelectorAll('[data-optional]'))if(!el.textContent.trim())el.hidden=true;
function fit(){const title=card.querySelector('.top-title');if(title){let n=44;title.style.fontSize=n+'px';while(title.scrollHeight>title.clientHeight&&n>28)title.style.fontSize=--n+'px'}const area=card.querySelector('.copy-area');const children=[...area.children].filter(e=>!e.hidden);const total=()=>children.reduce((s,e)=>s+e.getBoundingClientRect().height,0)+Math.max(0,children.length-1)*parseFloat(getComputedStyle(area).gap);area.style.gap='22px';for(const e of children)e.style.fontSize='';let factor=1;const bases=children.map(e=>parseFloat(getComputedStyle(e).fontSize));while(total()>area.clientHeight&&factor>.62){factor-=.04;area.style.gap=Math.max(10,22*factor)+'px';children.forEach((e,i)=>{e.style.fontSize=Math.max(18,bases[i]*factor)+'px';for(const t of e.querySelectorAll('.quote-text'))t.style.fontSize=Math.max(24,42*factor)+'px';});}if(total()>area.clientHeight)card.dataset.layoutOverflow='true';else delete card.dataset.layoutOverflow;}
fit();document.fonts.ready.then(fit);window.addEventListener('load',fit);
})();

},
function(document, window){

(()=>{
const card=document.querySelector('.card'), grid=card.querySelector('.photo-grid');
if(/^#[0-9a-f]{6}$/i.test(card.dataset.accent||''))card.style.setProperty('--accent',card.dataset.accent);
const missing=v=>!v||!v.trim()||/^\{\{[^}]+\}\}$/.test(v.trim());
let count=0;for(const [i,frame] of [...grid.children].entries()){
 const img=frame.querySelector('img'),src=img.getAttribute('src');
 if(i>0&&missing(src)){frame.hidden=true;img.removeAttribute('src');continue;}
 count++;const ph=frame.querySelector('.image-placeholder');
 const fail=()=>{img.hidden=true;ph.hidden=false};const ok=()=>{img.hidden=false;ph.hidden=true};
 img.addEventListener('error',fail);img.addEventListener('load',ok);
 if(missing(src)){img.removeAttribute('src');fail()}else if(img.complete){img.naturalWidth?ok():fail()}
}
grid.dataset.count=String(count||1);
if((!grid.dataset.fit || /^\{\{/.test(grid.dataset.fit)) && count>1) grid.dataset.fit='cover';
for(const el of card.querySelectorAll('.annotation')){if(missing(el.textContent)){el.hidden=true;continue;}for(const [k,p] of [['x','left'],['y','top']]){const v=el.dataset[k];if(!missing(v)&&Number.isFinite(Number(v)))el.style[p]=Math.max(0,Math.min(90,Number(v)))+'%';}const x=Math.max(0,Math.min(grid.clientWidth-el.offsetWidth,el.offsetLeft));const y=Math.max(0,Math.min(grid.clientHeight-el.offsetHeight,el.offsetTop));el.style.left=x+'px';el.style.top=y+'px';}
for(const el of card.querySelectorAll('[data-optional]'))if(!el.textContent.trim()||(el.hasAttribute('data-new-optional')&&missing(el.textContent)))el.hidden=true;
function fit(){const title=card.querySelector('.top-title');if(title){let n=44;title.style.fontSize=n+'px';while(title.scrollHeight>title.clientHeight&&n>28)title.style.fontSize=--n+'px'}const area=card.querySelector('.copy-area');const children=[...area.children].filter(e=>!e.hidden);const total=()=>children.reduce((s,e)=>s+e.getBoundingClientRect().height,0)+Math.max(0,children.length-1)*parseFloat(getComputedStyle(area).gap);area.style.gap='22px';for(const e of children)e.style.fontSize='';let factor=1;const bases=children.map(e=>parseFloat(getComputedStyle(e).fontSize));while(total()>area.clientHeight&&factor>.62){factor-=.04;area.style.gap=Math.max(10,22*factor)+'px';children.forEach((e,i)=>{e.style.fontSize=Math.max(18,bases[i]*factor)+'px';for(const t of e.querySelectorAll('.quote-text'))t.style.fontSize=Math.max(24,42*factor)+'px';});}if(total()>area.clientHeight)card.dataset.layoutOverflow='true';else delete card.dataset.layoutOverflow;}
fit();document.fonts.ready.then(fit);window.addEventListener('load',fit);
})();

},
function(document, window){
document.fonts.ready.then(()=>{const e=document.querySelector(".image-title");let n=56;while(e.scrollWidth>e.clientWidth&&n>24)e.style.fontSize=(--n)+"px";});
},
function(document, window){
function fit(){const t=document.querySelector('.headline');let n=36;t.style.fontSize=n+'px';while(t.scrollWidth>t.clientWidth&&n>12)t.style.fontSize=--n+'px';if(t.scrollWidth>t.clientWidth){t.style.whiteSpace='normal';t.style.overflowWrap='anywhere';}}fit();document.fonts.ready.then(fit);
},
function(document, window){
function fit(){const h=document.querySelector('.headline');h.style.fontSize='62px';let n=62;while(h.scrollWidth>h.clientWidth&&n>24)h.style.fontSize=--n+'px';if(h.scrollWidth>h.clientWidth){h.style.whiteSpace='normal';h.style.overflowWrap='anywhere'}const b=document.querySelector('.bottom'),d=document.querySelector('.description'),t=document.querySelector('.highlight');d.style.fontSize='30px';t.style.fontSize='36px';let s=30;while(b.scrollHeight>b.clientHeight&&s>16){d.style.fontSize=--s+'px';t.style.fontSize=Math.max(20,s+6)+'px'}}fit();document.fonts.ready.then(fit);

},
function(document, window){
(()=>{const frame=document.querySelector('.image-frame'),img=frame.querySelector('[data-soi-photo]'),lens=frame.querySelector('.lens'),copy=lens.querySelector('img');function val(v,d,min,max){const n=Number(v);return v&&Number.isFinite(n)?Math.min(max,Math.max(min,n)):d}function draw(){if(!img.naturalWidth||!img.naturalHeight){lens.hidden=true;return}const w=frame.clientWidth,h=frame.clientHeight,r=Math.min(w/img.naturalWidth,h/img.naturalHeight),iw=img.naturalWidth*r,ih=img.naturalHeight*r,ox=(w-iw)/2,oy=(h-ih)/2,x=val(frame.dataset.zoomX,60,0,100)/100,y=val(frame.dataset.zoomY,48,0,100)/100,z=val(frame.dataset.zoom,2.2,1.5,4);lens.hidden=false;copy.src=img.currentSrc||img.src;const cx=Math.max(175,Math.min(w-210,ox+x*iw)),cy=Math.max(175,Math.min(h-220,oy+y*ih));lens.style.left=cx+'px';lens.style.top=cy+'px';const cw=iw*z,ch=ih*z;copy.style.width=cw+'px';copy.style.height=ch+'px';copy.style.left=(155-x*cw)+'px';copy.style.top=(155-y*ch)+'px'}img.addEventListener('load',draw);img.addEventListener('error',()=>lens.hidden=true);draw();})();
},
function(document, window){
function fitCover(){for(const e of document.querySelectorAll('.headline-chip')){e.style.fontSize='94px';let n=94;while((e.scrollWidth>e.clientWidth||e.offsetHeight>145)&&n>48)e.style.fontSize=--n+'px';}}document.addEventListener('DOMContentLoaded',()=>{fitCover();document.fonts.ready.then(fitCover)})
},
function(document, window){
const sticker=document.querySelector(".emoji-sticker"); if(!sticker.textContent.trim()||sticker.dataset.visible==="false")sticker.hidden=true;else if(Number(sticker.dataset.size)>0)sticker.style.fontSize=Math.min(200,Number(sticker.dataset.size))+"px";
},
function(document, window){
for(const el of document.querySelectorAll(".checklist li,.conclusion,.closing"))if(!el.textContent.trim())el.hidden=true;
}];
const scriptsByType={"magazine(dark)/content-fullimage":[0],"minimal/content-fullimage":[0],"bold/content-fullimage":[0],"elegant/content-fullimage":[0],"premium/content-fullimage":[0],"premium/content-image":[1],"toss/content-fullimage":[0],"magazine/content-fullimage":[0],"clean/content-fullimage":[0],"blueprint/content-fullimage":[2],"blueprint/cover":[3],"mypet_01/cover":[4],"mypet_01/inner-1":[5],"mypet_01/inner-2":[6],"mypet_01/inner-3":[5],"mypet_01/inner-4":[5],"mypet_02/inner-2":[7],"mypet_02/inner-4":[8],"mypet_02/inner-5":[9,10],"mypet_03/cover":[11],"mypet_03/inner-1":[12],"mypet_03/inner-4":[13]};
export function visibleCredit(value) {
  if (typeof value !== 'string') return '';
  const label = value.trim();
  const generatedLabel = /^(?:AI\s*생성\s*설명\s*이미지|Codex\s*AI\s*생성)$/i;
  const content = label.replace(/^(?:자료\s*출처|사진\s*(?:출처|\d+)|출처)\s*[·:：]\s*/i, '');
  return content.split(/\s*·\s*/).every(part => generatedLabel.test(part)) ? '' : label;
}
export async function runTemplate(doc, style, type, settings) {
 const document=doc, window=doc.defaultView, Image=window.Image, NodeFilter=window.NodeFilter;
 const getComputedStyle=window.getComputedStyle.bind(window), innerWidth=1080, innerHeight=1350;
async function preparePage(settings) {
  const { photos, cover, middle, overlay, opacity, account, dark, nativePair } = settings;
  const stylesheet = document.createElement('style');
  stylesheet.textContent = `
    .tag:empty,.tag-badge:empty,.cta-button:empty,.closing-photo[src=""],.hero[src=""]{display:none!important}
    .headline,.subtext,.body,.description,.cta-button{overflow-wrap:anywhere}
    .cta-button{max-width:100%;white-space:normal}
    .tags:not(:has(.tag:not(:empty))),.tag-row:not(:has(span:not(:empty))){display:none!important}
    ${!account ? '.brand,.footer-brand,.account-block,.contact-line{display:none!important}' : ''}
    ${dark ? 'body,.card{background-color:#181719!important}.headline,.subtext,.body,.description,.footer span,.contact-line{color:#fcf8f8!important}' : ''}
    ${cover && dark ? '.hero,.gradient-overlay{display:none!important}.content{inset:0!important;background:transparent!important}' : ''}
  `;
  document.head.append(stylesheet);

  if (nativePair) {
    const cells = [...document.querySelectorAll('.pair figure img')];
    for (const [index, photo] of photos.entries()) {
      const img = cells[index];
      if (!img || !photo.framing) continue;
      const {fit, x, y, zoom} = photo.framing;
      img.style.objectFit = fit;
      img.style.objectPosition = x+'% '+y+'%';
      img.style.transformOrigin = img.style.objectPosition;
      img.style.transform = 'scale('+zoom+')';
      img.parentElement.style.overflow = 'hidden';
    }
  } else if (photos.length) {
    const tiles=document.createElement('div');
    tiles.style.cssText='position:absolute;inset:0;display:grid;grid-template-columns:repeat('+photos.length+',minmax(0,1fr));gap:4px;';
    for (const photo of photos) {
      const figure=document.createElement('figure');
      figure.style.cssText='position:relative;margin:0;min-width:0;min-height:0;overflow:hidden';
      const picture=new Image();
      picture.src=photo.data;
      await picture.decode();
      if(!picture.naturalWidth||!picture.naturalHeight)throw new Error('사진을 해석할 수 없습니다.');
      picture.style.cssText='display:block;width:100%;height:100%;object-fit:cover';
      if(middle && photo.preservePortrait && picture.naturalHeight>picture.naturalWidth*1.3){
        picture.style.objectFit='contain';
        figure.style.background=dark?'#181719':'#f4f4f4';
      }
      if(photo.framing){
        const {fit,x,y,zoom}=photo.framing;
        picture.style.objectFit=fit;picture.style.objectPosition=x+'% '+y+'%';
        picture.style.transform='scale('+zoom+')';picture.style.transformOrigin=x+'% '+y+'%';
        figure.style.background='#181719';
      }
      if(cover&&overlay)picture.style.filter='brightness('+(1-opacity)+')';
      figure.append(picture);
      tiles.append(figure);
    }
    if (middle) {
      const frame = document.querySelector('.image-wrap,.image-frame,.image-area,.image-section');
      if (!frame) throw new Error('이 템플릿에서 사진 영역을 찾을 수 없습니다.');
      document.querySelector('.pair')?.remove();
      frame.replaceChildren(tiles);
      frame.style.cssText += ';position:relative;overflow:hidden';
      const box = frame.getBoundingClientRect();
      if (box.width < 1 || box.height < 1) throw new Error('사진 영역의 크기를 확인할 수 없습니다.');
      if(dark && photos.length===1 && photos[0].preservePortrait && tiles.querySelector('img').style.objectFit==='contain'){
        const body=document.querySelector('.description'), footer=document.querySelector('.footer');
        if(body && footer){
          const room=Math.max(0,footer.getBoundingClientRect().top-body.getBoundingClientRect().bottom-80);
          frame.style.height=Math.min(690,box.height+room)+'px';
          frame.style.alignSelf='center';
        }
      }
    } else {
      const frame = document.querySelector('body > .card,body > .slide') || document.body;
      frame.style.cssText += ';position:relative;isolation:isolate';
      const photoLayer = document.createElement('div');
      photoLayer.style.cssText = 'position:absolute;inset:0;z-index:-1;overflow:hidden;pointer-events:none';
      photoLayer.append(tiles);
      frame.prepend(photoLayer);
      stylesheet.textContent += `
        .hero,.closing-photo,.background,.gradient-overlay,.bg-fallback,#bgImage{display:none!important}
        .overlay{opacity:.70}
        .headline,.subtext,.hook-text,.subtitle,.label,.account,.footer span,.brand-name,.account-name,.contact-line{color:white!important;text-shadow:0 1px 7px rgb(0 0 0 / 75%)}
        .content,.container,.main-content,.content-wrapper,.center-content{background-color:transparent!important}
      `;
    }
  } else if (cover && overlay) {
    const frame = document.querySelector('body > .card,body > .slide') || document.body;
    frame.style.cssText += ';position:relative;isolation:isolate';
    const tint = document.createElement('div');
    tint.style.cssText = 'position:absolute;inset:0;background:black;pointer-events:none;z-index:-1';
    tint.style.opacity = String(opacity);
    const nativeLayer = document.querySelector('.gradient-overlay');
    if (nativeLayer) nativeLayer.style.background = 'rgba(0,0,0,' + opacity + ')';
    frame.prepend(tint);
  } else if (cover) {
    const nativeLayer = document.querySelector('.gradient-overlay');
    if (nativeLayer) nativeLayer.style.display = 'none';
  }

  if (account && !document.body.innerText.includes(account)) {
    const attribution = document.createElement('span');
    attribution.textContent = '@' + account;
    attribution.style.cssText = 'position:absolute;bottom:48px;left:64px;font:600 24px Pretendard,sans-serif;color:inherit';
    document.body.append(attribution);
  }
  await document.fonts.ready;
}
async function prepare(settings) {
  const {crop, cover, opacity, overlay} = settings;
  for (const img of document.querySelectorAll('[data-soi-photo]')) {
    const frame = img.parentElement;
    if (!img.getAttribute('src')) {
      if (frame.matches('.image-frame,.cutout,.image-wrap,.frame')) frame.hidden=true;
      if (frame.matches('.cutout')) frame.parentElement.style.gridTemplateColumns='1fr';
      continue;
    }
    await img.decode();
    const framing = crop.find(c => c.slot===Number(img.dataset.soiPhoto));
    if (framing) {
      img.style.objectFit=framing.fit;
      img.style.objectPosition=framing.x+'% '+framing.y+'%';
      img.style.transformOrigin=img.style.objectPosition;
      img.style.transform='scale('+framing.zoom+')';
      frame.style.overflow='hidden';
    }
  }
  if (cover) {
    const layer=document.querySelector('.gradient,.yellow-glow');
    if (layer) layer.style.opacity=overlay ? String(opacity) : '0';
    else if (overlay) document.querySelector('.bg-image').style.filter='brightness('+(1-opacity)+')';
  }
  if (document.querySelector('.card')?.dataset.gradient==='white') document.querySelector('.card').classList.add('light');
  await document.fonts.ready;
}
function applyKoreanWrapping(terms) {
  const style = document.createElement('style');
  style.textContent = 'html:lang(ko) body {word-break:keep-all} html:lang(ko) :is(h1,h2,p,.description,.body,.body-text,.headline,.subtext,.step-text){word-break:keep-all;overflow-wrap:break-word} .card-product-name{white-space:nowrap}';
  document.head.append(style);
  const names = [...new Set(terms.filter(t => typeof t === 'string' && t.trim().includes(' ') && t.length <= 80))].sort((a,b) => b.length-a.length);
  if (!names.length) return;
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  const nodes = [];
  while (walker.nextNode()) {
    const node = walker.currentNode;
    if (!node.parentElement.closest('script,style,footer,.footer') && names.some(term => node.data.includes(term))) nodes.push(node);
  }
  for (const node of nodes) {
    const parts = document.createDocumentFragment();
    let rest = node.data;
    while (rest) {
      let offset = rest.length, match;
      for (const term of names) {
        const start = rest.indexOf(term);
        if (start >= 0 && start < offset) { offset = start; match = term; }
      }
      parts.append(rest.slice(0, offset));
      if (!match) break;
      const span = document.createElement('span');
      span.className = 'card-product-name';
      span.textContent = match;
      parts.append(span);
      rest = rest.slice(offset + match.length);
    }
    node.replaceWith(parts);
  }
}
async function placeCredits(settings) {
  await document.fonts.ready;
  let pageNumber=[...document.querySelectorAll('.footer *,footer *,.slide-number,.slide-indicator,.slide-counter,.footer-slide,.page-number')]
    .filter(el=>/^\s*\d+\s*\/\s*\d+\s*$/.test(el.textContent) && el.getBoundingClientRect().height>0).at(-1);
  if(!pageNumber){
    pageNumber=document.createElement('span');
    pageNumber.className='page-number';
    pageNumber.textContent=settings.pageLabel;
    pageNumber.style.cssText='position:fixed;right:48px;bottom:48px;z-index:19;font:600 21px/1.2 Pretendard,sans-serif';
    const heading=document.querySelector('.headline,h1,h2');
    pageNumber.style.color=settings.creditColor || (settings.dark?'#ffffff':heading?getComputedStyle(heading).color:'#333333');
    document.body.append(pageNumber);
  }
  let bounds=pageNumber.getBoundingClientRect();
  if(bounds && (bounds.bottom < innerHeight*.90 || bounds.right < innerWidth/2)){
    pageNumber.style.cssText+=';position:fixed;top:auto;left:auto;right:60px;bottom:48px;z-index:19';
    bounds=pageNumber.getBoundingClientRect();
  }
  if(!settings.credits.length)return;
  const anchored=bounds && bounds.bottom>innerHeight/2 && bounds.right>innerWidth/2;
  const note=document.createElement('small');
  note.className='card-sources';
  note.textContent=settings.credits.join('　·　');
  note.style.cssText='position:fixed;z-index:20;text-align:right;max-width:82%;font:400 8pt/1.25 Pretendard,sans-serif;overflow-wrap:anywhere;pointer-events:none';
  note.style.color=/^#[a-f0-9]{6}$/i.test(settings.creditColor||'') ? settings.creditColor :
    pageNumber ? getComputedStyle(pageNumber).color : settings.dark?'#ffffff':'#767676';
  note.style.right=(anchored?Math.max(8,innerWidth-bounds.right):48)+'px';
  document.body.append(note);
  if(anchored){
    const top=Math.min(bounds.bottom+4,innerHeight-8-note.offsetHeight);
    if(top<bounds.bottom+4)pageNumber.style.translate='0 '+(top-bounds.bottom-4)+'px';
    note.style.top=top+'px';
  }else note.style.bottom='20px';
}
 for (const id of scriptsByType[style+"/"+type]||[]) scripts[id](doc,window);
 document.dispatchEvent(new window.Event("DOMContentLoaded"));
 if(!doc.defaultView) return;
 if (style.startsWith("mypet_")) await prepare(settings); else await preparePage(settings);
 applyKoreanWrapping(settings.keepTogether); await placeCredits(settings);
}
