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
  constructor({ file, catalog, channel, send }) {
    Object.assign(this, { file, catalog, channel, send });
    this.busy = new Set();
  }
  get db() {
    if (!this.store) {
      const db = new DatabaseSync(this.file);
      db.exec(`CREATE TABLE IF NOT EXISTS boards(project TEXT PRIMARY KEY, enabled INTEGER NOT NULL);
        CREATE TABLE IF NOT EXISTS issues(id INTEGER PRIMARY KEY AUTOINCREMENT, project TEXT NOT NULL, data TEXT NOT NULL);
        CREATE INDEX IF NOT EXISTS by_project ON issues(project);
        CREATE TABLE IF NOT EXISTS events(issue INTEGER, at INTEGER, actor TEXT, action TEXT, note TEXT);
        CREATE INDEX IF NOT EXISTS by_issue ON events(issue);`);
      this.store = db;
    }
    return this.store;
  }
  close() { this.store?.close(); this.store = null; }
  save(project, item, actor, action, note) {
    const db = this.db;
    db.exec('BEGIN IMMEDIATE');
    try {
      if (!item.id) item.id = Number(db.prepare("INSERT INTO issues(project,data) VALUES (?, '')").run(project).lastInsertRowid);
      item.version++;
      item.updatedAt = Date.now();
      db.prepare('UPDATE issues SET data=? WHERE id=?').run(JSON.stringify(item), item.id);
      db.prepare('INSERT INTO events VALUES (?,?,?,?,?)').run(item.id, item.updatedAt, actor, action, note);
      db.exec('COMMIT');
      return item;
    } catch (error) { db.exec('ROLLBACK'); throw error; }
  }
  async handle({ agentId, operator, body: b }) {
    const { projects = [], agents = [] } = this.catalog();
    const session = agents.find(a => a.id === agentId);
    const project = operator ? b.projectId : session?.projectId;
    const actor = operator ? null : agentId;
    if (operator && b.op === 'projects') return { projects: projects.map(brief), selected: agents.find(a => a.id === b.ownerId)?.projectId };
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
      return { enabled, members, total: list.length, items: list.slice(offset, operator ? undefined : offset + 50) };
    }
    if (b.op === 'create') {
      const { assignee = null, reviewer = actor, priority = 'normal', dependsOn = [] } = b;
      requireThat((!assignee || member(assignee)) && (!reviewer || member(reviewer)) && (!assignee || reviewer !== assignee), '담당자와 검수자를 구분하세요.');
      requireThat(priorities.includes(priority) && Array.isArray(dependsOn) && dependsOn.length <= 32 && dependsOn.every(id => byId.has(id)), '우선순위 또는 선행 일감을 확인하세요.');
      const item = { title: text(b.title, 180), criteria: text(b.criteria), epic: b.epic ? text(b.epic, 100) : '',
        priority, dependsOn: [...new Set(dependsOn)], creator: actor, assignee, reviewer, version: 0 };
      item.state = ready(item) ? 'ready' : 'waiting';
      return this.save(project, item, actor, 'create', item.title);
    }
    const summaryItem = byId.get(b.id);
    requireThat(summaryItem, '일감을 찾을 수 없습니다.', 404);
    const item = JSON.parse(this.db.prepare('SELECT data FROM issues WHERE project=? AND id=?').get(project, b.id).data);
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
        requireThat(!operator && manager && member(item.assignee) && item.assignee !== actor && ['ready','rework'].includes(state), '요청자 세션에서 배정된 준비 일감만 전달하세요.', 403);
        return this.send(actor, { sessionId: item.assignee, requestKey: 'issue-' + item.id + '-' + item.version,
          message: 'Acedia 일감 #' + item.id + ' · ' + item.title + '\nCall acedia_issue_get with id ' + item.id +
            ', verify assignment, then acedia_issue_claim with current version before working. Follow the criteria and submit evidence with acedia_issue_submit.' });
      case 'assign':
        requireThat(manager && ['ready','waiting','blocked','rework'].includes(state) && member(b.assignee) && b.assignee !== item.reviewer, '담당자 변경 불가', 403);
        item.assignee = b.assignee;
        note = b.assignee;
        break;
      case 'claim':
        requireThat(['ready','rework','blocked'].includes(state) && (worker || !item.assignee), '이미 배정되었거나 선행 작업 대기 중입니다.', 409);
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
