import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { promisify, stripVTControlCharacters } from 'node:util';
import { normalizeQwenLocalModel, sameQwenLocalModel } from '../shared/qwen-local-model.mjs';

const localKey = 'acedia-local';
const runFile = promisify(execFile);
export const QWEN_AUTO_START_ACTIVATION_TIMEOUT_MS = 58_000;

export async function probeQwenLocalModel(value, fetchImpl = fetch) {
  const config = normalizeQwenLocalModel(value);
  if (!config) return { ready: false, reason: 'invalid-settings' };
  let response;
  try {
    response = await fetchImpl(config.baseUrl + '/models', {
      headers: { Accept: 'application/json', Authorization: 'Bearer ' + localKey },
      redirect: 'error', signal: AbortSignal.timeout(3500),
    });
  } catch (error) {
    return { ready: false, reason: 'unreachable',
      ...(error?.cause?.code === 'ECONNREFUSED' ? { connectionRefused: true } : {}) };
  }
  if (!response.ok) {
    await response.body?.cancel();
    return { ready: false, reason: 'http-error', statusCode: response.status };
  }
  let catalog;
  try { catalog = await response.json(); } catch { return { ready: false, reason: 'invalid-model-list' }; }
  if (!Array.isArray(catalog?.data)) return { ready: false, reason: 'invalid-model-list' };
  const models = catalog.data.map(item => item?.id).filter(id => typeof id === 'string' && id.length <= 256);
  const ready = models.includes(config.model);
  return { ready, reason: ready ? 'ready' : 'model-not-found', models: models.slice(0, 100) };
}

function isLocalWindowsFile(value, suffix) {
  return typeof value === 'string' && value.length <= 4096
    && /^[a-z]:[\\/][^:\x00-\x1f"]+$/i.test(value) && value.toLowerCase().endsWith(suffix);
}

function readStartupRegistration(file) {
  let raw;
  try {
    raw = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw new Error('Qwen 서버 자동 시작 설정 파일을 읽을 수 없습니다.');
  }
  const model = normalizeQwenLocalModel(raw?.connection);
  if (!model || Object.keys(raw).some(key => !['connection', 'powerShellPath', 'scriptPath'].includes(key))
    || !isLocalWindowsFile(raw.scriptPath, '.ps1') || !isLocalWindowsFile(raw.powerShellPath, '.exe')
    || path.win32.basename(raw.powerShellPath).toLowerCase() !== 'pwsh.exe') {
    throw new Error('Qwen 서버 자동 시작 설정의 연결 정보와 PowerShell 경로를 확인하세요.');
  }
  return { ...raw, connection: model };
}

async function runStartupScript({ powerShellPath, scriptPath }) {
  if (!fs.statSync(scriptPath, { throwIfNoEntry: false })?.isFile()) {
    throw new Error(`Qwen 서버 시작 스크립트를 찾을 수 없습니다. ${scriptPath}`);
  }
  try {
    await runFile(powerShellPath, ['-NoLogo', '-NoProfile', '-NonInteractive', '-File', scriptPath], {
      cwd: path.win32.dirname(scriptPath), shell: false, windowsHide: true,
      encoding: 'utf8', timeout: 50_000, maxBuffer: 128 * 1024,
    });
  } catch (error) {
    if (error.killed) throw new Error('Qwen 로컬 서버 시작 시간이 초과되었습니다.');
    const detail = stripVTControlCharacters(error.stderr || '').replace(/[\x00-\x1f\x7f]+/g, ' ').trim().slice(-320);
    throw new Error(`Qwen 로컬 서버 시작 실패 (${error.code || 'script-error'})${detail ? ' · ' + detail : ''}`);
  }
}

// The exact connection is registered on this Windows host. Session launch
// requests and workspace imports never supply a script or process arguments.
export function createQwenLocalModelStartup({ file, platform = process.platform,
  probe = probeQwenLocalModel, run = runStartupScript }) {
  const starting = new Map();
  const registrationFor = config => {
    if (platform !== 'win32') return null;
    const registration = readStartupRegistration(file);
    return registration && sameQwenLocalModel(registration.connection, config) ? registration : null;
  };
  return {
    configured(config) {
      try { return Boolean(registrationFor(config)); } catch { return false; }
    },
    async ensure(config) {
      const identity = JSON.stringify([config.baseUrl, config.model]);
      if (starting.has(identity)) return starting.get(identity);
      const pending = (async () => {
        const status = await probe(config);
        if (status.ready || !status.connectionRefused) return status;
        const registration = registrationFor(config);
        if (!registration) return status;
        let startupError;
        try { await run(registration); } catch (error) { startupError = error; }
        const after = await probe(config);
        if (!after.ready && startupError) throw startupError;
        return after;
      })().finally(() => starting.delete(identity));
      starting.set(identity, pending);
      return pending;
    },
  };
}

export function qwenLocalModelLaunchArgs(config, environment) {
  // Use the explicitly selected loopback provider and a placeholder key.
  // Inherited cloud credentials, proxies and auxiliary models must not take over.
  for (const key of Object.keys(environment)) {
    if (/^(?:openai_(?:api_key|base_url|model)|(?:https?|all|no)_proxy|qwen_code_models_dev)$/i.test(key)) delete environment[key];
  }
  environment.NO_PROXY = '*';
  environment.QWEN_CODE_MODELS_DEV = '0';
  return ['--auth-type=openai', '--openai-api-key=' + localKey, '--openai-base-url=' + config.baseUrl,
    '--model=' + config.model, '--advisor=off', '--telemetry=false'];
}
