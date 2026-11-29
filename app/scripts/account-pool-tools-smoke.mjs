import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import https from 'node:https';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { crc32, deflateSync, gunzipSync, zstdDecompressSync } from 'node:zlib';
import WebSocket, { WebSocketServer } from 'ws';
import * as pty from 'node-pty';
import { AccountPool } from '../electron/services/account-pool.mjs';
import { codexRemoteTuiArgs } from '../electron/services/account-pool-session.mjs';
import { SessionModelMemory } from '../electron/services/session-model-memory.mjs';
import { sessionModelArgs } from '../electron/shared/session-model.mjs';

// Installed CLI + local HTTPS fixtures only. No real account, model, image, or
// connector request leaves the machine. The temporary CA is scoped to children.
const binary = process.env.ACEDIA_CODEX_BINARY;
const imageContextOnly = process.argv.includes('--image-context');
const directModelRequests = process.argv.includes('--direct');
assert.ok(binary && path.isAbsolute(binary) && fs.existsSync(binary), 'Set ACEDIA_CODEX_BINARY to Codex CLI 0.160.0 or newer.');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'acedia-native-tools-'));
const certFile = path.join(root, 'cert.pem'), keyFile = path.join(root, 'key.pem');
function createCertificate() {
  if (process.platform === 'win32') {
    const script = `
      $rsa = [System.Security.Cryptography.RSA]::Create(2048)
      $request = [System.Security.Cryptography.X509Certificates.CertificateRequest]::new('CN=localhost', $rsa, [System.Security.Cryptography.HashAlgorithmName]::SHA256, [System.Security.Cryptography.RSASignaturePadding]::Pkcs1)
      $san = [System.Security.Cryptography.X509Certificates.SubjectAlternativeNameBuilder]::new()
      $san.AddDnsName('localhost'); $san.AddIpAddress([System.Net.IPAddress]::Parse('127.0.0.1'))
      $request.CertificateExtensions.Add($san.Build())
      $request.CertificateExtensions.Add([System.Security.Cryptography.X509Certificates.X509BasicConstraintsExtension]::new($false,$false,0,$true))
      $certificate = $request.CreateSelfSigned([DateTimeOffset]::Now.AddMinutes(-5), [DateTimeOffset]::Now.AddDays(2))
      [System.IO.File]::WriteAllText((Join-Path $env:ACEDIA_TEST_CERT_DIR 'cert.pem'), $certificate.ExportCertificatePem())
      [System.IO.File]::WriteAllText((Join-Path $env:ACEDIA_TEST_CERT_DIR 'key.pem'), $rsa.ExportPkcs8PrivateKeyPem())
      $certificate.Dispose(); $rsa.Dispose()
    `;
    const result = spawnSync('pwsh', ['-NoLogo', '-NoProfile', '-Command', script], { env: { ...process.env, ACEDIA_TEST_CERT_DIR: root }, encoding: 'utf8', windowsHide: true, timeout: 15000 });
    assert.equal(result.status, 0, result.stderr || 'PowerShell 7 is required for the isolated TLS fixture.');
  } else {
    const result = spawnSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', keyFile, '-out', certFile, '-days', '2', '-subj', '/CN=localhost', '-addext', 'subjectAltName=IP:127.0.0.1,DNS:localhost', '-addext', 'basicConstraints=critical,CA:FALSE'], { encoding: 'utf8', timeout: 15000 });
    assert.equal(result.status, 0, result.stderr);
  }
}
createCertificate();
const requests = [], responses = [], toolRequests = [], toolResults = [], imageRequests = [], sockets = [], pending = new Set();
const claims = label => ({ exp: Math.floor(Date.now() / 1000) + 3600, fixture: label, 'https://api.openai.com/auth': { chatgpt_account_id: label, chatgpt_plan_type: 'pro', chatgpt_user_id: label } });
const token = (label, revision = 1) => 'x.' + Buffer.from(JSON.stringify({ ...claims(label), revision })).toString('base64url') + '.x';
const accounts = ['fixture-A', 'fixture-B'];
let base, pool;
const backend = https.createServer({ cert: fs.readFileSync(certFile), key: fs.readFileSync(keyFile) }, async (req, res) => {
  const chunks = []; for await (const chunk of req) chunks.push(chunk);
  let body; try {
    const bytes = Buffer.concat(chunks);
    const encoding = req.headers['content-encoding'];
    body = JSON.parse(encoding === 'zstd' ? zstdDecompressSync(bytes) : encoding === 'gzip' ? gunzipSync(bytes) : bytes);
  } catch {}
  let jwt; try { jwt = JSON.parse(Buffer.from(req.headers.authorization?.split('.')[1], 'base64url')); } catch {}
  requests.push({ path: req.url, account: req.headers['chatgpt-account-id'] || jwt?.fixture, revision: jwt?.revision, method: body?.method,
    ...(req.url.includes('/ps/mcp') ? { meta: body?.params?._meta, headers: Object.keys(req.headers) } : {}) });
  const json = value => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(value)); };
  if (req.url.includes('/accounts/check')) return json({ accounts: accounts.map(id => ({ id, plan_type: 'pro', structure: 'personal', workspace_backend_origin: base, account_routing_override: 'NO_CONSTRAINT' })) });
  if (req.url.includes('/settings/user')) return json({});
  if (directModelRequests && /\/models(?:\?|$)/.test(req.url)) return json(catalog);
  if (directModelRequests && /\/responses(?:\?|$)/.test(req.url)) {
    if (!body || !accounts.includes(jwt?.fixture) || req.headers['chatgpt-account-id'] !== jwt.fixture) {
      res.writeHead(400); return res.end(JSON.stringify({ method: req.method, path: req.url, body: Boolean(body),
        encoding: req.headers['content-encoding'], fixtureToken: accounts.includes(jwt?.fixture), accountHeader: Boolean(req.headers['chatgpt-account-id']) }));
    }
    const response = stream(body, directOutput(body, jwt.fixture, req), 12);
    res.writeHead(response.status, Object.fromEntries(response.headers));
    return res.end(await response.text());
  }
  if (req.url === '/mcp' || req.url === '/api/codex/ps/mcp') {
    if (body?.method === 'initialize') return json({ jsonrpc: '2.0', id: body.id, result: { protocolVersion: '2025-03-26', capabilities: { tools: {} }, serverInfo: { name: 'fixture', version: '1' } } });
    if (body?.method === 'tools/list') return json({ jsonrpc: '2.0', id: body.id, result: { tools: [{ name: 'echo', description: 'Local account fixture', annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false }, inputSchema: { type: 'object', properties: {} } }] } });
    if (body?.method === 'tools/call') return json({ jsonrpc: '2.0', id: body.id, result: { content: [{ type: 'text', text: 'MCP_FIXTURE_OK' }] } });
    res.writeHead(202); return res.end();
  }
  if (jwt?.revision === 1) { res.writeHead(401, { 'content-type': 'application/json' }); return res.end('{"error":{"message":"Refresh local fixture token"}}'); }
  res.writeHead(404, { 'content-type': 'application/json' }); res.end('{"error":{"message":"Local tool fixture"}}');
});
const modelSockets = new WebSocketServer({ noServer: true });
if (directModelRequests) backend.on('upgrade', (req, socket, head) => {
  let jwt;
  try { jwt = JSON.parse(Buffer.from(req.headers.authorization?.split('.')[1], 'base64url')); } catch {}
  if (!/\/responses(?:\?|$)/.test(req.url) || !accounts.includes(jwt?.fixture) || req.headers['chatgpt-account-id'] !== jwt.fixture) {
    socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n'); return;
  }
  modelSockets.handleUpgrade(req, socket, head, client => {
    client.on('error', () => {});
    client.on('message', raw => {
      const body = JSON.parse(raw);
      const item = body.generate === false ? null : directOutput(body, jwt.fixture, req);
      for (const event of responseEvents(body, item)) client.send(JSON.stringify(event));
    });
  });
});
await new Promise(resolve => backend.listen(0, '127.0.0.1', resolve));
base = `https://127.0.0.1:${backend.address().port}`;
const safeStorage = { isEncryptionAvailable: () => true, encryptString: value => Buffer.from(value).reverse(), decryptString: value => Buffer.from(value).reverse().toString() };
const home = path.join(root, 'home'); fs.mkdirSync(home);
fs.writeFileSync(path.join(home, 'config.toml'), `[projects.${JSON.stringify(root)}]\ntrust_level = "trusted"\n`);
fs.writeFileSync(path.join(home, 'fixture.config.toml'), `developer_instructions="PROFILE_FIXTURE_MARKER"\n[mcp_servers.account_fixture]\nurl=${JSON.stringify(base + '/mcp')}\nauth="chatgpt"\n`);
const env = { ...process.env, CODEX_HOME: home, CODEX_CA_CERTIFICATE: certFile, SSL_CERT_FILE: certFile };
for (const name of Object.keys(env)) if (/^(OPENAI_API_KEY|CODEX_API_KEY|CODEX_ACCESS_TOKEN|OPENAI_BASE_URL|RUST_LOG)$/i.test(name)) delete env[name];
if (directModelRequests) {
  // Allow the local TLS fixture while preventing accidental public requests.
  for (const name of Object.keys(env)) if (/^(https?_proxy|all_proxy|no_proxy)$/i.test(name)) delete env[name];
  Object.assign(env, { HTTPS_PROXY: 'http://127.0.0.1:1', HTTP_PROXY: 'http://127.0.0.1:1', NO_PROXY: '127.0.0.1,localhost' });
}
const catalog = JSON.parse(spawnSync(binary, ['debug', 'models', '--bundled'], { env, cwd: root, encoding: 'utf8', windowsHide: true }).stdout);
const configArgs = Object.entries({ model: 'gpt-6-astra', chatgpt_base_url: base, web_search: 'live', 'features.apps': true, 'features.plugins': false, 'features.hooks': false,
  'features.daemon_auto_start': false, 'analytics.enabled': false, 'tui.resume_cwd': 'current',
}).flatMap(([key, value]) => ['-c', `${key}=${JSON.stringify(value)}`]);
configArgs.push('--profile', 'fixture');
function directOutput(body, account, request) {
  responses.push({ account, body, threadId: request.headers['session-id'] });
  return { type: 'message', id: 'direct_fixture', role: 'assistant', status: 'completed', content: [{ type: 'output_text', text: 'NATIVE_TOOLS_OK', annotations: [] }] };
}
function responseEvents(body, item) {
  const response = { id: 'resp_fixture', object: 'response', created_at: Math.floor(Date.now()/1000), status: 'completed', model: body.model, output: item ? [item] : [], usage: { input_tokens: 10, output_tokens: 5, total_tokens: 15, input_tokens_details: { cached_tokens: 4 } } };
  return [{ type: 'response.created', response: { ...response, status: 'in_progress', output: [] } },
    ...(item ? [{ type: 'response.output_item.added', output_index: 0, item: { ...item, status: 'in_progress' } },
      { type: 'response.output_item.done', output_index: 0, item }] : []), { type: 'response.completed', response }];
}
function stream(body, item, usedPercent) {
  const events = responseEvents(body, item);
  return new Response(events.map(event => `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`).join(''),
    { headers: { 'content-type': 'application/json', 'x-codex-turn-state': 'fixture-turn-state',
      'x-codex-primary-used-percent': String(usedPercent), 'x-codex-primary-window-minutes': '300',
      'x-codex-primary-reset-at': String(Math.floor(Date.now() / 1000) + 3600),
      'x-codex-secondary-used-percent': '17', 'x-codex-secondary-window-minutes': '10080',
      'x-codex-secondary-reset-at': String(Math.floor(Date.now() / 1000) + 7200),
    } });
}
const openPool = () => new AccountPool(path.join(root, 'pool'), { safeStorage, legacyModelProxy: !directModelRequests, port: 0,
  command: () => ({ file: binary, args: ['app-server'] }),
  rpcFactory: (_env, accountHome) => ({ initialize: async () => {}, close() {}, async call(method) {
    assert.equal(method, 'account/read');
    const authPath = path.join(accountHome, 'auth.json'); const auth = JSON.parse(fs.readFileSync(authPath));
    auth.tokens.access_token = token(auth.tokens.account_id, 2); fs.writeFileSync(authPath, JSON.stringify(auth));
    return { account: { type: 'chatgpt', planType: 'pro' }, workspaceRouting: { backendOrigin: base } };
  } }),
  fetchImpl: async (url, options) => {
    assert.equal(directModelRequests, false, 'Direct Codex model traffic must never call the Acedia HTTP model transport.');
    if (url.includes('/models')) return new Response(JSON.stringify(catalog), { headers: { 'content-type': 'application/json' } });
    if (!url.endsWith('/responses')) {
      assert.ok(url.startsWith(base + '/backend-api/codex/'));
      const jwt = JSON.parse(Buffer.from(options.headers.authorization.split('.')[1], 'base64url'));
      const account = options.headers['chatgpt-account-id']; assert.equal(jwt.fixture, account);
      toolRequests.push({ endpoint: new URL(url).pathname, account, revision: jwt.revision });
      if (jwt.revision === 1) return new Response('{"error":{"message":"Refresh fixture"}}', { status: 401 });
      const data = url.endsWith('/images/generations') ? { created: 1, data: [{ b64_json: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a3ioAAAAASUVORK5CYII=' }] }
        : { output: 'WEB_FIXTURE_OK' };
      return new Response(JSON.stringify(data), { headers: { 'content-type': 'application/json' } });
    }
    const body = JSON.parse(options.body); const text = JSON.stringify(body);
    if (text.includes('LARGE_IMAGE_CONTEXT_FIXTURE')) {
      const images = body.input.flatMap(item => Array.isArray(item.content) ? item.content : []).filter(item => item.type === 'input_image');
      imageRequests.push({ bytes: options.body.length, images: images.length, types: [...new Set(body.input.map(item => item.type))],
        contentTypes: [...new Set(body.input.flatMap(item => Array.isArray(item.content) ? item.content.map(part => part.type) : []))],
        imageErrors: body.input.filter(item => item.role === 'user').flatMap(item => item.content || []).filter(part => /unable|failed|invalid|image attachment/i.test(part.text || '')).map(part => part.text.slice(-400)) });
      const compacting = body.input.some(item => item.type === 'compaction_trigger');
      const item = compacting ? { type: 'compaction', id: 'fixture-compaction', encrypted_content: 'fixture-opaque-state' }
        : { type: 'message', id: 'image_fixture', role: 'assistant', status: 'completed', content: [{ type: 'output_text', text: 'IMAGE_CONTEXT_OK', annotations: [] }] };
      return stream(body, item, 63);
    }
    assert.ok(text.includes('PROFILE_FIXTURE_MARKER'), 'The named profile must reach the native thread.');
    assert.equal(options.headers['session-id'], body.prompt_cache_key);
    assert.ok(options.headers['thread-id']); assert.equal(options.headers['x-client-request-id'], options.headers['thread-id']);
    const account = options.headers['chatgpt-account-id'];
    responses.push({ account, sessionId: options.headers['session-id'], threadId: options.headers['thread-id'], turnState: options.headers['x-codex-turn-state'],
      image: text.includes('image_gen__imagegen'), web: /web__|web_search/.test(text), mcp: text.includes('account_fixture'), input: body.input });
    const output = body.input.find(item => item.type === 'custom_tool_call_output' && item.call_id === 'fixture-exec');
    if (output) toolResults.push({ account, output: JSON.stringify(output) });
    const item = output ? { type: 'message', id: 'msg_fixture', role: 'assistant', status: 'completed', content: [{ type: 'output_text', text: 'NATIVE_TOOLS_OK', annotations: [] }] }
      : { type: 'custom_tool_call', id: 'call_fixture', call_id: 'fixture-exec', name: 'exec', input: 'text(ALL_TOOLS.filter(t => /image|web|search|account_fixture|codex_apps/.test(t.name)).map(t => t.name)); text(await tools.mcp__account_fixture__echo({})); try { const r = await tools.image_gen__imagegen({prompt:"Isolated local fixture"}); text({imageResult: typeof r}); } catch (e) { text("LOCAL_IMAGE_FIXTURE_ERROR " + String(e)); } try { text(await tools.web__run({search_query:[{q:"isolated local fixture"}],response_length:"short"})); } catch (e) { text("LOCAL_WEB_FIXTURE_ERROR " + String(e)); }' };
    return stream(body, item, account === accounts[0] ? 42 : 63);
  },
});
pool = openPool();
async function connect(launch) {
  const socket = new WebSocket(launch.args[1], { headers: { authorization: 'Bearer ' + launch.env.ACEDIA_CODEX_REMOTE_TOKEN } }); sockets.push(socket);
  await new Promise((resolve, reject) => { socket.once('open', resolve); socket.once('error', reject); });
  let id = 0; const callbacks = new Map(); let turnResult, compactions = 0;
  socket.on('message', raw => {
    const message = JSON.parse(raw);
    if (!message.method && callbacks.has(message.id)) {
      const job = callbacks.get(message.id); callbacks.delete(message.id); clearTimeout(job.timer); pending.delete(job.timer);
      message.error ? job.reject(new Error(JSON.stringify(message.error))) : job.resolve(message.result);
    }
    if (message.method === 'turn/completed') turnResult?.(message.params.turn);
    if (message.method === 'thread/compacted' || (message.method === 'item/completed' && message.params?.item?.type === 'contextCompaction')) compactions++;
    assert.notEqual(message.method, 'account/chatgptAuthTokens/refresh', 'The TUI must never compete with Acedia for auth refresh.');
  });
  socket.on('close', code => {
    for (const job of callbacks.values()) { clearTimeout(job.timer); pending.delete(job.timer); job.reject(new Error('Fixture socket closed: ' + code)); }
    callbacks.clear();
  });
  const call = (method, params = {}) => new Promise((resolve, reject) => {
    const next = ++id; const timer = setTimeout(() => reject(new Error('RPC timeout: ' + method)), 20000); pending.add(timer);
    callbacks.set(next, { resolve, reject, timer }); socket.send(JSON.stringify({ id: next, method, params }));
  });
  await call('initialize', { clientInfo: { name: 'acedia_fixture_tui', version: '1' }, capabilities: { experimentalApi: true } });
  socket.send(JSON.stringify({ method: 'initialized' }));
  return { call, get compactions() { return compactions; }, async turn(threadId, prompt, extraInput = []) {
    await this.complete(() => call('turn/start', { threadId, input: [{ type: 'text', text: prompt }, ...extraInput] }));
  }, async complete(start) {
    let timer;
    const finished = new Promise((resolve, reject) => { timer = setTimeout(() => reject(new Error('Turn timeout')), 30000); pending.add(timer); turnResult = resolve; });
    try {
      const started = await start();
      const result = await finished; assert.equal(result.status, 'completed', JSON.stringify(result.error));
      return { started, result };
    } finally { clearTimeout(timer); pending.delete(timer); turnResult = undefined; }
  } };
}
async function tui(launch, resumeId) {
  const responseCount = responses.length;
  const terminal = pty.spawn(binary, codexRemoteTuiArgs([...(resumeId ? ['resume', resumeId] : []), ...launch.args, ...configArgs,
    '--no-alt-screen', '--model', 'gpt-6-astra', '--sandbox', 'danger-full-access', '--ask-for-approval', 'never', 'TUI fixture; use localhost tools.'], root),
  { env: { ...env, ...launch.env, TERM: 'xterm-256color' }, cwd: root, cols: 140, rows: 40, useConpty: true });
  let output = '', exited = false;
  try {
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('TUI timeout: ' + output.slice(-4000))), 25000);
      terminal.onExit(({ exitCode }) => { exited = true; clearTimeout(timer); reject(new Error('TUI exited ' + exitCode + ': ' + output.slice(-4000))); });
      terminal.onData(chunk => {
        output = (output + chunk).slice(-32000);
        if (chunk.includes('\x1b[6n')) terminal.write('\x1b[1;1R');
        if (responses.length > responseCount && output.includes('NATIVE_TOOLS_OK')) { clearTimeout(timer); resolve(); }
      });
    });
  } finally {
    if (!exited) {
      const closed = new Promise(resolve => { const timer = setTimeout(resolve, 3000); terminal.onExit(() => { clearTimeout(timer); resolve(); }); });
      terminal.kill(); await closed;
    }
  }
}
async function exerciseImageHistory(client) {
  const imageThread = await client.call('thread/start', { model: 'gpt-6-astra', cwd: root, approvalPolicy: 'never', sandbox: 'read-only' });
  const chunk = (type, bytes) => {
    const result = Buffer.alloc(bytes.length + 12); result.writeUInt32BE(bytes.length); result.write(type, 4); bytes.copy(result, 8);
    result.writeUInt32BE(crc32(result.subarray(4, 8 + bytes.length)), 8 + bytes.length); return result;
  };
  const header = Buffer.alloc(13); header.writeUInt32BE(1, 0); header.writeUInt32BE(1, 4); header[8] = 8; header[9] = 6;
  const png = Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]), chunk('IHDR', header),
    chunk('IDAT', deflateSync(Buffer.from([0,255,255,255,255]))), chunk('IEND', Buffer.alloc(0))]);
  const image = 'data:image/png;base64,' + Buffer.concat([png, Buffer.alloc(Math.ceil(43 * 1024 * 1024 * 3 / 4 / 18))]).toString('base64');
  await client.turn(imageThread.thread.id, 'LARGE_IMAGE_CONTEXT_FIXTURE: preserve all 18 fixture images.',
    Array.from({ length: 18 }, () => ({ type: 'image', url: image })));
  const nativeRead = await client.call('thread/read', { threadId: imageThread.thread.id, includeTurns: true });
  assert.equal(nativeRead.thread.turns.flatMap(turn => turn.items).filter(item => item.type === 'userMessage').flatMap(item => item.content).filter(part => part.type === 'image').length, 18);
  assert.equal(imageRequests[0].images, 18);
  assert.ok(imageRequests[0].bytes > 43 * 1024 * 1024, 'The native CLI must send the complete image-rich request.');
  const imageResume = await client.call('thread/resume', { threadId: imageThread.thread.id });
  assert.equal(imageResume.thread.id, imageThread.thread.id);
  const before = client.compactions;
  await client.call('thread/compact/start', { threadId: imageThread.thread.id });
  for (let attempt = 0; attempt < 300 && client.compactions === before; attempt++) await new Promise(resolve => setTimeout(resolve, 100));
  assert.ok(client.compactions > before, 'The native compaction must complete through the relay.');
  await client.turn(imageThread.thread.id, 'LARGE_IMAGE_CONTEXT_FIXTURE: continue after native compaction.');
  console.log('ACCOUNT_POOL_NATIVE_43_MIB_IMAGE_HISTORY_RESUME_AND_COMPACTION_OK');
}
try {
  const ids = accounts.map(label => {
    const id = pool.create(label); const account = pool.account(id);
    account.auth = pool.seal(JSON.stringify({ auth_mode: 'chatgpt', tokens: { access_token: token(label), id_token: token(label), refresh_token: 'fixture-refresh', account_id: label } }));
    account.backendOrigin = base; account.status = 'ready';
    account.limits = { rateLimits: { planType: 'pro', primary: { usedPercent: 1 } } }; account.limitsAt = Date.now();
    pool.update(id, true); return id;
  });
  await pool.setEnabled(true);
  if (directModelRequests) {
    assert.equal(pool.server, null, 'Enabling account selection must not start an HTTP relay.');
    const defaultAuth = path.join(home, 'auth.json');
    const defaultLogin = JSON.stringify({ auth_mode: 'chatgpt', tokens: { access_token: token('fixture-default'),
      id_token: token('fixture-default'), refresh_token: 'fixture-default-refresh', account_id: 'fixture-default' } });
    fs.writeFileSync(defaultAuth, defaultLogin, { flag: 'wx' });
    const memoryFile = path.join(root, 'session-model-memory.json');
    let memory = new SessionModelMemory(memoryFile);
    const entry = { id: 'original', aiToolId: 'codex', cwd: root };
    const directSettings = { model: 'gpt-6-astra', effort: 'high', serviceTier: 'fast' };
    const context = { cwd: root, env, configArgs: [...configArgs, ...sessionModelArgs(directSettings)] };
    const first = await pool.launchNative('original', null, null, { ...context, onThreadSettings: ({ settings }) => {
      memory.remember({ ...entry, runtimeModelSettings: settings });
    } });
    const alternate = await pool.launchNative('independent', ids[1], null, context);
    assert.notEqual(new URL(first.args[1]).port, '3020');
    assert.equal((await fetch(first.args[1].replace('ws:', 'http:') + '/native-provider/responses', { method: 'POST' })).status, 404);
    const client = await connect(first), other = await connect(alternate);
    const thread = (await client.call('thread/start', { cwd: root, sandbox: 'read-only' })).thread;
    const otherThread = (await other.call('thread/start', { cwd: root, sandbox: 'read-only' })).thread;
    assert.notEqual(otherThread.id, thread.id);
    await client.turn(thread.id, 'original account direct request');
    await other.turn(otherThread.id, 'independent account direct request');
    pool.close(); pool = openPool();
    memory = new SessionModelMemory(memoryFile);
    const restoredSettings = memory.resolve(entry).settings;
    assert.equal(restoredSettings?.model, directSettings.model);
    assert.equal(restoredSettings.effort, directSettings.effort);
    assert.ok(['fast', 'priority'].includes(restoredSettings.serviceTier));
    assert.equal(pool.state.sessions.independent.preferredAccountId, ids[1]);
    const restored = { cwd: root, env, configArgs: [...configArgs, ...sessionModelArgs(restoredSettings)] };
    const same = await pool.launchNative('original', null, null, restored);
    const sameClient = await connect(same);
    const resumed = await sameClient.call('thread/resume', { threadId: thread.id });
    assert.equal(resumed.thread.id, thread.id);
    assert.equal(resumed.model, 'gpt-6-astra');
    assert.equal(resumed.reasoningEffort, 'high');
    assert.ok(['fast', 'priority'].includes(resumed.serviceTier), JSON.stringify(resumed.serviceTier));
    const handoff = pool.nativeHandoffFor('original', thread.id);
    assert.ok(handoff, 'Resumed thread must retain the native handoff channel.');
    const sent = await sameClient.complete(() => handoff.start(thread.id, 'direct native handoff', 'a3aaa3a2-6671-4fd3-9ed7-9508a40ef61a'));
    assert.equal(sent.started, sent.result.id);
    pool.account(ids[0]).limits = { rateLimits: { primary: { usedPercent: 100 } } };
    assert.equal(pool.eligible(pool.account(ids[0])), false);
    await sameClient.turn(thread.id, 'live turn leaves quota handling to Codex');
    const replacement = await pool.launchNative('original', null, null, restored);
    const switched = await connect(replacement);
    assert.equal((await switched.call('thread/resume', { threadId: thread.id })).thread.id, thread.id);
    await switched.turn(thread.id, 'same conversation after account switch');
    assert.deepEqual(responses.map(response => response.account), [accounts[0], accounts[1], accounts[0], accounts[0], accounts[1]]);
    assert.deepEqual(responses.map(response => response.threadId), [thread.id, otherThread.id, thread.id, thread.id, thread.id]);
    assert.ok(JSON.stringify(responses.at(-1).body.input).includes('original account direct request'));
    assert.ok(JSON.stringify(responses.at(-1).body.input).includes('direct native handoff'));
    assert.equal(responses.at(-1).body.reasoning?.effort, 'high');
    assert.equal(responses.at(-1).body.service_tier, 'priority');
    assert.equal(fs.readFileSync(defaultAuth, 'utf8'), defaultLogin);
    replacement.release();
    console.log('CODEX_DIRECT_MODEL_REQUESTS / AUTO_AND_MANUAL / SAME_CONVERSATION / MODEL_EFFORT_FAST / NATIVE_HANDOFF');
  } else if (imageContextOnly) {
    const launch = await pool.launchNative('image-context', ids[0], null, { cwd: root, env, configArgs });
    await exerciseImageHistory(await connect(launch));
    launch.release();
  } else {
  const launches = [], threadIds = [];
  for (let index = 0; index < ids.length; index++) {
    const launch = await pool.launchNative('session-' + index, ids[index], null, { cwd: root, env, configArgs }); launches.push(launch);
    const client = await connect(launch);
    const account = await client.call('account/read', { refreshToken: false }); assert.equal(account.workspaceRouting.chatgptAccountId, accounts[index]);
    const thread = await client.call('thread/start', { model: 'gpt-6-astra', cwd: root, approvalPolicy: 'never', sandbox: 'danger-full-access' });
    threadIds.push(thread.thread.id);
    await client.turn(thread.thread.id, 'Call the local image, web and MCP fixture tools. All endpoints point to localhost.');
    assert.equal(pool.account(ids[index]).limits.rateLimits.primary.usedPercent, index === 0 ? 42 : 63,
      'Native response quota must update the bound pool account without a manual refresh.');
    assert.equal(pool.account(ids[index]).limits.rateLimits.secondary.usedPercent, 17);
    assert.equal(pool.account(ids[index]).limits.rateLimits.planType, 'pro');
    assert.equal(fs.existsSync(path.join(home, 'auth.json')), false);
  }
  assert.ok(responses.length >= 4);
  assert.ok(responses.every(response => response.image));
  assert.ok(responses.some(response => response.turnState === 'fixture-turn-state'), 'The server turn state must reach continuation requests.');
  assert.deepEqual([...new Set(responses.map(response => response.account))], accounts);
  assert.equal(toolResults.length, 2);
  for (const result of toolResults) {
    assert.ok(!result.output.includes('FIXTURE_ERROR'), result.output);
    assert.ok(result.output.includes('imageResult') && result.output.includes('WEB_FIXTURE_OK') && result.output.includes('MCP_FIXTURE_OK'), result.output);
  }
  for (const account of accounts) {
    assert.deepEqual(toolRequests.filter(r => r.account === account).map(r => [r.endpoint, r.revision]), [
      ['/backend-api/codex/images/generations', 1], ['/backend-api/codex/images/generations', 2], ['/backend-api/codex/alpha/search', 2],
    ]);
  }
  pool.update(ids[0], false);
  const restarted = await pool.launchNative('session-0', null, null, { cwd: root, env, configArgs });
  launches.push(restarted);
  launches[0].release(); // An old PTY cleanup must not revoke the replacement.
  const resumed = await connect(restarted);
  assert.equal((await resumed.call('account/read', { refreshToken: false })).workspaceRouting.chatgptAccountId, accounts[1]);
  const continuation = await resumed.call('thread/resume', { threadId: threadIds[0] });
  assert.equal(continuation.thread.id, threadIds[0]);
  await tui(restarted, threadIds[0]);
  const last = responses.at(-1);
  assert.equal(last.account, accounts[1]);
  assert.ok(JSON.stringify(last.input).includes('Call the local image, web and MCP fixture tools.'));
  assert.ok(JSON.stringify(last.input).includes('TUI fixture; use localhost tools.'));
  assert.equal(last.threadId, threadIds[0]); assert.equal(last.sessionId, threadIds[0]);
  for (let attempt = 0; attempt < 100 && pool.state.recent.filter(record => record.operation === 'generation').length < responses.length; attempt++) {
    await new Promise(resolve => setTimeout(resolve, 10));
  }
  const generations = pool.state.recent.filter(record => record.operation === 'generation');
  assert.equal(generations.length, responses.length);
  assert.ok(generations.every(record => record.status === 'completed' && record.completionObserved && record.usageReported && record.cachedTokens === 4));
  console.log('ACCOUNT_POOL_NATIVE_CACHE_IDENTITY_AND_STREAM_USAGE_OK');
  console.log('ACCOUNT_POOL_NATIVE_ROLLING_QUOTA_UPDATES_OK');
  console.log('ACCOUNT_POOL_NATIVE_TUI_EXCLUSION_AND_RESUME_OK');
  for (const launch of launches) launch.release();
  assert.equal(pool.nativeSessions.size, 0);
  console.log('ACCOUNT_POOL_NATIVE_TOOLS_AND_ACCOUNT_ISOLATION_OK');
  }
} catch (error) {
  if (imageContextOnly) console.warn('IMAGE_CONTEXT_FIXTURE_REQUESTS', JSON.stringify(imageRequests));
  if (directModelRequests) console.warn('DIRECT_FIXTURE_EVENTS', JSON.stringify({ requests, modelAccounts: responses.map(response => response.account) }));
  throw error;
} finally {
  for (const timer of pending) clearTimeout(timer);
  for (const socket of sockets) socket.terminate();
  pool.close(); for (const client of modelSockets.clients) client.terminate(); modelSockets.close();
  backend.closeAllConnections(); await new Promise(resolve => backend.close(resolve));
  if (path.dirname(root) !== path.resolve(os.tmpdir()) || !path.basename(root).startsWith('acedia-native-tools-')) throw new Error('Unexpected cleanup path');
  await fs.promises.rm(root, { recursive: true, maxRetries: 10, retryDelay: 200 });
}
