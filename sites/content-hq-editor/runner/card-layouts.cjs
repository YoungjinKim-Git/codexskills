'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const {layoutsFor,defaultInner}=require(path.join(require('./paths.cjs').cardRoot,'scripts/soi-templates.cjs'));
const choices = ['cover','content','content-badge','content-stat','content-quote','content-image','content-steps','content-list','content-split','content-highlight','content-grid','content-bigdata','content-fullimage','cta'];
const required = {
  'content-badge':['badge_text'], 'content-stat':['emphasis'], 'content-highlight':['emphasis'],
  'content-bigdata':['bigdata_number'], 'content-steps':['step1','step2','step3'],
  'content-list':['item1','item2','item3'], 'content-split':['left_title','left_body','right_title','right_body'],
  'content-grid':['grid1_title','grid2_title','grid3_title','grid4_title'],
  'content-fullimage':['badge_text','badge2_text','body2']
};
const hostFields = new Set(['image_url','image2_url','image3_url','image_fit','second','caption1','caption2','photoFirst','account_name','accent_color','slide_number','total_slides','badge_number','headline','body']);

async function layouts(style) {
  const result = {};
  const dir = path.join(require('./paths.cjs').cardRoot,'templates',style);
  const custom=layoutsFor(style);
  const available = new Set(await fs.readdir(dir));
  for (const type of custom ? Object.keys(custom) : choices) {
    if (!available.has(type+'.html')) continue;
    const html = await fs.readFile(path.join(dir,type+'.html'),'utf8');
    const fields = new Set(Array.from(html.matchAll(/\{\{([\w]+)\}\}/g), m=>m[1]));
    result[type] = [...fields].filter(key=>custom && ['caption1','caption2'].includes(key) || (!hostFields.has(key) && !['headline_top','headline_bottom'].includes(key)));
  }
  return result;
}

function validate(slides, card, fields) {
  if (!Array.isArray(slides) || slides.length !== card.count) return '선택한 장수에 맞춰 주세요.';
  for (const [index,slide] of slides.entries()) {
    const type=slide.type;
    const photos=card.placements.filter(p=>p.slide===index+1);
    if (!Object.hasOwn(fields,type)||!slide.headline?.trim()||!slide.body?.trim()) return (index+1)+'장의 제목·본문과 타입을 확인해 주세요.';
    const last=index===slides.length-1;
    const mypet=/^mypet_0[123]$/.test(card.style);
    if ((type==='cover')!==(index===0) || (mypet ? type==='cta' : (type==='cta')!==last)) return '첫 장은 표지이며 마이펫닥터 세트는 마지막 장도 본문 속지를 사용합니다. 다른 세트는 마지막에 CTA를 사용합니다.';
    const photoBody=type==='content-image'||type==='content-fullimage';
    const custom=layoutsFor(card.style)?.[type];
    if(custom && (photos.length<custom.minPhotos || photos.length>custom.maxPhotos)) return (index+1)+'장의 사진 수에 맞는 '+card.style+' 속지를 선택하세요.';
    if(!custom && index>0 && index<slides.length-1 && Boolean(photos.length)!==photoBody) return (index+1)+'장의 확정 사진 배치에 맞는 타입을 선택하세요.';
    if (!Array.isArray(slide.details)) return (index+1)+'장 details에는 key와 value의 목록을 입력하세요.';
    const seen=new Set();
    for (const detail of slide.details) {
      if (!detail || !fields[type].includes(detail.key) || typeof detail.value!=='string' || seen.has(detail.key))
        return (index+1)+'장 '+type+' details의 '+JSON.stringify(detail?.key??'빈 키')+' 필드를 수정하세요. 허용 키는 '+(fields[type].join(', ')||'없음')+'이며 각 키는 한 번만 쓸 수 있습니다.';
      seen.add(detail.key);
    }
    const values=Object.fromEntries(slide.details.map(d=>[d.key,d.value.trim()]));
    const missing=(required[type]||[]).filter(k=>fields[type].includes(k)&&!values[k]);
    if (missing.length) return type+' 필수 항목을 작성하세요. '+missing.join(', ');
  }
  return '';
}

function acceptsPhotos(style,type,count) {
  const custom=layoutsFor(style)?.[type];
  return custom ? count>=custom.minPhotos && count<=custom.maxPhotos : Boolean(count)===['content-image','content-fullimage'].includes(type);
}
module.exports={choices,layouts,validate,required,layoutsFor,defaultInner,acceptsPhotos};
