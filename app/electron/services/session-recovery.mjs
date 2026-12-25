import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { saveTerminalInputReference } from './pasted-text.mjs';

const supported = new Set(['codex', 'claude']);
const validId = value => typeof value === 'string' && value.length > 0 && value.length <= 256 && !/[\x00-\x1f]/.test(value);
const pending = new Set(['launching', 'waiting-ready']);
const fail = message => Object.assign(new Error(message), { statusCode: 409 });
const folderKey = value => process.platform === 'win32' ? path.resolve(value).toLowerCase() : path.resolve(value);
export const RECOVERY_CONTINUATION = 'Acedia를 완전히 종료했다가 이전 세션 복구를 승인했습니다. 이 대화의 마지막 사용자 요청과 기존 권한 범위 안에서 중단된 작업을 계속 진행하세요. 먼저 현재 파일·산출물·진행 중인 자식 세션과 기존 전달 결과를 확인하고, 이미 완료한 작업이나 전달한 명령을 중복 실행하지 마세요. 새 승인이나 사용자 답변이 필요한 경우에는 기다리세요.';

export function recoveryConfiguration(agent, project) {
  return JSON.stringify([agent.aiToolId, agent.folder || null, project?.folder || null, agent.sshHostId || project?.sshHostId || null,
    agent.codexAccountId || 'default', agent.claudeAccountId || 'default', agent.codexPoolAccountId || null, agent.modelSettings || null,
    agent.sessionHierarchy?.parentId || null, ...(agent.claudeAutoRoute === true ? ['claude-auto'] : [])]);
}
export function recoveryWorkMode(agent, hook, delegated = false) {
  const state = hook?.event || agent.activity?.workStatus || agent.workStatus || agent.status;
  if (['waiting', 'blocked', 'question', 'waiting_user', 'waiting_approval'].includes(state)) return 'waiting';
  if (['working', 'tool-start', 'tool-end', 'background-wait', 'background'].includes(state) || delegated) return 'working';
  return 'idle';
}

function validateCheckpoint(data) {
  if (data.version !== 1 || !validId(data.id) || !Number.isFinite(data.savedAt) || !['pending', 'accepted', 'declined'].includes(data.decision)
    || !Array.isArray(data.sessions) || data.sessions.length > 10000 || new Set(data.sessions.map(r => r.id)).size !== data.sessions.length
    || data.sessions.some(r => !validId(r.id) || typeof r.name !== 'string' || !supported.has(r.provider)
      || r.sessionId !== null && !validId(r.sessionId) || r.fresh !== undefined && typeof r.fresh !== 'boolean'
      || ['projectId', 'projectName', 'model', 'effort', 'parentId', 'poolResumeOwnerId'].some(k => r[k] != null && typeof r[k] !== 'string')
      || r.fresh && (r.sessionId || r.mode === 'working') || !path.isAbsolute(r.cwd || '') || typeof r.configuration !== 'string'
      || !['working', 'waiting', 'idle'].includes(r.mode) || !['pending', 'launching', 'waiting-ready', 'restored', 'continued', 'already-working', 'needs-attention', 'skipped', 'uncertain'].includes(r.state))) throw Error('Invalid checkpoint');
}

/** Single host-owned recovery checkpoint. Layout/catalog remain in the existing
 * workspace snapshot. No credentials or conversation bodies are copied here.
 * A launch and a continuation are separate, durable, one-shot operations. */
export class SessionRecovery {
  constructor({ file, catalog, context, isActive = id => !!context?.(id)?.entry, readiness, submit, closing = () => false, now = Date.now }) {
    Object.assign(this, { file, catalog, context, isActive, readiness, submit, closing, now });
    this.data = null; this.generations = new Map(); this.inflight = false;
    this.live = false; this.restoring = false; this.saving = false;
    try {
      if (fs.statSync(file).size > 8 * 1024 * 1024) throw Error('Checkpoint too large');
      const data = JSON.parse(fs.readFileSync(file, 'utf8'));
      validateCheckpoint(data);
      this.data = data;
      // An interrupted paste/start is never replayed after a crash.
      for (const r of data.sessions) if (pending.has(r.state)) { r.state = 'uncertain'; r.reason = 'previous-recovery-interrupted'; }
    } catch (error) { if (error.code !== 'ENOENT') this.error = '이전 실행 상태를 읽지 못했습니다. 세션을 수동으로 확인해 주세요.'; }
  }
  serialize(data) {
    const json = JSON.stringify(data);
    if (Buffer.byteLength(json) > 8 * 1024 * 1024) throw fail('이전 실행 상태 저장 한도를 초과했습니다.');
    return json;
  }
  save(data = this.data) {
    const json = this.serialize(data);
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    fs.writeFileSync(this.file + '.tmp', json, { mode: 0o600 });
    fs.renameSync(this.file + '.tmp', this.file);
  }
  checkpoint(records, source) {
    // Never auto-launch dormant, SSH or shell entries from the workspace catalog.
    const sessions = records.filter(r => supported.has(r.provider) && !r.ssh).map(r => ({
      id: r.id, name: r.name, provider: r.provider, sessionId: r.sessionId || null, cwd: r.cwd,
      fresh: r.fresh === true && !r.sessionId && r.mode !== 'working',
      configuration: r.configuration, mode: r.mode, parentId: r.parentId || null,
      projectId: r.projectId || null, projectName: r.projectName || null,
      model: r.model || null, effort: r.effort || null,
      poolResumeOwnerId: r.poolResumeOwnerId || null, state: 'pending', reason: null,
    }));
    const next = { version: 1, id: randomUUID(), savedAt: this.now(), source, decision: 'pending', sessions };
    validateCheckpoint(next);
    return next;
  }
  install(next, live) {
    this.data = next;
    // A running host must never gate the queue on its own periodic save.
    this.live = live;
    this.error = null;
    this.generations.clear();
    this.restoring = false;
  }
  capture(records) {
    const next = this.checkpoint(records, 'exit');
    // Closing the picker, or quitting after "Later", must not erase the only copy.
    if (!next.sessions.length && !this.live && (this.waitingDecision() || this.data?.decision === 'declined')) return this.offer();
    this.save(next);
    this.install(next, false);
    return this.offer();
  }
  busy() {
    return this.restoring && (this.inflight || this.data.sessions.some(r => r.selected && (r.state === 'pending' || pending.has(r.state))));
  }
  async autosave(readRecords) {
    if (this.saving || this.closing() || this.waitingDecision() || this.busy()) return false;
    const previous = this.data;
    const next = this.checkpoint(readRecords(), 'auto');
    if (!next.sessions.length && !this.live) return false;
    if (!next.sessions.length && !previous?.sessions.length) return false;
    const tmp = this.file + '.auto.tmp';
    let committed = false;
    this.saving = true;
    try {
      const json = this.serialize(next);
      await fs.promises.mkdir(path.dirname(this.file), { recursive: true });
      await fs.promises.writeFile(tmp, json, { mode: 0o600, flush: true });
      // A final exit or a manual restore may have committed while I/O was pending.
      if (this.closing() || previous !== this.data) return false;
      fs.renameSync(tmp, this.file);
      committed = true;
      this.install(next, true);
      return true;
    } finally {
      if (!committed) await fs.promises.unlink(tmp).catch(() => {});
      this.saving = false;
    }
  }
  waitingDecision() { return !this.live && this.data?.decision === 'pending' && this.data.sessions.length > 0; }
  status() {
    const data = this.data;
    return { checkpointId: data?.id || null, decision: data?.decision || null, error: this.error || null,
      sessions: this.live ? [] : data?.sessions.filter(r => data.decision !== 'accepted' || r.selected !== false)
        .map(({ id, name, mode, state, reason }) => ({ id, name, mode, state, reason })) || [] };
  }
  offer() {
    const data = this.data;
    if (!data) return { ...this.status(), activeCount: 0 };
    const catalog = this.catalog?.();
    const agents = new Map(catalog?.agents?.map(a => [a.id, a]));
    const projects = new Map(catalog?.projects?.map(p => [p.id, p]));
    const sessions = data.sessions.map(r => {
      const agent = agents.get(r.id), project = projects.get(agent?.projectId);
      const blocked = r.state !== 'pending' || r.selected ? 'already-processed'
        : this.isActive(r.id) ? 'already-active'
        : !r.sessionId && !r.fresh ? 'exact-conversation-unavailable'
        : catalog && (!agent || recoveryConfiguration(agent, project) !== r.configuration) ? 'session-configuration-changed'
        : r.fresh && (agent?.lastSessionId || agent?.sessionHierarchy?.resumeContext?.sessionId) ? 'session-history-changed' : null;
      return { id: r.id, name: r.name, state: r.state, mode: r.mode, reason: r.reason, blocked,
        projectId: r.projectId || agent?.projectId, projectName: r.projectName || project?.name,
        parentId: r.parentId, provider: r.provider, model: r.model, effort: r.effort, fresh: r.fresh };
    });
    return { ...this.status(), sessions, savedAt: data.savedAt, source: data.source || 'exit',
      activeCount: this.waitingDecision() ? sessions.length : 0, workingCount: sessions.filter(r => r.mode === 'working').length };
  }
  decide({ checkpointId, restore, ids, continueIds }) {
    const data = this.data;
    if (!data || data.id !== checkpointId) throw fail('복구 대상 실행 상태가 변경되었습니다.');
    if (this.busy() || !restore && data.decision !== 'pending') throw fail('이미 복구 여부를 선택했습니다.');
    const selected = new Set(ids), resume = new Set(continueIds);
    const rows = new Map(data.sessions.map(r => [r.id, r]));
    if (restore && (!Array.isArray(ids) || !ids.length || selected.size !== ids.length || !Array.isArray(continueIds)
      || resume.size !== continueIds.length || ids.some(id => rows.get(id)?.state !== 'pending' || rows.get(id).selected)
      || continueIds.some(id => !selected.has(id) || rows.get(id).mode !== 'working'))) throw fail('복구할 세션을 다시 선택하세요.');
    const next = { ...data, decision: restore ? 'accepted' : 'declined',
      sessions: data.sessions.map(r => ({ ...r, selected: restore && selected.has(r.id), continueWork: restore && resume.has(r.id) })) };
    this.save(next);
    this.install(next, false);
    this.restoring = restore;
    this.lastProgress = this.now();
    // Deeper workers first, so a restored leader can consult existing workers.
    const depths = new Map();
    const depth = r => {
      const chain = [], seen = new Set();
      while (r && !depths.has(r.id) && !seen.has(r.id)) {
        seen.add(r.id); chain.push(r.id); r = rows.get(r.parentId);
      }
      let level = depths.get(r?.id) ?? -1;
      while (chain.length) depths.set(chain.pop(), ++level);
      return level;
    };
    const sessionIds = restore ? ids.map(id => ({ id, depth: depth(rows.get(id)) })).sort((a, b) => b.depth - a.depth).map(r => r.id) : [];
    return { ...this.status(), sessionIds };
  }
  row(checkpointId, id) {
    if (!this.data || this.data.id !== checkpointId || this.data.decision !== 'accepted') throw fail('먼저 이전 세션 복구를 승인하세요.');
    const row = this.data.sessions.find(r => r.id === id);
    if (!this.restoring || !row?.selected) throw fail('복구 대상 세션을 찾을 수 없습니다.');
    return row;
  }
  configurationMatches(row) {
    const catalog = this.catalog(), agent = catalog.agents?.find(a => a.id === row.id), project = catalog.projects?.find(p => p.id === agent?.projectId);
    return agent && recoveryConfiguration(agent, project) === row.configuration;
  }
  update(row, state, reason = null) {
    row.state = state; row.reason = reason; this.save(); this.lastProgress = this.now();
    if (!pending.has(state)) this.generations.delete(row.id);
    return { id: row.id, state, reason };
  }
  claim({ checkpointId, id }) {
    const row = this.row(checkpointId, id);
    if (row.state !== 'pending') return { id, state: row.state };
    if (this.closing() || !this.configurationMatches(row)) return this.update(row, 'skipped', 'session-configuration-changed');
    if (this.isActive(id)) return this.update(row, 'skipped', 'already-active');
    const agent = this.catalog().agents?.find(a => a.id === id);
    if (row.fresh && (agent?.lastSessionId || agent?.sessionHierarchy?.resumeContext?.sessionId)) return this.update(row, 'needs-attention', 'session-history-changed');
    if (!row.sessionId && !row.fresh) return this.update(row, 'needs-attention', 'exact-conversation-unavailable');
    this.update(row, 'launching');
    return { id, state: 'launching', ...(row.fresh ? { fresh: true } : { resumeSessionId: row.sessionId }),
      ...(row.poolResumeOwnerId ? { poolResumeOwnerId: row.poolResumeOwnerId } : {}) };
  }
  launched({ checkpointId, id, failed = false }) {
    const row = this.row(checkpointId, id);
    if (row.state !== 'launching') return { id, state: row.state };
    const current = this.context(id), entry = current?.entry;
    if (failed || !entry || (row.fresh ? !!entry.resumeContext : entry.resumeContext?.sessionId !== row.sessionId || current.conversationId !== row.sessionId)
      || folderKey(entry.cwd) !== folderKey(row.cwd) || !this.configurationMatches(row)) return this.update(row, 'needs-attention', 'exact-resume-not-confirmed');
    this.generations.set(id, entry); row.deadline = this.now() + 120000;
    return this.update(row, 'waiting-ready');
  }
  async tick() {
    if (this.inflight || this.closing() || !this.busy()) return;
    this.inflight = true;
    try {
      const checkpoint = this.data;
      // A lost renderer must not block future autosaves indefinitely.
      if (this.now() - this.lastProgress >= 180000) {
        for (const row of checkpoint.sessions) {
          if (row.selected && (row.state === 'pending' || row.state === 'launching')) {
            row.state = 'uncertain'; row.reason = 'previous-recovery-interrupted';
          }
        }
        this.save();
        this.lastProgress = this.now();
      }
      const waiting = checkpoint.sessions.filter(r => r.state === 'waiting-ready'), offset = (this.cursor || 0) % Math.max(1, waiting.length);
      const batch = Array.from({ length: Math.min(4, waiting.length) }, (_, i) => waiting[(offset + i) % waiting.length]);
      this.cursor = offset + batch.length;
      for (const row of batch) {
        if (this.data !== checkpoint) return;
        const current = this.context(row.id), entry = this.generations.get(row.id);
        const valid = () => !this.closing() && this.context(row.id)?.entry === entry
          && (row.fresh ? !entry.resumeContext : this.context(row.id)?.conversationId === row.sessionId) && this.configurationMatches(row);
        if (!entry || !valid()) { this.update(row, 'needs-attention', 'runtime-or-conversation-changed'); continue; }
        if (entry.firstMessageInput || entry.firstMessageSubmitted) { this.update(row, 'skipped', 'input-already-provided'); continue; }
        let ready;
        try { ready = await this.readiness(row.id); }
        catch {
          if (this.data !== checkpoint) return;
          if (this.now() >= row.deadline) this.update(row, 'needs-attention', 'startup-check-unavailable');
          continue;
        }
        if (this.data !== checkpoint) return;
        if (!valid()) { this.update(row, 'needs-attention', 'runtime-or-conversation-changed'); continue; }
        if (ready.phase === 'question') { this.update(row, 'needs-attention', 'question-or-login-pending'); continue; }
        if (ready.phase === 'working') { this.update(row, 'already-working'); continue; }
        if (!ready.ready) {
          if (this.now() >= row.deadline) this.update(row, 'needs-attention', 'startup-timeout');
          continue;
        }
        if (row.mode !== 'working' || !row.continueWork) { this.update(row, 'restored'); continue; }
        const inputAt = entry.lastInputAt;
        const canSubmit = () => this.data === checkpoint && valid() && !entry.firstMessageInput
          && !entry.firstMessageSubmitted && entry.lastInputAt === inputAt;
        let reference;
        try {
          const directory = path.join(path.dirname(this.file), 'session-input-files');
          ({ reference } = await saveTerminalInputReference(directory, RECOVERY_CONTINUATION));
        } catch {
          if (this.data !== checkpoint) return;
          this.update(row, 'needs-attention', 'continuation-file-unavailable');
          continue;
        }
        if (this.data !== checkpoint) return;
        if (!canSubmit()) { this.update(row, 'needs-attention', 'continuation-not-sent'); continue; }
        // Durable intent precedes the irreversible paste. No retry after an
        // uncertain write, process replacement, user draft or restart.
        this.update(row, 'uncertain', 'continuation-submission-started');
        try {
          const sent = await this.submit(row.id, entry, `Acedia recovery. ${reference}`, canSubmit);
          if (this.data !== checkpoint) return;
          this.update(row, sent ? 'continued' : 'needs-attention', sent ? null : 'continuation-not-sent');
        } catch {
          if (this.data !== checkpoint) return;
          this.update(row, 'uncertain', 'continuation-outcome-unknown');
        }
      }
    } finally { this.inflight = false; }
  }
}
