const WIDTH = 1080;
const HEIGHT = 1350;
const SVG = 'http://www.w3.org/2000/svg';
const resourceCache = new Map();
const encoder = new TextEncoder();

function asDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

async function embedded(reference, base, cache) {
  if (!reference || /^(?:data:|#)/i.test(reference)) return reference;
  const url = new URL(reference, base);
  if (!['https:', 'http:', 'blob:'].includes(url.protocol)) throw new Error('지원하지 않는 카드 소재 주소입니다.');
  if (!cache.has(url.href)) {
    cache.set(url.href, (async () => {
      const response = await fetch(url, { credentials: 'same-origin' });
      if (!response.ok) throw new Error('카드의 이미지 또는 글꼴을 읽을 수 없습니다.');
      return asDataUrl(await response.blob());
    })());
  }
  try {
    return await cache.get(url.href);
  } catch (error) {
    cache.delete(url.href);
    throw error;
  }
}

async function inlineUrls(css, base, cache) {
  const pattern = /url\(\s*(?:"([^"]*)"|'([^']*)'|([^)]*?))\s*\)/gi;
  const parts = [];
  let cursor = 0;
  for (const match of css.matchAll(pattern)) {
    parts.push(css.slice(cursor, match.index));
    const url = match[1] ?? match[2] ?? match[3];
    parts.push(embedded(url, base, cache).then(value => 'url("' + value + '")'));
    cursor = match.index + match[0].length;
  }
  parts.push(css.slice(cursor));
  return (await Promise.all(parts)).join('');
}

function familyName(name) {
  return name.replace(/["']/g, '').toLowerCase();
}

async function sheetText(sheet, doc, cache) {
  const base = sheet.href || doc.baseURI;
  const loadedFaces = [...doc.fonts].filter(face => face.status === 'loaded');
  const rules = await Promise.all([...sheet.cssRules].map(async rule => {
    if (rule.type === CSSRule.IMPORT_RULE) {
      const imported = await sheetText(rule.styleSheet, doc, cache);
      return rule.media.length ? '@media ' + rule.media.mediaText + '{' + imported + '}' : imported;
    }
    if (rule.type === CSSRule.FONT_FACE_RULE) {
      const family = familyName(rule.style.getPropertyValue('font-family'));
      const weight = rule.style.getPropertyValue('font-weight') || 'normal';
      if (!loadedFaces.some(face => familyName(face.family) === family && face.weight === weight)) return '';
      return inlineUrls(rule.cssText, base, resourceCache);
    }
    return inlineUrls(rule.cssText, base, cache);
  }));
  return rules.join('\n');
}

async function serializeFrame(doc) {
  const clone = doc.documentElement.cloneNode(true);
  const assets = new Map();
  const styles = await Promise.all([...doc.styleSheets].filter(sheet =>
    !sheet.disabled && !sheet.ownerNode?.hasAttribute('data-editor-only')
  ).map(async sheet => {
    const css = await sheetText(sheet, doc, assets);
    return sheet.media.length ? '@media ' + sheet.media.mediaText + '{' + css + '}' : css;
  }));
  for (const node of clone.querySelectorAll('script,style,link,meta,base,[data-editor-only]')) node.remove();
  for (const node of clone.querySelectorAll('[contenteditable]')) node.removeAttribute('contenteditable');
  const work = [];
  for (const node of clone.querySelectorAll('[style]')) {
    const css = node.getAttribute('style');
    if (/url\(/i.test(css)) work.push(inlineUrls(css, doc.baseURI, assets).then(value => node.setAttribute('style', value)));
  }
  for (const node of clone.querySelectorAll('img,image')) {
    const isSvg = node.namespaceURI === SVG;
    const attr = isSvg ? (node.hasAttribute('href') ? 'href' : 'xlink:href') : 'src';
    const url = node.getAttribute(attr);
    if (url) work.push(embedded(url, doc.baseURI, assets).then(value => node.setAttribute(attr, value)));
    node.removeAttribute('srcset');
    node.removeAttribute('loading');
  }
  await Promise.all(work);
  const style = doc.createElement('style');
  style.textContent = styles.join('\n') + '\nhtml,body{width:1080px;height:1350px;margin:0}';
  clone.querySelector('head').append(style);
  const xml = new XMLSerializer().serializeToString(clone);
  return '<svg xmlns="' + SVG + '" width="1080" height="1350" viewBox="0 0 1080 1350">' +
    '<foreignObject x="0" y="0" width="1080" height="1350">' + xml + '</foreignObject></svg>';
}

/** Produce the current 1080 × 1350 card, independently of the editor's zoom. */
export async function captureCard(iframe) {
  const doc = iframe.contentDocument;
  if (!doc?.body || doc.readyState !== 'complete') throw new Error('카드 미리보기를 불러온 뒤 다시 시도해 주세요.');
  await doc.fonts.ready;
  await Promise.all([...doc.images].filter(image => image.getAttribute('src')).map(image => image.decode()));
  const svg = await serializeFrame(doc);
  const image = new Image(WIDTH, HEIGHT);
  // Chromium marks SVGs containing foreignObject as tainted on blob URLs.
  image.src = await asDataUrl(new Blob([svg], {type: 'image/svg+xml;charset=utf-8'}));
  await image.decode();
  const canvas = document.createElement('canvas');
  canvas.width = WIDTH;
  canvas.height = HEIGHT;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('브라우저에서 카드 이미지를 만들 수 없습니다.');
  context.drawImage(image, 0, 0);
  return new Promise((resolve, reject) => {
    canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('PNG 저장에 실패했습니다.')), 'image/png');
  });
}

const crcTable = Uint32Array.from({length: 256}, (_, byte) => {
  let crc = byte;
  for (let bit = 0; bit < 8; bit++) crc = crc & 1 ? 0xedb88320 ^ (crc >>> 1) : crc >>> 1;
  return crc >>> 0;
});

function crc32(bytes) {
  let crc = 0xffffffff;
  for (const byte of bytes) crc = crcTable[(crc ^ byte) & 255] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

/** PNG files are already compressed. Store them verbatim in a UTF-8 ZIP. */
export async function zipCards(entries) {
  if (!entries.length || entries.length > 65535) throw new Error('내보낼 카드 수를 확인해 주세요.');
  const files = [], directory = [];
  let fileOffset = 0, directoryLength = 0;
  const now = new Date();
  const time = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
  const date = ((Math.max(1980, now.getFullYear()) - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
  for (const entry of entries) {
    if (!entry.name || /[\\/\x00-\x1f]/.test(entry.name) || entry.name === '..') throw new Error('PNG 파일 이름을 확인해 주세요.');
    const name = encoder.encode(entry.name);
    const data = new Uint8Array(await entry.blob.arrayBuffer());
    const crc = crc32(data);
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true);
    local.setUint16(4, 20, true);
    local.setUint16(6, 0x0800, true);
    local.setUint16(10, time, true);
    local.setUint16(12, date, true);
    local.setUint32(14, crc, true);
    local.setUint32(18, data.length, true);
    local.setUint32(22, data.length, true);
    local.setUint16(26, name.length, true);
    const central = new DataView(new ArrayBuffer(46));
    central.setUint32(0, 0x02014b50, true);
    central.setUint16(4, 20, true);
    new Uint8Array(central.buffer, 6, 24).set(new Uint8Array(local.buffer, 4, 24));
    central.setUint32(42, fileOffset, true);
    files.push(local.buffer, name, entry.blob);
    directory.push(central.buffer, name);
    directoryLength += 46 + name.length;
    fileOffset += 30 + name.length + data.length;
    if (fileOffset + directoryLength > 0xffffffff) throw new Error('ZIP 용량이 너무 큽니다.');
  }
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, entries.length, true);
  end.setUint16(10, entries.length, true);
  end.setUint32(12, directoryLength, true);
  end.setUint32(16, fileOffset, true);
  return new Blob([...files, ...directory, end.buffer], {type: 'application/zip'});
}

export function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
