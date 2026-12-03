'use strict';

const fs = require('node:fs');
const path = require('node:path');
const config = require('../config.json');

function templateFor(style) {
  if (Object.hasOwn(config.templates, style)) return config.templates[style];
  if (style) {
    const template = Object.values(config.templates).find(template => template.codexName === style);
    if (style !== 'mypet_01' || !template) return template;
    const layouts = Object.fromEntries(Object.entries(template.layouts).map(([type, spec]) =>
      [type, type.startsWith('inner-') ? {...spec, minPhotos:0, maxPhotos:3} : spec]));
    return {...template, layouts};
  }
}

function layoutsFor(style) {
  return templateFor(style)?.layouts;
}

function defaultInner(style, count) {
  const entry = Object.entries(layoutsFor(style)).find(([type, spec]) =>
    type.startsWith('inner-') && count >= spec.minPhotos && count <= spec.maxPhotos);
  if (!entry) throw new Error(style + '에는 사진 ' + count + '장을 배치할 속지가 없습니다.');
  return entry[0];
}

function photoSource(value, directory) {
  if (!value || /^data:image\/(?:png|jpeg|webp);base64,[\w+/=]+$/i.test(value)) return value || '';
  if (/^https?:\/\//i.test(value)) return value;
  const mime = {'.png':'png','.jpg':'jpeg','.jpeg':'jpeg','.webp':'webp'}[path.extname(value).toLowerCase()];
  if (!mime) throw new Error('사진에는 PNG, JPEG 또는 WebP 파일을 지정하세요.');
  return 'data:image/' + mime + ';base64,' + fs.readFileSync(path.resolve(directory,value)).toString('base64');
}

function inlineFonts(html, cache) {
  const commonCss=fs.readFileSync(path.join(__dirname,'../templates/soi-base.css'),'utf8');
  html=html.replace('<link rel="stylesheet" href="../soi-base.css">',()=>'<style>'+commonCss+'</style>');
  return html.replace(/url\(["']\.\.\/soi-fonts\/([\w-]+\.ttf)["']\)/g, (original, file) => {
    if (!fs.existsSync(path.join(__dirname,'../templates/soi-fonts',file))) return original;
    if (!cache.has(file)) {
      const bytes = fs.readFileSync(path.join(__dirname,'../templates/soi-fonts',file));
      cache.set(file,'url("data:font/ttf;base64,' + bytes.toString('base64') + '")');
    }
    return cache.get(file);
  });
}

function fill(html, slide, options) {
  const {account,accent,index,total,directory,encoded,hideAccount} = options;
  const parts = (slide.headline || '').split(/\n|<br\s*\/?>/i);
  const fields = {...slide, headline_top:parts.shift(), headline_bottom:parts.join('\n'),
    body:slide.body || slide.subtext || '', account_name:hideAccount ? '' : account.replace(/^@/,''),
    slide_number:String(index+1).padStart(2,'0'), total_slides:String(total).padStart(2,'0'),
    accent_color:accent, image_url:photoSource(slide.image_url,directory), second:photoSource(slide.second,directory)};
  if (hideAccount) html = html.replace('@{{account_name}}','');
  if (html.includes('{{image2_url}}')) {
    fields.image2_url = photoSource(slide.image2_url || slide.second,directory);
    fields.image3_url = photoSource(slide.image3_url,directory);
  }
  return html.replace(/\{\{(\w+)\}\}/g, (_,key) => {
    const value = String(fields[key] ?? '');
    if (key==='image_url' || key==='second') return value.replace(/&/g,'&amp;').replace(/"/g,'&quot;').replace(/</g,'&lt;');
    const text = encoded ? value : value.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;');
    return text.replace(/\n/g,'<br>');
  });
}

// Run on the selected set's native image slots, including the two-photo layouts.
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

module.exports = {templateFor,layoutsFor,defaultInner,fill,inlineFonts,prepare,photoSource};
