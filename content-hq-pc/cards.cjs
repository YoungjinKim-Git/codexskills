'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const { existsSync } = require('node:fs');
const config = require('../instagram-card-news/config.json');
const { render, visibleCredit } = require('../instagram-card-news/scripts/render.js');

const {layoutsFor,defaultInner}=require('../instagram-card-news/scripts/soi-templates.cjs');
const styles = Object.freeze(Object.entries(config.templates).map(([name, template]) => template.codexName || name));
const pngHeader = Buffer.from('89504e470d0a1a0a', 'hex');

const {textForTemplate} = require('../instagram-card-news/scripts/standard-layout.cjs');

function separateSourceLines(value,sources) {
  return value.replace(/(?:^|(?:\r?\n|<br\s*\/?>)+)[ \t]*(?:자료\s*)?출처\s*[:：·]\s*([^\r\n<]+)(?=\r?\n|<br\s*\/?>|$)/gi,(_,name)=>{
    const source=visibleCredit(name);
    if(source)sources.add(source);
    return '';
  }).trim();
}

function browserPath() {
  if (process.env.PUPPETEER_EXECUTABLE_PATH) return process.env.PUPPETEER_EXECUTABLE_PATH;
  const roots = [process.env.PROGRAMFILES, process.env['PROGRAMFILES(X86)'], process.env.LOCALAPPDATA].filter(Boolean);
  return roots.flatMap(root => ['Google/Chrome/Application/chrome.exe', 'Microsoft/Edge/Application/msedge.exe'].map(file => path.join(root, file))).find(existsSync);
}

async function imageData(file) {
  if (typeof file !== 'string' || !path.isAbsolute(file) || /^(?:\\\\|\/\/)/.test(file)) {
    throw new Error('이미지는 이 PC에 저장된 파일이어야 합니다.');
  }
  const info = await fs.stat(file);
  if (!info.isFile() || info.size < 12 || info.size > 48 * 1024 * 1024) throw new Error('이미지 파일 크기를 확인해 주세요.');
  const bytes = await fs.readFile(file);
  let mime;
  if (bytes.subarray(0, 8).equals(pngHeader)) mime = 'image/png';
  else if (bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) mime = 'image/jpeg';
  else if (bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP') mime = 'image/webp';
  else throw new Error('PNG, JPEG, WebP 사진만 사용할 수 있습니다.');
  return 'data:' + mime + ';base64,' + bytes.toString('base64');
}

async function renderCards({ style, slides, account = '', overlay = false, opacity = 0.35, images = [], sourceLabels = {}, outputDir, onlySlide, receipts }) {
  if (!styles.includes(style)) throw new Error('카드뉴스 템플릿을 선택해 주세요.');
  if (!Array.isArray(slides) || slides.length < 5 || slides.length > 12) throw new Error('카드뉴스는 5~12장으로 구성해 주세요.');
  if(onlySlide!==undefined && (!Number.isInteger(onlySlide)||onlySlide<1||onlySlide>slides.length))throw new Error('교체할 장을 확인해 주세요.');
  if (!Array.isArray(images) || images.length > slides.length*2) throw new Error('사진 수가 카드 설정을 초과합니다.');
  if (typeof account !== 'string' || typeof overlay !== 'boolean' || !Number.isFinite(opacity) || opacity < 0 || opacity > 1) throw new Error('계정명과 표지 오버레이 설정을 확인해 주세요.');
  account = account.trim().replace(/^@/, '');
  const photos = Array.from({length:slides.length},()=>[]);
  for (const [index,photo] of images.entries()) {
    const item = typeof photo==='string'?{path:photo,slide:index+1,slot:1}:photo;
    if(onlySlide!==undefined && item.slide!==onlySlide)continue;
    const target=photos[item.slide-1];
    if(!target||![1,2].includes(item.slot)||target[item.slot-1])throw new Error('장별 사진 위치를 확인해 주세요.');
    let publisher=(item.kind==='youtube' && sourceLabels[item.source])||item.credit||item.source||'';
    try{publisher=new URL(publisher).hostname;}catch{}
    const attribution=item.kind==='generated'?'':[publisher,item.license].map(visibleCredit).filter(Boolean).join(' · ');
    target[item.slot-1]={data:await imageData(item.path),attribution,framing:item.framing||slides[item.slide-1].crop?.find(c=>c.slot===item.slot),preservePortrait:['youtube','upload'].includes(item.kind)};
  }
  const templateDir = path.join(__dirname, '..', 'instagram-card-news', 'templates', style);
  const ctaFile = path.join(templateDir, 'cta.html');
  const lastTemplate = existsSync(ctaFile) ? await fs.readFile(ctaFile, 'utf8') : '';
  const lastHasSubtext = lastTemplate.includes('{{subtext}}');
  const custom=layoutsFor(style);
  const cards = slides.map((slide, index) => {
    if (!slide || typeof slide.headline !== 'string' || !slide.headline.trim() || typeof slide.body !== 'string') throw new Error('각 카드의 제목과 본문을 확인해 주세요.');
    const cover = index === 0;
    const last = index === slides.length - 1;
    const sources=new Set((slide.sources||[]).map(visibleCredit).filter(Boolean));
    const body = textForTemplate(separateSourceLines(slide.body,sources));
    const details=Object.fromEntries((slide.details||[]).map(({key,value})=>[key,textForTemplate(separateSourceLines(value,sources))]));
    const credits=sources.size?['자료 출처 · '+[...sources].join(', ')]:[];
    photos[index].forEach((photo,n)=>{
      if(photo.attribution && !sources.has(photo.attribution))credits.push((photos[index].length>1?'사진 '+(n+1):'사진 출처')+' · '+photo.attribution);
    });
    return {
      credits,creditColor:slide.creditColor,
      keepTogether:slide.keepTogether,
      type: slide.type || (cover ? 'cover' : last && !style.startsWith('mypet_') ? 'cta' : custom ? defaultInner(style,photos[index].length) : photos[index].length ? 'content-image' : 'content'),
      headline: textForTemplate(slide.headline.trim()),
      body,
      subtext: cover || (last && lastHasSubtext) ? body : '',
      cta_text: last && !custom && !lastHasSubtext ? body : '',
      photoKinds: photos[index].map(photo => photo.preservePortrait ? 'upload' : ''),
      crop: photos[index].flatMap((photo,i)=>photo?.framing ? [{...photo.framing,slot:i+1}] : []),
      badge_number: String(index + 1).padStart(2, '0'),
      ...details,
      image_url: photos[index][0]?.data || '',
      second: photos[index][1]?.data || ''
    };
  });
  const destination = path.resolve(outputDir);
  await fs.mkdir(destination, { recursive: true });
  const staging = await fs.mkdtemp(path.join(destination, '.render-'));
  try {
    await render({
      slides: cards, style, onlySlide, outputDir: staging,
      account: textForTemplate(account), hideAccount: !account,
      offline: true, executablePath: browserPath(), encoded:true, overlay, opacity,
      onSlideLayout:(index,receipt)=>{if(receipts)receipts[index]=receipt;}
    });
    const names = cards.flatMap((_, index) => !onlySlide || onlySlide===index+1 ? ['slide_' + String(index + 1).padStart(2, '0') + '.png'] : []);
    for (const name of names) {
      const file = await fs.open(path.join(staging, name));
      const header = Buffer.alloc(24);
      try { await file.read(header, 0, 24, 0); } finally { await file.close(); }
      if (!header.subarray(0, 8).equals(pngHeader) || header.readUInt32BE(16) !== 1080 || header.readUInt32BE(20) !== 1350) throw new Error('카드 이미지 규격을 확인할 수 없습니다.');
    }
    for (const name of names) await fs.rename(path.join(staging, name), path.join(destination, name));
    return names.map(name => path.join(destination, name));
  } finally {
    await fs.rm(staging, { recursive: true, force: true });
  }
}

module.exports = { styles, renderCards };
