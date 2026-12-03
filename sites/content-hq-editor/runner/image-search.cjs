'use strict';

const path = require('node:path');
const { existsSync } = require('node:fs');
const { download, fetchArticleImage, attributes, unescapeHtml, linkedData, webUrl } = require('./article-images.cjs');

const engines = [
  { name:'Google Images', origin:'https://www.google.com', page:'/search', fixed:{udm:'2',hl:'ko'}, term:'q',
    allowed:host => host === 'www.google.com' || host === 'www.gstatic.com' },
  { name:'Naver Images', origin:'https://search.naver.com', page:'/search.naver', fixed:{where:'image'}, term:'query',
    allowed:host => ['search.naver.com','s.search.naver.com','ssl.pstatic.net','s.pstatic.net'].includes(host) }
];
const maxSources = 8;
const maxPhotos = 3;

function address(value, base) {
  if (typeof value !== 'string' || !value.trim()) return '';
  try { return webUrl(unescapeHtml(value), base).href; } catch { return ''; }
}

function text(value) {
  return typeof value === 'string' ? unescapeHtml(value.replace(/<[^>]{0,1500}>/g,' ')).replace(/\s+/g,' ').trim().slice(0,300) : '';
}

function walk(value, inspect) {
  const queue = [value];
  for (let i = 0; i < queue.length && i < 12_000; i++) {
    const current = queue[i];
    if (!current || typeof current !== 'object') continue;
    inspect(current);
    for (const child of Object.values(current)) {
      if (child && typeof child === 'object' && queue.length < 12_000) queue.push(child);
    }
  }
}

function closingBracket(script, start) {
  let depth = 0, quote = '', escaped = false;
  for (let i=start; i<script.length; i++) {
    const c = script[i];
    if (quote) {
      if (escaped) escaped = false;
      else if (c === '\\') escaped = true;
      else if (c === quote) quote = '';
    } else if (c === '"' || c === "'") quote = c;
    else if (c === '[' || c === '{') depth++;
    else if ((c === ']' || c === '}') && --depth === 0) return i + 1;
  }
  return -1;
}

function readResultData(markup, engine, inspect) {
  for (const [, attr, body] of markup.matchAll(/<script\b([^>]{0,2048})>([\s\S]*?)<\/script\s*>/gi)) {
    const code = body.trim();
    if (!code || code.length > 1_500_000) continue;
    // Naver's container is JavaScript (bare keys, trailing commas), but content.items is JSON.
    if (engine.name === 'Naver Images' && /\b(?:var|let|const)\s+imageSearchTabData\s*=/.test(code)) {
      const content = /\bcontent\s*:\s*\{/.exec(code);
      if (content) {
        const end = closingBracket(code,content.index + content[0].length - 1);
        const section = code.slice(content.index,end > 0 ? end : undefined);
        const items = /\bitems\s*:\s*(?=\[)/.exec(section);
        if (items) {
          const start = items.index + items[0].length;
          const stop = closingBracket(section,start);
          if (stop > start) {
            try {
              const results = JSON.parse(section.slice(start,stop));
              if (Array.isArray(results)) {
                results.forEach(inspect);
                continue;
              }
            } catch { /* Try the other result formats below. */ }
          }
        }
      }
    }
    if (/^(?:application\/(?:ld\+)?json|text\/json)$/i.test(attributes(attr).type || '') || /^[\[{]/.test(code)) {
      try { walk(JSON.parse(code), inspect); continue; } catch { /* Some result data is wrapped in an assignment. */ }
    }
    // Both engines hydrate JSON embedded in script assignments. Parse data without evaluating script.
    const markers = /(?:\bdata\s*:|(?:\b(?:var|let|const)\s+[\w$]+|(?:window|self)\.[\w$]+)\s*=)\s*(?=[\[{])/g;
    let match, attempts = 0;
    while (attempts++ < 32 && (match = markers.exec(code))) {
      const start = match.index + match[0].length;
      const end = closingBracket(code,start);
      if (end < 0) break;
      try { walk(JSON.parse(code.slice(start,end)),inspect); } catch { /* A normal JavaScript statement is not image metadata. */ }
      markers.lastIndex = end;
    }
  }
}

function readResults(markup, engine) {
  const results = new Map();
  function pair(rawImage, rawSource, title) {
    if (results.size >= 48) return;
    let image = address(rawImage);
    const source = address(rawSource);
    if (!image || !source) return;
    let host = new URL(image);
    if (host.hostname === 'search.pstatic.net') {
      image = address(host.searchParams.get('src'));
      if (!image) return;
      host = new URL(image);
    }
    const page = new URL(source);
    if (host.hostname.endsWith('.gstatic.com') || /(?:^|\.)googleusercontent\.com$/.test(host.hostname) && host.hostname.startsWith('encrypted-') ||
        source === image || engines.some(p => p.allowed(page.hostname))) return;
    const key = source + '\n' + image;
    if (!results.has(key)) results.set(key,{ image, source, title:text(title) });
  }

  // Search result links carry both the original image and publisher URL; thumbnail-only tiles cannot establish provenance.
  for (const [, tag] of markup.matchAll(/<a\b((?:"[^"]*"|'[^']*'|[^'"<>])*)>/gi)) {
    const a = attributes(tag);
    const link = address(a.href,engine.origin);
    if (!link) continue;
    const u = new URL(link);
    if (engine.name === 'Google Images' && u.pathname === '/imgres' && u.hostname === 'www.google.com') {
      pair(u.searchParams.get('imgurl'),u.searchParams.get('imgrefurl'),a.title || a['aria-label']);
    }
    if (engine.name === 'Naver Images') {
      pair(a['data-original-url'] || a['data-source'] || a['data-image-url'],a['data-link'] || link,a.title);
    }
  }
  for (const [, attr] of markup.matchAll(/<(?:img|div|li)\b((?:"[^"]*"|'[^']*'|[^'"<>])*)>/gi)) {
    const a = attributes(attr);
    pair(a['data-ou'] || a['data-original-url'] || a['data-image-url'],a['data-ru'] || a['data-lpage'] || a['data-link'] || a['data-source-url'],a.alt || a['data-title']);
  }
  for (const [, tag, inside] of markup.matchAll(/<a\b((?:"[^"]*"|'[^']*'|[^'"<>])*)>([\s\S]{0,4096}?)<\/a\s*>/gi)) {
    const image = inside.match(/<img\b((?:"[^"]*"|'[^']*'|[^'"<>])*)>/i);
    if (!image) continue;
    const a = attributes(tag), im = attributes(image[1]);
    let target = address(a['data-link'] || a['data-source-url'] || a.href,engine.origin);
    if (!target) continue;
    const link = new URL(target);
    if (engine.name === 'Google Images' && link.origin === engine.origin && link.pathname === '/url') {
      target = address(link.searchParams.get('q') || link.searchParams.get('url'));
    }
    pair(im['data-original-url'] || im['data-source'] || im['data-lazy-src'] || im.src, target, im.alt || a.title);
  }
  readResultData(markup, engine, obj => {
    if (!obj || typeof obj !== 'object') return;
    if (!Array.isArray(obj)) {
      pair(obj.ou || obj.originalUrl || obj.originalImageUrl || obj.orgUrl || obj.imageUrl || obj.imgUrl || obj.image_url || obj.thumbnail,
        obj.ru || obj.link || obj.sourceUrl || obj.pageUrl || obj.page_url || obj.documentUrl, obj.pt || obj.title || obj.imageTitle);
    } else if (engine.name === 'Google Images' && Array.isArray(obj[2]) && Number.isFinite(obj[2][1])) {
      const meta = obj.find(field => field && Array.isArray(field['2003']))?.['2003'];
      if (meta) pair(obj[2][0], meta.find(s => typeof s === 'string' && /^https?:\/\//i.test(s)), meta[3]);
    }
  });
  return [...results.values()];
}

const emptyPattern = /일치하는 검색결과가 없습니다|검색결과가 없습니다|검색 결과가 없습니다|did not match any documents|no (?:image )?results (?:were )?found/i;
const gatePattern = /id=["']captcha-form|<title>[^<]*(?:captcha|자동입력|unusual traffic)|시스템에서 비정상적인 트래픽|공유기 또는 네트워크에서 비정상|our systems have detected unusual traffic|<form[^>]+consent\.google|자동입력 방지를 위해 보안절차/i;

function visibleMarkup(html) {
  return html.replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>/gi,' ');
}

function engineSource(url, engine) {
  return url.protocol === 'https:' && engine.allowed(url.hostname);
}

// Some result pages populate their tiles only after JavaScript runs. The disposable browser
// can read the search provider's own page/scripts/JSON only; content hosts are fetched separately.
async function renderedResults(url, initial, engine, signal) {
  const puppeteer = require(require.resolve('puppeteer', {paths:[require('./paths.cjs').cardRoot]}));
  const roots = [process.env.PROGRAMFILES, process.env['PROGRAMFILES(X86)'], process.env.LOCALAPPDATA].filter(Boolean);
  const executablePath = process.env.PUPPETEER_EXECUTABLE_PATH || roots.flatMap(root =>
    ['Google/Chrome/Application/chrome.exe','Microsoft/Edge/Application/msedge.exe'].map(item => path.join(root,item))).find(existsSync);
  signal.throwIfAborted();
  const browser = await puppeteer.launch({headless:true,executablePath,timeout:7000,protocolTimeout:7000,
    args:['--disable-background-networking','--disable-component-update','--disable-sync','--host-resolver-rules=MAP * ~NOTFOUND']});
  const close = () => { void browser.close().catch(()=>{}); };
  signal.addEventListener('abort',close,{once:true});
  try {
    signal.throwIfAborted();
    const page = await browser.newPage();
    await page.setBypassServiceWorker(true);
    await page.setRequestInterception(true);
    let requests = 0;
    const responses = [];
    let jsonSize = 0;
    page.on('request', async request => {
      try {
        const uri = new URL(request.url());
        if (request.method() !== 'GET' || !engineSource(uri,engine) || ++requests > 36 ||
            !['document','script','xhr','fetch'].includes(request.resourceType())) return await request.abort();
        if (request.resourceType() === 'document') {
          if (uri.href !== url || request.frame() !== page.mainFrame()) return await request.abort();
          return await request.respond({status:200,contentType:'text/html; charset=utf-8',body:initial});
        }
        const resource = await download(uri.href,'resource',{ signal,allowUrl:next => engineSource(next,engine) });
        if (/json/i.test(resource.type) && responses.length < 8 && jsonSize + resource.bytes.length < 2 * 1024 * 1024) {
          jsonSize += resource.bytes.length;
          responses.push('<script type="application/json">' + resource.bytes.toString('utf8').replace(/<\//g,'<\\/') + '</script>');
        }
        await request.respond({status:200,contentType:resource.type,body:resource.bytes});
      } catch { await request.abort().catch(()=>{}); }
    });
    await page.goto(url,{waitUntil:'domcontentloaded',timeout:6500});
    await page.waitForNetworkIdle({idleTime:400,timeout:2200}).catch(()=>{});
    let markup = await page.content();
    if (gatePattern.test(visibleMarkup(markup))) throw Error('이미지 검색 서비스가 접근을 제한했습니다.');
    let found = readResults(markup + responses.join(''),engine);
    if (found.length || emptyPattern.test(visibleMarkup(markup))) return found;
    // Google sometimes discloses its original/source links only after a result tile expands.
    // Use in-page result controls only. External navigations, tiles in frames and account/consent controls are excluded.
    if (engine.name === 'Google Images') {
      for (let index=0; index<4 && !signal.aborted; index++) {
        const expanded = await page.evaluate(i => {
          const tiles = [...document.querySelectorAll('[data-docid], [data-lpage]')];
          const actions = [...new Set(tiles.map(t=>t.closest('[role="button"]') || t.querySelector('[role="button"]')).filter(Boolean))];
          const tile = actions[i];
          if (!tile || tile.closest('form,nav,header,[role="dialog"]') || tile.closest('a[href]')) return false;
          tile.click(); return true;
        }, index);
        if (!expanded) break;
        await page.waitForNetworkIdle({idleTime:200,timeout:950}).catch(()=>{});
        markup = await page.content();
        found.push(...readResults(markup + responses.join(''),engine));
        if (found.length>=maxSources) break;
      }
    }
    if (!found.length && engine.name === 'Google Images' && /\/httpservice\/retry\/enablejs/i.test(markup+initial)) {
      throw Error('Google이 JavaScript 확인 페이지를 반환해 사진·게시물 주소를 읽지 못했습니다.');
    }
    if (!found.length) throw Error('이미지 검색 결과에서 원본과 게시물 주소를 확인할 수 없습니다.');
    return found;
  } finally { signal.removeEventListener('abort',close); await browser.close().catch(()=>{}); }
}

async function findResults(engine, query, signal) {
  const url = new URL(engine.page,engine.origin);
  for (const [k,v] of Object.entries(engine.fixed)) url.searchParams.set(k,v);
  url.searchParams.set(engine.term,query);
  const page = await download(url.href,'article',{ signal,allowUrl:u => engineSource(u,engine) });
  const markup = page.bytes.toString('utf8');
  const visible = visibleMarkup(markup);
  if (gatePattern.test(visible)) throw Error('이미지 검색 서비스가 접근을 제한했습니다.');
  const found = readResults(markup,engine);
  if (found.length || emptyPattern.test(visible)) return found;
  if (!/<script\b/i.test(markup)) throw Error('이미지 검색 결과의 원문 주소를 읽을 수 없습니다.');
  return renderedResults(page.url,markup,engine,signal);
}

function licenseInfo(raw) {
  const uri = address(raw);
  if (!uri) return null;
  const { hostname,pathname } = new URL(uri);
  if (hostname === 'creativecommons.org' || hostname === 'www.creativecommons.org') {
    const cc = pathname.match(/^\/licenses\/(by(?:-sa)?)\/(1\.0|2\.0|2\.5|3\.0|4\.0)(?:\/(?:deed\.[\w-]+)?)?$/i);
    if (cc) return { license:'CC ' + cc[1].toUpperCase() + ' ' + cc[2], licenseUrl:'https://creativecommons.org/licenses/' + cc[1].toLowerCase() + '/' + cc[2] + '/' };
    const pd = pathname.match(/^\/publicdomain\/(zero|mark)\/1\.0(?:\/(?:deed\.[\w-]+)?)?$/i);
    if (pd) return { license:pd[1] === 'zero' ? 'CC0 1.0' : 'Public Domain Mark 1.0', licenseUrl:'https://creativecommons.org/publicdomain/'+pd[1]+'/1.0/' };
  }
  if (/^(?:www\.)?kogl\.or\.kr$/.test(hostname) && pathname === '/info/licenseType1.do') {
    return {license:'공공누리 제1유형',licenseUrl:'https://www.kogl.or.kr/info/licenseType1.do'};
  }
  return null;
}

function attribution(rights,credit) {
  if (!rights || (!credit && /(?:CC BY|공공누리)/.test(rights.license))) return null;
  return {credit:credit || '작자 미상',...rights};
}

function fileName(url) {
  try { return decodeURIComponent(new URL(url).pathname.split('/').at(-1)).replace(/_/g,' '); }
  catch { return ''; }
}

async function commonsEvidence(result, signal) {
  const source = new URL(result.source);
  const file = decodeURIComponent(source.pathname).match(/^\/wiki\/(?:File|파일):([^/#]+)$/i);
  if (!file || !file[1] || file[1].length > 255) return null;
  const api = new URL('https://commons.wikimedia.org/w/api.php');
  api.search = new URLSearchParams({action:'query',format:'json',formatversion:'2',prop:'imageinfo',iiprop:'url|extmetadata',titles:'File:'+file[1]}).toString();
  const response = await download(api.href,'metadata',{signal,allowUrl:url=>url.origin===api.origin});
  const page = JSON.parse(response.bytes.toString('utf8')).query?.pages?.[0];
  const info = page?.imageinfo?.[0];
  if (!info || !/^File:/i.test(page.title) || fileName(info.url) !== page.title.slice(5).replace(/_/g,' ') ||
      !/^https:\/\/upload\.wikimedia\.org\/wikipedia\/commons\//.test(info.url)) return null;
  const item = new URL(result.image), original = new URL(info.url);
  if (item.origin !== original.origin) return null;
  const originalKey = decodeURIComponent(original.pathname);
  const resultKey = decodeURIComponent(item.pathname);
  if (resultKey !== originalKey && !(resultKey.startsWith('/wikipedia/commons/thumb/') &&
      resultKey.slice(0,resultKey.lastIndexOf('/')).replace('/commons/thumb/','/commons/') === originalKey)) return null;
  const meta = key => text(info.extmetadata?.[key]?.value);
  const rights = licenseInfo(meta('LicenseUrl')) || (meta('Copyrighted').toLowerCase() === 'false' && /^public domain$/i.test(meta('LicenseShortName'))
    ? {license:'Public domain',licenseUrl:result.source} : null);
  const terms = attribution(rights,meta('Attribution') || meta('Artist'));
  return terms && {originalUrl:info.url,title:file[1].replace(/_/g,' '),source:result.source,...terms};
}

async function publisherEvidence(result,signal) {
  const page = await download(result.source,'article',{signal});
  const html = page.bytes.toString('utf8');
  const nodes = linkedData(html);
  for (const root of nodes) {
    let evidence;
    walk(root, node => {
      if (evidence || ![].concat(node['@type'] || []).some(t=>/^(?:(?:https?:\/\/)?schema\.org\/)?ImageObject$/.test(t))) return;
      const photo = address(node.contentUrl || node.url,page.url);
      if (photo !== result.image) return;
      const rights = licenseInfo(node.license?.url || node.license?.['@id'] || node.license);
      const creators = [].concat(node.creator || node.author || []).map(person=>text(person?.name || person)).filter(Boolean);
      const terms = attribution(rights,text(node.creditText) || creators.join(', '));
      if (!terms) return;
      evidence = { originalUrl:photo, source:page.url, title:text(node.caption || node.name) || result.title || fileName(photo),
        ...terms };
    });
    if (evidence) return evidence;
  }
  // An individual photo credit and license in the same caption also establish the link.
  // Site-wide footer licenses are often for the publisher's text and cannot be applied to a photo.
  for (const [,figure] of visibleMarkup(html).matchAll(/<figure\b[^>]*>([\s\S]*?)<\/figure\s*>/gi)) {
    const imgs = [...figure.matchAll(/<img\b((?:"[^"]*"|'[^']*'|[^'"<>])*)>/gi)];
    const caption = figure.match(/<figcaption\b[^>]*>([\s\S]*?)<\/figcaption\s*>/i)?.[1];
    if (imgs.length !== 1 || !caption || caption.length > 8192) continue;
    const img = attributes(imgs[0][1]);
    if (![img.src,img['data-original'],img['data-src']].some(v=>address(v,page.url) === result.image)) continue;
    let rights, credit='';
    for (const [,tag,body] of caption.matchAll(/<a\b((?:"[^"]*"|'[^']*'|[^'"<>])*)>([\s\S]*?)<\/a\s*>/gi)) {
      const a = attributes(tag);
      if (a.rel?.split(/\s+/).includes('license')) rights = licenseInfo(address(a.href,page.url));
      if (a.property === 'cc:attributionName' || /^(?:creator|author)$/.test(a.itemprop || '')) credit = text(a.content || body);
    }
    const terms = attribution(rights,credit);
    if (terms) return { originalUrl:result.image,source:page.url,title:text(img.alt) || result.title || fileName(result.image),...terms };
  }
  return null;
}

async function verifiedPhoto(result, engine, signal) {
  const host = new URL(result.source).hostname;
  const evidence = host === 'commons.wikimedia.org' ? await commonsEvidence(result,signal) : await publisherEvidence(result,signal);
  if (!evidence) return null;
  const photo = await fetchArticleImage({ ...evidence,url:evidence.originalUrl },{signal});
  return {...photo,...evidence,kind:'search',provider:engine.name};
}

async function runEngine(engine,query,signal) {
  const photos = [], checked = new Set();
  let successfulSearch = false, lastError, noTerms = 0, failed = 0;
  for (const terms of [query,query + ' site:commons.wikimedia.org']) {
    if (signal.aborted) break;
    let hits;
    try { hits = await findResults(engine,terms,signal); successfulSearch = true; }
    catch (e) { lastError = e; break; }
    const fresh = hits.filter(hit=>!checked.has(hit.source+'\n'+hit.image)).slice(0,maxSources);
    for (let i=0; i<fresh.length && photos.length<maxPhotos && !signal.aborted; i+=2) {
      const batch = fresh.slice(i,i+2);
      for (const hit of batch) checked.add(hit.source+'\n'+hit.image);
      const attempts = await Promise.allSettled(batch.map(hit=>verifiedPhoto(hit,engine,signal)));
      for (const attempt of attempts) {
        if (attempt.status === 'rejected') failed++;
        else if (!attempt.value) noTerms++;
        else if (!photos.some(p=>p.originalUrl===attempt.value.originalUrl)) photos.push(attempt.value);
      }
    }
    if (photos.length) break;
  }
  if (!successfulSearch) throw lastError || Error('이미지 검색 시간이 초과되었습니다.');
  const message = '원본·게시물 '+checked.size+'건 확인, 이용 조건·출처 미확인 '+noTerms+'건, 게시물·이미지 읽기 실패 '+failed+'건, 사용 후보 '+Math.min(photos.length,maxPhotos)+'장';
  const interruption = signal.aborted ? '검색 시간이 초과되었습니다.' : lastError?.message;
  return {photos:photos.slice(0,maxPhotos),message:message+(interruption?' · '+interruption:'')};
}

async function searchPhotos(query,{onStatus}={}) {
  const terms = typeof query === 'string' && query.trim();
  if (!terms || terms.length>500) throw Error('이미지 검색어를 확인해 주세요.');
  const signal = AbortSignal.timeout(32_000);
  const responses = await Promise.allSettled(engines.map(async engine=>{
    try {
      const {photos,message} = await runEngine(engine,terms,signal);
      onStatus?.({provider:engine.name,status:photos.length?'ok':'empty',count:photos.length,
        message});
      return photos;
    } catch (e) {
      onStatus?.({provider:engine.name,status:'unavailable',count:0,message:e.message});
      throw e;
    }
  }));
  if (responses.every(response=>response.status==='rejected')) throw Object.assign(Error('두 이미지 검색 서비스에 접근할 수 없습니다.'),{code:'IMAGE_SEARCH_UNAVAILABLE'});
  const unique = new Map();
  for (const response of responses) if (response.status==='fulfilled') {
    for (const photo of response.value) if (!unique.has(photo.originalUrl)) unique.set(photo.originalUrl,photo);
  }
  return [...unique.values()];
}

module.exports = { searchPhotos };
