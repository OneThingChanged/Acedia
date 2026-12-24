import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { acediaCapabilities } from './acedia-capabilities.mjs';

const fail = (message, statusCode = 400) => Object.assign(new Error(message), { statusCode });
const string = value => typeof value === 'string' ? value.trim() : '';
const identifier = value => typeof value === 'string' && value.length <= 256 && value.trim() === value
  && value.length > 0 && !/[\x00-\x1f]/.test(value);
const folderKey = value => {
  if (typeof value !== 'string' || !value) return '';
  try { value = fs.realpathSync(value); } catch { value = path.resolve(value); }
  return process.platform === 'win32' ? value.toLowerCase() : value;
};

/** Authenticated local MCP operations. Creation is acknowledged by the same
 * coordinator that owns the UI, after persistence and the first launch attempt.
 */
export class WorkspaceManagement {
  constructor({ catalog, create, isActive, board = null, dashboard = null, deliveries = null, messages = null, sessionSettings = null, sessionRouting = null, sessionStart = null, sessionRestart = null, readiness = null, relocation = null, registry = null, resolveLaunch = null, sessionState = () => ({}), hostInfo = () => ({}), browserAvailable = () => false, skillStatus = () => null }) {
    Object.assign(this, { catalog, create, isActive, board, dashboard, deliveries, messages, sessionSettings, sessionRouting, sessionStart, sessionRestart, readiness, relocation, registry, resolveLaunch, sessionState });
    this.queue = Promise.resolve(); this.results = new Map();
    Object.assign(this, { hostInfo, browserAvailable, skillStatus });
  }
  capabilities(agentId) {
    if (typeof agentId !== 'string' || agentId.length > 256 || /[\x00-\x1f]/.test(agentId)) throw fail('올바른 호출 세션 ID가 필요합니다.');
    const agent = (this.catalog().agents || []).find(a => a.id === agentId);
    return acediaCapabilities({ services: { ...this, browser: this.browserAvailable() }, host: this.hostInfo(),
      caller: { sessionId: agentId, registered: Boolean(agent), active: this.isActive(agentId), local: agent && !agent.sshHostId, aiToolId: agent?.aiToolId },
      skills: agent ? this.skillStatus(agentId) : null });
  }
  sessionSummary(agent, active = this.isActive(agent.id)) {
    return { id: agent.id, projectId: agent.projectId, folder: agent.folder, name: agent.name, aiToolId: agent.aiToolId,
      dangerous: agent.dangerous === true, active, ...this.sessionState(agent.id),
      ...(agent.sessionHierarchy?.parentId ? { parentSessionId: agent.sessionHierarchy.parentId } : {}),
      ...(agent.sessionHierarchy?.createdById ? { createdBySessionId: agent.sessionHierarchy.createdById } : {}) };
  }
  snapshot() {
    const catalog = this.catalog();
    return {
      projects: (catalog.projects || []).map(p => ({ id: p.id, name: p.name, folder: p.folder, local: !p.sshHostId })),
      sessions: (catalog.agents || []).map(agent => this.sessionSummary(agent)),
      availableTools: (catalog.availableTools || []).map(t => ({ id: t.id, label: t.label })),
    };
  }
  listSessions(body) {
    if (!body || typeof body !== 'object' || Array.isArray(body)
      || Object.keys(body).some(key => !['projectId', 'parentSessionId', 'aiToolId', 'active', 'query', 'after', 'limit'].includes(key))
      || ['projectId', 'aiToolId', 'after'].some(key => Object.hasOwn(body, key) && !identifier(body[key]))
      || (Object.hasOwn(body, 'parentSessionId') && body.parentSessionId !== null && !identifier(body.parentSessionId))
      || (Object.hasOwn(body, 'active') && typeof body.active !== 'boolean')
      || (Object.hasOwn(body, 'query') && (typeof body.query !== 'string' || body.query.length > 120 || /[\x00-\x1f]/.test(body.query)))
      || (Object.hasOwn(body, 'limit') && (!Number.isInteger(body.limit) || body.limit < 1 || body.limit > 100))) {
      throw fail('올바른 세션 검색 조건과 페이지 크기(1~100)를 지정하세요.');
    }
    const query = (body.query || '').trim().toLowerCase();
    const limit = body.limit ?? 50;
    const matches = [];
    for (const agent of this.catalog().agents || []) {
      if ((body.projectId && agent.projectId !== body.projectId) || (body.aiToolId && agent.aiToolId !== body.aiToolId)
        || (body.after && agent.id <= body.after)
        || (Object.hasOwn(body, 'parentSessionId') && (agent.sessionHierarchy?.parentId || null) !== body.parentSessionId)
        || (query && ![agent.id, agent.name].some(value => String(value || '').toLowerCase().includes(query)))) continue;
      const active = this.isActive(agent.id);
      if (body.active === undefined || body.active === active) matches.push({ agent, active });
    }
    matches.sort((left, right) => left.agent.id < right.agent.id ? -1 : left.agent.id > right.agent.id ? 1 : 0);
    const sessions = matches.slice(0, limit).map(({ agent, active }) => this.sessionSummary(agent, active));
    const hasMore = matches.length > limit;
    return { sessions, hasMore, nextAfter: hasMore ? sessions.at(-1).id : null };
  }
  async createTaskSession({ id, ownerId, projectId, folder, name, modelSettings, aiToolId = 'codex' }) {
    const snapshot = this.snapshot();
    const caller = (this.catalog().agents || []).find(a => a.id === ownerId);
    if (!this.isActive(ownerId) || caller?.projectId !== projectId || !['codex', 'claude'].includes(caller.aiToolId) || !['codex', 'claude'].includes(aiToolId)
      || !snapshot.projects.some(p => p.id === projectId && p.local)
      || !snapshot.availableTools.some(t => t.id === aiToolId) || snapshot.sessions.some(s => s.id === id)) throw fail('전용 작업 세션을 생성할 수 없습니다.', 409);
    // Resolve shared creation preferences before launch; do not copy the
    // owner's stored or running permission policy.
    const launch = this.resolveLaunch ? await this.resolveLaunch({ ownerId, aiToolId, modelSettings }) : { modelSettings };
    return this.create({ id, projectId, name, aiToolId, workspaceManaged: true, ...launch,
      sessionHierarchy: { createdById: ownerId, parentId: ownerId, inheritFolder: false, folderOverride: folder, inheritInstructions: true, inheritModel: false } });
  }
  handle({ action, body = {}, agentId }) {
    if (action === 'capabilities') return Promise.resolve().then(() => this.capabilities(agentId));
    if (!this.isActive(agentId)) return Promise.reject(fail('호출한 Acedia 세션이 실행 중이 아닙니다.', 409));
    if (action === 'list') return Promise.resolve(this.snapshot());
    if (action === 'list-sessions') return Promise.resolve().then(() => this.listSessions(body));
    if (action === 'dashboard') {
      if (!this.dashboard) return Promise.reject(fail('Local Dashboard unavailable', 503));
      if (!body || typeof body !== 'object' || Array.isArray(body) || Object.keys(body).length !== 1
        || !['status', 'start', 'stop'].includes(body.action)) return Promise.reject(fail('Invalid local Dashboard action'));
      const caller = (this.catalog().agents || []).find(agent => agent.id === agentId);
      if (!caller || caller.sshHostId) return Promise.reject(fail('등록된 로컬 Acedia 세션이 필요합니다.', 403));
      return this.dashboard(body.action);
    }
    if (action === 'board') {
      if (!this.board) return Promise.reject(fail('Session overview unavailable', 503));
      if (!body || typeof body !== 'object' || Array.isArray(body) || Object.keys(body).some(k => !['revision', 'transferId'].includes(k))
        || ['revision', 'transferId'].some(k => body[k] !== undefined && (typeof body[k] !== 'string' || !body[k] || body[k].length > 128 || /[\x00-\x1f]/.test(body[k])))
        || body.revision !== undefined && body.transferId !== undefined) return Promise.reject(fail('Invalid session overview request'));
      return body.transferId ? Promise.resolve().then(() => this.board.transferDetail(body.transferId)) : Promise.resolve().then(() => this.board.snapshot(body.revision));
    }
    if (action === 'run' || action === 'run-status') return this.runs ? this.runs.handle({ action, agentId, body }) : Promise.reject(fail('Child launch service unavailable', 503));
    if (action === 'message-send' || action === 'message-receive' || ['queue-list', 'queue-cancel', 'queue-clear', 'queue-retry', 'inbox-list', 'inbox-read-batch', 'inbox-ack-batch'].includes(action)) return this.messages ? this.messages.handle({ action, agentId, body }) : Promise.reject(fail('Session messages unavailable', 503));
    if (action === 'start') return this.sessionStart ? this.sessionStart.handle(body) : Promise.reject(fail('Session start unavailable', 503));
    if (action === 'session-status') return this.readiness ? this.readiness(body) : Promise.reject(fail('Session readiness unavailable', 503));
    if (action === 'session-settings') return this.sessionSettings ? this.sessionSettings.handle(body) : Promise.reject(fail('Session settings unavailable', 503));
    if (action === 'session-routing') return this.sessionRouting ? this.sessionRouting.handle(body) : Promise.reject(fail('Session routing unavailable', 503));
    if (action === 'relocate-sessions') return this.relocation ? this.relocation.handle(body) : Promise.reject(fail('Session relocation unavailable', 503));
    if (action === 'delete-session' || action === 'restart-session') {
      const deleting = action === 'delete-session';
      if (!(deleting ? this.registry : this.sessionRestart)) return Promise.reject(fail('Session operation unavailable', 503));
      if (body?.sessionId === agentId) return Promise.reject(fail('호출 중인 자기 세션은 삭제하거나 재시작할 수 없습니다.', 409));
      const catalog = this.catalog(), caller = (catalog.agents || []).find(agent => agent.id === agentId);
      const project = (catalog.projects || []).find(project => project.id === caller?.projectId);
      if (!caller || caller.sshHostId || !project || project.sshHostId) return Promise.reject(fail('등록된 로컬 Acedia 세션이 필요합니다.', 403));
      if (deleting) return this.registry.handle('delete', body);
      if (!body || typeof body !== 'object' || Array.isArray(body) || Object.keys(body).length !== 2
        || !Object.hasOwn(body, 'sessionId') || !identifier(body.sessionId)
        || !Object.hasOwn(body, 'expectedConversationId') || !identifier(body.expectedConversationId)) {
        return Promise.reject(fail('재시작할 sessionId와 조회한 expectedConversationId를 정확히 지정하세요.'));
      }
      return this.sessionRestart(body);
    }
    if (action === 'organize-sessions' || action === 'stop') {
      if (action === 'stop' && body?.sessionId === agentId) return Promise.reject(fail('호출 중인 자기 세션은 종료할 수 없습니다.', 409));
      return this.registry ? this.registry.handle(action === 'stop' ? 'stop' : 'organize', body) : Promise.reject(fail('Session registry unavailable', 503));
    }
    if (action === 'task') return this.tasks ? this.tasks.handle({ action: body.action, body: body.body, agentId }) : Promise.reject(fail('Task orchestration unavailable', 503));
    if (['send', 'delivery'].includes(action)) return this.deliveries ? this.deliveries.handle({ action, agentId, body }) : Promise.reject(fail('Session delivery unavailable', 503));
    if (!['create-project', 'create-session'].includes(action)) return Promise.reject(fail('지원하지 않는 작업입니다.', 404));
    if (!body || typeof body !== 'object' || Array.isArray(body)) return Promise.reject(fail('JSON 객체가 필요합니다.'));
    const next = this.queue.catch(() => {}).then(() => this.createItem(action, body, agentId));
    this.queue = next; return next;
  }
  async createItem(action, body, agentId, reservedId) {
    if (!this.isActive(agentId)) throw fail('호출한 Acedia 세션이 종료되었습니다.', 409);
    const allowed = action === 'create-project' ? ['folder', 'name', 'aiToolId', 'start'] : ['projectId', 'name', 'aiToolId', 'requestKey', 'parentSessionId', 'folder', 'start', 'modelSettings', 'accountId', 'dangerous'];
    if (Object.keys(body).some(key => !allowed.includes(key))) throw fail('지원하지 않는 생성 옵션입니다.');
    if (Object.entries(body).some(([key, value]) => ['start', 'dangerous'].includes(key) ? typeof value !== 'boolean' : key === 'modelSettings' ? !value || typeof value !== 'object' || Array.isArray(value) : key === 'parentSessionId' ? value !== null && typeof value !== 'string' : typeof value !== 'string')) throw fail('생성 옵션의 자료형을 확인하세요.');
    const name = string(body.name);
    if (name.length > 120 || /[\x00-\x1f]/.test(name)) throw fail('이름은 제어 문자 없이 120자 이내로 입력하세요.');
    let projectId, project, key;
    if (action === 'create-project') {
      const raw = string(body.folder);
      if (!raw || !path.isAbsolute(raw) || raw.length > 4096 || /[\x00-\x1f]/.test(raw)) throw fail('기존 로컬 폴더의 절대 경로가 필요합니다.');
      let folder;
      try { folder = fs.realpathSync(raw); if (!fs.statSync(folder).isDirectory()) throw new Error(); }
      catch { throw fail('프로젝트 폴더를 찾거나 열 수 없습니다.', 404); }
      const existing = this.snapshot().projects.find(p => p.local && folderKey(p.folder) === folderKey(folder));
      if (existing) {
        const sessionId = this.snapshot().sessions.find(s => s.projectId === existing.id)?.id || null;
        return { created: false, projectId: existing.id, sessionId, active: Boolean(sessionId && this.isActive(sessionId)) };
      }
      key = 'folder:' + folderKey(folder);
      projectId = randomUUID(); project = { name: name || path.basename(folder), folder };
    } else {
      projectId = string(body.projectId);
      const existing = this.snapshot().projects.find(p => p.id === projectId);
      if (!existing) throw fail('프로젝트를 찾을 수 없습니다. acedia_projects에서 프로젝트 ID를 확인하세요.', 404);
      if (!existing.local) throw fail('로컬 프로젝트에서 세션을 생성하세요.');
      const requestKey = string(body.requestKey);
      if (!/^[a-zA-Z0-9_-]{1,128}$/.test(requestKey)) throw fail('중복 생성을 방지할 requestKey가 필요합니다.');
      key = 'session:' + agentId + ':' + requestKey;
    }
    let folder;
    if (action === 'create-session' && Object.hasOwn(body, 'folder')) {
      const raw = string(body.folder);
      if (!raw || !path.isAbsolute(raw) || raw.length > 4096 || /[\x00-\x1f]/.test(raw)) throw fail('기존 작업 폴더의 절대 경로가 필요합니다.');
      try { folder = fs.realpathSync(raw); if (!fs.statSync(folder).isDirectory()) throw Error(); }
      catch { throw fail('작업 폴더를 찾거나 열 수 없습니다.', 404); }
    }
    const caller = (this.catalog().agents || []).find(a => a.id === agentId);
    const explicitParent = Object.hasOwn(body, 'parentSessionId');
    if (explicitParent && body.parentSessionId !== null && (!string(body.parentSessionId) || body.parentSessionId.length > 128 || /[\x00-\x1f]/.test(body.parentSessionId))) throw fail('부모 sessionId 또는 null을 지정하세요.');
    const parentId = action === 'create-session' ? explicitParent ? body.parentSessionId : caller?.projectId === projectId ? agentId : undefined : undefined;
    const parent = parentId ? (this.catalog().agents || []).find(a => a.id === parentId) : null;
    if (parentId && (!parent || parent.projectId !== projectId || parent.sshHostId)) throw fail('부모는 같은 로컬 프로젝트에 등록된 세션이어야 합니다.', 409);
    const requestedTool = string(body.aiToolId);
    const aiToolId = requestedTool || parent?.aiToolId || 'codex';
    const signature = JSON.stringify({ action, projectId: action === 'create-session' ? projectId : null, name, aiToolId: requestedTool, parentId: parentId || null, folder: folder || null, start: body.start !== false, modelSettings: body.modelSettings, accountId: body.accountId, dangerous: body.dangerous });
    const previous = this.results.get(key);
    if (previous) {
      if (action === 'create-session' && signature !== previous.signature) throw fail('같은 requestKey에 다른 생성 옵션을 사용할 수 없습니다.', 409);
      const result = await previous.promise;
      return { ...result, created: false, active: this.isActive(result.sessionId) };
    }
    if (!this.snapshot().availableTools.some(t => t.id === aiToolId) || aiToolId === 'none') throw fail('사용 가능한 AI 도구를 선택하세요.', 409);
    // Retain an uncertain/failed acknowledgement too: retrying a timeout must
    // not silently create a second session. The list operation can reconcile it.
    const promise = Promise.resolve().then(async () => {
      let launch;
      if (this.resolveLaunch && ['codex', 'claude'].includes(aiToolId)) {
        try { launch = await this.resolveLaunch({ ownerId: parentId || agentId, aiToolId, modelSettings: body.modelSettings, accountId: body.accountId, dangerous: body.dangerous }); }
        catch (error) { throw Object.assign(fail(String(error?.message || error), error?.statusCode || 500), { nothingCreated: true }); }
      }
      return this.create({ ...(reservedId ? { id: reservedId } : {}), projectId, ...(project ? { project } : {}), name: project ? 'Session 1' : name || 'New session', aiToolId, workspaceManaged: true, start: body.start !== false,
        ...launch,
        sessionHierarchy: { createdById: agentId, ...(parentId ? { parentId, inheritFolder: true, inheritInstructions: true, inheritModel: !this.resolveLaunch && parent.aiToolId === aiToolId } : {}), ...(folder ? { inheritFolder: false, folderOverride: folder } : {}) },
      });
    })
      .then(result => ({ created: true, projectId, sessionId: result.id, active: this.isActive(result.id), ...(result.startError ? { startError: result.startError } : {}) }));
    this.results.set(key, { signature, promise });
    if (this.results.size > 200) this.results.delete(this.results.keys().next().value);
    return promise;
  }
}
