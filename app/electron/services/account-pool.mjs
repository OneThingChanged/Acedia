import fs from 'node:fs';
import { accountLoginError, browserLoginUrl } from './account-login.mjs';
import path from 'node:path';
import http from 'node:http';
import { randomUUID, randomBytes, createHmac, createHash, timingSafeEqual } from 'node:crypto';
import { WebSocketServer } from 'ws';
import { StringDecoder } from 'node:string_decoder';
import { AccountPoolRpc } from './account-pool-rpc.mjs';
import { AccountPoolSession } from './account-pool-session.mjs';
import { CodexRequestBodyBudget, readCodexRequestBody } from './codex-request-body.mjs';
import { CODEX_PAYLOAD_BYTES, CODEX_TOOL_UPLOAD_BYTES } from './codex-transport-limits.mjs';
import { mergeCodexRateLimits } from './codex-usage.mjs';
import { readCodexModels } from '../shared/session-model.mjs';
import { codexQuotaInfo } from '../shared/codex-quota.mjs';

const fail = (message, status = 400) => Object.assign(new Error(message), { status });
function retryAfterAt(value, now) {
  if (value && /^\d+$/.test(value)) {
    const retryAt = now + Number(value) * 1000;
    if (Number.isFinite(retryAt) && retryAt > now && retryAt <= 8.64e15) return retryAt;
  }
  if (value && !/^\d+$/.test(value)) {
    const retryAt = Date.parse(value);
    if (retryAt > now) return retryAt;
  }
  return now + 60_000;
}
const count = value => Number.isSafeInteger(value) && value >= 0 ? value : 0;
const json = (res, status, data) => { res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }); res.end(JSON.stringify(data)); };
const stats = () => ({ version: 3, requests: 0, failures: 0, cancelled: 0,
  legacyFailedOrCancelled: 0, legacyDisconnected: 0, measuredRequests: 0, unmeasuredRequests: 0,
  inputTokens: 0, outputTokens: 0, cachedTokens: 0 });
const upgradeStats = previous => {
  if (previous.version === 3) return previous;
  const upgraded = { ...stats(), ...previous, version: 3, cancelled: 0,
    legacyDisconnected: count(previous.legacyDisconnected) + count(previous.cancelled) };
  return previous.version === 2 ? upgraded : { ...upgraded, failures: 0,
    legacyFailedOrCancelled: count(previous.failures), measuredRequests: 0, unmeasuredRequests: 0 };
};
const atomic = (file, value) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file + '.tmp', JSON.stringify(value), { mode: 0o600 }); fs.renameSync(file + '.tmp', file); };
const validId = value => typeof value === 'string' && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(value);
const DEFAULT_UPSTREAM = 'https://chatgpt.com/backend-api/codex';
const ACTIVE_QUOTA_INTERVAL_MS = 5 * 60_000;
const digest = value => createHash('sha256').update(value).digest();
const sameSecret = (a, b) => timingSafeEqual(digest(a), digest(b));
const backendOrigin = raw => {
  try { const url = new URL(raw); return url.protocol === 'https:' && !url.username && !url.password
    && !url.search && !url.hash && url.pathname === '/' ? url.origin : null; } catch { return null; }
};

export class AccountPool {
  constructor(root, { safeStorage, command, nativeCommand, rpcFactory, sessionFactory = options => new AccountPoolSession(options),
    directTransitions = () => [], legacyModelProxy = false, fetchImpl = fetch, port = legacyModelProxy ? 3020 : 0,
    upstream = DEFAULT_UPSTREAM, now = Date.now, transcriptUsageForPeriods = null, onRateLimitsChanged = () => {}, requestBodyBudget = new CodexRequestBodyBudget() } = {}) {
    this.root = root; this.file = path.join(root, 'pool.json'); this.safeStorage = safeStorage;
    this.command = command; this.rpcFactory = rpcFactory || ((env, home) => new AccountPoolRpc(command(), env, home));
    this.nativeCommand = nativeCommand; this.sessionFactory = sessionFactory; this.nativeSessions = new Map();
    this.legacyModelProxy = legacyModelProxy;
    this.directTransitions = directTransitions;
    this.fetch = fetchImpl; this.port = port; this.upstream = upstream; this.now = now;
    this.transcriptUsageForPeriods = transcriptUsageForPeriods;
    this.onRateLimitsChanged = onRateLimitsChanged;
    this.requestBodyBudget = requestBodyBudget;
    this.quotaAttempts = new Map(); this.quotaTimer = null; this.activeQuotaRefresh = null;
    this.state = { enabled: false, accounts: [], sessions: {}, recent: [] }; this.jobs = new Map(); this.locks = new Map(); this.active = new Map();
    this.server = null; this.starting = null; this.closed = false; this.controllers = new Set();
    this.rpcs = new Map(); this.refreshStopped = false; this.quotaRefresh = null; this.refreshing = null;
    try {
      if (fs.statSync(this.file).size > 8 * 1024 * 1024) throw new Error();
      this.state = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      if (typeof this.state.enabled !== 'boolean' || !Array.isArray(this.state.accounts) || this.state.accounts.length > 50
        || !this.state.sessions || typeof this.state.sessions !== 'object' || Array.isArray(this.state.sessions) || !Array.isArray(this.state.recent)
        || this.state.accounts.some(a => !validId(a?.id) || typeof a.label !== 'string' || typeof a.enabled !== 'boolean' || !a.stats)
        || Object.entries(this.state.sessions).some(([id, s]) => !id || ['__proto__', 'constructor', 'prototype'].includes(id) || !s
          || (s.accountId !== null && !validId(s.accountId))
          || (s.preferredAccountId != null && !validId(s.preferredAccountId)))) throw new Error();
      for (const account of this.state.accounts) account.stats = upgradeStats(account.stats);
    }
    catch (error) { if (error.code !== 'ENOENT') this.loadError = '계정 저장소를 읽을 수 없습니다. 기존 데이터를 복구하세요.'; }
  }
  guardReadable() { if (this.loadError) throw fail(this.loadError, 503); if (this.closed) throw fail('계정 서비스가 종료 중입니다.', 503); }
  guard() { this.guardReadable(); if (this.storageError) throw fail(this.storageError.message, 503); }
  persist() {
    this.guardReadable();
    try { atomic(this.file, this.state); this.storageError = null; }
    catch (error) {
      const code = ['ENOSPC', 'EDQUOT', 'EACCES', 'EPERM', 'EBUSY', 'EIO', 'ENOENT'].includes(error?.code) ? error.code : 'UNKNOWN';
      const message = ['ENOSPC', 'EDQUOT'].includes(code) ? '계정 기록을 저장할 공간이 부족합니다. 공간을 확보한 뒤 저장을 다시 시도하세요.'
        : ['EACCES', 'EPERM', 'EBUSY'].includes(code) ? '계정 기록 파일에 접근하지 못했습니다. 파일 권한이나 잠금을 확인한 뒤 저장을 다시 시도하세요.'
        : '계정 기록 저장에 실패했습니다. 저장소 상태를 확인한 뒤 저장을 다시 시도하세요.';
      this.storageError = { code, message, since: this.storageError?.since || this.now(), lastFailedAt: this.now() };
      throw fail(message, 503);
    }
  }
  retryStorage() { this.persist(); }
  account(id) { this.guard(); const item = this.state.accounts.find(a => a.id === id); if (!item) throw fail('계정을 찾을 수 없습니다.', 404); return item; }
  home(id) { this.account(id); return path.join(this.root, 'homes', id); }
  seal(value) {
    if (!this.safeStorage?.isEncryptionAvailable()) throw fail('운영체제 자격 증명 암호화를 사용할 수 없습니다.', 503);
    return this.safeStorage.encryptString(value).toString('base64');
  }
  unseal(value) {
    if (!this.safeStorage?.isEncryptionAvailable()) throw fail('운영체제 자격 증명 암호화를 사용할 수 없습니다.', 503);
    try { return this.safeStorage.decryptString(Buffer.from(value, 'base64')); } catch { throw fail('저장된 인증 정보를 열 수 없습니다. 다시 로그인하세요.', 503); }
  }
  snapshot(admin = true) {
    this.guardReadable();
    if (!admin) return { canManage: false, enabled: this.state.enabled, accounts: [], sessions: [], recent: [] };
    const live = this.sessionsByAccount();
    const periodsByAccount = new Map();
    for (const [agentId, session] of Object.entries(this.state.sessions)) {
      for (const period of Array.isArray(session.assignmentPeriods) ? session.assignmentPeriods : []) {
        if (!period?.accountId || !Number.isFinite(period.startedAt)) continue;
        const periods = periodsByAccount.get(period.accountId) || [];
        periods.push({ agentId, startedAt: period.startedAt, endedAt: period.endedAt ?? null });
        periodsByAccount.set(period.accountId, periods);
      }
    }
    return { canManage: true, enabled: this.state.enabled, running: Boolean(this.server?.listening), directModelRequests: !this.legacyModelProxy,
      ...(!this.state.enabled ? { directTransitions: this.directTransitions() } : {}),
      storage: { writable: !this.storageError, ...(this.storageError || {}) },
      accounts: this.state.accounts.map(a => ({ id: a.id, label: a.label, email: a.email || null, plan: a.plan || null,
        enabled: a.enabled, state: this.jobs.has(a.id) ? 'login_pending' : a.status, error: a.status === 'ready' ? null : a.loginError || null, limits: a.limits || null,
        ...this.accountAvailability(a),
        limitsAt: a.limitsAt || null, cooldownUntil: a.cooldownUntil || null, stats: a.stats, active: this.activeRequests(a.id),
        sessionIds: live.get(a.id) || [],
        login: this.jobs.get(a.id)?.public || null,
        transcriptUsage: (() => { try { return this.transcriptUsageForPeriods?.(periodsByAccount.get(a.id) || []) || null; } catch { return null; } })() })),
      sessions: Object.entries(this.state.sessions).slice(-100).map(([id, s]) => ({ id, accountId: s.accountId, lastUsed: s.lastUsed })),
      recent: this.state.recent.slice().reverse().sort((a, b) => b.at - a.at).slice(0, 50),
      quotaRefresh: this.quotaRefresh ? { ...this.quotaRefresh, results: this.quotaRefresh.results.map(item => ({ ...item })) } : null };
  }
  create(label) {
    this.guard();
    if (typeof label !== 'string' || !label.trim() || label.length > 80) throw fail('계정 이름은 1~80자로 입력하세요.');
    if (this.state.accounts.length >= 50) throw fail('최대 50개 계정을 등록할 수 있습니다.');
    // Fail before changing the registry if encryption is unavailable.
    this.seal('storage-check');
    const a = { id: randomUUID(), label: label.trim(), enabled: false, status: 'login_required', stats: stats() };
    this.state.accounts.push(a); this.persist(); return a.id;
  }
  update(id, enabled, label) {
    const a = this.account(id);
    if (typeof enabled !== 'boolean') throw fail('분산 참여 여부가 필요합니다.');
    if (label !== undefined && (typeof label !== 'string' || !label.trim() || label.length > 80)) throw fail('계정 이름은 1~80자로 입력하세요.');
    if (enabled && (!a.auth || a.status !== 'ready')) throw fail('로그인을 완료한 계정만 활성화할 수 있습니다.');
    a.enabled = enabled; if (label !== undefined) a.label = label.trim(); this.persist();
  }
  remove(id) {
    this.account(id);
    if (this.jobs.has(id) || this.locks.has(id) || this.activeRequests(id)) throw fail('진행 중인 로그인·요청이 끝난 뒤 제거하세요.', 409);
    // Remove only this service-owned credential file if an interrupted operation left one behind.
    fs.rmSync(path.join(this.home(id), 'auth.json'), { force: true });
    // Retain session ownership tombstones: an old conversation must never migrate silently.
    for (const sessionId of Object.keys(this.state.sessions)) {
      if (this.state.sessions[sessionId].accountId === id) this.recordAssignment(sessionId, null);
    }
    this.state.accounts = this.state.accounts.filter(a => a.id !== id); this.persist();
  }
  recordAssignment(sessionId, accountId) {
    const session = this.state.sessions[sessionId];
    if (!session) return false;
    const periods = Array.isArray(session.assignmentPeriods) ? session.assignmentPeriods : [];
    const previous = periods.at(-1);
    if (!accountId && (!previous || previous.endedAt != null)) return false;
    if (previous && previous.endedAt == null && previous.accountId === accountId) return false;
    const at = this.now();
    if (previous && previous.endedAt == null) previous.endedAt = at;
    if (accountId) periods.push({ accountId, startedAt: at });
    session.assignmentPeriods = periods;
    return true;
  }
  async exclusive(id, task) {
    if (this.jobs.has(id)) throw fail('로그인을 완료하거나 취소하세요.', 409);
    const previous = this.locks.get(id) || Promise.resolve();
    const next = previous.catch(() => {}).then(task); this.locks.set(id, next);
    try { return await next; } finally { if (this.locks.get(id) === next) this.locks.delete(id); }
  }
  prepareHome(a) {
    const home = this.home(a.id); fs.mkdirSync(home, { recursive: true, mode: 0o700 });
    const file = path.join(home, 'auth.json');
    // Recover a refreshed credential left by an interrupted account operation before restoring the vault.
    if (fs.existsSync(file)) this.capture(a);
    if (a.auth) fs.writeFileSync(file, this.unseal(a.auth), { mode: 0o600 });
    fs.writeFileSync(path.join(home, 'config.toml'), 'cli_auth_credentials_store = "file"\n', { mode: 0o600 });
    const env = { ...process.env };
    for (const key of Object.keys(env)) if (/^(OPENAI_API_KEY|CODEX_API_KEY|CODEX_ACCESS_TOKEN|CODEX_HOME)$/i.test(key)) delete env[key];
    env.CODEX_HOME = home;
    return { home, env };
  }
  capture(a) {
    const file = path.join(this.home(a.id), 'auth.json');
    if (!fs.existsSync(file)) return;
    if (fs.statSync(file).size > 256 * 1024) throw fail('인증 파일 크기가 올바르지 않습니다.');
    const raw = fs.readFileSync(file, 'utf8');
    const data = JSON.parse(raw);
    if (!data.tokens?.access_token || !data.tokens?.refresh_token || !data.tokens?.account_id) throw fail('ChatGPT 계정 로그인이 필요합니다.');
    a.auth = this.seal(raw); this.persist(); fs.unlinkSync(file);
  }
  async connect(a) {
    if (this.refreshStopped) throw fail('계정 서비스가 종료 중입니다.', 503);
    let rpc;
    try {
      const { home, env } = this.prepareHome(a);
      rpc = this.rpcFactory(env, home);
      const close = rpc.close.bind(rpc);
      rpc.close = () => { this.rpcs.delete(rpc); return close(); };
      this.rpcs.set(rpc, a);
      await rpc.initialize(); return rpc;
    } catch (error) {
      try { rpc?.close(); } finally { this.capture(a); }
      throw error;
    }
  }
  identity(a, data) {
    if (data?.account?.type !== 'chatgpt') throw fail('ChatGPT 계정 로그인이 필요합니다.');
    const auth = JSON.parse(fs.readFileSync(path.join(this.home(a.id), 'auth.json'), 'utf8'));
    const accountId = auth.tokens?.account_id;
    if (!accountId) throw fail('계정 식별 정보를 확인할 수 없습니다.');
    let subject = '';
    try { subject = JSON.parse(Buffer.from(auth.tokens.id_token.split('.')[1], 'base64url').toString()).sub || ''; } catch {}
    const identity = subject ? `${accountId}:${subject}` : accountId;
    if (this.state.accounts.some(other => other.id !== a.id && other.identity === identity)) throw fail('이미 등록한 계정입니다. 기존 항목을 사용하세요.', 409);
    if (a.identity && a.identity !== identity) throw fail('다른 계정입니다. 새 계정으로 등록하세요.', 409);
    a.identity = identity; a.email = data.account.email || null; a.plan = data.account.planType || null;
    const origin = backendOrigin(data.workspaceRouting?.backendOrigin);
    if (origin) a.backendOrigin = origin;
    a.status = 'ready'; a.loginError = null;
  }
  async beginLogin(id, method = 'browser') {
    if (!['browser', 'device'].includes(method)) throw fail('지원하지 않는 로그인 방식입니다.');
    const a = this.account(id);
    if (this.jobs.size || this.locks.has(id) || this.activeRequests(id)) throw fail('진행 중인 로그인·계정 요청을 먼저 완료하세요.', 409);
    const job = { public: null, rpc: null, timer: null, finished: false, oldAuth: a.auth }; this.jobs.set(id, job);
    a.status = 'login_required'; a.loginError = null; a.enabled = false; this.persist();
    const finish = async (success, error) => {
      if (job.finished) return; job.finished = true; clearTimeout(job.timer);
      if (!success) a.loginError = error?.status ? error.message : accountLoginError(error);
      try {
        if (success) {
          this.identity(a, await job.rpc.call('account/read', { refreshToken: false }));
          try { a.limits = await job.rpc.call('account/rateLimits/read'); a.limitsAt = this.now(); } catch { /* Login remains valid when quota lookup is unavailable. */ }
        }
        if (success) { job.rpc.close(); this.capture(a); }
      } catch (error) { a.status = 'login_failed'; a.loginError = error.status ? error.message : '로그인을 확인하지 못했습니다. 다시 시도하세요.'; }
      finally {
        job.rpc?.close();
        // A failed/different-account login cannot replace the previously registered identity.
        if (!success || a.status !== 'ready') { a.auth = job.oldAuth; a.status = 'login_failed'; }
        try { const file = path.join(this.home(id), 'auth.json'); if (fs.existsSync(file)) fs.unlinkSync(file); }
        catch { this.loadError = '임시 인증 파일을 정리하지 못했습니다. 저장 공간을 확인하세요.'; }
        this.jobs.delete(id);
        try { this.persist(); } catch { /* Storage failure remains recoverable and visible in snapshots. */ }
      }
    };
    job.finish = finish;
    try {
      job.rpc = await this.connect(a);
      job.rpc.on('notification', message => {
        if (message.method !== 'account/login/completed') return;
        if (!job.loginId) { job.completion = message.params; return; }
        if (message.params?.loginId === job.loginId) void finish(message.params.success === true, message.params.error);
      });
      job.rpc.on('closed', () => { if (!job.finished) void finish(false); });
      const result = await job.rpc.call('account/login/start', { type: method === 'browser' ? 'chatgpt' : 'chatgptDeviceCode' });
      if (job.finished) throw fail('로그인이 종료되었습니다. 다시 시작하세요.');
      if (typeof result.loginId !== 'string' || !result.loginId) throw fail('로그인 응답을 확인할 수 없습니다. Codex CLI를 업데이트하세요.');
      job.loginId = result.loginId;
      if (method === 'browser') {
        if (result.type !== 'chatgpt') throw fail('브라우저 로그인 응답을 확인할 수 없습니다.');
        job.public = { method, url: browserLoginUrl(result.authUrl), expiresAt: this.now() + 10 * 60_000 };
      } else {
        if (result.type !== 'chatgptDeviceCode' || result.verificationUrl !== 'https://auth.openai.com/codex/device' || !/^[A-Z0-9-]{4,32}$/i.test(result.userCode)) throw fail('로그인 응답을 확인할 수 없습니다. Codex CLI를 업데이트하세요.');
        job.public = { method, url: result.verificationUrl, code: result.userCode, expiresAt: this.now() + 10 * 60_000 };
      }
      job.timer = setTimeout(() => void finish(false, 'timeout'), 10 * 60_000); job.timer.unref?.();
      if (job.completion?.loginId === job.loginId) await finish(job.completion.success === true, job.completion.error);
      return job.public;
    } catch (error) { await finish(false, error); throw error; }
  }
  async cancelLogin(id) {
    this.account(id); const job = this.jobs.get(id);
    if (!job) return;
    try { if (job.loginId) await job.rpc.call('account/login/cancel', { loginId: job.loginId }, 5000); }
    finally { await job.finish(false, 'cancelled'); }
  }
  async credentials(id, force = false, limits = false, routing = false) {
    return this.exclusive(id, async () => {
      const a = this.account(id);
      if (!a.auth) throw fail('계정 로그인이 필요합니다.', 401);
      const saved = JSON.parse(this.unseal(a.auth));
      let expires = 0;
      try { expires = JSON.parse(Buffer.from(saved.tokens.access_token.split('.')[1], 'base64url').toString()).exp * 1000; } catch {}
      if (!force && !limits && (!routing || a.backendOrigin) && expires > this.now() + 120000) return saved.tokens;
      const rpc = await this.connect(a);
      try {
        try { this.identity(a, await rpc.call('account/read', { refreshToken: force || expires <= this.now() + 120000 })); }
        catch (error) { a.status = 'login_required'; throw error; }
        if (limits) {
          const previous = a.limits, next = await rpc.call('account/rateLimits/read');
          if (a.limits === previous) { a.limits = next; a.limitsAt = this.now(); }
        }
      } finally { rpc.close(); this.capture(a); this.persist(); }
      return JSON.parse(this.unseal(a.auth)).tokens;
    });
  }
  sessionAssignment(id) {
    this.guardReadable();
    const session = Object.hasOwn(this.state.sessions, id) ? this.state.sessions[id] : null;
    const account = session?.accountId ? this.state.accounts.find(a => a.id === session.accountId) : null;
    return { label: account?.label ?? null, assigned: Boolean(session?.accountId), lastUsed: session?.lastUsed ?? null,
      ...(account && session.preferredAccountId && session.preferredAccountId !== account.id ? { automaticFallback: true } : {}) };
  }
  choices() {
    this.guard();
    return { enabled: this.state.enabled, accounts: this.state.accounts.map(account => ({
      id: account.id, label: account.label, ...this.accountAvailability(account),
    })) };
  }
  routingStatus(id) {
    this.guardReadable();
    return { enabled: this.state.enabled, writable: !this.storageError,
      assignedAccountId: Object.hasOwn(this.state.sessions, id) ? this.state.sessions[id].accountId : null,
      accounts: this.state.accounts.map(a => ({ id: a.id, label: a.label, available: this.eligible(a) })) };
  }
  eligible(a) {
    return this.accountAvailability(a).available;
  }
  accountAvailability(a) {
    if (!a) return { available: false, reason: 'account-missing' };
    if (this.jobs.has(a.id)) return { available: false, reason: 'login-pending' };
    if (!a.auth || a.status !== 'ready') return { available: false, reason: 'authentication-required' };
    if (!a.enabled) return { available: false, reason: 'account-disabled' };
    const now = this.now();
    const quota = codexQuotaInfo(a.limits, now);
    if (quota.includedExhausted && !quota.creditsAvailable) return { available: false, reason: 'quota-exhausted' };
    if (a.cooldownUntil > now) return { available: false, reason: 'rate-limited', retryAt: a.cooldownUntil };
    return { available: true };
  }
  accountBlockError(a, prefix = '') {
    const { reason, retryAt } = this.accountAvailability(a);
    const description = {
      'account-missing': '등록된 계정을 찾을 수 없습니다.',
      'login-pending': '계정 로그인이 진행 중입니다.',
      'authentication-required': '계정에 다시 로그인해야 합니다.',
      'account-disabled': '계정이 분산에서 제외됐습니다.',
      'quota-exhausted': '계정의 Codex 사용 한도가 소진됐습니다.',
      'rate-limited': retryAt && `계정이 일시 제한 중입니다. 재시도 가능 시각 ${new Date(retryAt).toLocaleString('ko-KR')}`,
    }[reason] || '계정 상태가 바뀌었습니다. 다시 시도하세요.';
    return Object.assign(fail(prefix + description, a ? 503 : 404), { code: reason, retryAt });
  }
  deliveryBlock(id) {
    if (!this.state.enabled) return { reason: 'account-pool-disabled' };
    const accountId = this.state.sessions[id]?.accountId;
    const { available, reason, retryAt } = this.accountAvailability(this.state.accounts.find(a => a.id === accountId));
    return available ? null : { reason, retryAt };
  }
  async sessionModels(id, preferredAccountId = null) {
    this.guard();
    const owner = this.state.sessions[id]?.accountId;
    const accountId = owner || preferredAccountId || this.state.accounts.find(a => this.eligible(a))?.id;
    if (!accountId) throw fail('모델 목록을 확인할 분산 계정이 없습니다.', 503);
    return this.exclusive(accountId, async () => {
      const a = this.account(accountId);
      if (!a.auth) throw fail('계정 로그인이 필요합니다.', 401);
      const rpc = await this.connect(a);
      try { return { models: await readCodexModels(rpc), accountLabel: a.label, accountKey: accountId }; }
      finally { rpc.close(); this.capture(a); this.persist(); }
    });
  }
  refreshAll() {
    this.guard();
    if (this.refreshStopped) throw fail('계정 서비스가 종료 중입니다.', 503);
    if (this.quotaRefresh?.running) return this.quotaRefresh;
    const job = { id: randomUUID(), running: true, startedAt: this.now(), finishedAt: null,
      total: this.state.accounts.length, completed: 0, succeeded: 0, failed: 0, skipped: 0,
      results: this.state.accounts.map(account => ({ id: account.id, status: 'pending' })) };
    this.quotaRefresh = job;
    let cursor = 0;
    const worker = async () => {
      while (cursor < job.results.length && !this.refreshStopped) {
        const item = job.results[cursor++];
        const account = this.state.accounts.find(a => a.id === item.id);
        if (!account || !account.auth || this.jobs.has(item.id)) {
          item.status = 'skipped';
          item.reason = !account ? 'removed' : this.jobs.has(item.id) ? 'login_pending' : 'login_required';
          job.skipped++; job.completed++; continue;
        }
        item.status = 'running';
        try { await this.credentials(item.id, false, true); item.status = 'succeeded'; job.succeeded++; }
        catch {
          item.status = this.refreshStopped ? 'skipped' : 'failed';
          if (this.refreshStopped) { item.reason = 'stopped'; job.skipped++; }
          else job.failed++;
        }
        finally { job.completed++; }
      }
    };
    // Return immediately so large pools do not outlive a web request timeout.
    // Every viewer polls the same job; duplicate clicks do not start extra RPCs.
    this.refreshing = Promise.resolve().then(() => Promise.all(Array.from({ length: Math.min(2, job.total) }, worker)))
      .finally(() => {
        for (const item of job.results) if (item.status === 'pending') {
          item.status = 'skipped'; item.reason = 'stopped'; job.skipped++; job.completed++;
        }
        job.running = false; job.finishedAt = this.now(); this.refreshing = null;
      });
    return job;
  }
  nativeQuotaAccount(lease) {
    if (this.refreshStopped || this.nativeSessions.get(lease.id) !== lease || lease.runtime.closed
      || this.state.sessions[lease.sessionId]?.accountId !== lease.accountId) return null;
    const account = this.state.accounts.find(a => a.id === lease.accountId);
    return account?.auth && account.status === 'ready' && !this.jobs.has(account.id) ? account : null;
  }
  updateNativeRateLimits(lease, value) {
    const account = this.nativeQuotaAccount(lease);
    if (!account) return;
    const limits = mergeCodexRateLimits(account.limits, value);
    if (!limits) return;
    // Control and TUI sockets can receive the same broadcast. Keep one write.
    if (this.now() - (account.limitsAt || 0) < 1000 && JSON.stringify(limits) === JSON.stringify(account.limits)) return;
    account.limits = limits; account.limitsAt = this.now(); this.persist();
    try { this.onRateLimitsChanged(); } catch { /* display refresh must not interrupt a model turn */ }
  }
  refreshActiveQuotas() {
    if (this.activeQuotaRefresh) return this.activeQuotaRefresh;
    if (this.refreshStopped || !this.state.enabled || this.quotaRefresh?.running) return Promise.resolve();
    const accounts = new Map();
    for (const lease of this.nativeSessions.values()) {
      const account = lease.ready && this.nativeQuotaAccount(lease);
      if (!account || typeof lease.runtime.readRateLimits !== 'function' || this.locks.has(account.id)) continue;
      if (this.now() - Math.max(account.limitsAt || 0, this.quotaAttempts.get(account.id) || 0) < ACTIVE_QUOTA_INTERVAL_MS) continue;
      accounts.set(account.id, lease);
    }
    const leases = [...accounts.values()]; let cursor = 0;
    const worker = async () => {
      while (cursor < leases.length && !this.refreshStopped) {
        const lease = leases[cursor++], account = this.nativeQuotaAccount(lease);
        if (!account || this.locks.has(account.id)) continue;
        this.quotaAttempts.set(account.id, this.now());
        const previous = account.limits;
        try {
          const limits = await lease.runtime.readRateLimits();
          // A rolling notification or manual refresh may have arrived meanwhile.
          if (account.limits === previous) this.updateNativeRateLimits(lease, limits);
        } catch { /* preserve last values and retry on the next bounded poll */ }
      }
    };
    this.activeQuotaRefresh = Promise.all(Array.from({ length: Math.min(2, leases.length) }, worker))
      .finally(() => { this.activeQuotaRefresh = null; });
    return this.activeQuotaRefresh;
  }
  availableAccount() {
    const candidates = this.state.accounts.filter(a => this.eligible(a));
    const assigned = id => Object.values(this.state.sessions).filter(s => s.accountId === id).length;
    candidates.sort((a, b) => this.activeRequests(a.id) - this.activeRequests(b.id) || assigned(a.id) - assigned(b.id) || a.stats.requests - b.stats.requests);
    return candidates[0];
  }
  // A connected terminal can be idle. Never infer a live binding from the
  // persisted routing history, which also includes closed terminals.
  sessionsByAccount() {
    const grouped = new Map();
    for (const { ready, runtime, accountId, sessionId } of this.nativeSessions.values()) {
      if (!ready || runtime.closed) continue;
      if (!grouped.has(accountId)) grouped.set(accountId, []);
      grouped.get(accountId).push(sessionId);
    }
    return grouped;
  }
  activeRequests(id) {
    if (this.legacyModelProxy) return this.active.get(id) || 0;
    let count = 0;
    for (const lease of this.nativeSessions.values()) {
      if (lease.accountId !== id || lease.runtime.closed) continue;
      const channel = lease.runtime.nativeHandoff;
      if (channel && (channel.state === 'active' || channel.pendingStarts.size || channel.pending?.kind === 'start')) count++;
    }
    return count;
  }
  launchAccount(id, preferredAccountId = null, defaultAccountId = null) {
    this.guard();
    if (!this.state.enabled) return null;
    if (preferredAccountId != null) {
      if (!validId(preferredAccountId)) throw fail('선택한 분산 계정이 올바르지 않습니다.');
      const selected = this.state.accounts.find(a => a.id === preferredAccountId);
      const status = this.accountAvailability(selected);
      if (status.available) return selected;
      if (status.reason !== 'account-disabled') throw this.accountBlockError(selected, '지정한 분산 계정을 사용할 수 없습니다. ');
      // Only a routing exclusion permits a temporary automatic assignment.
      // Keep the pin so a later launch can use it again once re-enabled.
    }
    const session = Object.hasOwn(this.state.sessions, id) ? this.state.sessions[id] : null;
    const assigned = session?.preferredAccountId && session.preferredAccountId !== preferredAccountId ? null : this.state.accounts.find(a => a.id === session?.accountId);
    if (this.eligible(assigned)) return assigned;
    const preferred = this.state.accounts.find(a => a.id === defaultAccountId);
    if (this.eligible(preferred)) return preferred;
    const available = this.availableAccount();
    if (!available) {
      const cooling = this.state.accounts.filter(a => this.accountAvailability(a).reason === 'rate-limited')
        .sort((a, b) => a.cooldownUntil - b.cooldownUntil)[0];
      const blocked = cooling || assigned || preferred || this.state.accounts[0];
      if (blocked) throw this.accountBlockError(blocked, '사용 가능한 분산 계정이 없습니다. ');
      throw Object.assign(fail('등록된 분산 계정이 없습니다.', 503), { code: 'no-routing-accounts' });
    }
    return available;
  }
  choose(sessionId) {
    const session = this.state.sessions[sessionId];
    if (session.accountId) {
      const a = this.account(session.accountId);
      if (!this.eligible(a)) throw this.accountBlockError(a);
      if (this.recordAssignment(sessionId, a.id)) this.persist();
      return a;
    }
    const available = this.availableAccount();
    if (!available) throw fail('사용 가능한 분산 계정이 없습니다.', 503);
    session.accountId = available.id; this.recordAssignment(sessionId, available.id); this.persist(); return available;
  }
  token(id) {
    if (!this.state.secret) { this.state.secret = this.seal(randomBytes(32).toString('base64')); this.persist(); }
    const payload = Buffer.from(id).toString('base64url');
    return payload + '.' + createHmac('sha256', this.unseal(this.state.secret)).update(payload).digest('base64url');
  }
  authenticate(req) {
    const token = String(req.headers.authorization || '').replace(/^Bearer /, '');
    if (token.length > 1024 || !this.state.secret) return null;
    const [payload] = token.split('.');
    let id; try { id = Buffer.from(payload, 'base64url').toString(); } catch { return null; }
    if (!Object.hasOwn(this.state.sessions, id)) return null;
    const expected = this.token(id);
    return token.length === expected.length && timingSafeEqual(Buffer.from(token), Buffer.from(expected)) ? id : null;
  }
  async start() {
    this.guard(); if (this.server?.listening) return; if (this.starting) return this.starting;
    this.starting = (async () => {
      const server = http.createServer(this.legacyModelProxy ? (req, res) => void this.proxy(req, res)
        : (_req, res) => { res.writeHead(404, { 'cache-control': 'no-store' }); res.end(); });
      server.headersTimeout = 15000; server.requestTimeout = 60000;
      server.on('upgrade', (req, socket, head) => this.upgrade(req, socket, head));
      await new Promise((resolve, reject) => { server.once('error', reject); server.listen(this.port, '127.0.0.1', resolve); });
      if (this.closed) { server.close(); throw fail('계정 서비스가 종료 중입니다.', 503); }
      this.server = server;
    })();
    try { await this.starting; } catch { throw fail('Codex 세션 연결을 시작하지 못했습니다. 포트 사용 상태를 확인하세요.', 503); } finally { this.starting = null; }
  }
  async setEnabled(enabled) {
    this.guard(); if (typeof enabled !== 'boolean') throw fail('분산 사용 여부가 필요합니다.');
    if (enabled && !this.state.accounts.some(a => this.eligible(a))) throw fail('로그인 후 분산에 참여할 계정을 활성화하세요.');
    this.state.enabled = enabled; this.persist();
  }
  async launch(id, preferredAccountId = null, preserveOwnerId = null, defaultAccountId = null) {
    if (!this.legacyModelProxy) throw fail('The legacy model relay is only available to isolated fixtures.', 404);
    if (await this.assignLaunchAccount(id, preferredAccountId, preserveOwnerId, defaultAccountId) == null) return null;
    const config = { model_provider: 'acedia_pool', 'model_providers.acedia_pool.name': 'Acedia Accounts',
      'model_providers.acedia_pool.base_url': `http://127.0.0.1:${this.server.address().port}/provider`,
      'model_providers.acedia_pool.wire_api': 'responses', 'model_providers.acedia_pool.env_key': 'ACEDIA_ACCOUNT_POOL_KEY',
      'model_providers.acedia_pool.requires_openai_auth': false, 'model_providers.acedia_pool.supports_websockets': false };
    return { env: { ACEDIA_ACCOUNT_POOL_KEY: this.token(id) }, args: Object.entries(config).flatMap(([key, value]) => ['-c', `${key}=${JSON.stringify(value)}`]) };
  }
  async assignLaunchAccount(id, preferredAccountId, preserveOwnerId, defaultAccountId) {
    this.guard();
    if (preferredAccountId != null && !validId(preferredAccountId)) throw fail('선택한 분산 계정이 올바르지 않습니다.');
    if (!this.state.enabled) {
      if (preserveOwnerId) throw fail('분산 상태가 바뀌었습니다. 기존 계정으로 모델을 변경하지 못했습니다.', 409);
      if (this.recordAssignment(id, null)) this.persist();
      return null;
    }
    if (typeof id !== 'string' || !id || id.length > 200 || ['__proto__', 'constructor', 'prototype'].includes(id)) throw fail('세션 식별자가 올바르지 않습니다.');
    await this.start();
    if (!this.state.enabled) throw fail('세션 시작 중 계정 분산 설정이 바뀌었습니다. 다시 시도하세요.', 409);
    if (preserveOwnerId) {
      if (this.state.sessions[id]?.accountId !== preserveOwnerId || !this.eligible(this.account(preserveOwnerId))) throw fail('모델 변경 중 세션 계정이 바뀌었습니다. 계정 상태를 확인하세요.', 409);
    } else {
      const selected = this.launchAccount(id, preferredAccountId, defaultAccountId);
      if (!Object.hasOwn(this.state.sessions, id)) this.state.sessions[id] = { accountId: null, lastUsed: this.now() };
      const session = this.state.sessions[id];
      session.accountId = selected.id;
      if (preferredAccountId || session.preferredAccountId) session.preferredAccountId = preferredAccountId;
    }
    this.recordAssignment(id, this.state.sessions[id].accountId);
    this.persist();
    return this.state.sessions[id].accountId;
  }
  nativeHandoffFor(id, threadId) {
    if (this.deliveryBlock(id)) return null;
    const channel = this.nativeChannelFor(id, threadId);
    return channel?.ready(threadId) ? channel : null;
  }
  nativeChannelFor(id, threadId) {
    const lease = [...this.nativeSessions.values()].find(item => item.sessionId === id && item.ready && !item.runtime.closed);
    return lease?.runtime.mainThreadId === threadId ? lease?.runtime.nativeHandoff ?? null : null;
  }
  async launchNative(id, preferredAccountId, preserveOwnerId, context) {
    const accountId = await this.assignLaunchAccount(id, preferredAccountId, preserveOwnerId, context.defaultAccountId);
    if (!accountId) return null;
    for (const lease of this.nativeSessions.values()) if (lease.sessionId === id) lease.runtime.close();
    const leaseId = randomUUID();
    const lease = { id: leaseId, sessionId: id, accountId, tokenHashes: [], chatgptAccountId: null, runtime: null };
    const ensureAvailable = () => {
      if (this.legacyModelProxy) this.guard();
      else this.guardReadable();
      if (!this.state.enabled) throw fail('계정 분산이 꺼져 있습니다. 세션을 다시 시작하세요.', 503);
      if (this.state.sessions[id]?.accountId !== accountId || this.nativeSessions.get(leaseId) !== lease) {
        throw fail('이 세션의 분산 연결이 바뀌었습니다. 세션을 다시 시작하세요.', 503);
      }
      const account = this.state.accounts.find(a => a.id === accountId);
      // Codex owns live quota and backend errors on direct connections. Cached
      // limits participate in launch selection only.
      if (this.legacyModelProxy ? !this.eligible(account) : !account?.auth) throw this.accountBlockError(account);
    };
    const getAuth = async (force = false, previousAccountId) => {
      ensureAvailable();
      if (previousAccountId && previousAccountId !== lease.chatgptAccountId) throw fail('계정이 다른 인증 갱신은 허용하지 않습니다.', 409);
      const tokens = await this.credentials(accountId, force, false, this.legacyModelProxy);
      ensureAvailable();
      if (lease.chatgptAccountId && lease.chatgptAccountId !== tokens.account_id) throw fail('분산 계정의 로그인 정보가 변경되었습니다.', 409);
      lease.chatgptAccountId = tokens.account_id;
      if (this.legacyModelProxy) {
        const hash = digest(tokens.access_token);
        lease.tokenHashes = [hash, ...lease.tokenHashes.filter(saved => !timingSafeEqual(saved, hash))].slice(0, 2);
      }
      return { accessToken: tokens.access_token, chatgptAccountId: tokens.account_id, chatgptPlanType: this.account(accountId).plan || null };
    };
    const runtime = this.sessionFactory({ env: context.env, cwd: context.cwd, configArgs: context.configArgs,
      onThreadSettings: context.onThreadSettings,
      onRateLimits: value => this.updateNativeRateLimits(lease, value),
      providerUrl: this.legacyModelProxy ? `http://127.0.0.1:${this.server.address().port}/native-provider/${leaseId}` : undefined,
      command: (args, env) => this.nativeCommand ? this.nativeCommand(args, env, context) : (() => {
        const command = this.command(); return { file: command.file, args: [...command.args, ...args] };
      })(), getAuth, ensureAvailable });
    lease.runtime = runtime; lease.getAuth = getAuth;
    this.nativeSessions.set(leaseId, lease);
    runtime.once('closed', () => {
      this.nativeSessions.delete(leaseId); lease.tokenHashes = [];
      if (!this.nativeSessions.size) { clearInterval(this.quotaTimer); this.quotaTimer = null; }
    });
    try {
      await runtime.start(); ensureAvailable();
      const origin = backendOrigin(runtime.workspaceOrigin);
      if (origin) this.account(accountId).backendOrigin = origin;
      lease.ready = true;
      if (!this.quotaTimer) {
        this.quotaTimer = setInterval(() => void this.refreshActiveQuotas(), ACTIVE_QUOTA_INTERVAL_MS);
        this.quotaTimer.unref?.();
      }
      void this.refreshActiveQuotas();
      return { native: true, env: { ACEDIA_CODEX_REMOTE_TOKEN: runtime.publicToken },
        startupHookInventory: () => runtime.startupHookList?.data,
        serverPid: () => !runtime.closed && runtime.child?.exitCode == null && runtime.child?.signalCode == null
          ? runtime.child?.pid : undefined,
        args: ['--remote', `ws://127.0.0.1:${this.server.address().port}`,
          '--remote-auth-token-env', 'ACEDIA_CODEX_REMOTE_TOKEN'], release: () => runtime.close() };
    } catch (error) { runtime.close(); throw error; }
  }
  upgrade(req, socket, head) {
    const reject = code => socket.end(`HTTP/1.1 ${code}\r\nConnection: close\r\n\r\n`);
    if (req.headers.origin || req.headers['sec-fetch-site'] === 'cross-site') return reject('403 Forbidden');
    if (req.url !== '/') return reject('404 Not Found');
    const token = String(req.headers.authorization || '').replace(/^Bearer /, '');
    if (!token || token.length > 256) return reject('401 Unauthorized');
    // The stock TUI accepts ws://host:port only. Its per-launch capability
    // selects the private runtime without putting session IDs in the URL.
    const lease = [...this.nativeSessions.values()].find(item => !item.runtime.closed && sameSecret(token, item.runtime.publicToken));
    if (!lease) return reject('401 Unauthorized');
    this.webSockets ??= new WebSocketServer({ noServer: true, maxPayload: CODEX_PAYLOAD_BYTES });
    this.webSockets.handleUpgrade(req, socket, head, client => { void lease.runtime.attach(client); });
  }
  async proxy(req, res) {
    let a, sessionId, record, bodyLease;
    const controller = new AbortController(); this.controllers.add(controller);
    let clientDisconnected = false;
    res.on('close', () => {
      if (!res.writableEnded) clientDisconnected = true;
      controller.abort();
    });
    const timeout = setTimeout(() => controller.abort(), 15 * 60_000); timeout.unref?.();
    try {
      this.guard();
      if (req.headers.origin || req.headers['sec-fetch-site'] === 'cross-site') throw fail('브라우저 직접 요청은 허용하지 않습니다.', 403);
      const url = new URL(req.url, 'http://127.0.0.1');
      const nativePath = /^\/native-provider\/([0-9a-f-]{36})(\/.*)$/.exec(url.pathname);
      const lease = nativePath && this.nativeSessions.get(nativePath[1]);
      if (nativePath) {
        const token = String(req.headers.authorization || '').replace(/^Bearer /, '');
        if (!lease || token.length > 16384 || req.headers['chatgpt-account-id'] !== lease.chatgptAccountId
          || !lease.tokenHashes.some(saved => timingSafeEqual(saved, digest(token)))) throw fail('인증이 필요합니다.', 401);
        lease.runtime.ensureAvailable(); sessionId = lease.sessionId;
      } else sessionId = this.authenticate(req);
      if (!sessionId) throw fail('인증이 필요합니다.', 401);
      if (!this.state.enabled) throw fail('계정 분산이 꺼져 있습니다.', 503);
      const endpoint = nativePath ? nativePath[2] : url.pathname.slice('/provider'.length);
      const modelRequest = req.method === 'POST' && ['/responses', '/responses/compact'].includes(endpoint);
      const modelsRequest = req.method === 'GET' && endpoint === '/models';
      // Native tools use this same base URL (images, search, uploads, etc.).
      // Keep their transport transparent, but confine every route to the fixed
      // Codex backend for the authenticated lease; never accept proxy targets.
      const nativeTool = Boolean(nativePath && !modelRequest && !modelsRequest);
      if ((!nativePath && !url.pathname.startsWith('/provider/'))
        || (!nativeTool && !modelRequest && !modelsRequest)
        || (nativeTool && (!['GET', 'POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)
          || !/^\/(?:[a-zA-Z0-9_-]+\/?)+$/.test(endpoint)))) throw fail('지원하지 않는 요청입니다.', 404);
      let body;
      if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) {
        const maxBytes = nativeTool ? CODEX_TOOL_UPLOAD_BYTES : CODEX_PAYLOAD_BYTES;
        bodyLease = await readCodexRequestBody(req, { budget: this.requestBodyBudget, maxBytes, decode: !nativeTool, signal: controller.signal });
        body = bodyLease.body; bodyLease.body = null;
        if (!nativeTool) try { const data = JSON.parse(body); if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error(); } catch { throw fail('JSON 요청이 필요합니다.'); }
      }
      a = this.choose(sessionId); this.active.set(a.id, (this.active.get(a.id) || 0) + 1);
      this.state.sessions[sessionId].lastUsed = this.now();
      record = { at: this.now(), sessionId, accountId: a.id, operation: nativeTool ? 'tool' : modelsRequest ? 'models' : 'generation',
        status: 'running', completionObserved: false, usageReported: false, inputTokens: 0, outputTokens: 0 };
      const tokens = lease ? await lease.getAuth() : await this.credentials(a.id);
      const headers = { authorization: `Bearer ${tokens.accessToken ?? tokens.access_token}`, 'chatgpt-account-id': tokens.chatgptAccountId ?? tokens.account_id,
        'content-type': nativeTool ? req.headers['content-type'] || 'application/json' : 'application/json',
        accept: req.headers.accept || 'text/event-stream, application/json', originator: 'codex_cli_rs' };
      if (nativeTool && req.headers['content-encoding']) headers['content-encoding'] = req.headers['content-encoding'];
      // Native Codex uses hyphenated session/thread headers for cache affinity.
      // Preserve its identities and turn state; never replace them with our agent ID.
      for (const key of Object.keys(req.headers)) if (typeof req.headers[key] === 'string'
        && (/^(?:x-codex-|x-openai-|openai-)/.test(key)
          || ['version', 'originator', 'session-id', 'thread-id', 'x-client-request-id', 'session_id', 'conversation_id', 'user-agent'].includes(key))) headers[key] = req.headers[key];
      const origin = lease && this.upstream === DEFAULT_UPSTREAM ? backendOrigin(a.backendOrigin) : null;
      const target = origin ? origin + '/backend-api/codex' : this.upstream;
      const send = () => {
        lease?.runtime.ensureAvailable();
        return this.fetch(target + endpoint + url.search, { method: req.method, headers, body, signal: controller.signal, redirect: 'manual' });
      };
      let upstream = await send();
      if (upstream.status === 401) {
        // Retry only an explicit authentication rejection, on the same account, before sending any response bytes.
        await upstream.body?.cancel();
        const refreshed = lease ? await lease.getAuth(true, lease.chatgptAccountId) : await this.credentials(a.id, true);
        headers.authorization = `Bearer ${refreshed.accessToken ?? refreshed.access_token}`;
        upstream = await send();
      }
      record.httpStatus = upstream.status;
      // Authentication retry is finished. Do not retain image-rich history for
      // the remaining (potentially 15-minute) streamed response.
      body = undefined; bodyLease?.release(); bodyLease = null;
      if (!upstream.ok) {
        record.status = 'failed';
        if (upstream.status === 401 || (!nativeTool && upstream.status === 403)) a.status = 'login_required';
        if (!nativeTool && upstream.status === 429) {
          a.cooldownUntil = Math.max(a.cooldownUntil || 0, retryAfterAt(upstream.headers.get('retry-after'), this.now()));
        }
        if (!lease || upstream.status < 400 || upstream.status >= 600) {
          await upstream.body?.cancel();
          const status = upstream.status >= 400 && upstream.status < 600 ? upstream.status : 502;
          if (!nativeTool && [401, 403, 429].includes(status)) throw Object.assign(this.accountBlockError(a), { status });
          throw fail(`계정 요청이 실패했습니다 (HTTP ${upstream.status}). 계정 상태를 확인하세요.`, status);
        }
      }
      const contentType = upstream.headers.get('content-type') || 'application/json';
      const responseHeaders = { 'content-type': contentType, 'cache-control': 'no-store', 'x-accel-buffering': 'no' };
      // Native Codex derives rolling quota notifications from these headers.
      for (const [key, value] of upstream.headers) {
        if (key.startsWith('x-codex-') || ['x-request-id', 'retry-after'].includes(key)) responseHeaders[key] = value;
      }
      res.writeHead(upstream.status, responseHeaders);
      let streaming = contentType.toLowerCase().includes('text/event-stream');
      let formatKnown = streaming || !modelRequest || endpoint !== '/responses';
      const decoder = new StringDecoder('utf8');
      const inspectionLimit = 2 * 1024 * 1024;
      let tail = '', eventName = '', dataLines = [], eventLength = 0, oversized = false;
      const inspect = (text, event = '') => {
        if (nativeTool) return;
        let data; try { data = JSON.parse(text); } catch { return; }
        if (!data || typeof data !== 'object') return;
        const type = data.type || event;
        const response = data.response || data;
        if (['response.failed', 'error', 'response.incomplete'].includes(type)
          || ['failed', 'incomplete'].includes(response.status)) record.status = 'failed';
        if (record.status !== 'failed' && (type === 'response.completed'
          || (!type && response.status === 'completed')
          || (!streaming && !type && !response.status && (response.usage || data.usage)))) record.completionObserved = true;
        const usage = response.usage || data.usage;
        if (usage && Number.isSafeInteger(usage.input_tokens) && usage.input_tokens >= 0
          && Number.isSafeInteger(usage.output_tokens) && usage.output_tokens >= 0) {
          // Providers may send cumulative usage before the final event. Keep the
          // latest reported value without adding repeated SSE snapshots together.
          record.usageReported = true;
          record.inputTokens = usage.input_tokens; record.outputTokens = usage.output_tokens;
          record.cachedTokens = Math.min(usage.input_tokens,
            count(usage.input_tokens_details?.cached_tokens ?? usage.cached_input_tokens));
        }
      };
      const dispatch = () => {
        if (!oversized && dataLines.length) inspect(dataLines.join('\n'), eventName);
        eventName = ''; dataLines = []; eventLength = 0; oversized = false;
      };
      const line = value => {
        if (!value) { dispatch(); return; }
        if (value.startsWith(':')) return;
        const colon = value.indexOf(':');
        const field = colon < 0 ? value : value.slice(0, colon);
        const content = colon < 0 ? '' : value.slice(colon + 1).replace(/^ /, '');
        if (field === 'event') eventName = content.slice(0, 200);
        if (field === 'data' && !oversized) {
          eventLength += content.length + 1;
          if (eventLength > inspectionLimit) { oversized = true; dataLines = []; }
          else dataLines.push(content);
        }
      };
      const readLines = (final = false) => {
        let newline;
        while ((newline = tail.search(/[\r\n]/)) >= 0) {
          // A CR at the chunk boundary may be the first half of CRLF.
          if (!final && tail[newline] === '\r' && newline === tail.length - 1) break;
          const value = tail.slice(0, newline).replace(/^\uFEFF/, '');
          const length = tail[newline] === '\r' && tail[newline + 1] === '\n' ? 2 : 1;
          tail = tail.slice(newline + length); line(value);
        }
        if (tail.length > inspectionLimit) { tail = ''; oversized = true; dataLines = []; }
      };
      const readBody = (final = false) => {
        // The Codex backend can label SSE as application/json. Detect framing
        // before forwarding each chunk so an early client close retains usage.
        // Wait for split field names; a real JSON response remains JSON.
        if (!formatKnown) {
          const prefix = tail.trimStart();
          if (/^(?:data|event|id|retry):|^:/.test(prefix)) { streaming = true; formatKnown = true; }
          else if (prefix && !['data:', 'event:', 'id:', 'retry:', ':'].some(field => field.startsWith(prefix))) formatKnown = true;
        }
        if (streaming) readLines(final);
        else if (tail.length > inspectionLimit) { tail = ''; oversized = true; formatKnown = true; }
      };
      if (upstream.body) for await (const chunk of upstream.body) {
        if (!nativeTool) {
          tail += decoder.write(Buffer.from(chunk));
          readBody();
        }
        if (!res.write(chunk)) await new Promise((resolve, reject) => {
          const cleanup = () => { res.off('drain', drained); res.off('close', closed); };
          const drained = () => { cleanup(); resolve(); }; const closed = () => { cleanup(); reject(new Error('closed')); };
          res.once('drain', drained); res.once('close', closed);
          if (res.destroyed) closed();
        });
      }
      tail += decoder.end();
      readBody(true);
      if (streaming) { if (tail) line(tail); dispatch(); }
      else if (!oversized && tail) inspect(tail);
      if (record.status !== 'failed') record.status = !nativeTool && streaming && !record.completionObserved ? 'failed' : 'completed';
      res.end();
    } catch (error) {
      // Clients finish reading at response.completed, sometimes before upstream
      // EOF. Closing that transport must not erase a known terminal outcome.
      if (record && record.status !== 'failed') record.status = record.completionObserved ? 'completed'
        : clientDisconnected ? 'cancelled' : 'failed';
      if (!res.headersSent && !res.destroyed) json(res, error.status || 502, { error: {
        message: error.status ? error.message : '분산 요청 연결에 실패했습니다.',
        type: 'acedia_pool_error', code: error.code, retryAt: error.retryAt,
      } });
      else if (!res.destroyed) res.destroy();
    } finally {
      bodyLease?.release();
      clearTimeout(timeout); this.controllers.delete(controller);
      if (a) this.active.set(a.id, Math.max(0, (this.active.get(a.id) || 1) - 1));
      if (a && record) {
        a.stats.requests++;
        if (record.status === 'failed') a.stats.failures++;
        else if (record.status === 'cancelled') a.stats.cancelled++;
        if (record.operation === 'generation') {
          if (record.usageReported) a.stats.measuredRequests++;
          else a.stats.unmeasuredRequests++;
        }
        a.stats.inputTokens += record.inputTokens; a.stats.outputTokens += record.outputTokens; a.stats.cachedTokens += record.cachedTokens || 0;
        this.state.recent.push(record); this.state.recent = this.state.recent.slice(-200);
        // Retain in-memory usage and read-only status on write failure. Never
        // turn a transient statistics write into a permanently unreadable vault.
        try { this.persist(); } catch { /* persist exposes a recoverable storage error */ }
      }
    }
  }
  async manage(b, local = false) {
    switch (b.action) {
      case 'retry_storage': return this.retryStorage();
      case 'create': return this.create(b.label);
      case 'login': return this.beginLogin(b.id, b.method ?? (local ? 'browser' : 'device'));
      case 'cancel': return this.cancelLogin(b.id);
      // Another surface may have changed participation since the editor opened.
      case 'rename': {
        if (typeof b.label !== 'string' || !b.label.trim() || b.label.length > 80) throw fail('계정 이름은 1~80자로 입력하세요.');
        this.account(b.id).label = b.label.trim();
        return this.persist();
      }
      case 'update': return this.update(b.id, b.enabled, b.label);
      case 'remove': return this.remove(b.id);
      case 'refresh': await this.credentials(b.id, false, true); return;
      case 'refresh_all': return this.refreshAll();
      case 'configure': return this.setEnabled(b.enabled);
      default: throw fail('지원하지 않는 작업입니다.');
    }
  }
  // Settings needs neither session histories nor OAuth URLs. Open only the
  // provider URL validated by beginLogin, never a renderer-supplied target.
  async desktopSettings(request, openLogin) {
    try {
      if (request.action !== 'list') {
        const result = await this.manage(request, true);
        if (request.action === 'login' && result?.url) {
          try { await openLogin(result.url); }
          catch {
            if (this.jobs.get(request.id)?.public === result) await this.cancelLogin(request.id);
            throw fail('브라우저를 열지 못했습니다. 다시 로그인하세요.');
          }
        }
      }
      this.guardReadable();
      const live = this.sessionsByAccount();
      return {
        enabled: this.state.enabled, writable: !this.storageError,
        refreshing: !!this.quotaRefresh?.running,
        accounts: this.state.accounts.map(a => ({
          id: a.id, label: a.label, email: a.email || null, enabled: a.enabled,
          state: this.jobs.has(a.id) ? 'login_pending' : a.status,
          error: a.status === 'login_failed' ? a.loginError || null : null,
          deviceCode: this.jobs.get(a.id)?.public?.code || null,
          active: this.activeRequests(a.id), sessionIds: live.get(a.id) || [], ...this.accountAvailability(a),
        })),
      };
    } catch (error) {
      throw new Error(error.status ? error.message : '계정 작업에 실패했습니다. Codex CLI와 저장 공간을 확인하세요.');
    }
  }
  async api(req, res, url, { readJson, allowed, admin = true, local = false }) {
    if (url.pathname !== '/api/account-pool') return false;
    try {
      if (!admin) { if (req.method !== 'GET') throw fail('계정 관리 권한이 필요합니다.', 403); json(res, 200, this.snapshot(false)); return true; }
      if (req.method === 'GET') { json(res, 200, { ...this.snapshot(), defaultLoginMethod: local ? 'browser' : 'device' }); return true; }
      if (req.method !== 'POST') throw fail('지원하지 않는 요청입니다.', 405);
      if (!allowed()) throw fail('다른 사이트의 요청은 허용하지 않습니다.', 403);
      if (!String(req.headers['content-type']).startsWith('application/json')) throw fail('JSON 요청이 필요합니다.', 415);
      const b = await readJson(req);
      await this.manage(b, local);
      json(res, 200, { ...this.snapshot(), defaultLoginMethod: local ? 'browser' : 'device' });
    } catch (error) { if (!res.headersSent) json(res, error.status || 400, { error: error.status ? error.message : '계정 작업에 실패했습니다. Codex CLI와 저장 공간을 확인하세요.' }); }
    return true;
  }
  close() {
    this.refreshStopped = true;
    clearInterval(this.quotaTimer); this.quotaTimer = null;
    for (const lease of this.nativeSessions.values()) lease.runtime.close();
    this.webSockets?.close();
    for (const job of this.jobs.values()) void job.finish(false);
    for (const [rpc, account] of this.rpcs) {
      rpc.close();
      try { this.capture(account); } catch { this.loadError = '종료 중 계정 인증 정보를 정리하지 못했습니다.'; }
    }
    for (const controller of this.controllers) controller.abort();
    this.server?.closeAllConnections(); this.server?.close();
  }
}
