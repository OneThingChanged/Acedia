import os from 'node:os';
import { createHash } from 'node:crypto';

export const defaults = { maxParallel: 4, auto: false, workers: [] };
const conflict = message => Object.assign(Error(message), { statusCode: 409 });
export function config(db, project) {
  const row = db.prepare('SELECT settings FROM issue_limits WHERE project=?').get(project);
  return row ? JSON.parse(row.settings) : defaults;
}

export function resourceKeys(paths = [], build = false) {
  if (!Array.isArray(paths) || paths.length > 64 || typeof build !== 'boolean') throw conflict('수정 경로 또는 빌드 옵션 오류');
  const keys = paths.map(value => {
    if (typeof value !== 'string' || value.length > 512) throw conflict('수정 경로 오류');
    const parts = value.trim().replaceAll('\\','/').normalize('NFC').toLowerCase().split('/');
    if (parts.some(p => !p || /[. ]$|[:*?"<>|\x00-\x1f]/.test(p))) throw conflict('프로젝트 상대 경로를 입력하세요. 상위 경로와 와일드카드는 사용할 수 없습니다.');
    return parts.join('/');
  });
  return [...new Set(keys)].sort();
}
export const occupying = i => ['working','reserved'].includes(i.state);
export function blocker(item, rows, limits) {
  const active = rows.filter(r => r.id !== item.id && occupying(r));
  if (active.length >= limits.maxParallel) return '프로젝트 동시 작업 한도';
  for (const other of active) {
    const reason = other.assignee === item.assignee ? '담당 세션 사용 중' :
      item.build && other.build ? 'Unity 빌드 사용 중' :
      item.paths?.some(p => other.paths?.some(q => p === q || p.startsWith(q + '/') || q.startsWith(p + '/'))) ? '수정 경로 충돌' : '';
    if (reason) return reason + ' · #' + other.id;
  }
  return '';
}

// Validate the current version and resource ownership under the SAME SQLite write lock.
export function commitIssue(db, project, item, actor, action, note, requestKey) {
  db.exec('BEGIN IMMEDIATE');
  try {
    if (!db.prepare('SELECT enabled FROM boards WHERE project=?').get(project)?.enabled) throw conflict('관리 모드가 꺼졌습니다.');
    if (!item.id) {
      if (requestKey != null) {
        if (typeof requestKey !== 'string' || !/^[a-zA-Z0-9_-]{1,128}$/.test(requestKey)) throw conflict('생성 요청 키 오류');
        const signature = createHash('sha256').update(JSON.stringify({...item,state:null})).digest('hex');
        const key = [project, JSON.stringify(actor), requestKey];
        const found = db.prepare('SELECT * FROM issue_requests WHERE project=? AND actor=? AND key=?').get(...key);
        if (found) {
          if (found.signature !== signature) throw conflict('같은 요청 키의 일감 내용이 다릅니다.');
          const previous = JSON.parse(db.prepare('SELECT data FROM issues WHERE id=? AND project=?').get(found.issue,project).data);
          db.exec('COMMIT');
          return previous;
        }
        item.id = Number(db.prepare("INSERT INTO issues(project,data) VALUES (?, '{}')").run(project).lastInsertRowid);
        db.prepare('INSERT INTO issue_requests VALUES (?,?,?,?,?)').run(...key, signature, item.id);
      } else item.id = Number(db.prepare("INSERT INTO issues(project,data) VALUES (?, '{}')").run(project).lastInsertRowid);
    }
    if (action === 'claim' || action === 'reserve') {
      const rows = db.prepare("SELECT data FROM issues WHERE project=? AND json_extract(data,'$.state') IN ('working','reserved')").all(project).map(r=>JSON.parse(r.data));
      const limits = config(db, project);
      if (action === 'reserve' && (!limits.auto || !limits.workers.includes(item.assignee))) throw conflict('자동 배정 설정이 변경되었습니다.');
      const reason = blocker(item, rows, limits);
      if (reason) throw conflict(reason);
    }
    const next = { ...item, version:item.version+1, updatedAt:Date.now() };
    const result = db.prepare("UPDATE issues SET data=? WHERE id=? AND project=? AND coalesce(json_extract(data,'$.version'),0)=?").run(JSON.stringify(next),item.id,project,item.version);
    if (!result.changes) throw conflict('버전 충돌. 최신 일감을 확인하세요.');
    db.prepare('INSERT INTO events VALUES (?,?,?,?,?)').run(item.id,next.updatedAt,actor,action,note);
    db.exec('COMMIT');
    return next;
  } catch (error) { db.exec('ROLLBACK'); throw error; }
}

// Sample only during opted-in scheduling. A missing baseline delays the first dispatch.
export function loadGate() {
  let previous;
  return () => {
    const sample = os.cpus().reduce((sum,cpu) => {
      sum.idle += cpu.times.idle;
      sum.total += Object.values(cpu.times).reduce((n,t)=>n+t,0);
      return sum;
    }, {idle:0,total:0});
    const last = previous;
    previous = sample;
    if (!last || sample.total <= last.total) return 'CPU 측정 중';
    if ((sample.idle-last.idle)/(sample.total-last.total) < 0.15) return 'CPU 사용률 85% 초과';
    if (os.freemem() < Math.max(2 * 1024 ** 3, os.totalmem()*0.1)) return '가용 메모리 부족';
    return '';
  };
}
