'use strict';

const fs = require('node:fs/promises');
const {existsSync} = require('node:fs');
const path = require('node:path');
const {cardRoot,activeSignal} = require('./paths.cjs');
const config = require(path.join(cardRoot,'config.json'));
const {render,visibleCredit} = require(path.join(cardRoot,'scripts/render.js'));
const styles = Object.entries(config.templates).map(([key,entry])=>entry.codexName || key);

function browserPath(){
  const dirs=[process.env.PROGRAMFILES,process.env['PROGRAMFILES(X86)'],process.env.LOCALAPPDATA].filter(Boolean);
  return process.env.PUPPETEER_EXECUTABLE_PATH || dirs.flatMap(dir=>['Google/Chrome/Application/chrome.exe','Microsoft/Edge/Application/msedge.exe'].map(name=>path.join(dir,name))).find(existsSync);
}

function imageType(bytes){
  if(bytes.length>12 && bytes.subarray(0,8).equals(Buffer.from('89504e470d0a1a0a','hex')))return 'image/png';
  if(bytes.length>12 && bytes[0]===255 && bytes[1]===216 && bytes[2]===255)return 'image/jpeg';
  if(bytes.length>12 && bytes.toString('ascii',0,4)==='RIFF' && bytes.toString('ascii',8,12)==='WEBP')return 'image/webp';
  throw new Error('PNG, JPEG, WebP 사진 파일을 확인해 주세요.');
}

// At export resolution this leaves room in the 24 MiB request for JSON and base64.
async function fitTransfer(images,dir){
  if(!images.length)return images;
  const max=15*1024*1024;
  const sizes=await Promise.all(images.map(async photo=>(await fs.stat(photo.path)).size));
  if(sizes.reduce((a,b)=>a+b,0)<=max)return images;
  const puppeteer=require(path.join(cardRoot,'node_modules','puppeteer'));
  const browser=await puppeteer.launch({headless:true,executablePath:browserPath(),args:['--disable-background-networking']});
  try{
    const page=await browser.newPage(),budget=Math.floor(max/images.length);
    const result=[];
    for(const [i,image] of images.entries()){
      activeSignal();
      if(sizes[i]<=budget){result.push(image);continue;}
      const bytes=await fs.readFile(image.path);
      const uri='data:'+imageType(bytes)+';base64,'+bytes.toString('base64');
      const optimized=await page.evaluate(async({uri,budget})=>{
        const img=new Image();img.src=uri;await img.decode();
        const canvas=document.createElement('canvas');
        let scale=Math.min(1,2400/Math.max(img.naturalWidth,img.naturalHeight));
        for(let n=0;n<10;n++,scale*=0.8){
          canvas.width=Math.max(1,Math.round(img.naturalWidth*scale));canvas.height=Math.max(1,Math.round(img.naturalHeight*scale));
          canvas.getContext('2d').drawImage(img,0,0,canvas.width,canvas.height);
          const data=canvas.toDataURL('image/webp',n<3?0.94:0.88);
          if(data.length<=budget*4/3)return data;
        }
        throw new Error('편집용 사진 크기를 맞출 수 없습니다.');
      },{uri,budget});
      const dest=path.join(dir,'editor-'+i+'.webp');
      await fs.writeFile(dest,Buffer.from(optimized.split(',')[1],'base64'));
      result.push({...image,path:dest});
    }
    return result;
  }finally{await browser.close();}
}

function stripSources(text,sources){
  return String(text || '').replace(/(?:^|(?:\r?\n|<br\s*\/?>)+)[ \t]*(?:자료\s*)?출처\s*[:：·]\s*([^\r\n<]+)(?=\r?\n|<br\s*\/?>|$)/gi,(_,value)=>{
    const name=visibleCredit(value);
    if(name)sources.add(name);
    return '';
  }).replace(/<br\s*\/?>/gi,'\n').trim();
}

async function projectSlides({style,slides,images=[],sourceLabels={}}){
  if(!styles.includes(style))throw new Error('선택한 세트를 찾을 수 없습니다.');
  const cards=[];
  for(const [index,slide] of slides.entries()){
    const sources=new Set((slide.sources || []).map(visibleCredit).filter(Boolean));
    const body=stripSources(slide.body,sources);
    const details=Object.fromEntries((slide.details || []).map(item=>[item.key,stripSources(item.value,sources)]));
    const credits=sources.size?['자료 출처 · '+[...sources].join(', ')]:[];
    const card={type:slide.type,headline:slide.headline,body,...details,credits,keepTogether:slide.keepTogether || [],crop:slide.crop || [],photoKinds:[],badge_number:String(index+1).padStart(2,'0')};
    const html=await fs.readFile(path.join(cardRoot,'templates',style,slide.type+'.html'),'utf8');
    if(!card.subtext && html.includes('{{subtext}}') && !html.includes('{{body}}'))card.subtext=body;
    if(!card.cta_text && html.includes('{{cta_text}}') && !html.includes('{{body}}') && !html.includes('{{subtext}}'))card.cta_text=body;
    const photos=images.filter(item=>item.slide===index+1);
    for(const photo of photos){
      const bytes=await fs.readFile(photo.path);
      const key=['image_url','second','image3_url'][photo.slot-1];
      if(!key||card[key])throw new Error('카드의 사진 위치가 중복되었습니다.');
      card[key]='data:'+imageType(bytes)+';base64,'+bytes.toString('base64');
      card.photoKinds[photo.slot-1]=['youtube','upload'].includes(photo.kind)?'upload':'';
      if(photo.kind==='generated')continue;
      let publisher=sourceLabels[photo.source] || photo.credit || photo.source || '';
      try{publisher=new URL(publisher).hostname;}catch{}
      const credit=[publisher,photo.license].map(visibleCredit).filter(Boolean).join(' · ');
      if(credit&&!sources.has(credit))credits.push((photos.length>1?'사진 '+photo.slot:'사진 출처')+' · '+credit);
    }
    cards.push(card);
  }
  return cards;
}

async function renderCards(options){
  const {style,account,overlay,opacity,outputDir,receipts}=options;
  const slides=await projectSlides(options);
  await fs.mkdir(outputDir,{recursive:true});
  activeSignal();
  await render({slides,style,account,hideAccount:!account,overlay,opacity,outputDir,slidesPath:path.join(outputDir,'slides.json'),plainText:true,offline:true,executablePath:browserPath(),onSlideLayout:(i,r)=>{activeSignal();if(receipts)receipts[i]=r;}});
  const paths=slides.map((_,i)=>path.join(outputDir,'slide_'+String(i+1).padStart(2,'0')+'.png'));
  for(const file of paths){
    const handle=await fs.open(file,'r');
    const header=Buffer.alloc(24);
    try{await handle.read(header,0,24,0);}finally{await handle.close();}
    if(imageType(header)!=='image/png' || header.readUInt32BE(16)!==1080 || header.readUInt32BE(20)!==1350)throw new Error('카드 이미지의 규격을 확인해 주세요.');
  }
  return paths;
}

module.exports={renderCards,projectSlides,styles,imageType,fitTransfer};
