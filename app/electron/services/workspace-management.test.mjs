import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import { afterEach, expect, it, vi } from 'vitest';
import { WorkspaceManagement } from './workspace-management.mjs';
import { HookService } from './hook-service.mjs';
import { SessionLaunchSettings } from './session-launch-settings.mjs';
import { SessionRouting } from './session-routing.mjs';
import { SessionRelocation } from './session-relocation.mjs';
import { SessionStart } from './session-start.mjs';
import { SessionRegistry } from './session-registry.mjs';
import { acediaCapabilities } from './acedia-capabilities.mjs';
import { LocalDashboardService } from './web-services.mjs';

const cleanups = [];
afterEach(async () => { for (const cleanup of cleanups.splice(0).reverse()) await cleanup(); });
function fixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'acedia-workspace-mcp-'));
  cleanups.push(() => {
    if (path.dirname(root) !== path.resolve(os.tmpdir()) || !path.basename(root).startsWith('acedia-workspace-mcp-')) throw new Error('Unexpected cleanup path');
    fs.rmSync(root, { recursive: true });
  });
  const catalog = { projects: [], agents: [], availableTools: [{ id: 'codex', label: 'Codex' }] };
  const active = new Set(['caller']);
  const create = vi.fn(async payload => {
    const id = 'session-' + create.mock.calls.length;
    if (payload.project) catalog.projects.push({ id: payload.projectId, ...payload.project });
    catalog.agents.push({ id, projectId: payload.projectId, name: payload.name, aiToolId: payload.aiToolId });
    if (payload.start !== false) active.add(id); return { id };
  });
  const service = new WorkspaceManagement({ catalog: () => catalog, create, isActive: id => active.has(id) });
  return { root, catalog, create, active, service, call: (action, body = {}) => service.handle({ agentId: 'caller', action, body }) };
}
it('registers a folder once, creates its first session and supports idempotent additional sessions', async () => {
  const f = fixture();
  const first = await f.call('create-project', { folder: f.root });
  expect(first).toMatchObject({ created: true, sessionId: 'session-1', active: true });
  expect(f.create.mock.calls[0][0]).toMatchObject({ project: { folder: fs.realpathSync(f.root) }, aiToolId: 'codex', workspaceManaged: true });
  expect(f.create.mock.calls[0][0]).not.toHaveProperty('dangerous');
  expect(await f.call('create-project', { folder: path.join(f.root, '.') })).toMatchObject({ created: false, projectId: first.projectId });
  const body = { projectId: first.projectId, name: 'Second', requestKey: 'second' };
  const [second, retried] = await Promise.all([f.call('create-session', body), f.call('create-session', body)]);
  expect(second).toMatchObject({ created: true, sessionId: 'session-2', active: true });
  expect(retried).toMatchObject({ created: false, sessionId: second.sessionId });
  expect(f.create).toHaveBeenCalledTimes(2);
  expect(f.create.mock.calls[1][0]).not.toHaveProperty('dangerous');
  f.active.delete(second.sessionId);
  expect((await f.call('create-session', body)).active).toBe(false);
  await expect(f.call('create-session', { ...body, name: 'Different' })).rejects.toMatchObject({ statusCode: 409 });
  expect((await f.call('list')).sessions).toHaveLength(2);
});
it('filters the session catalog with ordered pages and leaves other session state unread', async () => {
  const f = fixture();
  f.catalog.agents.push(
    { id: 'd', projectId: 'p', name: 'Other tool', aiToolId: 'claude' },
    { id: 'c', projectId: 'p', name: '작업 Worker', aiToolId: 'codex', sessionHierarchy: { parentId: 'a' } },
    { id: 'a', projectId: 'p', name: 'Manager', aiToolId: 'codex' },
    { id: 'b', projectId: 'p', name: '작업 LEAF', aiToolId: 'codex', sessionHierarchy: { parentId: 'a' } },
  );
  f.active.add('a');
  f.service.sessionState = vi.fn(id => ({ conversationId: `native-${id}` }));
  const filter = { projectId: 'p', parentSessionId: 'a', aiToolId: 'codex', query: '작업', active: false, limit: 1 };
  const page = await f.call('list-sessions', filter);
  expect(page).toMatchObject({ sessions: [{ id: 'b', active: false, conversationId: 'native-b' }], hasMore: true, nextAfter: 'b' });
  expect(f.service.sessionState).toHaveBeenCalledExactlyOnceWith('b');
  f.catalog.agents = f.catalog.agents.filter(agent => agent.id !== 'b');
  expect(await f.call('list-sessions', { ...filter, after: page.nextAfter })).toMatchObject({ sessions: [{ id: 'c' }], hasMore: false, nextAfter: null });
  expect(await f.call('list-sessions', { parentSessionId: null, active: true, query: 'MANAGER' })).toMatchObject({ sessions: [{ id: 'a' }] });
  for (const invalid of [{ active: 'false' }, { limit: 101 }, { after: '' }, { projectId: ' p' }, { parentSessionId: false }, { query: '\0' }, { unknown: true }]) {
    await expect(f.call('list-sessions', invalid)).rejects.toMatchObject({ statusCode: 400 });
  }
});
it.each([false, true])('defers new task permissions to coordinator defaults without inheriting or editing owner Dangerous=%s', async dangerous => {
  const f = fixture();
  f.catalog.projects.push({ id: 'own', name: 'Own', folder: f.root });
  const owner = { id: 'caller', projectId: 'own', aiToolId: 'codex', dangerous };
  f.catalog.agents.push(owner);
  const before = structuredClone(owner);
  const modelSettings = { model: 'fixture-model', effort: 'high' };
  await f.service.createTaskSession({ id: 'worker', ownerId: 'caller', projectId: 'own', folder: f.root, name: 'Worker', modelSettings });
  expect(f.create.mock.lastCall[0]).toMatchObject({ id: 'worker', aiToolId: 'codex', modelSettings, workspaceManaged: true, sessionHierarchy: { parentId: 'caller', createdById: 'caller', inheritModel: false } });
  expect(f.create.mock.lastCall[0]).not.toHaveProperty('dangerous');
  expect(owner).toEqual(before);
  expect(f.active.has('caller')).toBe(true);
});
it('rejects missing folders, relative paths, unsupported tools, stale callers and unsafe extra options', async () => {
  const f = fixture();
  for (const body of [{ folder: '.' }, { folder: path.join(f.root, 'missing') }, { folder: f.root, aiToolId: 'disabled' }, { folder: f.root, dangerous: true }, []]) {
    await expect(f.call('create-project', body)).rejects.toThrow();
  }
  await expect(f.call('create-session', { projectId: 'missing', requestKey: 'a' })).rejects.toMatchObject({ statusCode: 404 });
  f.active.clear(); await expect(f.call('list')).rejects.toMatchObject({ statusCode: 409 });
  expect(f.create).not.toHaveBeenCalled();
});
it('records the caller and parents a created session only within its own project', async () => {
  const f = fixture();
  f.catalog.projects.push({ id: 'own', name: 'Own', folder: f.root }, { id: 'other', name: 'Other', folder: f.root });
  f.catalog.agents.push({ id: 'caller', projectId: 'own', aiToolId: 'codex' });
  await f.call('create-session', { projectId: 'own', requestKey: 'child' });
  expect(f.create.mock.calls[0][0].sessionHierarchy).toEqual({ parentId: 'caller', createdById: 'caller', inheritFolder: true, inheritInstructions: true, inheritModel: true });
  await f.call('create-session', { projectId: 'other', requestKey: 'peer' });
  expect(f.create.mock.calls[1][0].sessionHierarchy).toEqual({ createdById: 'caller' });
});
it('creates standby projects and children in an explicit folder under a chosen same-project parent', async () => {
  const f = fixture();
  const project = await f.call('create-project', { folder: f.root, start: false });
  expect(project.active).toBe(false);
  const folder = path.join(f.root, 'PCGLab'); fs.mkdirSync(folder);
  const body = { projectId: project.projectId, parentSessionId: project.sessionId, folder, name: 'PCGLab', start: false, requestKey: 'standby' };
  const child = await f.call('create-session', body);
  expect(child).toMatchObject({ active: false, created: true });
  expect(f.create.mock.lastCall[0]).toMatchObject({ start: false, sessionHierarchy: { parentId: project.sessionId, createdById: 'caller', inheritFolder: false, folderOverride: fs.realpathSync(folder) } });
  expect(await f.call('create-session', body)).toMatchObject({ sessionId: child.sessionId, created: false, active: false });
  await expect(f.call('create-session', { ...body, start: true })).rejects.toMatchObject({ statusCode: 409 });
  await f.call('create-session', { ...body, parentSessionId: null, requestKey: 'independent' });
  expect(f.create.mock.lastCall[0].sessionHierarchy.parentId).toBeUndefined();
  expect(f.create.mock.lastCall[0].sessionHierarchy.createdById).toBe('caller');
});
it('rejects invalid start/parent/folder options without creating or launching a child', async () => {
  const f = fixture(); const first = await f.call('create-project', { folder: f.root });
  f.catalog.projects.push({ id: 'other', folder: f.root });
  f.catalog.agents.push({ id: 'outside', projectId: 'other', aiToolId: 'codex' });
  for (const extra of [{ start: 'false' }, { start: null }, { parentSessionId: false }, { parentSessionId: '' }, { parentSessionId: 'missing' }, { parentSessionId: 'outside' }, { folder: '.' }, { folder: path.join(f.root, 'missing') }, { folder: null }]) {
    await expect(f.call('create-session', { projectId: first.projectId, requestKey: 'invalid', ...extra })).rejects.toThrow();
  }
  expect(f.create).toHaveBeenCalledTimes(1);
});

it('defaults to the designated parent provider and resolves launch settings against that parent', async () => {
  const f = fixture();
  const modelSettings = { model: 'sonnet', effort: 'high' };
  const parent = { id: 'manager', projectId: 'own', aiToolId: 'claude' };
  f.catalog.projects.push({ id: 'own', folder: f.root });
  f.catalog.agents.push({ id: 'caller', projectId: 'own', aiToolId: 'codex' }, parent);
  f.catalog.availableTools.push({ id: 'claude', label: 'Claude' });
  f.service.resolveLaunch = vi.fn(async () => ({ modelSettings, claudeAccountId: 'parent-account' }));
  const body = { projectId: 'own', parentSessionId: 'manager', requestKey: 'inherit' };

  const child = await f.call('create-session', body);
  expect(f.service.resolveLaunch).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ ownerId: 'manager', aiToolId: 'claude' }));
  expect(f.create.mock.lastCall[0]).toMatchObject({ aiToolId: 'claude', modelSettings, claudeAccountId: 'parent-account',
    sessionHierarchy: { parentId: 'manager', createdById: 'caller', inheritModel: false } });
  parent.aiToolId = 'codex';
  expect(await f.call('create-session', body)).toMatchObject({ created: false, sessionId: child.sessionId });
  expect(f.create).toHaveBeenCalledOnce();
});

it('retains a timeout result so a retry cannot create another session, and reports registered sessions whose launch failed', async () => {
  const f = fixture(); const first = await f.call('create-project', { folder: f.root });
  f.create.mockRejectedValueOnce(Object.assign(new Error('acknowledgement timeout'), { statusCode: 504 }));
  const body = { projectId: first.projectId, requestKey: 'uncertain' };
  await expect(f.call('create-session', body)).rejects.toMatchObject({ statusCode: 504 });
  await expect(f.call('create-session', body)).rejects.toMatchObject({ statusCode: 504 });
  expect(f.create).toHaveBeenCalledTimes(2);
  f.create.mockResolvedValueOnce({ id: 'inactive', startError: 'CLI unavailable' });
  expect(await f.call('create-session', { ...body, requestKey: 'launch-failed' })).toMatchObject({ created: true, active: false, startError: 'CLI unavailable' });
});
it('exposes authenticated workspace tools over the real stdio MCP bridge, rejecting browser origins and invalid bodies', async () => {
  const f = fixture();
  const hook = new HookService({ baseDir: path.join(f.root, 'hook'), workspaceProvider: request => f.service.handle(request) });
  await hook.start();
  cleanups.push(() => new Promise(resolve => { hook.server.closeAllConnections(); hook.server.close(resolve); }));
  const url = `http://127.0.0.1:${hook.port}/integration/v1/workspace/projects`;
  expect((await fetch(url)).status).toBe(401);
  const headers = { authorization: 'Bearer ' + hook.token, 'x-acedia-agent-id': 'caller', 'content-type': 'application/json' };
  expect((await fetch(url, { headers: { ...headers, origin: 'https://unrelated.invalid' } })).status).toBe(403);
  expect((await fetch(url, { method: 'POST', headers, body: '[]' })).status).toBe(400);
  const child = spawn(process.execPath, [fileURLToPath(new URL('./browser-mcp-server.mjs', import.meta.url))], { windowsHide: true, env: { ...process.env,
    MULTIAGENT_PORT: String(hook.port), MULTIAGENT_TOKEN: hook.token, MULTIAGENT_AGENT_ID: 'caller',
    MULTIAGENT_RUNTIME_FILE: hook.infoPath, MULTIAGENT_RUNTIME_ID: hook.runtimeId }, stdio: ['pipe', 'pipe', 'ignore'] });
  cleanups.push(() => { child.stdin.end(); child.kill(); });
  let nextId = 0, buffer = ''; const pending = new Map();
  child.stdout.on('data', chunk => {
    buffer += chunk; let newline;
    while ((newline = buffer.indexOf('\n')) >= 0) {
      const message = JSON.parse(buffer.slice(0, newline)); buffer = buffer.slice(newline + 1);
      pending.get(message.id)?.(message.result); pending.delete(message.id);
    }
  });
  const rpc = (method, params = {}) => new Promise(resolve => { const id = ++nextId; pending.set(id, resolve); child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n'); });
  await rpc('initialize');
  const exposed = (await rpc('tools/list')).tools;
  const allCapabilities = acediaCapabilities({ services: new Proxy({}, { get: () => true }), host: { version: 'test' }, caller: { sessionId: 'caller', active: true } });
  expect(new Set(allCapabilities.tools)).toEqual(new Set(exposed.map(tool => tool.name)));
  expect(exposed.find(tool => tool.name === 'acedia_connection').annotations.readOnlyHint).toBe(true);
  expect(exposed.find(tool => tool.name === 'acedia_board').annotations.readOnlyHint).toBe(true);
  f.service.board = { snapshot: vi.fn(async revision => revision === 'known' ? { revision, unchanged: true } : { revision: 'known', sessions: [{ id: 'worker' }] }),
    transferDetail: vi.fn(async id => ({ id, from: 'caller', to: 'worker', message: '원문\n<script>text</script>' })) };
  expect((await rpc('tools/call', { name: 'acedia_board', arguments: {} })).structuredContent).toMatchObject({ revision: 'known', sessions: [{ id: 'worker' }] });
  expect((await rpc('tools/call', { name: 'acedia_board', arguments: { revision: 'known' } })).structuredContent).toEqual({ revision: 'known', unchanged: true });
  expect((await rpc('tools/call', { name: 'acedia_board', arguments: { transferId: 'request' } })).structuredContent).toMatchObject({ id: 'request', message: '원문\n<script>text</script>' });
  expect((await rpc('tools/call', { name: 'acedia_board', arguments: { transferId: 'request', revision: 'known' } })).isError).toBe(true);
  const boardUrl = `http://127.0.0.1:${hook.port}/integration/v1/workspace/board`;
  const boardRead = (h, body = {}) => fetch(boardUrl, { method: 'POST', headers: h, body: JSON.stringify(body) });
  expect((await boardRead({ 'content-type': 'application/json' })).status).toBe(401);
  expect((await boardRead({ ...headers, origin: 'https://unrelated.invalid' })).status).toBe(403);
  expect((await boardRead({ ...headers, 'x-acedia-agent-id': 'inactive' })).status).toBe(409);
  expect(f.create).not.toHaveBeenCalled();
  f.service.hostInfo = () => ({ version: '1.8.2.16' });
  const connected = await rpc('tools/call', { name: 'acedia_connection', arguments: {} });
  expect(connected.structuredContent).toMatchObject({ connected: true, status: 'ready', host: { version: '1.8.2.16' },
    features: { workspace: { supported: true, available: true }, routing: { supported: false, available: false } } });
  const capabilitiesUrl = `http://127.0.0.1:${hook.port}/integration/v1/workspace/capabilities`;
  expect((await fetch(capabilitiesUrl)).status).toBe(401);
  expect((await fetch(capabilitiesUrl, { headers: { ...headers, origin: 'https://unrelated.invalid' } })).status).toBe(403);
  const inactiveConnection = await fetch(capabilitiesUrl, { headers: { ...headers, 'x-acedia-agent-id': 'inactive' } });
  expect(inactiveConnection.status).toBe(200);
  expect(await inactiveConnection.json()).toMatchObject({ status: 'caller-unregistered', features: { workspace: { supported: true, available: false } } });
  expect(JSON.stringify(connected)).not.toContain(hook.token);
  expect(exposed.map(t => t.name)).toEqual(expect.arrayContaining(['acedia_projects', 'acedia_project_create', 'acedia_session_create', 'acedia_session_run', 'acedia_session_run_status', 'acedia_session_settings', 'acedia_session_start', 'acedia_session_stop', 'acedia_sessions_organize', 'acedia_sessions_relocate', 'acedia_session_send', 'acedia_session_delivery', 'browser_open']));
  expect(exposed.find(t => t.name === 'acedia_session_create').inputSchema.properties).toMatchObject({ start: { type: 'boolean' }, folder: { type: 'string' }, parentSessionId: { type: ['string', 'null'] } });
  const created = await rpc('tools/call', { name: 'acedia_project_create', arguments: { folder: f.root, name: 'Fixture' } });
  expect(created.structuredContent).toMatchObject({ created: true, active: true });
  const listed = await rpc('tools/call', { name: 'acedia_projects' });
  expect(listed.structuredContent.projects[0].name).toBe('Fixture');
  for (const action of ['send', 'delivery', 'run', 'run-status', 'session-settings', 'session-routing', 'relocate-sessions', 'start', 'restart-session', 'stop', 'organize-sessions', 'delete-session']) {
    const endpoint = `http://127.0.0.1:${hook.port}/integration/v1/workspace/${action}`;
    expect((await fetch(endpoint, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })).status).toBe(401);
    expect((await fetch(endpoint, { method: 'POST', headers: { ...headers, origin: 'https://unrelated.invalid' }, body: '{}' })).status).toBe(403);
    expect((await fetch(endpoint, { method: 'POST', headers: { ...headers, 'x-acedia-agent-id': 'inactive' }, body: '{}' })).status).toBe(409);
    expect((await fetch(endpoint, { method: 'POST', headers, body: '{}' })).status).toBe(503);
  }
  const handleRun = vi.fn(async ({ action, agentId, body }) => ({ action, ownerId: agentId, requestKey: body.requestKey, sessionId: 'stable-child', phase: 'starting' }));
  f.service.runs = { handle: handleRun };
  const launchRun = await rpc('tools/call', { name: 'acedia_session_run', arguments: { projectId: 'project', aiToolId: 'claude', requestKey: 'child', message: '한글 지시' } });
  expect(launchRun.structuredContent).toMatchObject({ action: 'run', ownerId: 'caller', sessionId: 'stable-child' });
  const runStatus = await rpc('tools/call', { name: 'acedia_session_run_status', arguments: { requestKey: 'child' } });
  expect(runStatus.structuredContent.action).toBe('run-status');
  expect(handleRun.mock.calls[0][0].body).toMatchObject({ aiToolId: 'claude', message: '한글 지시' });
  const target = f.catalog.agents[0]; target.dangerous = false; f.active.delete(target.id);
  const registry = new SessionRegistry({ catalog: () => f.catalog, active: id => f.active.has(id),
    dispatch: payload => { queueMicrotask(() => void registry.complete({ ...payload, ok: true })); return true; },
    verifySaved: async (operation, body) => {
      if (operation === 'stop') { f.active.delete(body.sessionId); return { sessionId: body.sessionId, active: false }; }
      if (operation === 'delete') {
        f.catalog.agents = f.catalog.agents.filter(agent => agent.id !== body.sessionId);
        return { sessionId: body.sessionId, deleted: true, active: false };
      }
      for (const change of body.changes) { const a = f.catalog.agents.find(a => a.id === change.sessionId); if (change.name) a.name = change.name; }
      return { sessions: body.changes };
    } });
  cleanups.push(() => registry.close()); f.service.registry = registry;
  const renamed = await rpc('tools/call', { name: 'acedia_sessions_organize', arguments: { changes: [{ sessionId: target.id, name: 'Coordinator', expectedName: target.name }] } });
  expect(renamed.structuredContent).toMatchObject({ saved: true, sessions: [{ sessionId: target.id, name: 'Coordinator' }] });
  expect((await rpc('tools/call', { name: 'acedia_session_stop', arguments: { sessionId: target.id } })).structuredContent).toMatchObject({ saved: true, active: false });
  expect((await rpc('tools/call', { name: 'acedia_session_stop', arguments: { sessionId: 'caller' } })).isError).toBe(true);
  const settings = new SessionLaunchSettings({ agentFor: id => f.catalog.agents.find(item => item.id === id), active: id => f.active.has(id),
    dispatch: payload => { queueMicrotask(() => void settings.complete({ ...payload, ok: true })); return true; },
    verifySaved: async payload => { target.dangerous = payload.dangerous; } });
  cleanups.push(() => settings.close()); f.service.sessionSettings = settings;
  const read = await rpc('tools/call', { name: 'acedia_session_settings', arguments: { sessionId: target.id } });
  expect(read.structuredContent).toMatchObject({ dangerous: false, active: false });
  const saved = await rpc('tools/call', { name: 'acedia_session_settings', arguments: { sessionId: target.id, dangerous: true, expectedDangerous: false } });
  expect(saved.structuredContent).toMatchObject({ dangerous: true, saved: true, active: false, appliesOn: 'next_start' });
  expect((await rpc('tools/call', { name: 'acedia_projects' })).structuredContent.sessions[0].dangerous).toBe(true);
  const endpoint = `http://127.0.0.1:${hook.port}/integration/v1/workspace/session-settings`;
  expect((await fetch(endpoint, { method: 'POST', headers: { ...headers, 'content-type': 'text/plain' }, body: '{}' })).status).toBe(415);
  expect((await fetch(endpoint, { method: 'POST', headers, body: JSON.stringify({ sessionId: target.id, dangerous: 'true' }) })).status).toBe(400);
  expect((await fetch(endpoint, { method: 'POST', headers, body: JSON.stringify({ sessionId: 'missing' }) })).status).toBe(404);
  const poolInfo = { enabled: true, writable: true, routed: true, assignedAccountId: 'old',
    accounts: [{ id: 'old', label: '이전 계정', available: true }, { id: 'new', label: 'sub5tudio', available: true }] };
  const routing = new SessionRouting({ agentFor: id => f.catalog.agents.find(a => a.id === id), active: id => f.active.has(id), pool: () => poolInfo,
    dispatch: payload => { queueMicrotask(() => void routing.complete({ ...payload, ok: true })); return true; },
    verifySaved: async change => { target.codexPoolAccountId = change.accountId || undefined; } });
  cleanups.push(() => routing.close()); f.service.sessionRouting = routing;
  const routingRead = await rpc('tools/call', { name: 'acedia_session_routing', arguments: { sessionId: target.id } });
  expect(routingRead.structuredContent).toMatchObject({ preferredAccountId: null, active: false, accounts: [{ id: 'old' }, { id: 'new' }] });
  const pin = await rpc('tools/call', { name: 'acedia_session_routing', arguments: { sessionId: target.id, accountId: 'new', expectedAccountId: null } });
  expect(pin.structuredContent).toMatchObject({ saved: true, preferredAccountId: 'new', appliesOn: 'next_start' });
  f.active.add(target.id);
  const routingEndpoint = `http://127.0.0.1:${hook.port}/integration/v1/workspace/session-routing`;
  const auto = await fetch(routingEndpoint, { method: 'POST', headers, body: JSON.stringify({ sessionId: target.id, accountId: null, expectedAccountId: 'new' }) });
  expect(auto.status).toBe(200);
  expect(await auto.json()).toMatchObject({ saved: true, preferredAccountId: null, runningAccountId: 'old', active: true });
  expect(poolInfo.assignedAccountId).toBe('old');
  expect((await fetch(routingEndpoint, { method: 'POST', headers: { ...headers, 'content-type': 'text/plain' }, body: '{}' })).status).toBe(415);
  expect((await fetch(routingEndpoint, { method: 'POST', headers, body: JSON.stringify({ sessionId: target.id, accountId: 'new' }) })).status).toBe(400);
  expect((await fetch(routingEndpoint, { method: 'POST', headers, body: JSON.stringify({ sessionId: 'missing' }) })).status).toBe(404);
  f.active.delete(target.id);
  target.folder = f.root;
  const destination = path.join(f.root, 'RnDHub'); fs.mkdirSync(destination);
  f.catalog.projects.push({ id: 'rnd', name: 'RnDHub', folder: destination });
  const relocation = new SessionRelocation({ catalog: () => f.catalog, active: id => f.active.has(id),
    dispatch: payload => { queueMicrotask(() => void relocation.complete({ ...payload, ok: true })); return true; },
    verifySaved: async moves => { for (const move of moves) Object.assign(f.catalog.agents.find(a => a.id === move.sessionId), { folder: move.folder, projectId: move.projectId }); } });
  f.service.relocation = relocation; cleanups.push(() => relocation.close());
  const body = { moves: [{ sessionId: target.id, expectedProjectId: target.projectId, expectedFolder: target.folder, projectId: 'rnd', folder: destination }] };
  const moved = await rpc('tools/call', { name: 'acedia_sessions_relocate', arguments: body });
  expect(moved.structuredContent).toMatchObject({ saved: true, active: false, moves: [{ sessionId: target.id, projectId: 'rnd', folder: fs.realpathSync(destination) }] });
  expect((await rpc('tools/call', { name: 'acedia_projects' })).structuredContent.sessions[0]).toMatchObject({ projectId: 'rnd', folder: fs.realpathSync(destination), dangerous: true });
  const activate = vi.fn(async id => { const alreadyActive = f.active.has(id); f.active.add(id); return { active: true, restarted: !alreadyActive }; });
  f.service.sessionStart = new SessionStart({ agentFor: id => f.catalog.agents.find(a => a.id === id), activate });
  const start = () => rpc('tools/call', { name: 'acedia_session_start', arguments: { sessionId: target.id } });
  expect((await start()).structuredContent).toMatchObject({ sessionId: target.id, active: true, started: true, background: true });
  expect((await start()).structuredContent).toMatchObject({ started: false, active: true });
  expect(activate).toHaveBeenCalledTimes(2);
  expect((await rpc('tools/call', { name: 'acedia_projects' })).structuredContent.sessions[0]).toMatchObject({ active: true, dangerous: true, projectId: 'rnd' });
  expect(f.catalog.agents).toHaveLength(1);
  const startEndpoint = `http://127.0.0.1:${hook.port}/integration/v1/workspace/start`;
  expect((await fetch(startEndpoint, { method: 'POST', headers, body: JSON.stringify({ sessionId: 'missing' }) })).status).toBe(404);
  expect((await fetch(startEndpoint, { method: 'POST', headers, body: JSON.stringify({ sessionId: target.id, focus: true }) })).status).toBe(400);
  expect((await rpc('tools/call', { name: 'acedia_session_start', arguments: { sessionId: 'missing' } })).isError).toBe(true);
  f.service.readiness = vi.fn(async body => ({ sessionId: body.sessionId, active: true, ready: false, firstMessageReady: false, conversationId: null, phase: 'folder-trust' }));
  const state = await rpc('tools/call', { name: 'acedia_session_status', arguments: { sessionId: target.id, waitMs: 1000 } });
  expect(state.structuredContent).toMatchObject({ sessionId: target.id, phase: 'folder-trust', conversationId: null, ready: false });
  expect(f.service.readiness).toHaveBeenCalledWith({ sessionId: target.id, waitMs: 1000 });
  const statusEndpoint = `http://127.0.0.1:${hook.port}/integration/v1/workspace/session-status`;
  expect((await fetch(statusEndpoint, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ sessionId: target.id }) })).status).toBe(401);

  const dashboard = new LocalDashboardService({ title: 'Fixture', baseDir: f.root, configName: 'dashboard.json', defaultPort: 0, allowLan: true });
  cleanups.push(() => dashboard.stop());
  dashboard.config.lanEnabled = true;
  const originalConfig = { ...dashboard.config };
  f.service.dashboard = action => dashboard.controlLocal(action);
  const dashboardUrl = `http://127.0.0.1:${hook.port}/integration/v1/workspace/dashboard`;
  const dashboardPost = (headers, body = { action: 'start' }) => fetch(dashboardUrl, { method: 'POST', headers, body: JSON.stringify(body) });
  const dashboardCall = action => rpc('tools/call', { name: 'acedia_dashboard', arguments: { action } });
  expect((await dashboardPost({ 'content-type': 'application/json' })).status).toBe(401);
  expect((await dashboardPost({ ...headers, origin: 'https://unrelated.invalid' })).status).toBe(403);
  expect((await dashboardPost({ ...headers, 'x-acedia-agent-id': 'inactive' })).status).toBe(409);
  expect((await dashboardPost(headers)).status).toBe(403); // Live but not registered.
  const caller = { id: 'caller', aiToolId: 'codex', sshHostId: 'ssh-host' };
  f.catalog.agents.push(caller);
  expect((await dashboardPost(headers)).status).toBe(403);
  expect(f.service.capabilities('caller').features.dashboard).toMatchObject({ supported: true, available: false, reason: 'caller-not-local' });
  delete caller.sshHostId;
  expect(f.service.capabilities('caller').features.dashboard).toMatchObject({ supported: true, available: true });
  expect((await dashboardPost(headers, { action: 'start', port: 8888 })).status).toBe(400);
  const stopped = { running: false, url: null, port: null, lanActive: false };
  expect((await dashboardCall('status')).structuredContent).toEqual(stopped);

  const [started, duplicate] = await Promise.all([dashboardCall('start'), dashboardCall('start')]);
  expect(duplicate.structuredContent).toEqual(started.structuredContent);
  const running = started.structuredContent;
  expect(running).toEqual({ running: true, url: `http://127.0.0.1:${running.port}`, port: expect.any(Number), lanActive: false });
  expect(dashboard.server.address().address).toBe('127.0.0.1');
  expect((await fetch(`${running.url}/api/state`)).status).toBe(200);
  expect((await dashboardCall('stop')).structuredContent).toEqual(stopped);
  await expect(fetch(`${running.url}/api/state`)).rejects.toThrow();
  expect((await dashboardCall('stop')).structuredContent).toEqual(stopped);
  expect(dashboard.config).toEqual(originalConfig);

  await dashboard.start(); // The desktop path still honors the saved LAN mode.
  expect((await dashboardCall('status')).structuredContent).toMatchObject({ running: true, lanActive: true });
  for (const action of ['start', 'stop']) expect((await dashboardPost(headers, { action })).status).toBe(409);
  expect(dashboard.server.listening).toBe(true);

  const deleteBody = { sessionId: target.id, expectedProjectId: target.projectId, expectedName: target.name };
  const deleteSession = body => rpc('tools/call', { name: 'acedia_session_delete', arguments: body });
  expect(exposed.find(tool => tool.name === 'acedia_session_delete').annotations.destructiveHint).toBe(true);
  expect((await deleteSession(deleteBody)).isError).toBe(true); // Caller has no registered project yet.
  caller.projectId = f.catalog.projects[0].id;
  const restartBody = { sessionId: target.id, expectedConversationId: 'native-session' };
  f.service.sessionRestart = vi.fn(async body => ({ ...body, restarted: true, active: true }));
  const restart = body => rpc('tools/call', { name: 'acedia_session_restart', arguments: body });
  expect((await restart({ ...restartBody, sessionId: 'caller' })).isError).toBe(true);
  expect((await restart({ sessionId: target.id })).isError).toBe(true);
  expect((await restart(restartBody)).structuredContent).toMatchObject({ sessionId: target.id, restarted: true });
  expect(f.service.sessionRestart).toHaveBeenCalledExactlyOnceWith(restartBody);
  expect((await rpc('tools/call', { name: 'acedia_sessions_list', arguments: { projectId: target.projectId, active: true } })).structuredContent)
    .toMatchObject({ sessions: [{ id: target.id, active: true }], hasMore: false });
  const listEndpoint = `http://127.0.0.1:${hook.port}/integration/v1/workspace/list-sessions`;
  expect((await fetch(listEndpoint, { method: 'POST', headers: { ...headers, origin: 'https://unrelated.invalid' }, body: '{}' })).status).toBe(403);
  expect((await deleteSession({ ...deleteBody, sessionId: 'caller' })).isError).toBe(true);
  expect((await deleteSession(deleteBody)).isError).toBe(true); // Target still running.
  f.active.delete(target.id);
  fs.writeFileSync(path.join(destination, 'save.dat'), 'project file');
  expect((await deleteSession(deleteBody)).structuredContent).toMatchObject({ sessionId: target.id, saved: true, deleted: true, active: false });
  const afterDelete = (await rpc('tools/call', { name: 'acedia_projects' })).structuredContent;
  expect(afterDelete.sessions.map(agent => agent.id)).toEqual(['caller']);
  expect(afterDelete.projects.some(project => project.id === target.projectId)).toBe(true);
  expect(fs.readFileSync(path.join(destination, 'save.dat'), 'utf8')).toBe('project file');
  expect((await deleteSession(deleteBody)).isError).toBe(true);
});
