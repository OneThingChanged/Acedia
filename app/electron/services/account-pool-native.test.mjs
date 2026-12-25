import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { randomUUID } from 'node:crypto';
import { gzipSync, zstdCompressSync } from 'node:zlib';
import WebSocket from 'ws';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AccountPool } from './account-pool.mjs';

const fixtures = [];
const storage = { isEncryptionAvailable: () => true, encryptString: value => Buffer.from(value).reverse(), decryptString: value => Buffer.from(value).reverse().toString() };
afterEach(() => { for (const { pool, root } of fixtures.splice(0)) {
  pool.close();
  if (path.dirname(root) !== path.resolve(os.tmpdir()) || !path.basename(root).startsWith('acedia-native-pool-')) throw new Error('Unexpected fixture path');
  fs.rmSync(root, { recursive: true });
} });
async function fixture(overrides = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'acedia-native-pool-'));
  const runtimes = [], requests = [];
  const pool = new AccountPool(root, { safeStorage: storage, legacyModelProxy: true, port: 0, sessionFactory: options => {
    const runtime = Object.assign(new EventEmitter(), options, { publicToken: randomUUID(), closed: false,
      async start() { this.auth = await options.getAuth(false); return this; },
      attach: vi.fn(client => { client.send('{"fixture":true}'); client.close(); }),
      close() { if (this.closed) return; this.closed = true; this.emit('closed'); },
    }); runtimes.push(runtime); return runtime;
  }, fetchImpl: async (url, options) => {
    requests.push({ url, ...options });
    return new Response('data: {"type":"response.completed","response":{"status":"completed","usage":{"input_tokens":12,"output_tokens":3}}}\n\n', { headers: { 'content-type': 'text/event-stream' } });
  }, ...overrides });
  const accounts = ['A', 'B'].map(label => {
    const id = pool.create(label), account = pool.account(id);
    const token = 'x.' + Buffer.from(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 3600, fixture: label })).toString('base64url') + '.x';
    account.auth = pool.seal(JSON.stringify({ tokens: { access_token: token, refresh_token: 'private-refresh-' + label, account_id: 'chatgpt-' + label } }));
    account.backendOrigin = 'https://chatgpt.com'; account.status = 'ready'; pool.update(id, true);
    return id;
  });
  const context = { cwd: root, env: { CODEX_HOME: root }, configArgs: ['--enable', 'apps'] };
  fixtures.push({ pool, root }); await pool.setEnabled(true);
  return { pool, accounts, runtimes, requests, context, root };
}
async function request(runtime, { token = runtime.auth.accessToken, accountId = runtime.auth.chatgptAccountId, body = '{"model":"fixture","input":[]}', headers = {}, endpoint = '/responses' } = {}) {
  const response = await fetch(runtime.providerUrl + endpoint, { method: 'POST', headers: { authorization: 'Bearer ' + token, 'chatgpt-account-id': accountId, 'content-type': 'application/json', ...headers }, body });
  return { status: response.status, text: await response.text() };
}
const deniedSocket = (url, options) => new Promise(resolve => {
  const socket = new WebSocket(url, options);
  socket.on('error', error => resolve(error.message));
});

describe('routed native tool credentials', () => {
  it('lists only connected sessions under their current login, including idle ones', async () => {
    const f = await fixture({ legacyModelProxy: false });
    const first = await f.pool.launchNative('art', f.accounts[0], null, f.context);
    const second = await f.pool.launchNative('dev', f.accounts[1], null, f.context);
    const desktop = () => f.pool.desktopSettings({ action: 'list' });
    const ids = data => data.accounts.map(a => a.sessionIds);
    expect(ids(f.pool.snapshot())).toEqual([['art'], ['dev']]);
    expect(ids(await desktop())).toEqual([['art'], ['dev']]);
    expect(f.pool.snapshot().accounts.map(a => a.active)).toEqual([0, 0]);
    expect(f.pool.snapshot(false).accounts).toEqual([]);
    first.release();
    expect(ids(await desktop())).toEqual([[], ['dev']]);
    const rebound = await f.pool.launchNative('art', f.accounts[1], null, f.context);
    expect(ids(f.pool.snapshot())).toEqual([[], ['dev', 'art']]);
    rebound.release();
    second.release();
    expect(ids(f.pool.snapshot())).toEqual([[], []]);
  });
  it('continues native requests at 100% with credits and blocks further requests when the server removes credit eligibility', async () => {
    const f = await fixture(); await f.pool.launchNative('credits', f.accounts[0], null, f.context);
    const runtime = f.runtimes[0];
    runtime.onRateLimits({ rateLimits: { primary: { usedPercent: 100 }, secondary: { usedPercent: 100 },
      credits: { hasCredits: true, unlimited: false, balance: '25' } } });
    expect(() => runtime.ensureAvailable()).not.toThrow();
    expect((await request(runtime)).status).toBe(200);
    expect(f.requests).toHaveLength(1);
    expect(f.requests[0].headers['chatgpt-account-id']).toBe('chatgpt-A');
    runtime.onRateLimits({ rateLimits: { primary: { usedPercent: 100 } } });
    expect(() => runtime.ensureAvailable()).not.toThrow(); // Sparse notifications retain credits.
    runtime.onRateLimits({ rateLimits: { credits: { hasCredits: false, unlimited: false, balance: '0' } } });
    expect(() => runtime.ensureAvailable()).toThrow(/한도가 소진/);
    expect(await request(runtime)).toMatchObject({ status: 503, text: expect.stringContaining('한도가 소진') });
    expect(f.requests).toHaveLength(1);
    expect(f.pool.state.sessions.credits.accountId).toBe(f.accounts[0]);
  });
  it('updates only the bound account, deduplicates broadcasts and rejects notifications from replaced sessions', async () => {
    const changed = vi.fn();
    const f = await fixture({ onRateLimitsChanged: changed });
    await f.pool.launchNative('one', f.accounts[0], null, f.context);
    await f.pool.launchNative('two', f.accounts[1], null, f.context);
    const first = f.runtimes[0], second = f.runtimes[1];
    const quota = { rateLimits: { primary: { usedPercent: 37, windowDurationMins: 300 }, secondary: { usedPercent: 12 } } };
    first.onRateLimits(quota); first.onRateLimits(quota);
    expect(changed).toHaveBeenCalledTimes(1);
    expect(f.pool.account(f.accounts[0]).limits.rateLimits.primary.usedPercent).toBe(37);
    expect(f.pool.account(f.accounts[1]).limits).toBeUndefined();
    second.onRateLimits({ rateLimits: { primary: { usedPercent: 8 } } });
    expect(f.pool.account(f.accounts[1]).limits.rateLimits.primary.usedPercent).toBe(8);
    first.onRateLimits({ rateLimits: { limitId: 'model-only', primary: { usedPercent: 99 } } });
    expect(changed).toHaveBeenCalledTimes(2);
    await f.pool.launchNative('one', f.accounts[0], null, f.context);
    first.onRateLimits({ rateLimits: { primary: { usedPercent: 98 } } });
    expect(f.pool.account(f.accounts[0]).limits.rateLimits.primary.usedPercent).toBe(37);
    f.runtimes[2].onRateLimits({ rateLimits: { primary: { usedPercent: 38 } } });
    expect(JSON.parse(fs.readFileSync(f.pool.file, 'utf8')).accounts[0].limits.rateLimits)
      .toMatchObject({ primary: { usedPercent: 38, windowDurationMins: 300 }, secondary: { usedPercent: 12 } });
    expect(changed).toHaveBeenCalledTimes(3);
    f.pool.close(); expect(f.pool.quotaTimer).toBeNull();
    f.runtimes[2].onRateLimits(quota); expect(changed).toHaveBeenCalledTimes(3);
  });
  it('polls one native connection per stale account, bounds retries and preserves newer updates during a read', async () => {
    let now = Date.now();
    const f = await fixture({ now: () => now });
    await f.pool.launchNative('one', f.accounts[0], null, f.context);
    await f.pool.launchNative('two', f.accounts[0], null, f.context);
    await f.pool.activeQuotaRefresh;
    const quota = usedPercent => ({ rateLimits: { primary: { usedPercent } } });
    const first = f.runtimes[0], second = f.runtimes[1];
    let complete;
    first.readRateLimits = vi.fn(async () => quota(10));
    second.readRateLimits = vi.fn(() => new Promise(resolve => { complete = resolve; }));
    const pending = f.pool.refreshActiveQuotas();
    expect(f.pool.refreshActiveQuotas()).toBe(pending);
    expect(first.readRateLimits).not.toHaveBeenCalled(); expect(second.readRateLimits).toHaveBeenCalledTimes(1);
    second.onRateLimits(quota(40)); complete(quota(20)); await pending;
    expect(f.pool.account(f.accounts[0]).limits.rateLimits.primary.usedPercent).toBe(40);
    await f.pool.refreshActiveQuotas(); expect(second.readRateLimits).toHaveBeenCalledTimes(1);
    now += 5 * 60_000; second.readRateLimits.mockRejectedValueOnce(new Error('temporary failure'));
    await f.pool.refreshActiveQuotas(); await f.pool.refreshActiveQuotas();
    expect(second.readRateLimits).toHaveBeenCalledTimes(2);
    expect(f.pool.account(f.accounts[0]).limitsAt).toBe(now - 5 * 60_000);
    now += 5 * 60_000; second.readRateLimits.mockResolvedValueOnce(quota(44));
    await f.pool.refreshActiveQuotas();
    expect(f.pool.account(f.accounts[0]).limits.rateLimits.primary.usedPercent).toBe(44);
    expect(f.pool.account(f.accounts[0]).limitsAt).toBe(now);
    first.close(); second.close(); expect(f.pool.quotaTimer).toBeNull();
  });
  it('passes native quota response headers alongside turn state without forwarding cookies or credentials', async () => {
    const f = await fixture(); await f.pool.launchNative('one', null, null, f.context);
    f.pool.fetch = vi.fn(async () => new Response('{}', { headers: {
      'x-codex-primary-used-percent': '42', 'x-codex-secondary-used-percent': '15', 'x-codex-turn-state': 'fixture-state',
      'set-cookie': 'private-cookie', authorization: 'private-token',
    } }));
    const runtime = f.runtimes[0];
    const response = await fetch(runtime.providerUrl + '/responses', { method: 'POST', body: '{}', headers: {
      authorization: 'Bearer ' + runtime.auth.accessToken, 'chatgpt-account-id': runtime.auth.chatgptAccountId,
    } });
    await response.text();
    expect(response.headers.get('x-codex-primary-used-percent')).toBe('42');
    expect(response.headers.get('x-codex-secondary-used-percent')).toBe('15');
    expect(response.headers.get('x-codex-turn-state')).toBe('fixture-state');
    expect(response.headers.get('set-cookie')).toBeNull(); expect(response.headers.get('authorization')).toBeNull();
  });
  it('automatically polls stale usage every five minutes and stops when the last native session closes', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    try {
      let now = Date.now();
      const f = await fixture({ now: () => now });
      const launch = await f.pool.launchNative('one', null, null, f.context);
      await f.pool.activeQuotaRefresh;
      const runtime = f.runtimes[0];
      runtime.readRateLimits = vi.fn(async () => ({ rateLimits: { primary: { usedPercent: 23 } } }));
      now += 60_000; await vi.advanceTimersByTimeAsync(60_000);
      expect(runtime.readRateLimits).not.toHaveBeenCalled();
      now += 4 * 60_000; await vi.advanceTimersByTimeAsync(4 * 60_000); await f.pool.activeQuotaRefresh;
      expect(runtime.readRateLimits).toHaveBeenCalledTimes(1);
      expect(f.pool.account(f.accounts[0]).limits.rateLimits.primary.usedPercent).toBe(23);
      launch.release(); expect(f.pool.quotaTimer).toBeNull();
      now += 5 * 60_000; await vi.advanceTimersByTimeAsync(5 * 60_000);
      expect(runtime.readRateLimits).toHaveBeenCalledTimes(1);
    } finally { vi.useRealTimers(); }
  });
  it('keeps a rolling quota received during an older manual account refresh', async () => {
    let complete;
    const f = await fixture({ rpcFactory: () => ({ initialize: async () => {}, close() {}, call: vi.fn(async method => {
      if (method === 'account/read') return { account: { type: 'chatgpt', planType: 'plus' } };
      return new Promise(resolve => { complete = resolve; });
    }) }) });
    await f.pool.launchNative('one', null, null, f.context);
    const runtime = f.runtimes[0];
    runtime.onRateLimits({ rateLimits: { primary: { usedPercent: 20 } } });
    const refresh = f.pool.credentials(f.accounts[0], false, true);
    await vi.waitFor(() => expect(complete).toBeTypeOf('function'));
    runtime.onRateLimits({ rateLimits: { primary: { usedPercent: 49 } } });
    complete({ rateLimits: { primary: { usedPercent: 22 } } }); await refresh;
    expect(f.pool.account(f.accounts[0]).limits.rateLimits.primary.usedPercent).toBe(49);
  });
  it('relays native search, image editing and future tool routes without changing binary payloads or counting them as model tokens', async () => {
    const f = await fixture(); await f.pool.launchNative('one', null, null, f.context);
    f.pool.fetch = vi.fn(async () => new Response('{"data":[],"usage":{"input_tokens":500,"output_tokens":20}}'));
    const bytes = Buffer.from([0, 255, 1, 2]);
    for (const endpoint of ['/alpha/search', '/images/edits', '/future_tool/uploads/file_1']) {
      expect((await request(f.runtimes[0], { endpoint, body: bytes, headers: { 'content-type': 'multipart/form-data; boundary=fixture', 'content-encoding': 'gzip' } })).status).toBe(200);
    }
    expect(f.pool.fetch.mock.calls[0][1]).toMatchObject({ body: bytes, redirect: 'manual', headers: { 'content-type': 'multipart/form-data; boundary=fixture', 'content-encoding': 'gzip', 'chatgpt-account-id': 'chatgpt-A' } });
    expect(f.pool.account(f.accounts[0]).stats).toMatchObject({ measuredRequests: 0, unmeasuredRequests: 0, inputTokens: 0, outputTokens: 0 });
    expect(f.pool.state.recent.every(r => r.operation === 'tool' && r.status === 'completed')).toBe(true);
  });
  it.each([403, 429])('preserves tool-specific HTTP %s errors without disabling model requests on the account', async status => {
    const f = await fixture(); await f.pool.launchNative('one', null, null, f.context);
    f.pool.fetch = vi.fn(async () => new Response('{"error":{"code":"tool_not_available"}}', { status }));
    expect(await request(f.runtimes[0], { endpoint: '/images/generations' })).toEqual({ status, text: '{"error":{"code":"tool_not_available"}}' });
    expect(f.pool.eligible(f.pool.account(f.accounts[0]))).toBe(true);
    expect(f.pool.state.recent[0].status).toBe('failed');
  });
  it('rejects oversized, foreign-origin and traversal requests before contacting upstream', async () => {
    const f = await fixture(); await f.pool.launchNative('one', null, null, f.context);
    const runtime = f.runtimes[0];
    expect((await request(runtime, { endpoint: '/images/%2e%2e%2foutside' })).status).toBe(404);
    expect((await request(runtime, { endpoint: '/images/generations', headers: { origin: 'https://unrelated.invalid' } })).status).toBe(403);
    expect((await request(runtime, { body: gzipSync(Buffer.alloc(129 * 1024 * 1024, 32)), headers: { 'content-encoding': 'gzip' } })).status).toBe(413);
    expect(f.requests).toHaveLength(0);
  // Compressing and rejecting 129 MiB is CPU-bound; it exceeded the default limit on a busy machine.
  }, 60000);
  it.each(['identity', 'gzip', 'zstd'])('relays 43 MiB of image history and native compaction unchanged over %s', async encoding => {
    const f = await fixture(); await f.pool.launchNative('image-history', null, null, f.context);
    const image = 'data:image/png;base64,' + 'A'.repeat(Math.ceil(43 * 1024 * 1024 / 18));
    const body = Buffer.from(JSON.stringify({ model: 'fixture', stream: true, input: [{ type: 'message', role: 'user', content: [
      { type: 'input_text', text: 'Preserve the image context and working history.' },
      ...Array.from({ length: 18 }, () => ({ type: 'input_image', image_url: image })),
    ] }] }));
    const wire = encoding === 'identity' ? body : (encoding === 'gzip' ? gzipSync : zstdCompressSync)(body);
    for (const endpoint of ['/responses', '/responses/compact']) {
      expect((await request(f.runtimes[0], { endpoint, body: wire, headers: { 'content-encoding': encoding } })).status).toBe(200);
      const relayed = f.requests.at(-1);
      expect(relayed.url.endsWith(endpoint)).toBe(true);
      expect(Buffer.compare(relayed.body, body)).toBe(0);
      expect(relayed.headers['content-encoding']).toBeUndefined();
    }
    expect(f.requests).toHaveLength(2);
  }, 30000);
  it('keeps two sessions on separate accounts and never exposes real credentials in launch arguments or snapshots', async () => {
    const f = await fixture();
    const first = await f.pool.launchNative('one', f.accounts[0], null, f.context);
    const second = await f.pool.launchNative('two', f.accounts[1], null, f.context);
    expect(first.args[0]).toBe('--remote'); expect(first.env.ACEDIA_ACCOUNT_POOL_KEY).toBeUndefined();
    expect(f.runtimes.map(r => r.auth.chatgptAccountId)).toEqual(['chatgpt-A', 'chatgpt-B']);
    expect((await request(f.runtimes[0])).status).toBe(200);
    expect((await request(f.runtimes[1])).status).toBe(200);
    expect(f.requests.map(r => r.headers['chatgpt-account-id'])).toEqual(['chatgpt-A', 'chatgpt-B']);
    expect((await request(f.runtimes[0], { token: f.runtimes[1].auth.accessToken })).status).toBe(401);
    expect((await request(f.runtimes[0], { accountId: 'chatgpt-B' })).status).toBe(401);
    expect(f.requests).toHaveLength(2);
    const publicData = JSON.stringify({ first, second, snapshot: f.pool.snapshot() });
    for (const runtime of f.runtimes) expect(publicData).not.toContain(runtime.auth.accessToken);
    expect(publicData).not.toContain('private-refresh');
    expect(fs.existsSync(path.join(f.root, 'auth.json'))).toBe(false);
  });
  it.each(['gzip', 'zstd'])('preserves native tool metadata in bounded %s requests and counts native response usage', async encoding => {
    const f = await fixture(); await f.pool.launchNative('one', null, null, f.context);
    const body = JSON.stringify({ model: 'fixture', input: [{ type: 'additional_tools', role: 'developer', tools: [{ type: 'function', name: 'image_gen' }] }], client_metadata: { native: 'fixture' } });
    const compressed = (encoding === 'gzip' ? gzipSync : zstdCompressSync)(Buffer.from(body));
    expect((await request(f.runtimes[0], { body: compressed, headers: { 'content-encoding': encoding, 'x-codex-turn-metadata': 'native-metadata' } })).status).toBe(200);
    expect(f.requests[0].body.toString()).toBe(body);
    expect(f.requests[0].headers['x-codex-turn-metadata']).toBe('native-metadata');
    expect(f.pool.account(f.accounts[0]).stats).toMatchObject({ requests: 1, measuredRequests: 1, inputTokens: 12, outputTokens: 3 });
  });
  it.each(['identity', 'gzip', 'zstd'])('preserves cache affinity and JSON bytes for %s requests on separate native accounts', async encoding => {
    const f = await fixture();
    for (const [index, name] of ['one', 'two'].entries()) {
      await f.pool.launchNative(name, f.accounts[index], null, f.context);
      const body = ` { "model": "fixture", "stream": true, "prompt_cache_key": "cache-${name}", "input": [] } `;
      const wire = encoding === 'identity' ? body : (encoding === 'gzip' ? gzipSync : zstdCompressSync)(Buffer.from(body));
      const identity = { 'session-id': `cache-${name}`, 'thread-id': `thread-${name}`, 'x-client-request-id': `thread-${name}`,
        'x-codex-turn-state': `turn-${name}`, session_id: `legacy-${name}`, conversation_id: `conversation-${name}` };
      expect((await request(f.runtimes[index], { body: wire, headers: { ...identity, 'content-encoding': encoding,
        cookie: 'must-not-forward', 'x-unrelated': 'must-not-forward' } })).status).toBe(200);
      const sent = f.requests.at(-1);
      expect(sent.headers).toMatchObject({ ...identity, 'chatgpt-account-id': `chatgpt-${index === 0 ? 'A' : 'B'}` });
      expect(sent.body.toString()).toBe(body);
      expect(sent.headers.cookie).toBeUndefined(); expect(sent.headers['x-unrelated']).toBeUndefined();
      expect(sent.headers['content-encoding']).toBeUndefined();
    }
  });
  it('preserves native cache identity through same-account authentication refresh', async () => {
    const f = await fixture(); await f.pool.launchNative('one', f.accounts[0], null, f.context);
    const calls = [];
    f.pool.credentials = vi.fn(async () => ({ access_token: 'renewed-local-token', account_id: 'chatgpt-A' }));
    f.pool.fetch = async (_url, options) => {
      calls.push({ headers: { ...options.headers }, body: options.body.toString() });
      return calls.length === 1 ? new Response('{}', { status: 401 })
        : new Response('data: {"type":"response.completed","response":{"usage":{"input_tokens":12,"output_tokens":3,"cached_input_tokens":4}}}\n\n',
          { headers: { 'content-type': 'application/json', 'x-codex-turn-state': 'server-turn-state' } });
    };
    const identity = { 'session-id': 'cache-one', 'thread-id': 'thread-one', 'x-client-request-id': 'thread-one', 'x-codex-turn-state': 'turn-one' };
    const body = '{"model":"fixture","stream":true,"prompt_cache_key":"cache-one","input":[]}';
    expect((await request(f.runtimes[0], { body, headers: identity })).status).toBe(200);
    expect(calls).toHaveLength(2);
    for (const call of calls) { expect(call.headers).toMatchObject({ ...identity, 'chatgpt-account-id': 'chatgpt-A' }); expect(call.body).toBe(body); }
    expect(f.pool.state.recent.at(-1)).toMatchObject({ status: 'completed', completionObserved: true, usageReported: true, cachedTokens: 4 });
  });
  it('protects the TUI socket with a per-launch token and rejects browser origins', async () => {
    const f = await fixture(); const launch = await f.pool.launchNative('one', null, null, f.context);
    const url = launch.args[1];
    expect(await deniedSocket(url)).toContain('401');
    const headers = { authorization: 'Bearer ' + launch.env.ACEDIA_CODEX_REMOTE_TOKEN };
    expect(await deniedSocket(url, { headers: { ...headers, origin: 'https://unrelated.invalid' } })).toContain('403');
    const result = await new Promise((resolve, reject) => { const socket = new WebSocket(url, { headers }); socket.on('message', raw => resolve(JSON.parse(raw))); socket.on('error', reject); });
    expect(result).toEqual({ fixture: true }); expect(f.runtimes[0].attach).toHaveBeenCalledOnce();
  });
  it.each(['excluded', 'authentication'])('revokes the old runtime when an automatic account is reassigned on restart (%s)', async reason => {
    const f = await fixture(); const first = await f.pool.launchNative('one', null, null, f.context);
    const old = f.runtimes[0];
    if (reason === 'excluded') f.pool.update(f.accounts[0], false);
    else f.pool.account(f.accounts[0]).status = 'login_required';
    const blocked = await request(old);
    expect(blocked.status).toBe(503);
    expect(JSON.parse(blocked.text).error.code).toBe(reason === 'excluded' ? 'account-disabled' : 'authentication-required');
    const replacement = await f.pool.launchNative('one', null, null, f.context);
    expect(old.closed).toBe(true); expect(f.runtimes[1].auth.chatgptAccountId).toBe('chatgpt-B');
    expect((await request(old)).status).toBe(401);
    first.release(); expect(f.runtimes[1].closed).toBe(false);
    expect((await request(f.runtimes[1])).status).toBe(200);
    expect(f.requests).toHaveLength(1);
    replacement.release(); expect(f.pool.nativeSessions.size).toBe(0);
    expect((await request(f.runtimes[1])).status).toBe(401);
  });
  it('fails closed on startup errors, account mismatch, pool disable and shutdown', async () => {
    const f = await fixture(); await f.pool.launchNative('one', null, null, f.context);
    await expect(f.runtimes[0].getAuth(true, 'chatgpt-B')).rejects.toMatchObject({ status: 409 });
    await f.pool.setEnabled(false);
    await expect(f.runtimes[0].getAuth()).rejects.toMatchObject({ status: 503 });
    expect(await f.pool.launchNative('two', null, null, f.context)).toBeNull();
    f.pool.close(); expect(f.runtimes[0].closed).toBe(true); expect(f.pool.nativeSessions.size).toBe(0);
  });
});
