import { existsSync } from 'node:fs';
import { config, commitIssue, resourceKeys, blocker, occupying, loadGate } from './issue-scheduler.mjs';
import { DatabaseSync } from 'node:sqlite';

function requireThat(ok, message, statusCode = 400) {
  if (!ok) throw Object.assign(new Error(message), { statusCode });
}
function text(value, max = 4000) {
  requireThat(typeof value === 'string' && value.trim() && value.length <= max, '필수 입력값 또는 길이를 확인하세요.');
  return value.trim();
}
const priorities = ['urgent', 'high', 'normal', 'low'];
const brief = ({ id, name, aiToolId }) => ({ id, name, aiToolId });
const objective = item => [
  '[Acedia #' + item.id + '] ' + item.title, '완료 조건', item.criteria,
  'Work only within this issue. Submit evidence via acedia_issue_submit with the current version. Report blockers via acedia_issue_block. Do not approve your own work.',
].join('\n');

export class ProjectIssues {
  constructor({ file, catalog, channel, send, live = () => null, inspect, allowed = () => true, load = loadGate() }) {
    Object.assign(this, { file, catalog, channel, send, live, inspect, allowed, load });
    this.nextTick = 0;
    this.hasBoard = existsSync(file);
    this.busy = new Set();
  }
  get db() {
    requireThat(!this.closed, '일감 관리 종료 중', 503);
    if (!this.store) {
      const db = new DatabaseSync(this.file);
      db.exec(`CREATE TABLE IF NOT EXISTS issue_limits(project TEXT PRIMARY KEY, settings TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS issue_requests(project TEXT, actor TEXT, key TEXT, signature TEXT, issue INTEGER, PRIMARY KEY(project,actor,key));
        CREATE TABLE IF NOT EXISTS boards(project TEXT PRIMARY KEY, enabled INTEGER NOT NULL);
        CREATE TABLE IF NOT EXISTS issues(id INTEGER PRIMARY KEY AUTOINCREMENT, project TEXT NOT NULL, data TEXT NOT NULL);
        CREATE INDEX IF NOT EXISTS by_project ON issues(project);
        CREATE TABLE IF NOT EXISTS events(issue INTEGER, at INTEGER, actor TEXT, action TEXT, note TEXT);
        CREATE INDEX IF NOT EXISTS by_issue ON events(issue);`);
      this.store = db;
    }
    return this.store;
  }
  close() { this.closed = true; this.store?.close(); this.store = null; }
  save(...args) { return commitIssue(this.db, ...args); }
  async tick(now = Date.now()) {
    if ((!this.store && !this.hasBoard) || this.running || this.closed || now < this.nextTick) return;
    this.nextTick = now + 15000;
    this.running = true;
    try {
      const boards = this.db.prepare("SELECT project FROM issue_limits JOIN boards USING(project) WHERE enabled=1 AND json_extract(settings,'$.auto')=1").all();
      if (!boards.length) return;
      this.pressure = this.load();
      if (this.pressure) return;
      let lastError;
      for (const {project} of boards) {
        if (this.closed) break;
        try { await this.schedule(project); }
        catch (error) { lastError = error; }
      }
      if (lastError) throw lastError;
    } finally { this.running = false; }
  }
  async schedule(projectId) {
    const operator = (op, fields = {}) => this.handle({operator:true, body:{ op, projectId, ...fields }});
    const {items,limits,enabled,members} = await operator('list');
    if (!enabled || !limits.auto || items.filter(occupying).length >= limits.maxParallel) return;
    const local = id => members.some(m=>m.id===id && ['codex','claude'].includes(m.aiToolId));
    const checked = new Set();
    const tasks = items.filter(i=>i.autoDispatch && i.state==='ready' && local(i.creator))
      .sort((a,b)=>priorities.indexOf(a.priority)-priorities.indexOf(b.priority) || a.id-b.id);
    for (const item of tasks) {
      if (!this.live(item.creator)) continue;
      for (const id of limits.workers) {
        if (checked.has(id) || !local(id) || !this.live(id) || id===item.creator || id===item.reviewer ||
          (item.assignee && item.assignee!==id) || blocker({...item,assignee:id},items,limits)) continue;
        checked.add(id);
        const entry = this.live(id);
        const ready = await this.inspect(id);
        if (!ready?.ready || this.closed || this.live(id)!==entry || !this.live(item.creator) || !this.allowed()) continue;
        const current = this.catalog().agents || [];
        if (![id,item.creator].every(key=>current.some(a=>a.id===key && a.projectId===projectId && !a.externalMailbox && !a.sshHostId))) return;
        const row = await operator('get',{id:item.id});
        if (row.version!==item.version || row.state!=='ready' || this.busy.has(item.id) || this.closed) return;
        if (this.live(id)!==entry || !this.allowed()) return;
        row.assignee = id;
        row.state = 'reserved';
        delete row.history;
        delete row.objective;
        const reserved = this.save(projectId,row,null,'reserve',id);
        // Persist before notification. Ambiguous failures keep the reservation for operator reconciliation.
        await this.handle({ agentId:item.creator, body:{ op:'dispatch', id:item.id, version:reserved.version } });
        return;
      }
    }
  }
  async handle({ agentId, operator, body: b }) {
    requireThat(!this.closed, '일감 관리 종료 중', 503);
    const { projects = [], agents = [] } = this.catalog();
    const session = agents.find(a => a.id === agentId);
    const project = operator ? b.projectId : session?.projectId;
    const actor = operator ? null : agentId;
    if (operator && b.op === 'projects') {
      const managed = new Set(this.db.prepare('SELECT project FROM boards WHERE enabled=1').all().map(row => row.project));
      return {
        projects: projects.map(p => ({ ...brief(p), enabled: managed.has(p.id) })),
        selected: agents.find(a => a.id === b.ownerId)?.projectId,
      };
    }
    requireThat(project && projects.some(p => p.id === project) && (operator || !b.projectId || b.projectId === project), '프로젝트 접근 불가', 403);
    const members = agents.filter(a => a.projectId === project && !a.sshHostId && !a.externalMailbox).map(brief);
    const member = id => members.some(a => a.id === id);
    requireThat(operator || member(actor), '프로젝트 세션이 필요합니다.', 403);
    if (operator && b.op === 'enable') {
      requireThat(typeof b.enabled === 'boolean', '관리 모드를 선택하세요.');
      this.db.prepare('INSERT OR REPLACE INTO boards VALUES (?,?)').run(project, +b.enabled);
      return { enabled: b.enabled };
    }
    const enabled = !!this.db.prepare('SELECT enabled FROM boards WHERE project=?').get(project)?.enabled;
    if (!enabled && b.op === 'list') return { enabled, members, items: [] };
    requireThat(enabled, '먼저 프로젝트 일감 관리를 켜세요.', 403);
    const limits = config(this.db,project);
    if (operator && b.op === 'limits') {
      const { maxParallel, auto, workers } = b;
      requireThat(Number.isInteger(maxParallel) && maxParallel >= 1 && maxParallel <= 100 && typeof auto==='boolean' &&
        Array.isArray(workers) && workers.every(member) && (!auto || workers.length), '동시 작업 한도와 작업 세션을 확인하세요.');
      const settings = { maxParallel, auto, workers:[...new Set(workers)] };
      this.db.prepare('INSERT OR REPLACE INTO issue_limits VALUES (?,?)').run(project,JSON.stringify(settings));
      return settings;
    }
    // The board only needs summaries. Keep descriptions and verification reports out of list responses.
    const summary = "json_remove(data, '$.criteria', '$.evidence', '$.note')";
    const items = this.db.prepare(`SELECT ${summary} AS data FROM issues WHERE project=? ORDER BY id DESC`).all(project).map(r => JSON.parse(r.data));
    const byId = new Map(items.map(i => [i.id, i]));
    const ready = i => i.dependsOn.every(id => byId.get(id)?.state === 'done');
    for (const i of items) if (i.state === 'ready' || i.state === 'waiting') i.state = ready(i) ? 'ready' : 'waiting';
    if (b.op === 'list') {
      const list = items.filter(i => (!b.mine || i.assignee === actor || i.reviewer === actor) && (!b.state || i.state === b.state));
      list.sort((a,b) => priorities.indexOf(a.priority) - priorities.indexOf(b.priority));
      const offset = operator ? 0 : b.offset ?? 0;
      requireThat(Number.isSafeInteger(offset) && offset >= 0, '목록 위치 오류');
      return { enabled, members, limits, pressure:limits.auto ? this.pressure : '', total: list.length, items: list.slice(offset, operator ? undefined : offset + 50) };
    }
    if (b.op === 'create') {
      const { assignee = null, reviewer = actor, priority = 'normal', dependsOn = [] } = b;
      requireThat((!assignee || member(assignee)) && (!reviewer || member(reviewer)) && (!assignee || reviewer !== assignee), '담당자와 검수자를 구분하세요.');
      requireThat(priorities.includes(priority) && Array.isArray(dependsOn) && dependsOn.length <= 32 && dependsOn.every(id => byId.has(id)), '우선순위 또는 선행 일감을 확인하세요.');
      const item = { title: text(b.title, 180), criteria: text(b.criteria), epic: b.epic ? text(b.epic, 100) : '',
        priority, dependsOn: [...new Set(dependsOn)], creator: actor, assignee, reviewer, version: 0 };
      item.paths = resourceKeys(b.paths,b.build);
      item.build = b.build === true;
      item.autoDispatch = b.autoDispatch === true;
      requireThat(!item.autoDispatch || (!operator && !!b.requestKey), '자동 전달에는 생성 요청 키와 요청자 세션이 필요합니다.');
      item.state = ready(item) ? 'ready' : 'waiting';
      return this.save(project, item, actor, 'create', item.title, b.requestKey);
    }
    const summaryItem = byId.get(b.id);
    requireThat(summaryItem, '일감을 찾을 수 없습니다.', 404);
    const item = JSON.parse(this.db.prepare('SELECT data FROM issues WHERE project=? AND id=?').get(project, b.id).data);
    requireThat(summaryItem.version === item.version, '다른 작업자가 변경했습니다.',409);
    item.state = summaryItem.state;
    if (b.op === 'get') return { ...item, objective: objective(item),
      history: this.db.prepare('SELECT * FROM events WHERE issue=? ORDER BY rowid DESC LIMIT 50').all(item.id) };
    requireThat(item.version === b.version && !this.busy.has(item.id), '다른 작업자가 변경했습니다. 새로고침하세요.', 409);
    const worker = operator || actor === item.assignee;
    const manager = operator || actor === item.creator;
    const state = item.state;
    let note = b.note ? text(b.note) : '';
    switch (b.op) {
      case 'dispatch':
        requireThat(!operator && manager && member(item.assignee) && item.assignee !== actor && ['ready','rework','reserved'].includes(state), '요청자 세션에서 배정된 준비 일감만 전달하세요.', 403);
        return this.send(actor, { sessionId: item.assignee, requestKey: 'issue-' + item.id + '-' + item.version,
          message: 'Acedia 일감 #' + item.id + ' · ' + item.title + '\nCall acedia_issue_get with id ' + item.id +
            ', verify assignment, then acedia_issue_claim with current version before working. Follow the criteria and submit evidence with acedia_issue_submit.' });
      case 'assign':
        requireThat(manager && ['ready','waiting','blocked','rework'].includes(state) && member(b.assignee) && b.assignee !== item.reviewer, '담당자 변경 불가', 403);
        requireThat(!item.recoveryRequired || operator, '사용자 재배정이 필요합니다.',403);
        delete item.recoveryRequired;
        item.assignee = b.assignee;
        note = b.assignee;
        break;
      case 'release':
        requireThat(operator && b.confirmStopped === true && occupying(item), '작업 중단 확인이 필요합니다.',403);
        item.state = 'blocked';
        item.autoDispatch = false;
        item.recoveryRequired = true;
        item.assignee = null;
        note = '사용자가 중단을 확인하고 예약 해제';
        break;
      case 'claim':
        requireThat(!item.recoveryRequired, '사용자 재배정이 필요합니다.',409);
        requireThat(['ready','rework','blocked','reserved'].includes(state) && (worker || !item.assignee), '이미 배정되었거나 선행 작업 대기 중입니다.', 409);
        item.assignee = operator ? item.assignee : actor;
        requireThat(member(item.assignee) && item.assignee !== item.reviewer, '검수자 외에 담당자를 지정하세요.');
        item.state = 'working';
        break;
      case 'block':
      case 'submit':
        requireThat(worker && state === 'working', '진행 중인 담당자만 변경할 수 있습니다.', 403);
        note = text(b.note);
        item.state = b.op === 'block' ? 'blocked' : 'review';
        if (b.op === 'submit') item.evidence = note;
        break;
      case 'review':
        requireThat(state === 'review' && (operator || (actor === item.reviewer && actor !== item.assignee)), '검수 권한 또는 상태를 확인하세요.', 403);
        requireThat(typeof b.approve === 'boolean', '검수 결과를 선택하세요.');
        if (!b.approve) note = text(b.note);
        item.state = b.approve ? 'done' : 'rework';
        break;
      case 'goal': {
        requireThat(operator && member(item.assignee) && ['get','start','pause','resume'].includes(b.control), '사용자만 Goal을 제어할 수 있습니다.', 403);
        const connection = this.channel(item.assignee);
        requireThat(connection, '담당 Codex의 네이티브 연결이 필요합니다. 연결이 없으면 터미널에서 /goal을 사용하세요.', 409);
        const { channel, threadId } = connection;
        this.busy.add(item.id);
        try {
          const existing = await channel.goal(threadId);
          const matches = existing?.objective === objective(item);
          if (b.control === 'get') return { status: existing ? matches ? existing.status : 'other' : 'none' };
          requireThat(item.state === 'working' || (b.control === 'pause' && matches), '일감을 먼저 진행 중으로 변경하세요.');
          requireThat(this.channel(item.assignee)?.channel === channel && channel.threadId === threadId && this.db.prepare('SELECT enabled FROM boards WHERE project=?').get(project)?.enabled, '연결 또는 설정이 변경되었습니다.', 409);
          requireThat(b.control === 'start' ? !existing : matches && existing.status === (b.control === 'pause' ? 'active' : 'paused'), '기존 Goal을 확인하세요. 다른 목표는 덮어쓰지 않습니다.', 409);
          requireThat(this.db.prepare("SELECT json_extract(data,'$.version') AS version FROM issues WHERE id=?").get(item.id).version === item.version,'일감 버전 충돌',409);
          const result = await channel.goal(threadId, b.control === 'start' ? { objective: objective(item), status: 'active' } :
            { status: b.control === 'pause' ? 'paused' : 'active' });
          requireThat(result?.objective === objective(item), 'Goal 연결을 확인하세요.', 409);
          this.save(project, item, actor, 'goal', result.status);
          return { status: result.status };
        } finally { this.busy.delete(item.id); }
      }
      default: throw new Error('지원하지 않는 일감 작업입니다.');
    }
    item.note = note;
    return this.save(project, item, actor, b.op, note || item.state);
  }
}
