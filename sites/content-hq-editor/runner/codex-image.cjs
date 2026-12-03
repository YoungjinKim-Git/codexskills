'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { spawn } = require('node:child_process');
const { StringDecoder } = require('node:string_decoder');

const limit = 15 * 1024 * 1024;
const idPattern = /^[a-zA-Z0-9_-]{1,128}$/;
const instructions = '카드뉴스용 설명 이미지 한 장을 생성한다. Code Mode에서는 functions.exec 안에서 await tools.image_gen__imagegen({prompt: 장면설명, transparent_background:false})를 호출하고, 완료된 반환값을 generatedImage(result)로 전달한다. 실행 중인 셀은 functions.wait로 완료까지 기다린다. 같은 장을 다시 생성하지 않는다. 내장 이미지 도구가 직접 제공되는 환경에서는 해당 도구를 사용한다. 글자·워터마크를 넣지 않는다. 파일 시스템, 셸, 외부 서비스와 다른 도구는 사용하지 않는다. 이미지 대신 파일 경로나 링크를 답하지 않는다.';
const requiredFeatures = ['image_generation', 'code_mode', 'code_mode_host'];
const disabled = ['shell_tool', 'unified_exec', 'apps', 'plugins', 'hooks',
  'computer_use', 'multi_agent', 'multi_agent_v2', 'artifact', 'memories', 'sleep_tool', 'tool_suggest'];

async function cliPath() {
  if (process.env.HQ_CODEX_EXE && path.isAbsolute(process.env.HQ_CODEX_EXE)) return process.env.HQ_CODEX_EXE;
  if (process.platform !== 'win32') throw new Error('로그인한 Codex 실행 파일 경로가 필요합니다.');
  const base = path.join(process.env.LOCALAPPDATA || '', 'OpenAI', 'Codex', 'bin');
  const installs = await fs.readdir(base, { withFileTypes: true });
  const candidates = [];
  for (const dir of installs.filter(d => d.isDirectory())) {
    const file = path.join(base, dir.name, 'codex.exe');
    try { candidates.push({ file, mtime: (await fs.stat(file)).mtimeMs }); } catch { /* partial install */ }
  }
  candidates.sort((a, b) => b.mtime - a.mtime);
  if (!candidates.length) throw new Error('이 PC에서 Codex 실행 파일을 찾을 수 없습니다.');
  return candidates[0].file;
}

function sessionEnvironment(expectedHome) {
  const env = {};
  // Keep the desktop credential store and platform runtime, without provider keys, proxies or owner secrets.
  for (const key of ['SystemRoot', 'WINDIR', 'USERPROFILE', 'HOME', 'HOMEDRIVE', 'HOMEPATH', 'LOCALAPPDATA',
    'APPDATA', 'TEMP', 'TMP', 'TMPDIR', 'PATH', 'PATHEXT', 'COMSPEC', 'CODEX_HOME', 'LANG', 'LC_ALL']) {
    if (process.env[key]) env[key] = process.env[key];
  }
  env.CODEX_HOME = expectedHome;
  return env;
}

function imageInfo(bytes) {
  if (!Buffer.isBuffer(bytes) || bytes.length < 32 || bytes.length > limit) throw new Error('생성된 이미지 크기를 확인하지 못했습니다.');
  let mime, width = 0, height = 0;
  if (bytes.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex')) &&
      bytes.toString('ascii', 12, 16) === 'IHDR' &&
      bytes.toString('ascii', bytes.length - 8, bytes.length - 4) === 'IEND') {
    mime = 'image/png';
    width = bytes.readUInt32BE(16); height = bytes.readUInt32BE(20);
  } else if (bytes.readUInt16BE(0) === 0xffd8 && bytes.readUInt16BE(bytes.length - 2) === 0xffd9) {
    mime = 'image/jpeg';
    for (let pos = 2; pos + 8 < bytes.length && bytes[pos] === 255;) {
      if (bytes[pos + 1] === 255) { pos++; continue; }
      const marker = bytes[pos + 1], length = bytes.readUInt16BE(pos + 2);
      if (length < 2 || pos + 2 + length > bytes.length || marker === 218) break;
      if ([192, 193, 194, 195, 197, 198, 199, 201, 202, 203, 205, 206, 207].includes(marker)) {
        height = bytes.readUInt16BE(pos + 5); width = bytes.readUInt16BE(pos + 7); break;
      }
      pos += 2 + length;
    }
  } else if (bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP') {
    mime = 'image/webp';
    const chunk = bytes.toString('ascii', 12, 16);
    if (chunk === 'VP8X') { width = 1 + bytes.readUIntLE(24, 3); height = 1 + bytes.readUIntLE(27, 3); }
    if (chunk === 'VP8 ' && bytes[23] === 157 && bytes[24] === 1 && bytes[25] === 42) {
      width = bytes.readUInt16LE(26) & 16383; height = bytes.readUInt16LE(28) & 16383;
    }
    if (chunk === 'VP8L' && bytes[20] === 47) {
      const bits = bytes.readUInt32LE(21);
      width = (bits & 16383) + 1; height = ((bits >>> 14) & 16383) + 1;
    }
  }
  if (!mime || width < 1 || height < 1 || width > 8192 || height > 8192 || width * height > 36000000) {
    throw new Error('Codex가 반환한 이미지의 형식이나 해상도를 확인할 수 없습니다.');
  }
  return { bytes, mime, width, height };
}

function below(root, file) {
  const rel = path.relative(root, file);
  return !!rel && rel !== '..' && !rel.startsWith('..' + path.sep) && !path.isAbsolute(rel);
}

function localPath(value) {
  if (typeof value !== 'string') return null;
  const name = value.replace(/^\\\\\?\\(?=[a-z]:[\\/])/i, '');
  return path.isAbsolute(name) && !/^(?:\\\\|\/\/)/.test(name) ? name : null;
}

async function materialize({ item, home, thread, session, folder, startedAt }) {
  if (item.failure?.type === 'usageLimitExceeded') throw new Error('현재 ChatGPT 계정의 이미지 생성 한도에 도달했습니다.');
  if (item.status !== 'completed' || item.failure) throw new Error('Codex 내장 이미지 생성이 완료되지 않았습니다.');
  if (typeof item.result === 'string' && item.result) {
    const data = item.result.replace(/^data:image\/(?:png|jpeg|webp);base64,/i, '');
    if (data.length <= 4 * Math.ceil(limit / 3) && data.length % 4 === 0 && /^[A-Za-z0-9+/]+={0,2}$/.test(data)) {
      return imageInfo(Buffer.from(data, 'base64'));
    }
  }
  const savedPath = localPath(item.savedPath);
  if (!savedPath) {
    throw new Error('이 생성 작업에 연결된 로컬 이미지 파일을 Codex가 반환하지 않았습니다.');
  }
  const homePath = await fs.realpath(home);
  const roots = [folder, path.join(homePath, 'generated_images', thread)];
  if (session) roots.push(path.join(homePath, 'generated_images', session));
  const target = await fs.realpath(savedPath);
  if (!roots.some(root => below(root, target))) throw new Error('생성 파일이 이번 요청의 보관 폴더 밖에 있습니다.');
  const handle = await fs.open(target, 'r');
  try {
    const stat = await handle.stat();
    if (!stat.isFile() || stat.mtimeMs < startedAt - 3000 || stat.size < 32 || stat.size > limit) {
      throw new Error('이번 요청에서 생성한 15MB 이하의 파일을 확인할 수 없습니다.');
    }
    const bytes = Buffer.alloc(stat.size);
    let offset = 0;
    while (offset < bytes.length) {
      const { bytesRead } = await handle.read(bytes, offset, bytes.length - offset, offset);
      if (!bytesRead) throw new Error('이미지 파일을 전부 읽지 못했습니다.');
      offset += bytesRead;
    }
    return imageInfo(bytes);
  } finally { await handle.close(); }
}

function protocol(child, folder, prompt, startedAt, expectedHome) {
  return new Promise((resolve, reject) => {
    const decoder = new StringDecoder('utf8');
    let partial = '', total = 0, done = false, home, thread, session, turn, item, toolImage, toolError, pending = [], phase = 1;
    const finish = (error, result) => {
      if (done) return;
      done = true;
      clearTimeout(deadline);
      if (error) {
        if (thread && turn && child.stdin.writable) {
          child.stdin.write(JSON.stringify({ id: 7, method: 'turn/interrupt', params: { threadId: thread, turnId: turn } }) + '\n');
        }
        reject(error);
      }
      else resolve(result);
    };
    const deadline = setTimeout(() => finish(new Error('Codex 이미지 생성이 6분 안에 완료되지 않았습니다.')), 6 * 60000);
    function write(data) {
      if (!done) child.stdin.write(JSON.stringify(data) + '\n');
    }
    function request(id, method, params) {
      phase = id;
      write({ id, method, params });
    }
    function acceptItem(current) {
      if (current?.type === 'functionCallOutput') {
        const wrapper = ['exec', 'wait'].includes(current.name) && (!current.namespace || current.namespace === 'functions');
        const generator = current.name === 'imagegen' && current.namespace === 'image_gen';
        if (!wrapper && !generator) throw new Error('이미지 생성 외의 도구가 요청되어 작업을 중단했습니다.');
        const output = Array.isArray(current.output) ? current.output : [{ type: 'input_text', text: current.output }];
        for (const part of output) {
          if (part.type === 'input_image' && /^data:image\/(?:png|jpeg|webp);base64,/i.test(part.image_url || '')) {
            if (toolImage && toolImage.result !== part.image_url) throw new Error('Codex가 한 요청에서 여러 이미지를 반환했습니다.');
            toolImage = { status: 'completed', result: part.image_url };
          }
          if (part.type === 'input_text' && /code.mode host is disabled|code.mode host.*(?:unavailable|not found)/i.test(part.text || '')) {
            toolError = '로컬 Codex의 이미지 도구 실행기(Code Mode)를 사용할 수 없습니다.';
          }
        }
        return;
      }
      if (!current || current.type !== 'imageGeneration') return;
      if (typeof current.id !== 'string' || !current.id) throw new Error('생성 이미지 식별자를 확인하지 못했습니다.');
      if (item && item.id !== current.id) throw new Error('Codex가 한 요청에서 여러 이미지를 반환했습니다. 이미지 한 장으로 다시 요청해 주세요.');
      if (!item || current.failure || current.result || current.savedPath) item = current;
    }
    function notification(m) {
      const p = m.params;
      if (!p || !thread || p.threadId !== thread) return;
      if (!['item/started', 'item/completed', 'turn/completed', 'error'].includes(m.method)) return;
      if (!turn) {
        if (pending.length >= 64) throw new Error('Codex 턴 시작을 확인하지 못했습니다.');
        pending.push(m);
        return;
      }
      const id = m.method === 'turn/completed' ? p.turn?.id : p.turnId;
      if (id !== turn) return;
      if (m.method === 'error' && !p.willRetry) throw new Error('Codex 내장 이미지 생성 중 오류가 발생했습니다.');
      if (m.method === 'item/started' || m.method === 'item/completed') {
        if (!['imageGeneration', 'functionCallOutput', 'userMessage', 'agentMessage', 'reasoning', 'plan', 'contextCompaction'].includes(p.item?.type)) {
          throw new Error('이미지 생성 외의 도구가 요청되어 작업을 중단했습니다.');
        }
        if (m.method === 'item/completed') acceptItem(p.item);
      }
      if (m.method === 'turn/completed') {
        for (const entry of p.turn.items || []) acceptItem(entry);
        if (item?.failure?.type === 'usageLimitExceeded') throw new Error('현재 ChatGPT 계정의 이미지 생성 한도에 도달했습니다.');
        if (p.turn.status !== 'completed') throw new Error(toolError || 'Codex 이미지 생성 요청이 완료되기 전에 종료됐습니다.');
        if (item?.status === 'completed' && !item.failure && !item.result && !item.savedPath && toolImage) item = toolImage;
        if (!item && !toolImage) throw new Error(toolError || 'Codex가 이번 작업의 완료된 이미지 결과를 반환하지 않았습니다.');
        finish(null, { item: item || toolImage, home, thread, session, folder, startedAt });
      }
    }
    function receive(m) {
      if (m.method && Object.hasOwn(m, 'id')) {
        write({ id: m.id, error: { code: -32601, message: 'This client only accepts built-in image generation.' } });
        throw new Error('이미지 생성에 추가 권한이나 외부 도구가 필요해 중단했습니다.');
      }
      if (m.method) { notification(m); return; }
      if (m.id !== phase) return;
      if (m.error || !m.result) throw new Error('설치된 Codex가 이미지 생성 연결 요청을 처리하지 못했습니다.');
      const r = m.result;
      if (phase === 1) {
        home = localPath(r.codexHome);
        if (!home || path.relative(localPath(expectedHome) || expectedHome, home) !== '') {
          throw new Error('현재 PC의 로그인된 Codex 저장소를 확인하지 못했습니다.');
        }
        write({ method: 'initialized' });
        request(2, 'config/read', { cwd: folder, includeLayers: false });
      } else if (phase === 2) {
        const c = r.config;
        if (!c || c.model_provider !== 'openai' || c.forced_login_method !== 'chatgpt' || c.web_search !== 'disabled' ||
            c.sandbox_mode !== 'read-only' || c.approval_policy !== 'never' || requiredFeatures.some(flag => c.features?.[flag] !== true) ||
            disabled.some(flag => c.features?.[flag] !== false) || c.model_providers?.openai ||
            (c.chatgpt_base_url && !/^https:\/\/(?:chatgpt\.com|chat\.openai\.com)(?:\/|$)/.test(c.chatgpt_base_url))) {
          throw new Error('ChatGPT 로그인 전용 읽기 권한과 도구 설정을 확인하지 못했습니다.');
        }
        const enabled = Object.entries(c.mcp_servers || {}).filter(([, value]) => value?.enabled !== false).map(([name]) => name);
        if (enabled.length) {
          if (!enabled.every(name => /^[A-Za-z0-9_-]{1,128}$/.test(name)) || enabled.join('').length > 10000) {
            throw new Error('등록된 외부 도구를 이번 이미지 생성에서 비활성화하지 못했습니다.');
          }
          finish(null, { disableServers: enabled });
          return;
        }
        request(3, 'account/read', { refreshToken: false });
      } else if (phase === 3) {
        if (r.account?.type !== 'chatgpt') throw new Error('Codex 데스크톱에서 ChatGPT 계정으로 로그인한 뒤 다시 시도해 주세요.');
        request(8, 'modelProvider/capabilities/read', {});
      } else if (phase === 8) {
        if (r.imageGeneration !== true) throw new Error('현재 Codex 연결에서 이미지 생성 기능을 사용할 수 없습니다.');
        request(4, 'thread/start', { cwd: folder, modelProvider: 'openai', allowProviderModelFallback: false,
          ephemeral: true, sandbox: 'read-only', approvalPolicy: 'never', environments: [], dynamicTools: [],
          selectedCapabilityRoots: [], baseInstructions: instructions, developerInstructions: instructions });
      } else if (phase === 4) {
        if (!idPattern.test(r.thread?.id || '') || r.thread.ephemeral !== true || r.sandbox?.type !== 'readOnly' ||
            r.sandbox.networkAccess === true || r.approvalPolicy !== 'never' || r.modelProvider !== 'openai') {
          throw new Error('요청별 읽기 전용 Codex 세션을 확인하지 못했습니다.');
        }
        thread = r.thread.id;
        session = typeof r.thread.sessionId === 'string' && idPattern.test(r.thread.sessionId) ? r.thread.sessionId : undefined;
        request(5, 'turn/start', { threadId: thread, approvalPolicy: 'never', environments: [],
          sandboxPolicy: { type: 'readOnly', networkAccess: false }, input: [{ type: 'text', text: '다음 설명으로 이미지 한 장을 생성해 주세요.\n\n' + prompt }] });
      } else if (phase === 5) {
        if (!idPattern.test(r.turn?.id || '')) throw new Error('Codex 이미지 생성 턴을 확인하지 못했습니다.');
        turn = r.turn.id;
        phase = 6;
        const waiting = pending;
        pending = [];
        waiting.forEach(notification);
      }
    }
    child.stdout.on('data', chunk => {
      if (done) return;
      try {
        total += chunk.length;
        if (total > 100 * 1024 * 1024) throw new Error('Codex 응답 크기가 한도를 초과했습니다.');
        partial += decoder.write(chunk);
        let newline;
        while ((newline = partial.indexOf('\n')) !== -1 && !done) {
          if (newline > 24 * 1024 * 1024) throw new Error('Codex 이미지 이벤트가 너무 큽니다.');
          const line = partial.slice(0, newline).trim();
          partial = partial.slice(newline + 1);
          if (line) receive(JSON.parse(line));
        }
        if (partial.length > 24 * 1024 * 1024) throw new Error('Codex 이미지 이벤트가 너무 큽니다.');
      } catch (error) { finish(error instanceof SyntaxError ? new Error('Codex 이미지 이벤트를 읽지 못했습니다.') : error); }
    });
    child.stderr.resume();
    child.on('error', () => finish(new Error('로컬 Codex 이미지 생성 프로세스를 열지 못했습니다.')));
    child.stdin.on('error', () => finish(new Error('로컬 Codex 연결이 종료되었습니다.')));
    child.on('close', () => finish(new Error('이미지 생성 완료 전에 Codex 연결이 종료되었습니다.')));
    request(1, 'initialize', { clientInfo: { name: 'content-hq-images', title: 'Content HQ', version: '1' },
      capabilities: { experimentalApi: true } });
  });
}

async function runIsolated(executable, folder, prompt, startedAt, expectedHome, servers) {
  const args = ['app-server', '--listen', 'stdio://', '--enable', 'skip_host_skill_discovery'];
  for (const flag of requiredFeatures) args.push('--enable', flag);
  for (const flag of disabled) args.push('--disable', flag);
  for (const setting of ['forced_login_method="chatgpt"', 'model_provider="openai"', 'web_search="disabled"',
    'approval_policy="never"', 'sandbox_mode="read-only"', 'mcp_servers={}', 'model_providers={}', 'analytics.enabled=false']) args.push('-c', setting);
  // Empty TOML tables merge with the desktop profile. Explicit per-server false overrides survive that merge.
  for (const name of servers) args.push('-c', 'mcp_servers.' + name + '.enabled=false');
  const child = spawn(executable, args, { cwd: folder, env: sessionEnvironment(expectedHome), windowsHide: true, shell: false, stdio: 'pipe' });
  try {
    return await protocol(child, folder, prompt, startedAt, expectedHome);
  } finally {
    const closed = new Promise(resolve => {
      const timer = setTimeout(resolve, 1500);
      child.once('close', () => { clearTimeout(timer); resolve(); });
      if (child.exitCode != null || child.signalCode != null) { clearTimeout(timer); resolve(); }
    });
    child.stdin.end();
    child.kill();
    await closed;
  }
}

async function generateIllustration({ workspace, prompt }) {
  if (typeof workspace !== 'string' || !path.isAbsolute(workspace) || typeof prompt !== 'string' || !prompt.trim() || prompt.length > 6000) {
    throw new Error('작업 폴더와 6,000자 이내 이미지 설명이 필요합니다.');
  }
  const executable = await cliPath();
  await fs.mkdir(workspace, { recursive: true });
  const folder = await fs.mkdtemp(path.join(await fs.realpath(workspace), 'hq-img-'));
  const startedAt = Date.now();
  const expectedHome = process.env.CODEX_HOME || path.join(os.homedir(), '.codex');
  try {
    let result = await runIsolated(executable, folder, prompt.trim(), startedAt, expectedHome, []);
    if (result.disableServers) result = await runIsolated(executable, folder, prompt.trim(), startedAt, expectedHome, result.disableServers);
    if (result.disableServers) throw new Error('PC 설정에서 외부 도구 격리를 확인하지 못했습니다.');
    try { return await materialize(result); }
    catch (err) {
      if (typeof err.code === 'string') throw new Error('Codex가 반환한 이번 생성 파일을 열 수 없습니다.');
      throw err;
    }
  } finally {
    await fs.rm(folder, { recursive: true, force: true, maxRetries: 3, retryDelay: 150 });
  }
}

module.exports = { generateIllustration };
