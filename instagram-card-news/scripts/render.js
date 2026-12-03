'use strict';

const puppeteer = require('puppeteer');
const soi = require('./soi-templates.cjs');
const {preparePage, textForTemplate} = require('./standard-layout.cjs');
const fs = require('fs');
const path = require('path');

// Load config
const configPath = path.join(__dirname, '..', 'config.json');
const config = JSON.parse(fs.readFileSync(configPath, 'utf8'));

function visibleCredit(value) {
  if (typeof value !== 'string') return '';
  const label = value.trim();
  const generatedLabel = /^(?:AI\s*생성\s*설명\s*이미지|Codex\s*AI\s*생성)$/i;
  const content = label.replace(/^(?:자료\s*출처|사진\s*(?:출처|\d+)|출처)\s*[·:：]\s*/i, '');
  return content.split(/\s*·\s*/).every(part => generatedLabel.test(part)) ? '' : label;
}

// Runs in Chromium after both the template and the studio's layout have been applied.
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

/**
 * Replace all template placeholders in HTML content.
 * @param {string} html - Raw HTML template string
 * @param {object} slide - Slide data object
 * @param {object} opts - Rendering options
 * @param {number} index - 0-based slide index
 * @param {number} total - Total slide count
 * @returns {string} Processed HTML
 */
function applyPlaceholders(html, slide, opts, index, total) {
  const body = (slide.body || '').replace(/\n/g, '<br>');

  const replacements = {
    '{{headline}}': (slide.headline || '').replace(/\n/g, '<br>'),
    '{{subtext}}': (slide.subtext || '').replace(/\n/g, '<br>'),
    '{{body}}': body,
    '{{emphasis}}': (slide.emphasis || '').replace(/\n/g, '<br>'),
    '{{cta_text}}': slide.cta_text || '',
    '{{slide_number}}': String(index + 1).padStart(2, '0'),
    '{{total_slides}}': String(total).padStart(2, '0'),
    '{{accent_color}}': opts.accent || config.defaults.accent_color,
    '{{account_name}}': opts.account || config.defaults.account_name,
    // v2 placeholders
    '{{second}}': slide.second || '',
    '{{caption1}}': visibleCredit(slide.caption1),
    '{{caption2}}': visibleCredit(slide.caption2),
    '{{photoFirst}}': String(Boolean(slide.photoFirst)),
    '{{image_url}}': slide.image_url || '',
    '{{badge_text}}': slide.badge_text || '',
    '{{step1}}': (slide.step1 || '').replace(/\n/g, '<br>'),
    '{{step2}}': (slide.step2 || '').replace(/\n/g, '<br>'),
    '{{step3}}': (slide.step3 || '').replace(/\n/g, '<br>'),
    '{{item1}}': (slide.item1 || '').replace(/\n/g, '<br>'),
    '{{item2}}': (slide.item2 || '').replace(/\n/g, '<br>'),
    '{{item3}}': (slide.item3 || '').replace(/\n/g, '<br>'),
    '{{item4}}': (slide.item4 || '').replace(/\n/g, '<br>'),
    '{{item5}}': (slide.item5 || '').replace(/\n/g, '<br>'),
    '{{left_title}}': slide.left_title || '',
    '{{left_body}}': (slide.left_body || '').replace(/\n/g, '<br>'),
    '{{right_title}}': slide.right_title || '',
    '{{right_body}}': (slide.right_body || '').replace(/\n/g, '<br>'),
    // content-grid placeholders
    '{{grid1_icon}}': (slide.grid1_icon || '').replace(/\n/g, '<br>'),
    '{{grid1_title}}': (slide.grid1_title || '').replace(/\n/g, '<br>'),
    '{{grid1_desc}}': (slide.grid1_desc || '').replace(/\n/g, '<br>'),
    '{{grid2_icon}}': (slide.grid2_icon || '').replace(/\n/g, '<br>'),
    '{{grid2_title}}': (slide.grid2_title || '').replace(/\n/g, '<br>'),
    '{{grid2_desc}}': (slide.grid2_desc || '').replace(/\n/g, '<br>'),
    '{{grid3_icon}}': (slide.grid3_icon || '').replace(/\n/g, '<br>'),
    '{{grid3_title}}': (slide.grid3_title || '').replace(/\n/g, '<br>'),
    '{{grid3_desc}}': (slide.grid3_desc || '').replace(/\n/g, '<br>'),
    '{{grid4_icon}}': (slide.grid4_icon || '').replace(/\n/g, '<br>'),
    '{{grid4_title}}': (slide.grid4_title || '').replace(/\n/g, '<br>'),
    '{{grid4_desc}}': (slide.grid4_desc || '').replace(/\n/g, '<br>'),
    // content-bigdata placeholders
    '{{bigdata_number}}': slide.bigdata_number || '',
    '{{bigdata_unit}}': slide.bigdata_unit || '',
    // magazine style placeholders
    '{{headline_label}}': slide.headline_label || '',
    '{{tag1}}': slide.tag1 || '',
    '{{tag2}}': slide.tag2 || '',
    '{{tag3}}': slide.tag3 || '',
    '{{badge_number}}': slide.badge_number || '',
    // content-fullimage placeholders
    '{{badge2_text}}': slide.badge2_text || '',
    '{{body2}}': (slide.body2 || '').replace(/\n/g, '<br>'),
  };

  let result = html;
  for (const [placeholder, value] of Object.entries(replacements)) {
    // Replace all occurrences
    result = result.split(placeholder).join(value);
  }
  // Second pass: replace {{accent_color}} that may exist inside injected data (e.g. SVG icons)
  const accentColor = opts.accent || config.defaults.accent_color;
  result = result.split('{{accent_color}}').join(accentColor);
  return result;
}

// Shared by the standalone skill and the local studio. Measure after the template is laid out.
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

/**
 * Main render function.
 * @param {object} opts - Options
 * @param {string} opts.slidesPath - Path to slides.json
 * @param {string} opts.style - Template style (minimal|bold|elegant)
 * @param {string} opts.outputDir - Output directory path
 * @param {string} opts.accent - Accent color hex
 * @param {string} opts.account - Account name string
 */
async function render(opts = {}) {
  const slidesPath = opts.slidesPath || path.join(process.cwd(), config.workspace_dir, 'slides.json');
  const style = opts.style || config.defaults.template;
  const template = soi.templateFor(style);
  const layouts = template?.layouts;
  const fontCache = new Map();
  const outputDir = opts.outputDir || path.join(process.cwd(), config.output_dir);
  const accent = opts.accent || ((layouts || style === 'magazine(dark)') && template.accent_color) || config.defaults.accent_color;
  const account = opts.account || config.defaults.account_name;

  // Read slides
  if (!opts.slides && !fs.existsSync(slidesPath)) {
    throw new Error(`slides.json not found at: ${slidesPath}`);
  }
  const slides = opts.slides || JSON.parse(fs.readFileSync(slidesPath, 'utf8'));

  // Ensure output directory exists
  fs.mkdirSync(outputDir, { recursive: true });

  const templateDir = path.join(__dirname, '..', 'templates', style);
  if (!fs.existsSync(templateDir)) {
    throw new Error(`Template directory not found: ${templateDir}`);
  }

  const browser = await puppeteer.launch({
    headless: 'new',
    ...(opts.executablePath ? { executablePath: opts.executablePath } : {}),
    args: [ ...(opts.offline ? ['--disable-background-networking'] : ['--no-sandbox', '--disable-setuid-sandbox']),
      ...(!layouts ? ['--disable-gpu'] : []) ],
  });

  try {
    const page = await browser.newPage();
    if (opts.offline) {
      await page.setRequestInterception(true);
      page.on('request', request => {
        const local = /^(?:data:|about:blank$)/i.test(request.url());
        (local ? request.continue() : request.abort()).catch(() => {});
      });
    }
    page.setDefaultNavigationTimeout(30000);
    await page.setViewport({
      width: config.dimensions.width,
      height: config.dimensions.height,
    });

    const total = slides.length;
    let localFonts;

    for (let i = 0; i < slides.length; i++) {
      if (opts.onlySlide !== undefined && opts.onlySlide !== i + 1) continue;
      let slide = slides[i];
      if (!layouts) {
        slide = {...slide};
        const directory = path.dirname(slidesPath);
        for (const key of ['image_url', 'second']) {
          if (slide[key] && !/^data:image\//i.test(slide[key])) slide[key] = soi.photoSource(slide[key],directory);
        }
        if (opts.plainText || slide.textFormat === 'plain') {
          for (const [key,value] of Object.entries(slide)) {
            if (typeof value === 'string' && !['image_url','second','type'].includes(key)) slide[key] = textForTemplate(value);
          }
        }
      }
      const optionalCta = style === template?.codexName;
      const multiPhoto = style === 'mypet_01';
      const photos = multiPhoto ? [slide.image_url, slide.image2_url || slide.second, slide.image3_url] : [slide.image_url, slide.second];
      const photoCount = photos.filter(Boolean).length;
      const last = i === total - 1;
      let slideType = slide.type || (layouts ? (i === 0 ? 'cover' : last && !optionalCta ? 'cta' : soi.defaultInner(style,photoCount)) : 'content');
      if (optionalCta && last && slideType === 'cta' && !fs.existsSync(path.join(templateDir,'cta.html')))
        slideType = soi.defaultInner(style,photoCount);
      if (layouts) {
        const spec=Object.hasOwn(layouts,slideType) && layouts[slideType];
        if (!spec || photoCount < spec.minPhotos || photoCount > spec.maxPhotos || photos.slice(0,photoCount).some(photo => !photo))
          throw new Error((i+1)+'장 '+style+' / '+slideType+'의 타입과 사진 수를 확인하세요.');
        if (total>1 && ((slideType==='cover') !== (i===0) || (slideType==='cta' && !last) || (!optionalCta && last && slideType!=='cta')))
          throw new Error('선택 세트의 첫 장은 cover, 마지막 장은 cta를 사용하세요.');
      }
      const templateFile = path.join(templateDir, `${slideType}.html`);

      if (!fs.existsSync(templateFile)) {
        console.warn(`  Warning: template not found for type "${slideType}", skipping slide ${i + 1}`);
        continue;
      }

      console.log(`Rendering slide ${i + 1}/${total}...`);

      let rawHtml = fs.readFileSync(templateFile, 'utf8');
      if (opts.hideAccount && !layouts) rawHtml = rawHtml.replace(/@?\{\{account_name\}\}/g, '');
      const templateSlide = !layouts && slide.body && !slide.subtext && !rawHtml.includes('{{body}}') && rawHtml.includes('{{subtext}}')
        ? { ...slide, subtext: slide.body } : slide;
      const processedHtml = layouts
        ? soi.fill(soi.inlineFonts(rawHtml,fontCache),slide,{accent,account,index:i,total,directory:path.dirname(slidesPath),encoded:opts.encoded,hideAccount:opts.hideAccount})
        : applyPlaceholders(rawHtml, templateSlide, {accent,account:opts.encoded?account:textForTemplate(account)}, i, total);

      if (layouts || style === 'magazine(dark)' || opts.offline) {
        localFonts ??= ['Regular','Medium','SemiBold','Bold','ExtraBold','Black'].map((name, index) => {
          const bytes = fs.readFileSync(path.join(__dirname, '..', 'templates', 'magazine(dark)', 'fonts', 'Pretendard-' + name + '.woff2'));
          return "@font-face{font-family:Pretendard;font-weight:" + (400 + index * 100) + ";src:url(data:font/woff2;base64," + bytes.toString('base64') + ")}";
        }).join('');
        const localHtml = layouts ? processedHtml.replace('</head>', () => '<style>'+localFonts+'</style></head>') : processedHtml.replace(/<link[^>]*pretendard[^>]*>/i, () => '<style>' + localFonts + '</style>');
        await page.setContent(localHtml, {waitUntil:'load'});
        await page.evaluate(async () => {
          await document.fonts.ready;
          await Promise.all([...document.images].filter(img => img.getAttribute('src')).map(img => img.decode()));
        });
      } else {
        await page.setContent(processedHtml, { waitUntil: 'networkidle0' });
      }

      if (layouts) await page.evaluate(soi.prepare,{crop:slide.crop || [],cover:slideType==='cover',overlay:!!opts.overlay,opacity:opts.opacity ?? 0.35});
      else {
        const media = photos.flatMap((data, index) => data ? [{
          data,
          framing: slide.crop?.find(c => c.slot === index+1),
          preservePortrait: ['youtube','upload'].includes(slide.photoKinds?.[index])
        }] : []);
        const nativePair = media.length === 2 && rawHtml.includes('class="pair"');
        await page.evaluate(preparePage,{photos:media,cover:slideType==='cover',middle:slideType==='content-image',
          overlay:!!opts.overlay,opacity:opts.opacity??0.35,account:opts.hideAccount?'':account,dark:style==='magazine(dark)',nativePair});
      }
      if (opts.prepareSlide) await opts.prepareSlide(page, slide, i);
      if(templateSlide!==slide)await page.evaluate(()=>{
        const body=document.querySelector('.subtext'),heading=document.querySelector('.headline,h1,h2');
        if(body && heading)body.style.color=getComputedStyle(heading).color;
      });
      // Some comparison, grid and list templates only expose their detail fields.
      // Keep the canonical body alongside those fields, also for standalone callers.
      if (slide.body) await page.evaluate((raw) => {
        const decoded = new DOMParser().parseFromString(raw.replace(/<br\s*\/?>/gi, '\n'), 'text/html').body.textContent.trim();
        const compact = value => value.replace(/\s+/g, '');
        if (!decoded || compact(document.body.innerText).includes(compact(decoded))) return;
        const heading = document.querySelector('.headline,h1,h2');
        if (!heading) throw new Error('본문을 배치할 제목을 찾지 못했습니다.');
        const body = document.createElement('p');
        body.className = 'rendered-card-body';
        body.textContent = decoded;
        body.style.cssText = 'position:relative;z-index:1;white-space:pre-line;word-break:keep-all;overflow-wrap:anywhere;font:500 27px/1.5 Pretendard,sans-serif;text-align:inherit;margin:16px auto;max-width:90%;flex-shrink:0;';
        heading.after(body);
        const colorSource = [...document.querySelectorAll('.body-text,.description,.card-body,.subtext,.headline')].find(el => el.innerText.trim());
        if (colorSource) body.style.color = getComputedStyle(colorSource).color;
      },slide.body);
      await page.evaluate(applyKoreanWrapping, Array.isArray(slide.keepTogether) ? slide.keepTogether : []);
      const credits = Array.isArray(slide.credits) ? slide.credits.map(visibleCredit).filter(Boolean) : [];
      const pageLabel=String(i+1).padStart(2,'0')+' / '+String(total).padStart(2,'0');
      await page.evaluate(placeCredits,{credits,creditColor:slide.creditColor,dark:style==='magazine(dark)',pageLabel});

      if (slide.body) {
        const bodyFits = await page.evaluate(raw => {
          const clean = s => s.replace(/\s/gu,'');
          const expected = clean(new DOMParser().parseFromString(raw.replace(/<br\s*\/?>/gi,'\n'),'text/html').body.textContent);
          const walker = document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT);
          const nodes = [];
          let text='';
          while(walker.nextNode()){
            const n=walker.currentNode,el=n.parentElement,style=getComputedStyle(el);
            if (!el.getClientRects().length || style.visibility==='hidden' || el.closest('style,script')) continue;
            const part=clean(n.data);
            if(part){nodes.push({n,start:text.length,end:text.length+part.length});text+=part;}
          }
          let found=false;
          for(let pos=text.indexOf(expected);expected && pos>=0;pos=text.indexOf(expected,pos+1)){
            const matching=nodes.filter(item=>item.end>pos && item.start<pos+expected.length);
            found=matching.every(({n,start})=>{
              const range=document.createRange(), offsets=[];
              for(let k=0;k<n.length;k++)if(/\S/u.test(n.data[k]))offsets.push(k);
              range.setStart(n,offsets[Math.max(0,pos-start)]);
              range.setEnd(n,offsets[Math.min(offsets.length,pos+expected.length-start)-1]+1);
              // Chromium emits zero-width rectangles for explicit line breaks.
              const rects=[...range.getClientRects()].filter(r=>r.width>0 && r.height>0);
              let left=0,top=0,right=innerWidth,bottom=innerHeight;
              for(let el=n.parentElement;el;el=el.parentElement){
                const st=getComputedStyle(el),box=el.getBoundingClientRect();
                if(Number(st.opacity)===0)return false;
                if(/hidden|clip/.test(st.overflowY)){top=Math.max(top,box.top);bottom=Math.min(bottom,box.bottom);}
                if(/hidden|clip/.test(st.overflowX)){left=Math.max(left,box.left);right=Math.min(right,box.right);}
              }
              return rects.length && rects.every(r=>r.width>0 && r.height>0 && r.left>=left-2 && r.right<=right+2 && r.top>=top-2 && r.bottom<=bottom+2);
            });
            if(found)break;
          }
          return found||!expected;
        },slide.body);
        if (!bodyFits) throw Object.assign(new Error((i+1)+'장 본문이 템플릿의 표시 영역에 모두 들어가지 않습니다. 문장을 줄이거나 레이아웃을 바꿔 주세요.'),{slideNumber:i+1});
      }
      const receipt = await page.evaluate(() => ({
        bodyFits: true,
        text: document.body.innerText,
        credits: document.querySelector('.card-sources')?.textContent || '',
        loadedFonts: [...document.fonts].filter(f=>f.status==='loaded').map(f=>({family:f.family,weight:f.weight})),
        images: [...document.images].filter(img=>img.getAttribute('src')&&img.checkVisibility()).map(img=>[img.naturalWidth,img.naturalHeight])
      }));
      if (opts.onSlideLayout) await opts.onSlideLayout(i,receipt);
      const slideNum = String(i + 1).padStart(2, '0');
      const outputFile = path.join(outputDir, `slide_${slideNum}.png`);

      await page.screenshot({
        path: outputFile,
        clip: {
          x: 0,
          y: 0,
          width: config.dimensions.width,
          height: config.dimensions.height,
        },
      });

      console.log(`  Saved: ${outputFile}`);
    }
  } finally {
    await browser.close();
  }

  console.log(`\nDone. ${slides.length} slide(s) rendered to: ${outputDir}`);
}

// Parse CLI arguments
function parseArgs(argv) {
  const args = argv.slice(2);
  const opts = {};
  for (let i = 0; i < args.length; i++) {
    switch (args[i]) {
      case '--slides':
        opts.slidesPath = args[++i];
        break;
      case '--style':
        opts.style = args[++i];
        break;
      case '--output':
        opts.outputDir = args[++i];
        break;
      case '--overlay': {
        const opacity=Number(args[++i]);
        if (!Number.isFinite(opacity) || opacity<0 || opacity>1) throw new Error('--overlay 값은 0~1입니다.');
        opts.overlay=opacity>0; opts.opacity=opacity;
        break;
      }
      case '--offline':
        opts.offline=true;
        break;
      case '--no-account':
        opts.hideAccount=true;
        break;
      case '--accent':
        opts.accent = args[++i];
        break;
      case '--account':
        opts.account = args[++i];
        break;
      default:
        console.warn(`Unknown argument: ${args[i]}`);
    }
  }
  return opts;
}

// Run as CLI if executed directly
if (require.main === module) {
  const opts = parseArgs(process.argv);
  render(opts).catch((err) => {
    console.error('Render failed:', err.message);
    process.exit(1);
  });
}

module.exports = { render, visibleCredit };


