'use strict';

const http = require('node:http');
const https = require('node:https');
const dns = require('node:dns');
const net = require('node:net');
const zlib = require('node:zlib');
const { promisify } = require('node:util');

const HTML_LIMIT = 2 * 1024 * 1024;
const PHOTO_LIMIT = 8 * 1024 * 1024;
const MAX_PHOTOS = 12;
const decoders = { gzip: promisify(zlib.gunzip), deflate: promisify(zlib.inflate), br: promisify(zlib.brotliDecompress) };

const excluded = new net.BlockList();
for (const cidr of [
  '0.0.0.0/8', '10.0.0.0/8', '100.64.0.0/10', '127.0.0.0/8', '169.254.0.0/16', '172.16.0.0/12',
  '192.0.0.0/24', '192.0.2.0/24', '192.31.196.0/24', '192.52.193.0/24', '192.88.99.0/24',
  '192.168.0.0/16', '192.175.48.0/24', '198.18.0.0/15', '198.51.100.0/24', '203.0.113.0/24',
  '224.0.0.0/4', '240.0.0.0/4',
  '2001::/23', '2001:db8::/32', '2002::/16', '2620:4f:8000::/48', '3fff::/20'
]) {
  const [address, prefix] = cidr.split('/');
  excluded.addSubnet(address, Number(prefix), net.isIPv6(address) ? 'ipv6' : 'ipv4');
}
const globalV6 = new net.BlockList();
globalV6.addSubnet('2000::', 3, 'ipv6');
function publicAddress(address) {
  if (net.isIPv4(address)) return !excluded.check(address, 'ipv4');
  return net.isIPv6(address) && !address.includes('%') && globalV6.check(address, 'ipv6') && !excluded.check(address, 'ipv6');
}

function webUrl(input, base) {
  if (typeof input !== 'string' || !input.trim() || input.length > 4096) throw Error('유효한 원문 주소가 필요합니다.');
  const url = new URL(input, base);
  const host = url.hostname.replace(/^\[|\]$/g, '').replace(/\.$/, '');
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.port ||
      (net.isIP(host) ? !publicAddress(host) : !host.includes('.') || /(?:^|\.)(?:localhost|local|internal|onion|test|invalid|arpa)$/i.test(host))) {
    throw Error('공개 웹 주소만 사용할 수 있습니다.');
  }
  url.hash = '';
  return url;
}

// Check every DNS answer, and return the checked address directly to the connecting socket.
// Keeping the original hostname on the request also preserves TLS certificate validation.
function pinnedLookup(host, options, callback) {
  dns.lookup(host, { all: true, verbatim: true }, (error, answers) => {
    if (error) return callback(error);
    if (!answers?.length || answers.some(({ address }) => !publicAddress(address))) {
      return callback(Error('원문 주소가 공개 서버로 연결되지 않습니다.'));
    }
    const chosen = answers.find(a => a.family === 4) || answers[0];
    if (options.all) callback(null, [chosen]);
    else callback(null, chosen.address, chosen.family);
  });
}

async function download(address, kind, options = {}) {
  const article = kind === 'article';
  const limit = kind === 'photo' ? PHOTO_LIMIT : HTML_LIMIT;
  const timeout = AbortSignal.timeout(12_000);
  const signal = options.signal ? AbortSignal.any([timeout, options.signal]) : timeout;
  let url = webUrl(address);
  for (let hop = 0; hop <= 4; hop++) {
    if (options.allowUrl && !options.allowUrl(url)) throw Error('자료가 허용된 출처를 벗어났습니다.');
    const transport = url.protocol === 'https:' ? https : http;
    const response = await new Promise((resolve, reject) => {
      const req = transport.get(url, {
        agent: false, autoSelectFamily: false, lookup: pinnedLookup, signal, maxHeaderSize: 32 * 1024,
        headers: {
          'User-Agent': 'Mozilla/5.0 (compatible; ContentHQ/1.0)',
          Accept: article ? 'text/html,application/xhtml+xml' : kind === 'photo' ? 'image/webp,image/jpeg,image/png' : '*/*',
          'Accept-Encoding': 'identity'
        }
      }, resolve);
      req.on('error', reject);
    });
    try {
      if ([301, 302, 303, 307, 308].includes(response.statusCode)) {
        const next = webUrl(response.headers.location, url);
        if (url.protocol === 'https:' && next.protocol !== 'https:') throw Error('안전한 연결이 해제되는 리디렉션입니다.');
        url = next;
        continue;
      }
      if (response.statusCode !== 200) throw Error('원문 서버가 자료를 제공하지 않습니다 (HTTP '+response.statusCode+').');
      const type = response.headers['content-type'] || '';
      if (article && type && !/^(?:text\/html|application\/xhtml\+xml)\b/i.test(type)) throw Error('HTML 기사가 필요합니다.');
      if (Number(response.headers['content-length']) > limit) throw Error('원문 또는 사진 용량이 너무 큽니다.');
      const chunks = [];
      let size = 0;
      for await (const chunk of response) {
        size += chunk.length;
        if (size > limit) throw Error('원문 또는 사진 용량이 너무 큽니다.');
        chunks.push(chunk);
      }
      let bytes = Buffer.concat(chunks, size);
      const encoding = (response.headers['content-encoding'] || 'identity').trim().toLowerCase();
      if (encoding !== 'identity') {
        if (!Object.hasOwn(decoders, encoding)) throw Error('지원하지 않는 원문 압축 형식입니다.');
        bytes = await decoders[encoding](bytes, { maxOutputLength: limit });
      }
      signal.throwIfAborted();
      return { bytes, type, url: url.href };
    } finally {
      response.destroy();
    }
  }
  throw Error('원문 주소의 리디렉션이 너무 많습니다.');
}

function unescapeHtml(value = '') {
  const entities = { amp: '&', quot: '"', apos: "'", lt: '<', gt: '>', nbsp: ' ' };
  return value.replace(/&(amp|quot|apos|lt|gt|nbsp|#\d{1,7}|#x[\da-f]{1,6});/gi, (_, name) => {
    if (name[0] !== '#') return entities[name.toLowerCase()];
    const code = name[1].toLowerCase() === 'x' ? parseInt(name.slice(2), 16) : Number(name.slice(1));
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
  });
}

const junk = /(?:^|[\s_./-])(?:logo|icon|favicon|avatar|profile|tracking|tracker|pixel|spacer|blank|loading|spinner|sprite|badge|banner|emoji|gnb|lnb|sns|thumb-default|no-image|noimage)(?:[\s_./?-]|$)/i;
const excludedArea = /(?:^|[\s_-])(?:related|recommend|comments?|sidebar|share|social|ad|advert|ads|byline|writer|reporter|gnb|lnb)(?:[\s_-]|$)/i;
const editorialArea = /article|press-body|press-content|news-body|news-content|newsct_article|read_body|view_con|본문|본문사진/i;
const promo = /newsletter|news[-_ ]?stand|subscribe|subscription|mobile[-_ ]?my[-_ ]?news|(?:구독|친구\s*추가)(?:하기|하세요|\s*신청|\s*버튼|\s*배너|\s*클릭)|(?:채널|언론사)\s*구독|뉴스\s*(?:레터|스탠드)|모바일\s*(?:MY|마이)\s*뉴스|^(?:구독|홍보\s*배너|MY\s*뉴스)$/i;
const promoLink = /(?:\/subscribe|\/newsletter|\/subscription|\/newsstand|(?:newsstand|subscribe)\.naver\.com|media\.naver\.com\/(?:press\/\d+(?:[/?#]|$)|channel\/promotion)|v\.daum\.net\/channel\/)/i;
const contentArea = /(?:article[-_ ]?(?:body|content|view|text)|(?:news|press)[-_ ]?(?:body|content|article)|(?:read|view)[-_ ]?(?:body|con)|본문)/i;
const voidTags = new Set('area base br col embed hr img input link meta param source track wbr'.split(' '));

function attributes(text) {
  const attrs = Object.create(null);
  for (const a of text.matchAll(/([^\s=/'"<>]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>]+))/g)) {
    attrs[a[1].toLowerCase()] = unescapeHtml(a[2] ?? a[3] ?? a[4]);
  }
  return attrs;
}

function linkedData(html) {
  const nodes = [];
  for (const [_, attrs, body] of html.matchAll(/<script\b([^>]{0,2048})>([\s\S]*?)<\/script\s*>/gi)) {
    if (attributes(attrs).type?.toLowerCase() !== 'application/ld+json' || body.length > 384_000) continue;
    try {
      const json = JSON.parse(body);
      for (const item of [json].flat().slice(0,100)) {
        if (item && typeof item === 'object') nodes.push(item, ...[].concat(item['@graph'] || []).slice(0,100));
      }
    } catch { /* An incomplete metadata block does not invalidate the article. */ }
    if (nodes.length >= 256) break;
  }
  return nodes.filter(node => node && typeof node === 'object');
}

function photoUrl(value, base) {
  if (!value?.trim()) return null;
  try {
    const url = webUrl(value, base);
    const resource = decodeURIComponent(url.pathname) + ' ' + ['file','filename','src','image'].map(k=>url.searchParams.get(k) || '').join(' ');
    if (junk.test(resource.trim()) || promo.test(resource) || /\.(?:gif|svg|avif|ico|bmp|pdf)(?:$|\/)/i.test(url.pathname)) return null;
    return url.href;
  } catch { return null; }
}

function bestPhoto(attributes, base) {
  const srcset = attributes['data-srcset'] || attributes.srcset || '';
  const variants = srcset.split(/,\s*(?=(?:https?:|\/|\.\.?\/|[^,\s]+\s+[\d.]+[wx](?:\s*,|\s*$)))/i).map(part => {
    const match = part.trim().match(/^(\S+)(?:\s+([\d.]+)([wx]))?$/);
    if (!match) return null;
    const href = photoUrl(match[1], base);
    return href && { href, weight: Number(match[2] || 1) * (match[3] === 'x' ? 800 : 1) };
  }).filter(Boolean).sort((a,b) => b.weight - a.weight);
  if (variants.length) return variants[0].href;
  for (const name of ['data-original', 'data-origin-src', 'data-original-src', 'data-lazy-src', 'data-src',
    'data-image-src', 'data-img-src', 'data-url', 'data-origin', 'data-srcpc', 'src']) {
    const url = photoUrl(attributes[name], base);
    if (url) return url;
  }
  return null;
}

function articlePhotos(html, source, editorialOnly) {
  let base = source;
  let sawBase = false;
  let articleTitle = '';
  const stack = [];
  const photos = [];
  const blocked = new Set();
  const captions = new Map();
  // Skip comments, raw text and quoted ">" without interpreting embedded markup as photographs.
  const tags = /<!--[\s\S]*?(?:-->|$)|<(script|style|textarea)\b[^>]*>[\s\S]*?(?:<\/\1\s*>|$)|<(\/?)([a-z][\w:-]*)\b((?:"[^"]*"|'[^']*'|[^'"><])*)>/gi;
  for (const match of html.matchAll(tags)) {
    if (!match[3]) continue;
    const name = match[3].toLowerCase();
    if (match[2]) {
      const idx = stack.findLastIndex(frame => frame.name === name);
      if (idx >= 0) stack.length = idx;
      continue;
    }
    const attrs = attributes(match[4]);
    const parent = stack.at(-1);
    const labels = [attrs.class, attrs.id, attrs.role].filter(Boolean).join(' ');
    let promoAnchor = false;
    if (name === 'a') {
      const start = match.index + match[0].length;
      const snippet = html.slice(start, start+1200).match(/^[\s\S]*?(?=<\/a\s*>)/i)?.[0] || '';
      promoAnchor = promoLink.test(attrs.href || '') || promo.test(unescapeHtml(snippet.replace(/<[^>]*>/g,' ')).trim());
    }
    const promotion = parent?.promotion || promoAnchor || promo.test([labels, attrs.alt, attrs.title, attrs['aria-label']].filter(Boolean).join(' '));
    // A layout containing a sidebar can also contain the main article.
    const areaLabels = labels.replace(/\b(?:has|with|no)[-_]sidebar\b/gi,'');
    const excluded = promotion || parent?.excluded || /^(nav|footer|aside|template)$/.test(name) || excludedArea.test(areaLabels) ||
      (name === 'header' && !parent?.editorial);
    const editorial = parent?.editorial || /^(main|article|figure)$/.test(name) || editorialArea.test(labels);
    const main = parent?.main || name === 'main' || attrs.role === 'main';
    const linked = parent?.linked || (name === 'a' && !!attrs.href);
    const body = parent?.body || name === 'article' || contentArea.test(labels) || attrs.itemprop === 'articleBody' ||
      /(?:^|\s)xans-product-image(?:\s|$)/.test(labels);
    const figure = name === 'figure' ? {} : parent?.figure;
    const picture = name === 'picture' ? { item: null } : parent?.picture;
    if (!voidTags.has(name) && stack.length < 128) stack.push({ name, excluded, editorial, picture, promotion, body, main, linked, figure });
    if ((name === 'img' || name === 'source') && promotion) {
      const url = bestPhoto(attrs, base);
      if (url) blocked.add(url);
      if (picture?.item) blocked.add(picture.item.url);
    }
    if (excluded) continue;
    if (name === 'base' && attrs.href && !sawBase) {
      try { base = webUrl(attrs.href, source).href; sawBase = true; } catch { /* Keep the article base. */ }
      continue;
    }
    if (name === 'meta') {
      const property = (attrs.property || attrs.name || '').toLowerCase();
      if (property === 'og:title') articleTitle = attrs.content || '';
      if (/^(?:og:image(?::url|:secure_url)?|twitter:image(?::src)?)$/.test(property)) {
        const url = photoUrl(attrs.content, base);
        if (url && photos.length < 512) photos.push({ url, rank: 2, title: '' });
      }
      continue;
    }
    if (name === 'title' && !articleTitle) {
      const end = html.indexOf('<', match.index + match[0].length);
      if (end > 0) articleTitle = unescapeHtml(html.slice(match.index + match[0].length, end));
    }
    if (name === 'figcaption' && figure) {
      const start = match.index + match[0].length;
      const end = html.slice(start, start + 2048).match(/^[\s\S]*?(?=<\/figcaption\s*>)/i);
      if (end) captions.set(figure, unescapeHtml(end[0].replace(/<[^>]*>/g,' ')).replace(/\s+/g,' ').trim());
    }
    if (name !== 'img' && !(name === 'source' && picture)) continue;
    if (attrs.type && !/^image\/(?:jpeg|png|webp)$/i.test(attrs.type)) continue;
    if (junk.test(labels) || /^(?:로고|기자\s*사진|공유|광고|프로필)(?:$|\s)/.test(attrs.alt || '')) continue;
    if ([attrs.width, attrs.height].some(n => /^\d+$/.test(n || '') && Number(n) < 90)) continue;
    const title = attrs.alt || attrs.title || '';
    if (picture?.item) {
      if (title && !picture.item.title) picture.item.title = title;
      if (main && !linked && title.trim()) picture.item.body = true;
      continue;
    }
    const url = bestPhoto(attrs, base);
    if (!url || photos.length >= 512) continue;
    const photo = { url, rank: editorial || body ? 3 : 1, title, body: body || (main && !linked && !!title.trim()), figure };
    if (picture) picture.item = photo;
    photos.push(photo);
  }
  const metadata = linkedData(html);
  const byId = new Map(metadata.filter(n => typeof n['@id'] === 'string').map(n => [n['@id'], n]));
  for (const node of metadata) {
    if (![].concat(node['@type'] || []).some(t => /(?:^|\/)\w*(?:NewsArticle|BlogPosting|ReportageNewsArticle|Article)$/.test(t))) continue;
    const declared = node.mainEntityOfPage?.['@id'] || (typeof node.mainEntityOfPage === 'string' && node.mainEntityOfPage) || node.url;
    if (declared) {
      try {
        const expected = webUrl(source), actual = webUrl(declared, source);
        if (actual.origin !== expected.origin || actual.pathname.replace(/\/$/,'') !== expected.pathname.replace(/\/$/,'')) continue;
      }
      catch { continue; }
    }
    for (const image of [].concat(node.image || []).slice(0,MAX_PHOTOS)) {
      const item = byId.get(typeof image === 'string' ? image : image?.['@id']) || image;
      const url = photoUrl(typeof item === 'string' ? item : item?.contentUrl || item?.url, base);
      const title = item?.caption || item?.name || node.headline;
      if (url && !promo.test(title || '')) photos.push({ url, title:typeof title === 'string' ? title : '', rank:3, body:true });
    }
  }
  const unique = new Map();
  for (const photo of photos.sort((a, b) => b.rank - a.rank)) {
    const caption = captions.get(photo.figure);
    if (blocked.has(photo.url) || unique.has(photo.url) || promo.test(caption || '') || (editorialOnly && !photo.body && !caption)) continue;
    const title = (caption || photo.title || articleTitle || '기사 사진').replace(/\s+/g, ' ').trim().slice(0, 180);
    unique.set(photo.url, { url: photo.url, source, title });
    if (unique.size === MAX_PHOTOS) break;
  }
  return [...unique.values()];
}

async function findArticleImages(url, {editorialOnly = false} = {}) {
  const { bytes, type, url: source } = await download(url, 'article');
  const meta = bytes.subarray(0, 4096).toString('latin1').match(/<meta\b[^>]*charset\s*=\s*["']?([\w.-]+)/i);
  const charset = type.match(/charset\s*=\s*["']?([\w.-]+)/i)?.[1] || meta?.[1] || 'utf-8';
  let decoder;
  try { decoder = new TextDecoder(charset); } catch { decoder = new TextDecoder('utf-8'); }
  return articlePhotos(decoder.decode(bytes), source, editorialOnly);
}

function imageInfo(b) {
  let width, height, mime;
  if (b.length >= 45 && b.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex')) &&
      b.readUInt32BE(8) === 13 && b.toString('latin1', 12, 16) === 'IHDR') {
    let data = false, ended = false;
    for (let p = 8; p + 12 <= b.length;) {
      const len = b.readUInt32BE(p), tag = b.toString('latin1', p + 4, p + 8);
      p += len + 12;
      if (p > b.length) break;
      if (tag === 'IDAT' && len) data = true;
      if (tag === 'IEND') { ended = len === 0 && p === b.length; break; }
    }
    if (data && ended) { mime = 'image/png'; width = b.readUInt32BE(16); height = b.readUInt32BE(20); }
  } else if (b.length >= 20 && b.readUInt16BE(0) === 0xffd8 && b.readUInt16BE(b.length - 2) === 0xffd9) {
    for (let p = 2; p + 4 < b.length;) {
      if (b[p++] !== 0xff) break;
      while (p < b.length && b[p] === 0xff) p++;
      const type = b[p++];
      if (p + 2 > b.length) break;
      const length = b.readUInt16BE(p);
      if (length < 2 || p + length > b.length - 2) break;
      if (type === 0xda) { if (width && height && p + length < b.length - 2) mime = 'image/jpeg'; break; }
      if ([0xc0,0xc1,0xc2,0xc3,0xc5,0xc6,0xc7,0xc9,0xca,0xcb,0xcd,0xce,0xcf].includes(type) && length >= 8) {
        height = b.readUInt16BE(p + 3); width = b.readUInt16BE(p + 5);
      }
      p += length;
    }
  } else if (b.length >= 26 && b.toString('latin1', 0, 4) === 'RIFF' &&
      b.toString('latin1', 8, 12) === 'WEBP' && b.readUInt32LE(4) === b.length - 8) {
    for (let p = 12; p + 8 <= b.length;) {
      const tag = b.toString('latin1', p, p + 4), size = b.readUInt32LE(p + 4), start = p + 8;
      if (start + size > b.length) break;
      if (tag === 'VP8 ' && size > 10 && b.readUIntLE(start + 3, 3) === 0x2a019d) {
        mime = 'image/webp'; width = b.readUInt16LE(start + 6) & 0x3fff; height = b.readUInt16LE(start + 8) & 0x3fff; break;
      }
      if (tag === 'VP8L' && size > 5 && b[start] === 0x2f) {
        const bits = b.readUInt32LE(start + 1);
        mime = 'image/webp'; width = (bits & 0x3fff) + 1; height = ((bits >>> 14) & 0x3fff) + 1; break;
      }
      p = start + size + (size % 2);
    }
  }
  if (!mime || Math.min(width, height) < 160 || Math.max(width, height) < 320 || width * height > 40_000_000) {
    throw Error('사진 크기 또는 형식을 확인할 수 없습니다.');
  }
  return { mime, width, height };
}

async function fetchArticleImage(candidate, options) {
  const source = webUrl(candidate?.source);
  const { bytes } = await download(candidate.url, 'photo', options);
  return { bytes, ...imageInfo(bytes), source: source.href, title: String(candidate.title || '').slice(0, 180) };
}

module.exports = { findArticleImages, fetchArticleImage, download, webUrl, attributes, linkedData, unescapeHtml };
