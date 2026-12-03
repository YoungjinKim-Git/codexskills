'use strict';

const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const https = require('node:https');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const execute = promisify(execFile);

const MiB = 1024 * 1024;
const maxVideo = 512 * MiB;
const maxFrame = 15 * MiB;
const maxDuration = 2 * 3600;
const pngSignature = Buffer.from('89504e470d0a1a0a', 'hex');

function canonicalVideo(input) {
  const bad = () => new Error('YouTube의 공개 단일 영상 주소를 입력해 주세요. 지원 형식은 youtube.com/watch, youtube.com/shorts, youtu.be입니다.');
  if (typeof input !== 'string' || input.length > 2048) throw bad();
  let url;
  try { url = new URL(input); } catch { throw bad(); }
  if (url.protocol !== 'https:' || url.port || url.username || url.password) throw bad();
  let id;
  if (url.hostname === 'youtu.be') id = /^\/([\w-]{11})\/?$/.exec(url.pathname)?.[1];
  if (['youtube.com', 'www.youtube.com', 'm.youtube.com'].includes(url.hostname)) {
    if (url.pathname === '/watch' && url.searchParams.getAll('v').length === 1) id = url.searchParams.get('v');
    else id = /^\/shorts\/([\w-]{11})\/?$/.exec(url.pathname)?.[1];
  }
  if (!id || !/^[A-Za-z0-9_-]{11}$/.test(id)) throw bad();
  return { id, source: 'https://www.youtube.com/watch?v=' + id };
}

function seconds(value) {
  const bad = () => new Error('장면 시점은 0 이상의 초, 분:초 또는 시:분:초로 입력해 주세요. 최대 영상 길이는 2시간입니다.');
  if (typeof value !== 'number' && typeof value !== 'string') throw bad();
  const text = String(value).trim();
  if (!/^(?:\d{1,4}|(?:\d{1,3}:)?\d{1,3}:[0-5]\d)(?:\.\d{1,3})?$/.test(text)) throw bad();
  const parts = text.split(':').map(Number);
  if (parts.length === 3 && parts[1] >= 60) throw bad();
  const time = parts.reduce((sum, part) => sum * 60 + part, 0);
  if (time < 0 || time >= maxDuration) throw bad();
  return time;
}

async function tools() {
  const home = process.env.LOCALAPPDATA;
  if (!home || process.platform !== 'win32') throw new Error('프레임 추출에는 Windows PC의 Content HQ 미디어 도구가 필요합니다.');
  const folder = path.join(home, 'ContentHQPC', 'video-tools');
  const yt = path.join(folder, 'yt-dlp.exe'), ff = path.join(folder, 'ffmpeg.exe');
  try { await Promise.all([fs.access(yt), fs.access(ff)]); }
  catch { throw new Error('PC에서 content-hq-pc/setup-video-tools.ps1을 한 번 실행한 뒤 다시 시도해 주세요.'); }
  return { yt, ff };
}

function processOptions(folder, signal, maxBuffer, timeout) {
  const env = {};
  for (const name of ['SystemRoot', 'WINDIR', 'TEMP', 'TMP', 'LOCALAPPDATA']) {
    if (process.env[name]) env[name] = process.env[name];
  }
  env.Path = [path.dirname(process.execPath), path.join(env.SystemRoot || 'C:\\Windows', 'System32')].join(';');
  return { cwd: folder, signal, timeout, maxBuffer, encoding: 'buffer', windowsHide: true, shell: false, env };
}

function mediaURL(link) {
  let url;
  try { url = new URL(link); } catch { return null; }
  return url.protocol === 'https:' && !url.username && !url.password && !url.port &&
    /^(?:[a-z0-9-]+\.)+googlevideo\.com$/.test(url.hostname) && /^\/videoplayback(?:\/|$)/.test(url.pathname) ? url : null;
}

function manifestURL(link) {
  let url;
  try { url = new URL(link); } catch { return null; }
  if (url.protocol !== 'https:' || url.port || url.username || url.password) return null;
  const trusted = url.hostname === 'www.youtube.com' || /^(?:[a-z0-9-]+\.)+googlevideo\.com$/.test(url.hostname);
  return trusted && /^\/api\/manifest\/hls_playlist(?:\/|$)/.test(url.pathname) ? url : null;
}

function isHls(format) {
  return ['m3u8', 'm3u8_native'].includes(format.protocol);
}

async function videoInfo(yt, video, folder, signal, metadataOnly=false) {
  const args = ['--ignore-config', '--no-plugin-dirs', '--no-cache-dir', '--no-remote-components',
    '--no-js-runtimes', '--js-runtimes', 'node:' + process.execPath, '--no-playlist', '--no-cookies',
    '--socket-timeout', '15', '--retries', '1', '--extractor-retries', '1', '--no-progress', '--no-warnings',
    '--encoding', 'utf-8', '--simulate', '--dump-single-json', '-f', 'bestvideo/best', '--', video.source];
  let info;
  try {
    const { stdout } = await execute(yt, args, processOptions(folder, signal, 12 * MiB, 65000));
    info = JSON.parse(stdout.toString('utf8'));
  } catch {
    throw new Error('로그인 없이 공개 재생 형식을 확인하지 못했습니다. 영상 공개 상태와 네트워크를 확인하거나 직접 캡처한 사진을 사용해 주세요.');
  }
  if (info.id !== video.id || info.extractor_key !== 'Youtube' || info.availability !== 'public' ||
      Number(info.age_limit) >= 18 || !['not_live', 'was_live'].includes(info.live_status)) {
    throw new Error('공개 상태가 확인된 일반 영상과 종료된 공개 방송만 사용할 수 있습니다.');
  }
  if (!Number.isFinite(info.duration) || info.duration <= 0 || info.duration > maxDuration) throw new Error('재생 길이가 확인된 2시간 이내의 영상을 사용해 주세요.');
  if(metadataOnly){
    const stamp=/^(\d{4})(\d{2})(\d{2})$/.exec(info.upload_date||'');
    return {source:video.source,title:String(info.title||'').slice(0,250),issuer:String(info.channel||info.uploader||'').slice(0,150),
      date:stamp?stamp.slice(1).join('-'):'',description:String(info.description||'').slice(0,4800),
      chapters:(Array.isArray(info.chapters)?info.chapters:[]).slice(0,40).map(c=>({time:c?.start_time,title:String(c?.title||'').slice(0,100)}))};
  }
  const formats = (info.formats || []).filter(f => typeof f.vcodec === 'string' && f.vcodec !== 'none' &&
    f.protocol !== 'mhtml' && !f.has_drm && Number.isInteger(f.width) && Number.isInteger(f.height) && f.width > 0 && f.height > 0);
  const pixels = Math.max(0, ...formats.map(f => f.width * f.height));
  const highest = formats.filter(f => f.width * f.height === pixels && Math.max(f.width, f.height) <= 8192 && pixels <= 8192 * 4320 &&
    ((f.protocol === 'https' && mediaURL(f.url) && ['mp4', 'webm'].includes(f.ext) && (!f.filesize || f.filesize <= maxVideo)) ||
      (isHls(f) && manifestURL(f.url))));
  highest.sort((a, b) => (Number(b.tbr) || 0) - (Number(a.tbr) || 0));
  if (!highest.length) throw new Error('확인된 최고 해상도의 공개 원본 스트림을 지원 범위 안에서 확보할 수 없습니다. 원본에서 직접 캡처한 사진을 올려 주세요.');
  const direct = highest.filter(f => !isHls(f)), hls = highest.filter(isHls);
  const candidates = [direct[0], hls[0], direct[1], hls[1]].filter(Boolean);
  const title = String(info.title || video.id).replace(/[\x00-\x1f\x7f]/g, ' ').slice(0, 250);
  const chapters = (Array.isArray(info.chapters) ? info.chapters : []).slice(0, 500)
    .filter(c => Number.isFinite(c?.start_time) && Number.isFinite(c?.end_time) &&
      c.start_time >= 0 && c.start_time < c.end_time && c.end_time <= info.duration);
  return { title, credit:String(info.channel||info.uploader||'').trim().slice(0,150), duration: info.duration, chapters, headers: info.http_headers, candidates };
}

function requestHeaders(info, format) {
  const headers = { 'Accept-Encoding': 'identity' };
  const sourceHeaders = { ...info.headers, ...format.http_headers };
  for (const key of ['User-Agent', 'Accept-Language', 'Accept']) {
    const value = sourceHeaders[key];
    if (typeof value === 'string' && value.length <= 1024 && !/[\x00-\x1f\x7f]/.test(value)) headers[key] = value;
  }
  return headers;
}

async function getStream(link, validate, headers, signal) {
  for (let i = 0; i < 4; i++) {
    const url = validate(link);
    if (!url) throw new Error('승인된 YouTube 영상 서버에서 원본을 확인할 수 없습니다.');
    const response = await new Promise((resolve, reject) => {
      const request = https.get(url, { headers, signal, timeout: 18000 }, resolve);
      request.on('timeout', () => request.destroy(new Error('원본 영상 전송이 지연되었습니다.')));
      request.on('error', reject);
    });
    if ([301, 302, 303, 307, 308].includes(response.statusCode)) {
      response.destroy();
      if (!response.headers.location) break;
      link = new URL(response.headers.location, url).href;
      continue;
    }
    return response;
  }
  throw new Error('공개 영상 원본의 재생 주소를 확인할 수 없습니다.');
}

async function downloadVideo(info, destination, signal, budget) {
  const file = await fs.open(destination, 'wx');
  let received = 0, total = null;
  try {
    do {
      const end = Math.min(received + 8 * MiB, total ?? maxVideo) - 1;
      const response = await getStream(info.format.url, mediaURL, { ...info.headers, Range: 'bytes=' + received + '-' + end }, signal);
      try {
        let expected;
        if (response.statusCode === 206) {
          const range = /^bytes (\d+)-(\d+)\/(\d+)$/.exec(String(response.headers['content-range']));
          if (!range || Number(range[1]) !== received || Number(range[2]) < received || Number(range[2]) > end ||
              Number(range[2]) >= Number(range[3]) || (total !== null && total !== Number(range[3]))) throw new Error('영상 구간 응답을 확인할 수 없습니다.');
          total = Number(range[3]);
          expected = Number(range[2]) + 1;
        } else if (response.statusCode === 200 && received === 0) {
          const length = response.headers['content-length'];
          if (length && !/^[1-9]\d*$/.test(length)) throw new Error('올바른 원본 영상 크기를 확인할 수 없습니다.');
          total = length ? Number(length) : null;
          expected = total;
        } else {
          throw new Error('YouTube가 최고 해상도의 원본 전송을 허용하지 않았습니다. 공개 상태를 확인하거나 원본 사진을 올려 주세요.');
        }
        if (total !== null && (!Number.isSafeInteger(total) || total > maxVideo)) throw new Error('원본 영상이 512MB 한도를 초과합니다. 직접 캡처한 사진을 올려 주세요.');
        for await (const chunk of response) {
          budget.take(chunk.length);
          received += chunk.length;
          if (received > maxVideo || (expected !== null && received > expected)) throw new Error('원본 영상 크기가 허용 범위를 초과합니다.');
          await file.writeFile(chunk);
        }
        if (!received || (expected !== null && received !== expected)) throw new Error('원본 영상이 전부 수신되지 않았습니다. 다시 시도해 주세요.');
      } finally { response.destroy(); }
    } while (total !== null && received < total);
    if (info.format.filesize && received !== info.format.filesize) throw new Error('원본 크기와 다운로드한 크기가 달라 프레임 추출을 중단했습니다.');
  } finally { await file.close(); }
}

async function readPart(link, validate, headers, signal, limit, budget) {
  const response = await getStream(link, validate, headers, signal);
  try {
    if (response.statusCode !== 200) throw new Error('YouTube가 해당 해상도의 원본 영상 구간 전송을 허용하지 않았습니다. 직접 캡처한 사진을 올려 주세요.');
    const declared = Number(response.headers['content-length'] || 0);
    if (declared > limit) throw new Error('선택한 영상 구간의 전송 용량이 한도를 초과합니다.');
    const chunks = [];
    let length = 0;
    for await (const piece of response) {
      budget.take(piece.length);
      length += piece.length;
      if (length > limit) throw new Error('선택한 영상 구간의 전송 용량이 한도를 초과합니다.');
      chunks.push(piece);
    }
    if (!length || (declared && length !== declared)) throw new Error('영상 구간이 전부 수신되지 않았습니다.');
    return Buffer.concat(chunks, length);
  } finally { response.destroy(); }
}

function hlsSegments(content, base) {
  const invalid = () => new Error('최고 해상도 재생 목록이 암호화되어 있거나 지원하는 공개 영상 구간 형식이 아닙니다. 원본에서 직접 캡처한 사진을 올려 주세요.');
  const lines = content.split(/\r?\n/).map(line => line.trim());
  if (lines[0] !== '#EXTM3U' || !lines.includes('#EXT-X-ENDLIST')) throw invalid();
  let start = 0, duration = 0, init = null, discontinuity = false;
  const segments = [];
  const approved = value => {
    let url;
    try { url = new URL(value, base); } catch { throw invalid(); }
    if (!mediaURL(url.href)) throw invalid();
    return url.href;
  };
  for (const line of lines) {
    if (/^#EXT-X-(?:SESSION-KEY|BYTERANGE|GAP|STREAM-INF)/.test(line) || (line.startsWith('#EXT-X-KEY:') && line !== '#EXT-X-KEY:METHOD=NONE')) throw invalid();
    if (line.startsWith('#EXTINF:')) {
      duration = Number(line.slice(8).split(',', 1)[0]);
      if (!Number.isFinite(duration) || duration <= 0 || duration > 120) throw invalid();
    } else if (line.startsWith('#EXT-X-MAP:')) {
      const match = /^#EXT-X-MAP:URI="([^"]+)"$/.exec(line);
      if (!match) throw invalid();
      init = approved(match[1]);
    } else if (line === '#EXT-X-DISCONTINUITY') {
      discontinuity = true;
    } else if (line && !line.startsWith('#')) {
      if (!duration || segments.length >= 20000) throw invalid();
      segments.push({ url: approved(line), init, start, duration, discontinuity });
      start += duration;
      duration = 0;
      discontinuity = false;
    }
  }
  if (!segments.length) throw invalid();
  return segments;
}

async function prepareHls(info, times, folder, signal, budget) {
  const playlist = await readPart(info.format.url, manifestURL, info.headers, signal, 4 * MiB, budget);
  const segments = hlsSegments(playlist.toString('utf8'), info.format.url);
  const cached = new Map(), sources = new Map();
  let received = playlist.length;
  async function localPart(url, extension) {
    if (cached.has(url)) return cached.get(url);
    const name = 'part-' + cached.size + extension;
    const data = await readPart(url, mediaURL, info.headers, signal, Math.min(96 * MiB, maxVideo - received), budget);
    received += data.length;
    await fs.writeFile(path.join(folder, name), data, { flag: 'wx' });
    cached.set(url, name);
    return name;
  }
  for (const time of new Set(times)) {
    const index = segments.findIndex(s => time < s.start + s.duration);
    if (index < 0) throw new Error(time + '초가 원본 재생 목록의 마지막 장면을 벗어납니다.');
    const group = segments.slice(index, index + 2);
    const lines = ['#EXTM3U', '#EXT-X-VERSION:7', '#EXT-X-TARGETDURATION:' + Math.ceil(Math.max(...group.map(s => s.duration)))];
    let lastInit;
    for (const segment of group) {
      if (segment.discontinuity) lines.push('#EXT-X-DISCONTINUITY');
      if (segment.init && segment.init !== lastInit) {
        lines.push('#EXT-X-MAP:URI="' + await localPart(segment.init, '.mp4') + '"');
        lastInit = segment.init;
      }
      lines.push('#EXTINF:' + segment.duration + ',', await localPart(segment.url, segment.init ? '.m4s' : '.ts'));
    }
    const file = path.join(folder, 'scene-' + sources.size + '.m3u8');
    await fs.writeFile(file, lines.concat('#EXT-X-ENDLIST', '').join('\n'), { flag: 'wx' });
    sources.set(time, { file, seek: Number((time - segments[index].start).toFixed(6)) });
  }
  return sources;
}

async function capture(ff, file, format, time, seek, folder, signal) {
  const args = ['-hide_banner', '-nostdin', '-loglevel', 'error', '-protocol_whitelist', 'file,pipe',
    ...(isHls(format) ? ['-f', 'hls', '-allowed_extensions', 'ts,m4s,mp4'] : ['-ss', String(seek), '-f', format.ext === 'mp4' ? 'mov' : 'matroska']),
    '-threads', '2', '-i', file, ...(isHls(format) ? ['-ss', String(seek)] : []),
    '-map', '0:v:0', '-frames:v', '1', '-an', '-sn', '-dn', '-threads', '2', '-c:v', 'png', '-f', 'image2pipe', 'pipe:1'];
  let bytes;
  try { ({ stdout: bytes } = await execute(ff, args, processOptions(folder, signal, maxFrame, 30000))); }
  catch { throw new Error(time + '초 장면을 15MB 이하 PNG로 추출하지 못했습니다. 다른 시점을 선택하거나 직접 캡처한 사진을 올려 주세요.'); }
  if (bytes.length < 24 || !bytes.subarray(0, 8).equals(pngSignature) || bytes.toString('ascii', 12, 16) !== 'IHDR') throw new Error(time + '초에 실제 프레임이 없습니다. 영상 끝보다 앞선 시점을 선택해 주세요.');
  const width = bytes.readUInt32BE(16), height = bytes.readUInt32BE(20);
  if (!((width === format.width && height === format.height) || (width === format.height && height === format.width))) {
    throw new Error('추출된 PNG와 원본 재생 형식의 해상도가 달라 해당 장면을 사용하지 않았습니다.');
  }
  return { bytes, mime: 'image/png', width, height, time };
}

function candidateTimes(info, count, nearTime) {
  const fps = Number(info.candidates[0]?.fps) > 0 ? Math.min(120, info.candidates[0].fps) : 25;
  const lastFrame = Math.max(0, Math.floor(info.duration * fps) - 1);
  const chapterCenters = info.chapters.map(c => (c.start_time + c.end_time) / 2);
  const result = new Set();
  if(Number.isFinite(nearTime)){
    for(const delta of [-0.5,0.5,-1.5,1.5]){
      const frame=Math.floor((nearTime+delta)*fps);
      if(frame>=0 && frame<=lastFrame)result.add(Math.floor(frame/fps*1000)/1000);
    }
  }
  for (let i = 0; i < count; i++) {
    const window = info.duration / count;
    const center = (i + 0.5) * window;
    const nearby = chapterCenters.filter(t => Math.abs(t - center) <= window * 0.38);
    nearby.sort((a, b) => Math.abs(a - center) - Math.abs(b - center));
    const frame = Math.min(lastFrame, Math.floor((nearby[0] ?? center) * fps));
    result.add(Math.floor(frame / fps * 1000) / 1000);
  }
  return [...result].slice(0,12);
}

async function extractFrames(url, chooseTimes) {
  const video = canonicalVideo(url);
  const { yt, ff } = await tools();
  const folder = await fs.mkdtemp(path.join(os.tmpdir(), 'content-hq-frames-'));
  const signal = AbortSignal.timeout(240000);
  try {
    const info = await videoInfo(yt, video, folder, signal);
    const timestamps = chooseTimes(info);
    if (timestamps.some(time => time >= info.duration)) throw new Error('입력한 시점이 영상 재생 시간(' + info.duration + '초)을 벗어납니다. 시점을 수정해 주세요.');
    const budget = {
      remaining: maxVideo,
      take(length) {
        this.remaining -= length;
        if (this.remaining < 0) throw new Error('원본 영상 전송이 512MB 한도를 초과했습니다. 직접 캡처한 사진을 올려 주세요.');
      }
    };
    let sources, format, lastError;
    for (const candidate of info.candidates) {
      const stage = await fs.mkdtemp(path.join(folder, 'stream-'));
      const stream = { format: candidate, headers: requestHeaders(info, candidate) };
      try {
        if (isHls(candidate)) sources = await prepareHls(stream, timestamps, stage, signal, budget);
        else {
          const file = path.join(stage, 'video.' + candidate.ext);
          await downloadVideo(stream, file, signal, budget);
          sources = new Map(timestamps.map(time => [time, { file, seek: time }]));
        }
        format = candidate;
        break;
      } catch (error) {
        lastError = error;
        if (signal.aborted || budget.remaining <= 0) throw error;
        await fs.rm(stage, { recursive: true, force: true });
      }
    }
    if (!sources) throw lastError;
    const frames = new Map();
    let bytes = 0;
    for (const time of new Set(timestamps)) {
      const { file, seek } = sources.get(time);
      const frame = await capture(ff, file, format, time, seek, folder, signal);
      bytes += frame.bytes.length;
      if (bytes > 96 * MiB) throw new Error('선택한 장면이 총 96MB를 초과합니다. 장면 수를 줄여 주세요.');
      frames.set(time, { ...frame, source: video.source, title: info.title, credit:info.credit });
    }
    return timestamps.map(time => frames.get(time));
  } catch (error) {
    if (signal.aborted) throw new Error('원본 확인과 프레임 추출이 4분을 초과했습니다. 짧은 공개 영상이나 직접 캡처한 사진을 사용해 주세요.');
    if (error.code && typeof error.code === 'string') throw new Error('영상 원본을 전송하거나 저장하지 못했습니다. PC 네트워크와 저장 공간을 확인해 주세요.');
    throw error;
  } finally {
    await fs.rm(folder, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
  }
}

async function getVideoFrames(url, times) {
  if (!Array.isArray(times) || !times.length || times.length > 12) throw new Error('프레임 시점을 1~12개 입력해 주세요.');
  const timestamps = times.map(seconds);
  return extractFrames(url, () => timestamps);
}

async function getVideoFrameCandidates(url, count, nearTime) {
  if (!Number.isInteger(count) || count < 1 || count > 12) throw new Error('자동 프레임 후보 수는 1~12개로 정해 주세요.');
  return extractFrames(url, info => candidateTimes(info, count, nearTime));
}

async function readVideoBrief(url,workspace) {
  const video=canonicalVideo(url), {yt}=await tools();
  await fs.mkdir(workspace,{recursive:true});
  return videoInfo(yt,video,workspace,AbortSignal.timeout(65000),true);
}
module.exports = { getVideoFrames, getVideoFrameCandidates,readVideoBrief };
