'use strict';

function textForTemplate(value) {
  const entities = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;', '{': '&#123;', '}': '&#125;' };
  return value.replace(/<br\s*\/?>/gi, '\n').replace(/[&<>"'{}]/g, character => entities[character]);
}

// Runs inside the renderer's offline Chromium page. The HTML belongs to the selected local template.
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

module.exports = {preparePage, textForTemplate};
