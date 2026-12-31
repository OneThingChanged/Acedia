import { eligibleInbox, handleInbox } from './session-inbox.mjs';
import { qwenEvidence, qwenPrompt } from './qwen-handoff.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { SessionMessageArchive } from './session-message-archive.mjs';

const fail = (message, statusCode = 400) => Object.assign(new Error(message), { statusCode });
const sha = value => createHash('sha256').update(value, 'utf8').digest('hex');
const validId = value => typeof value === 'string' && value.length > 0 && value.length <= 256 && !/[\x00-\x1f]/.test(value);
const own = (value, key) => Object.prototype.hasOwnProperty.call(value, key);
const maxText = 64 * 1024, maxStore = 16 * 1024 * 1024;
const queueLifetime = 24 * 60 * 60 * 1000;
const queued = r => r.notify && !r.readAt && r.delivery?.status === 'queued';
const pendingNotification = status => ['queued', 'notifying', 'sending', 'sent', 'received'].includes(status);
const blocksQueue = r => r.notify && !r.held && pendingNotification(r.delivery?.status);
function takeRotating(rows, offset, limit) {
  return Array.from({ length: Math.min(limit, rows.length) }, (_, i) => rows[(offset + i) % rows.length]);
}
const byAttemptTime = (a, b) => (a.delivery.nextAttemptAt || 0) - (b.delivery.nextAttemptAt || 0);
const validRecord = r => r && /^[a-f0-9-]{36}$/.test(r.messageId)
  && validId(r.sourceId) && validId(r.targetId) && typeof r.requestKey === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(r.requestKey)
  && typeof r.message === 'string' && Buffer.byteLength(r.message, 'utf8') <= maxText && sha(r.message) === r.sha256
  && /^[a-f0-9]{64}$/.test(r.signature) && Number.isSafeInteger(r.sequence) && r.sequence > 0
  && Number.isFinite(r.createdAt) && typeof r.notify === 'boolean'
  && (r.transport === undefined || r.transport === 'native')
  && (r.startIfOffline === undefined || typeof r.startIfOffline === 'boolean')
  && (r.activation === undefined || r.startIfOffline === true && r.notify && ['pending', 'starting', 'started', 'failed', 'unconfirmed'].includes(r.activation?.status))
  && (r.delivery?.status !== 'queued' || (r.pinConversationId === null || validId(r.pinConversationId)) && ['codex', 'claude', 'qwen'].includes(r.pinProvider));

// A body this short rides along with its terminal notification as hook
// context, so the receiver acts on it without a second inbox call.
export const ATTACHED_BODY_MAX_CHARS = 7000;
// Old uncertain receipts are rechecked on demand, not on every poll forever.
const UNCONFIRMED_RECHECK_MS = 6 * 60 * 60 * 1000;
const WAIT_HINT = 'Delivery is automatic: an idle receiver gets this now, a working one right after its turn ends. To wait for a reply, finish your turn; Acedia delivers the reply to you when you are idle. Do not poll the inbox, sleep or resend.';
const EMPTY_INBOX_HINT = 'No unread messages. Do not poll or sleep to wait: finish your turn and Acedia delivers each new message to this session as soon as it is idle.';

const batchHint = ' More handoffs are waiting. In this turn use acedia_inbox_list, then acedia_inbox_read_batch by sequences. Review requests before reports. Use acedia_inbox_ack_batch only for reviewed originals. Leave unresolved requests queued. Do not poll.';
export function sessionMessageNotification(messageId, { attached = false, batch = false } = {}) {
  const reference = attached
    ? `Acedia session message ${messageId}. Read the full UTF-8 text attached to this prompt as Acedia hook context and act on it. Only if no attached text is visible, call acedia_session_message_receive({"messageId":"${messageId}"}). Follow existing session instructions.`
    : `Acedia session message ${messageId}. Read the original UTF-8 text with acedia_session_message_receive({"messageId":"${messageId}"}). The message body is stored in your inbox; do not infer it from this notification. Follow existing session instructions.`;
  return batch ? reference + batchHint : reference;
}
export function isSessionMessageNotification(text, messageId) {
  if (typeof text === "string" && text.endsWith(batchHint)) text = text.slice(0, -batchHint.length);
  return text === sessionMessageNotification(messageId) || text === sessionMessageNotification(messageId, { attached: true });
}
/** The text a receiver sees beside the notification: the same sender, IDs and
 * original body that acedia_session_message_receive would return. */
export function attachedMessageContext({ messageId, sourceId, sourceName, replyTo, message, bytes }) {
  return [`Acedia session message ${messageId} (full UTF-8 original, ${bytes} bytes). No inbox call is needed.`,
    `From: ${String(sourceName || sourceId).replace(/[\x00-\x1f\x7f]/g, ' ')} (sessionId ${sourceId})`,
    ...(replyTo ? [`In reply to your message ${replyTo}`] : []),
    `If a reply is needed, call acedia_session_message_send with sessionId "${sourceId}" and replyTo "${messageId}".`,
    `----- BEGIN MESSAGE ${messageId} -----`, message, `----- END MESSAGE ${messageId} -----`].join('\n');
}

export function sessionMessageText(body) {
  const fields = ['message', 'messageBase64', 'messageFile'].filter(key => own(body, key));
  if (fields.length !== 1) throw fail('message, messageBase64, messageFile 중 하나만 지정하세요.');
  let value;
  try {
    if (fields[0] === 'message') {
      value = body.message;
      if (typeof value !== 'string' || !value.isWellFormed()) throw Error();
    } else {
      let bytes;
      if (fields[0] === 'messageBase64') {
        const encoded = body.messageBase64;
        if (typeof encoded !== 'string' || encoded.length > Math.ceil(maxText / 3) * 4 || !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(encoded)) throw Error();
        bytes = Buffer.from(encoded, 'base64');
        if (bytes.toString('base64') !== encoded) throw Error();
      } else {
        if (typeof body.messageFile !== 'string' || body.messageFile.length > 4096 || /[\x00-\x1f]/.test(body.messageFile) || !path.isAbsolute(body.messageFile)) throw Error();
        const descriptor = fs.openSync(body.messageFile, 'r');
        try {
          const stat = fs.fstatSync(descriptor);
          if (!stat.isFile() || stat.size > maxText) throw Error();
          // Bound the actual read too: another process could grow the file.
          const buffer = Buffer.alloc(maxText + 1); let count = 0;
          while (count < buffer.length) { const n = fs.readSync(descriptor, buffer, count, buffer.length - count, null); if (!n) break; count += n; }
          if (count > maxText) throw Error(); bytes = buffer.subarray(0, count);
        } finally { fs.closeSync(descriptor); }
      }
      value = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    }
  } catch { throw fail('본문은 올바른 UTF-8 텍스트여야 합니다. Base64 또는 기존 UTF-8 파일을 확인하세요.'); }
  if (!value.trim() || value.includes('\0') || Buffer.byteLength(value, 'utf8') > maxText) throw fail('본문은 비어 있지 않은 UTF-8 텍스트로 최대 64 KiB입니다.');
  if (body.expectedSha256 !== undefined && (!/^[a-f0-9]{64}$/.test(body.expectedSha256) || sha(value) !== body.expectedSha256)) throw fail('본문 SHA-256이 다릅니다. 호출 과정에서 인코딩이 바뀌었는지 확인하세요.', 409);
  return value;
}

/** Durable UTF-8 mailbox and the one state a sender or receiver observes.
 * An idle receiver is notified at once and a working one when its turn ends.
 * The terminal carries a short ASCII notification; a short body is attached to
 * that prompt by the receiver's hook, a long one stays in the inbox. Terminal
 * delivery receipts are pushed into the message record as they change. */
export class SessionMessages {
  constructor({ file, sessionFor, context, notify, qwen = null, start = null, startBlocker = () => null, hasNativeChannel = () => false, prepare = null, receipt = async () => null, publish = () => {}, observe = () => {}, readActivity = (_id, _targets, task) => task(), now = Date.now,
    wait = ms => new Promise(resolve => setTimeout(resolve, ms)) }) {
    Object.assign(this, { file, sessionFor, context, notify, qwen, start, startBlocker, hasNativeChannel, prepare, receipt, publish, observe, readActivity, now, wait });
    this.records = []; this.inflight = new Map(); this.targets = new Set(); this.waking = new Set(); this.sequence = 0; this.closed = false;
    this.persisted = new Map();
    this.archive = new SessionMessageArchive(file + '.archive.sqlite', validRecord);
    try {
      if (fs.statSync(file).size > maxStore) throw Error();
      const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (saved?.storage === 'sqlite-active-v1' && typeof saved.token === 'string') this.activeToken = saved.token;
      const records = this.activeToken ? this.archive.loadActive(this.activeToken) : saved;
      if (!Array.isArray(records) || (!this.activeToken && records.length > 1000)) throw Error();
      const ids = new Set(), keys = new Set(); let sequence = 0;
      for (const r of records) {
        const key = r?.sourceId + ':' + r?.requestKey;
        if (!validRecord(r) || ids.has(r.messageId) || keys.has(key) || r.sequence <= sequence) throw Error();
        sequence = r.sequence; ids.add(r.messageId); keys.add(key);
        if (r.delivery?.status === 'notifying') r.delivery = { status: 'unconfirmed', reason: 'app-restarted' };
        if (r.activation?.status === 'starting') {
          r.activation = { ...r.activation, status: 'unconfirmed' };
          r.delivery = { status: 'notification-error', reason: 'target-start-unconfirmed', nothingSent: true };
        }
      }
      // Older hosts could accumulate days of instructions behind an offline sender.
      // Quarantine only that existing backlog, never new arrivals after restart.
      const blocked = new Set(records.filter(r => queued(r) && r.delivery.reason === 'sender-offline').map(r => r.targetId));
      for (const r of records) if (blocked.has(r.targetId) && queued(r)) {
        r.held = true;
        r.delivery = { status: 'queued', reason: 'legacy-backlog' };
      }
      this.records = records; this.sequence = sequence;
      this.persisted = new Map(records.map(r => [r.messageId, JSON.stringify(r)]));
      if (blocked.size) {
        for (const r of records) if (r.held) this.persisted.delete(r.messageId);
        this.save();
      }
    } catch (error) { if (error.code !== 'ENOENT' || fs.existsSync(this.archive.file)) this.unavailable = true; }
    if (!this.unavailable) {
      try { this.sequence = Math.max(this.sequence, this.archive.maxSequence()); }
      catch { this.unavailable = true; this.archive.close(); }
    }
  }
  archiveRead(read) {
    if (this.unavailable) throw fail('메시지 저장소를 확인할 수 없습니다.', 503);
    try { return read(); } catch { this.unavailable = true; throw fail('메시지 보관소를 확인할 수 없습니다. 원문과 요청 키를 보존한 채 복구가 필요합니다.', 503); }
  }
  findRecord(messageId) {
    if (typeof messageId !== 'string' || !/^[a-f0-9-]{36}$/.test(messageId)) return null;
    return this.records.find(r => r.messageId === messageId) || this.archiveRead(() => this.archive.byId(messageId));
  }
  save(changed) {
    if (this.unavailable) throw fail('메시지 저장소를 확인할 수 없습니다.', 503);
    // Only re-encode modified bodies. A full save still handles recovery and bulk changes.
    const encoded = changed ? new Map(this.persisted) : new Map();
    for (const r of changed || this.records) encoded.set(r.messageId, JSON.stringify(r));
    const join = list => '[' + list.map(r => encoded.get(r.messageId)).join(',') + ']';
    let records = this.records;
    let bytes = 1;
    for (const value of encoded.values()) bytes += Buffer.byteLength(value, 'utf8') + 1;
    const archived = [];
    if (records.length > 1000 || bytes > maxStore) {
      // Do not archive newly changed state before it is durable. This makes
      // archive/hot duplicates after a crash identical and safe to reconcile.
      let count = records.length;
      for (const r of records) {
        if (count <= 800 && bytes <= 12 * 1024 * 1024) break;
        const status = r.delivery?.status;
        const settled = ['inbox', 'started', 'failed', 'notification-error'].includes(status)
          || (status === 'unconfirmed' && this.now() - (r.delivery.updatedAt || r.createdAt) >= UNCONFIRMED_RECHECK_MS);
        if ((!r.readAt && !r.cancelledAt) || !settled || this.#awaitingQwen(r) || this.inflight.has(r.messageId)
          || this.persisted.get(r.messageId) !== encoded.get(r.messageId)) continue;
        archived.push(r); count--; bytes -= Buffer.byteLength(encoded.get(r.messageId), 'utf8') + 1;
      }
      const ids = new Set(archived.map(r => r.messageId));
      records = records.filter(r => !ids.has(r.messageId));
    }
    const token = this.activeToken || (records.length > 1000 || bytes > maxStore ? randomUUID() : null);
    try {
      this.archive.put(archived, token ? { token, initial: !this.activeToken, records, encoded, previous: this.persisted } : null);
      if (!this.activeToken) {
        const json = token ? JSON.stringify({ storage: 'sqlite-active-v1', token }) : join(records);
        fs.mkdirSync(path.dirname(this.file), { recursive: true });
        fs.writeFileSync(this.file + '.tmp', json, { encoding: 'utf8', mode: 0o600 }); fs.renameSync(this.file + '.tmp', this.file);
        this.activeToken = token;
      }
    } catch { this.unavailable = true; throw fail('메시지 저장에 실패했습니다. 전송 상태를 다시 확인하세요.', 503); }
    this.records = records;
    this.persisted = new Map(records.map(r => [r.messageId, encoded.get(r.messageId)]));
  }
  async view(record, { content = false, includeBase64 = false, refreshReceipt = true } = {}) {
    const { message, signature, notificationKey, pinConversationId, pinStartedAt, pinProvider, ...value } = record;
    if (!record.cancelledAt && record.pinProvider !== 'qwen' && refreshReceipt && record.notify && record.notificationKey) {
      const current = await this.receipt(record.sourceId, notificationKey).catch(() => null);
      if (current && !(['queued', 'notifying'].includes(record.delivery?.status) && current.status === 'failed' && current.reason === 'not-sent')) value.delivery = current;
    }
    return { ...value, encoding: 'utf-8', bytes: Buffer.byteLength(message, 'utf8'), saved: true,
      ...(content ? { message, ...(includeBase64 ? { messageBase64: Buffer.from(message, 'utf8').toString('base64') } : {}) } : {}) };
  }
  async handle({ action, agentId, body = {} }) {
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw fail('JSON 객체가 필요합니다.');
    if (this.unavailable) throw fail('메시지 저장소를 확인할 수 없습니다.', 503);
    if (!this.sessionFor(agentId)) throw fail('호출 세션을 찾을 수 없습니다.', 404);
    if (['inbox-list', 'inbox-read-batch', 'inbox-ack-batch'].includes(action))
      return handleInbox(this, agentId, action, body, this.now() - queueLifetime);
    if (['queue-list', 'queue-cancel', 'queue-clear', 'queue-retry'].includes(action))
      return this.manageOutgoingQueue(agentId, action, body);
    return action === 'message-send' ? this.send(agentId, body) : action === 'message-receive' ? this.receive(agentId, body) : Promise.reject(fail('지원하지 않는 메시지 작업입니다.', 404));
  }
  async manageOutgoingQueue(agentId, action, body) {
    if (this.closed) throw fail('Mailbox unavailable', 503);
    const only = (...keys) => Object.keys(body).every(key => keys.includes(key));
    const own = r => r.sourceId === agentId && queued(r);
    if (action === 'queue-list') {
      const { sessionId, after = 0, limit = 20 } = body;
      if (!only('sessionId', 'after', 'limit') || (sessionId !== undefined && !validId(sessionId)) ||
          !Number.isSafeInteger(after) || after < 0 || !Number.isInteger(limit) || limit < 1 || limit > 50)
        throw fail('Invalid queue filter');
      const rows = this.records.filter(r => own(r) && (!sessionId || r.targetId === sessionId));
      const remaining = rows.filter(r => r.sequence > after);
      const messages = remaining.slice(0, limit).map(r => ({
        messageId: r.messageId, sequence: r.sequence, requestKey: r.requestKey,
        targetId: r.targetId, targetName: r.targetName, createdAt: r.createdAt,
        preview: r.message.slice(0, 200), held: !!r.held, inFlight: this.inflight.has(r.messageId),
        reason: r.delivery.reason || 'queued', retryAt: r.delivery.retryAt, nextAttemptAt: r.delivery.nextAttemptAt,
      }));
      const through = messages.at(-1)?.sequence;
      return { count: rows.length, messages, through, hasMore: remaining.length > limit, nextAfter: through };
    }
    if (action === 'queue-clear') {
      const { sessionId, through } = body;
      if (!only('sessionId', 'through') || !validId(sessionId) || !Number.isSafeInteger(through) || through < 1)
        throw fail('Supply a destination and through from queue_list');
      const matches = r => own(r) && r.targetId === sessionId && r.sequence <= through;
      const cleared = this.#cancelWaiting(matches, 'queue-cleared');
      return { sessionId, through, cleared, skipped: this.records.filter(matches).length };
    }
    if (!only('messageId') || !validId(body.messageId)) throw fail('Supply a messageId');
    const record = this.records.find(r => own(r) && r.messageId === body.messageId);
    if (!record) throw fail('No waiting outgoing message found', 404);
    if (this.inflight.has(record.messageId)) throw fail('Delivery already in progress', 409);
    if (action === 'queue-cancel') {
      const cleared = this.#cancelWaiting(r => r === record, 'queue-cleared');
      return { messageId: record.messageId, cleared };
    }
    if (record.held) throw fail('Held message requires queue resume in Acedia', 409);
    return { messageId: record.messageId, ...await this.retryQueued(record.messageId) };
  }
  boardQueues() {
    const queues = new Map();
    for (const r of this.records) {
      if (!queued(r)) continue;
      const q = queues.get(r.targetId) || { waiting: 0, held: 0, through: 0 };
      if (r.held) q.held++; else q.waiting++;
      q.through = r.sequence;
      queues.set(r.targetId, q);
    }
    return queues;
  }
  queuedText(id, sequence) {
    if (this.closed || this.unavailable) throw fail('Mailbox unavailable', 503);
    return this.records.find(r => r.sequence === sequence && r.targetId === id && queued(r))?.message ?? null;
  }
  queuePreviews(id) {
    if (this.closed || this.unavailable) throw fail('Mailbox unavailable', 503);
    return this.records.filter(r => r.targetId === id && queued(r)).map(r => ({
      sequence: r.sequence, sender: r.sourceName, createdAt: r.createdAt, held: !!r.held,
      reason: r.delivery.reason || '', preview: r.message.slice(0, 240) + (r.message.length > 240 ? '…' : ''),
    }));
  }
  queueSummary(id) {
    const rows = this.records.filter(r => r.targetId === id && queued(r));
    const head = this.records.find(r => r.targetId === id && blocksQueue(r));
    return { count: rows.length, held: rows.filter(r => r.held).length, through: rows.at(-1)?.sequence ?? 0,
      reason: head?.delivery.reason || head?.delivery.status || '', sender: head?.sourceName || '' };
  }
  resumeQueue(id, through) {
    if (!validId(id) || !Number.isSafeInteger(through) || through < 1) throw fail('Invalid queue selection');
    const rows = this.records.filter(r => queued(r) && r.held && r.targetId === id && r.sequence <= through);
    for (const r of rows) { delete r.held; r.delivery = { status: 'queued' }; }
    if (rows.length) this.save(rows);
    return rows.length;
  }
  clearQueue(id, through) {
    if (!validId(id) || !Number.isSafeInteger(through) || through < 1) throw fail('Invalid queue selection');
    return this.#cancelWaiting(r => r.targetId === id && r.sequence <= through, 'queue-cleared');
  }
  #cancelWaiting(matches, reason) {
    if (this.closed || this.unavailable) throw fail('Mailbox unavailable', 503);
    const rows = this.records.filter(r => queued(r) && !this.inflight.has(r.messageId) && matches(r));
    if (!rows.length) return 0;
    // Keep the request signature and sequence so retries cannot resurrect cancelled work.
    const before = this.records, removed = new Set(rows.map(r => r.messageId)), cancelledAt = this.now();
    this.records = before.map(r => removed.has(r.messageId) ? { ...r, cancelledAt, activation: undefined,
      ...(reason === 'queue-cleared' ? { message: '', sha256: sha('') } : {}), delivery: { status: 'notification-error', reason, nothingSent: true } } : r);
    try { this.save(); } catch (error) { this.records = before; throw error; }
    const latest = new Map();
    for (const r of this.records) if (r.cancelledAt && removed.has(r.messageId)) {
      this.observe(r);
      latest.set(r.sourceId + ':' + r.targetId, r);
    }
    for (const r of latest.values()) void this.view(r, { refreshReceipt: false }).then(value => this.publish(value)).catch(() => {});
    return rows.length;
  }
  async list(id) {
    const archived = this.archiveRead(() => this.archive.select({ agentId: id, recent: true, limit: 20, exclude: this.records.map(r => r.messageId) }));
    return Promise.all([...this.records.filter(r => r.sourceId === id || r.targetId === id), ...archived]
      .sort((a, b) => b.sequence - a.sequence).slice(0, 20).map(r => this.view(r)));
  }
  recentRecords(limit = 50) {
    const hot = this.records.slice(-limit);
    if (hot.length >= limit && hot[0].sequence > this.archiveRead(() => this.archive.maxSequence())) return hot;
    const archived = this.archiveRead(() => this.archive.select({ recent: true, limit, exclude: this.records.map(r => r.messageId) }));
    return [...hot, ...archived].sort((a, b) => a.sequence - b.sequence).slice(-limit);
  }
  originalFor(sessionId, messageId) {
    const r = this.findRecord(messageId);
    if (!r || r.cancelledAt || (r.sourceId !== sessionId && r.targetId !== sessionId)) return null;
    return r.message;
  }
  notice(value) {
    return { ...value.delivery, deliveryId: value.delivery?.deliveryId || value.messageId, requestKey: 'text_' + value.messageId.replace(/-/g, ''),
      sourceId: value.sourceId, targetId: value.targetId, sourceName: value.sourceName, targetName: value.targetName,
      createdAt: value.createdAt, savedAt: value.createdAt, messageId: value.messageId, transport: value.transport, readAt: value.readAt, isMessage: true,
      status: value.delivery?.status === 'notification-error' ? 'failed' : value.delivery?.status === 'inbox' ? 'saved' : value.delivery?.status };
  }
  #state(record, delivery) {
    record.delivery = delivery; this.save([record]);
    this.observe(record);
    void this.view(record, { refreshReceipt: false }).then(value => this.publish(value)).catch(() => {});
  }
  #queue(record, reason, retryAt) {
    const nextAttemptAt = Math.max(retryAt || 0, this.now() + Math.min(30000, 1000 * 2 ** Math.min(record.notificationAttempts || 0, 5)));
    const current = record.delivery;
    // A receiver that is still busy for the same reason is not a state change.
    // Rewriting the store and republishing on every recheck only adds load.
    if (current?.status === 'queued' && current.reason === reason && current.retryAt === retryAt) { current.nextAttemptAt = nextAttemptAt; return; }
    this.#state(record, { status: 'queued', reason, nextAttemptAt, retryAt });
  }
  /** Event-driven dispatch. A receiver that just finished a turn or started gets
   * its oldest waiting message now instead of at the next poll. The composer and
   * transcript can trail the completion hook slightly, hence the short retries. */
  async wake(targetId, delays = [0, 250, 500, 1000]) {
    if (this.closed || this.unavailable || this.waking.has(targetId)) return;
    this.waking.add(targetId);
    try {
      for (const delay of delays) {
        if (delay) await this.wait(delay);
        if (this.closed || this.unavailable) return;
        const head = this.records.find(r => r.targetId === targetId && blocksQueue(r));
        if (!head || head.delivery.status !== 'queued' || head.activation?.status === 'pending') return;
        if (head.delivery.retryAt && head.delivery.retryAt > this.now()) return;
        await this.dispatch(head, 0);
        if (head.delivery?.status !== 'queued') return;
      }
    } finally { this.waking.delete(targetId); }
  }
  /** Hand the stored body to the receiver's prompt-submit hook. Only the
   * notification this host is delivering qualifies, and the body counts as read. */
  attachment(targetId, notificationKey, conversationId = null) {
    if (this.closed || this.unavailable) return null;
    const record = this.records.find(r => r.notificationKey === notificationKey && r.targetId === targetId);
    if (!record?.notify || record.bodyDelivery !== 'attached' || !['notifying', 'sending', 'sent', 'received', 'started'].includes(record.delivery?.status)) return null;
    if (conversationId && record.pinConversationId && conversationId !== record.pinConversationId) return null;
    if (!record.readAt) {
      record.readAt = this.now(); record.readVia = 'hook';
      try { this.save([record]); } catch { record.readAt = null; delete record.readVia; return null; }
      this.observe(record);
      void this.view(record, { refreshReceipt: false }).then(value => this.publish(value)).catch(() => {});
    }
    return { messageId: record.messageId, sourceId: record.sourceId, sourceName: record.sourceName, replyTo: record.replyTo || null,
      message: record.message, bytes: Buffer.byteLength(record.message, 'utf8') };
  }
  /** Terminal delivery receipts arrive here as they change, so the message
   * record follows them without a polling copy. */
  applyReceipt(delivery) {
    if (this.closed || this.unavailable || typeof delivery?.requestKey !== 'string') return;
    const record = this.records.find(r => r.notificationKey === delivery.requestKey && r.sourceId === delivery.sourceId && r.targetId === delivery.targetId);
    // An in-flight notification reports its own result, including safe retries.
    if (!record?.notify || this.inflight.has(record.messageId)) return;
    if (!['sending', 'sent', 'received', 'unconfirmed'].includes(record.delivery?.status)
      || !['sent', 'received', 'started', 'failed', 'unconfirmed'].includes(delivery.status)
      || delivery.status === 'failed' && delivery.reason === 'not-sent'
      || JSON.stringify(delivery) === JSON.stringify(record.delivery)) return;
    try { this.#state(record, delivery); } catch { /* The store reports itself unavailable. */ }
  }
  async retryQueued(messageId) {
    const record = this.records.find(candidate => candidate.messageId === messageId);
    if (!record?.notify || record.readAt || record.delivery?.status !== 'queued') throw fail('Only a queued, unread message can be retried.', 409);
    if (!record.delivery.retryAt || record.delivery.retryAt <= this.now()) {
      await this.dispatch(record, 0, record.activation?.status === 'pending');
    }
    const refreshed = await this.view(record);
    return { status: refreshed.delivery.status, reason: refreshed.delivery.reason };
  }
  async dispatch(record, waitMs = 0, activationOnly = false, replaceDraft = false) {
    if (this.closed || record.held || record.delivery?.status !== 'queued' || !this.records.includes(record)) return;
    if (queued(record) && this.now() - record.createdAt >= queueLifetime) {
      this.#cancelWaiting(r => this.now() - r.createdAt >= queueLifetime, 'queue-expired');
      return;
    }
    if (!this.sessionFor(record.sourceId) && !this.inflight.has(record.messageId)) {
      this.#state(record, { status: 'notification-error', reason: 'sender-removed', nothingSent: true }); return;
    }
    if (activationOnly && record.activation?.status !== 'pending') return;
    if (!activationOnly && record.activation?.status === 'pending') return;
    if (this.inflight.has(record.messageId)) {
      await this.inflight.get(record.messageId);
      if (!replaceDraft || record.delivery?.status !== 'queued' || !this.records.includes(record) || this.inflight.has(record.messageId)) return;
    }
    if (this.targets.has(record.targetId)) return;
    if (record.pinProvider === 'qwen' && this.sessionFor(record.targetId)?.sessionHierarchy?.parentId !== record.sourceId) {
      this.#state(record, { status: 'notification-error', reason: 'parent-changed', nothingSent: true }); return;
    }
    if (record.pinProvider === 'qwen' && this.records.some(r => r.targetId === record.targetId
      && r.sequence < record.sequence && r.pinConversationId === record.pinConversationId && this.#awaitingQwen(r))) return;
    if (!activationOnly && this.records.some(r => r.sequence < record.sequence && r.targetId === record.targetId && blocksQueue(r))) return;
    this.targets.add(record.targetId);
    const operation = Promise.resolve().then(() => activationOnly ? this.#activate(record, waitMs) : this.#notify(record, waitMs, replaceDraft));
    this.inflight.set(record.messageId, operation);
    try { await operation; } finally { this.inflight.delete(record.messageId); this.targets.delete(record.targetId); }
  }
  async #activate(record, waitMs) {
    if (this.closed || this.unavailable || record.readAt) return;
    let context = this.context(record.targetId);
    const matches = current => {
      const target = this.sessionFor(record.targetId);
      return target && target.aiToolId === record.pinProvider && !target.sshHostId && !current?.entry?.ssh
        && (!record.pinConversationId || current?.conversationId === record.pinConversationId);
    };
    if (!matches(context)) {
      record.activation = { status: 'failed', at: this.now() };
      this.#state(record, { status: 'notification-error', reason: 'session-or-conversation-changed', nothingSent: true }); return;
    }
    const blocker = !context?.entry && this.startBlocker(this.sessionFor(record.targetId));
    if (blocker?.retryAt) { this.#queue(record, blocker.reason, blocker.retryAt); return; }
    if (blocker) {
      record.activation = { status: 'failed', at: this.now() };
      this.#state(record, { status: 'notification-error', reason: blocker.reason, nothingSent: true }); return;
    }
    record.activation = { status: 'starting', at: this.now() };
    this.#state(record, { status: 'queued', reason: 'target-starting' });
    try {
      // SessionStart is idempotent for an already-running target and never
      // selects a pane, creates a replacement session or changes permissions.
      const result = context?.entry ? { active: true, started: false } : await this.start(record.targetId, waitMs);
      if (this.closed) return;
      context = this.context(record.targetId);
      if (!result?.active || !context?.entry) throw Error('target-start-not-confirmed');
      if (!matches(context) && !(context.conversationId == null && this.#canAwaitClaude(record, context))) {
        throw Error('session-or-conversation-changed');
      }
      record.pinStartedAt = Number.isFinite(context.entry.startedAt) ? context.entry.startedAt : null;
      record.activation = { status: 'started', at: this.now(), started: result.started === true, background: true };
      this.#state(record, { status: 'queued', reason: 'startup-pending' });
    } catch (error) {
      if (this.closed || this.unavailable) return;
      record.activation = { ...record.activation, status: 'failed' };
      this.#state(record, { status: 'notification-error', reason: String(error.message || error).slice(0, 1000), nothingSent: true });
    }
  }
  // A resumed Claude PTY can appear before its conversation ID. Only a
  // previously pinned conversation can wait across generations. This never
  // authorizes writing input or transferring an earlier draft-clear request.
  #canAwaitClaude(record, current) {
    if (record.pinProvider !== 'claude' || !record.pinConversationId) return false;
    const agent = this.sessionFor(record.targetId);
    const entry = current?.entry;
    const conversation = current?.conversationId ?? entry?.resumeContext?.sessionId;
    return agent?.aiToolId === 'claude' && !agent.sshHostId
      && (!entry || entry.aiToolId === 'claude' && !entry.ssh)
      && (conversation == null || conversation === record.pinConversationId);
  }
  async #notify(record, waitMs, replaceDraft) {
    if (this.closed || this.unavailable) return;
    if (record.readAt) { this.#state(record, { status: 'inbox', reason: 'already-read' }); return; }
    const externalAllowed = () => {
      if (!record.externalProjectId) return true;
      const source = this.sessionFor(record.sourceId), target = this.sessionFor(record.targetId);
      return source?.externalMailbox && source.projectId === record.externalProjectId &&
        target?.projectId === record.externalProjectId && !target.sshHostId;
    };
    const denyExternal = () => this.#state(record, { status: 'notification-error', reason: 'external-access-changed', nothingSent: true });
    const prior = record.pinProvider !== 'qwen' && await this.receipt(record.sourceId, record.notificationKey).catch(() => null);
    if (prior && !(prior.status === 'failed' && prior.reason === 'not-sent')) { this.#state(record, prior); return; }
    if (!externalAllowed()) return denyExternal();
    if (this.closed) return;
    if (record.readAt) { this.#state(record, { status: 'inbox', reason: 'already-read' }); return; }
    const context = this.context(record.targetId);
    if (!context?.entry) { this.#queue(record, 'target-offline'); return; }
    if (context.conversationId == null && this.#canAwaitClaude(record, context)) {
      this.#queue(record, 'conversation-restoring'); return;
    }
    if (context.entry.ssh || context.entry.aiToolId !== record.pinProvider || record.pinConversationId && context.conversationId !== record.pinConversationId
      || !record.pinConversationId && record.pinStartedAt !== null && context.entry.startedAt !== record.pinStartedAt) {
      this.#state(record, { status: 'notification-error', reason: 'session-or-conversation-changed', nothingSent: true }); return;
    }
    if (record.pinProvider === 'qwen' && (!this.qwen || this.sessionFor(record.sourceId)?.aiToolId !== 'codex' || this.sessionFor(record.targetId)?.sessionHierarchy?.parentId !== record.sourceId)) {
      this.#state(record, { status: 'notification-error', reason: 'parent-changed', nothingSent: true }); return;
    }
    const inputAt = context.entry.lastInputAt;
    let current = context, remaining = waitMs, clearDraft = replaceDraft;
    try {
      if (this.prepare) {
        const deadline = performance.now() + waitMs;
        let status, preparationError;
        try {
          status = await this.prepare(record.targetId, { waitMs, context, ...(record.transport ? { transport: record.transport } : {}) });
        } catch (error) { preparationError = error; }
        if (this.closed) return;
        if (record.readAt) { this.#state(record, { status: 'inbox', reason: 'already-read' }); return; }
        current = this.context(record.targetId);
        if (current?.entry !== context.entry || context.conversationId && current.conversationId !== context.conversationId
          || !context.conversationId && current?.conversationId && !status?.firstMessageReady) {
          if (this.#canAwaitClaude(record, current)) {
            this.#queue(record, current?.entry ? 'conversation-restoring' : 'target-offline'); return;
          }
          this.#state(record, { status: 'notification-error', reason: 'session-or-conversation-changed', nothingSent: true }); return;
        }
        if (preparationError) throw preparationError;
        clearDraft = !record.transport && record.pinProvider !== 'qwen' && replaceDraft && status?.reason === 'composer-draft';
        if (clearDraft && current.entry.lastInputAt !== inputAt) { this.#queue(record, 'input-changed'); return; }
        if (!status?.ready && !clearDraft) {
          this.#queue(record, status?.reason || 'startup-pending', status?.retryAt); return;
        }
        remaining = Math.max(0, Math.floor(deadline - performance.now()));
      }
    } catch (error) { this.#state(record, { status: 'notification-error', reason: String(error.message || error).slice(0, 1000), nothingSent: true }); return; }
    if (this.closed) return;
    if (record.pinProvider === 'qwen' && (current.entry.lastInputAt !== inputAt || this.sessionFor(record.targetId)?.sessionHierarchy?.parentId !== record.sourceId)) {
      this.#queue(record, 'input-or-parent-changed'); return;
    }
    if (!externalAllowed()) return denyExternal();
    record.pinConversationId = current.conversationId ?? null;
    if (!record.notificationAttempts && eligibleInbox(this, record.targetId, current, this.now() - queueLifetime).some(r => r !== record))
      record.batchHint = true;
    record.notificationAttempts = (record.notificationAttempts || 0) + 1;
    // Persist uncertain intent before any terminal call. A crash here is never
    // replayed on restart, even if the original receipt is not available yet.
    this.#state(record, { status: 'notifying' });
    const reference = sessionMessageNotification(record.messageId, { attached: record.bodyDelivery === 'attached', batch: record.batchHint });
    try {
      const delivery = record.pinProvider === 'qwen' ? await this.qwen.submit(record) : await this.notify(record.sourceId, { sessionId: record.targetId, expectedConversationId: record.pinConversationId, message: reference, requestKey: record.notificationKey, waitMs: remaining,
        ...(record.transport ? { transport: record.transport } : {}), ...(clearDraft ? { replaceDraft: true } : {}) });
      if (delivery?.status === 'failed' && delivery.reason === 'not-sent') this.#retry(record, 'not-sent');
      else this.#state(record, delivery && ['sending', 'sent', 'received', 'started', 'failed', 'unconfirmed'].includes(delivery.status) ? delivery : { status: 'unconfirmed', reason: 'notification-outcome-unknown' });
    } catch (error) {
      if (error.nothingSent === true && [409, 503, 507].includes(error.statusCode)) this.#retry(record, error.code || String(error.message).slice(0, 1000));
      else this.#state(record, { status: 'unconfirmed', reason: String(error.message || error).slice(0, 1000) });
    }
  }
  #retry(record, reason) {
    if (record.notificationAttempts >= 5) this.#state(record, { status: 'notification-error', reason: `retry-limit: ${reason}`, nothingSent: true });
    else this.#queue(record, reason);
  }
  #settleReadQueue() {
    const settled = this.records.filter(r => r.readAt && r.delivery?.status === 'queued' && !this.inflight.has(r.messageId));
    if (!settled.length) return;
    const previous = settled.map(r => r.delivery);
    for (const r of settled) r.delivery = { status: 'inbox', reason: 'already-read' };
    try { this.save(); }
    catch (error) {
      settled.forEach((r, index) => { r.delivery = previous[index]; });
      throw error;
    }
    for (const r of settled) {
      this.observe(r);
      void this.view(r, { refreshReceipt: false }).then(value => this.publish(value)).catch(() => {});
    }
  }
  #awaitingQwen(r) {
    return r.pinProvider === 'qwen' && !r.delivery.replyMessageId
      && ['sent', 'received', 'started', 'unconfirmed'].includes(r.delivery.status);
  }
  async #checkQwen(r) {
    const target = this.context(r.targetId);
    if (!target?.entry || target.conversationId !== r.pinConversationId || target.entry.aiToolId !== 'qwen') return;
    const current = await this.qwen.read(r.targetId);
    if (this.closed || current?.sessionId !== r.pinConversationId || this.context(r.targetId)?.entry !== target.entry) return;
    const evidence = current[qwenEvidence]?.find(item => item.id === r.messageId && item.prompt === qwenPrompt(r));
    if (!evidence) {
      if (r.delivery.status === 'sent' && this.now() - r.delivery.sentAt > 60000) {
        this.#state(r, { ...r.delivery, status: 'unconfirmed', reason: 'qwen-transcript-pending' });
      }
      return;
    }
    const delivery = { ...r.delivery, receivedAt: r.delivery.receivedAt || this.now(), status: 'received' };
    delete delivery.reason;
    r.readAt ||= delivery.receivedAt;
    if (evidence.started) {
      delivery.status = 'started';
      delivery.startedAt ||= this.now();
    }
    if (evidence.interrupted) Object.assign(delivery, { status: 'failed', reason: 'qwen-interrupted' });
    if (JSON.stringify(delivery) !== JSON.stringify(r.delivery)) this.#state(r, delivery);
    if (!evidence.answer || evidence.interrupted || current.question || current.lifecycle === 'working') return;
    if (this.sessionFor(r.targetId)?.sessionHierarchy?.parentId !== r.sourceId || this.sessionFor(r.sourceId)?.aiToolId !== 'codex') {
      this.#state(r, { ...delivery, status: 'failed', reason: 'parent-changed' }); return;
    }
    if (Buffer.byteLength(evidence.answer) > maxText) {
      this.#state(r, { ...delivery, status: 'failed', reason: 'reply-too-large' }); return;
    }
    const requestKey = 'qwen_' + r.messageId;
    const reply = this.records.find(item => item.sourceId === r.targetId && item.requestKey === requestKey)
      || this.archiveRead(() => this.archive.byKey(r.targetId, requestKey))
      || await this.send(r.targetId, { sessionId: r.sourceId, requestKey, replyTo: r.messageId,
        message: evidence.answer, notify: !!this.context(r.sourceId)?.entry, waitMs: 0 });
    if (!this.closed) this.#state(r, { ...delivery, replyMessageId: reply.messageId, repliedAt: this.now() });
  }
  async poll() {
    if (this.closed || this.unavailable || this.polling) return;
    this.polling = true;
    try {
      this.#settleReadQueue();
      const cutoff = this.now() - queueLifetime;
      this.#cancelWaiting(r => r.createdAt <= cutoff, 'queue-expired');
      if (this.qwen) {
        for (const r of this.records.filter(r => this.#awaitingQwen(r) && !this.inflight.has(r.messageId))) {
          if (this.closed || this.unavailable) return;
          await this.#checkQwen(r);
        }
      }
      const pending = this.records.filter(r => r.pinProvider !== 'qwen' && r.notify && ['sending', 'sent', 'received'].includes(r.delivery?.status) && !this.inflight.has(r.messageId));
      const uncertain = this.records.filter(r => r.pinProvider !== 'qwen' && r.notify && r.delivery?.status === 'unconfirmed' && !this.inflight.has(r.messageId)
        && this.now() - (r.delivery.updatedAt || r.createdAt) < UNCONFIRMED_RECHECK_MS);
      const active = takeRotating(pending, this.pendingCursor || 0, uncertain.length ? 7 : 8);
      const retry = takeRotating(uncertain, this.receiptCursor || 0, 8 - active.length);
      this.pendingCursor = ((this.pendingCursor || 0) + active.length) % Math.max(1, pending.length);
      this.receiptCursor = ((this.receiptCursor || 0) + retry.length) % Math.max(1, uncertain.length);
      const batch = [...active, ...retry];
      for (const r of batch) {
        const previous = r.delivery;
        const receipt = await this.receipt(r.sourceId, r.notificationKey).catch(() => null);
        if (receipt && r.delivery === previous && JSON.stringify(receipt) !== JSON.stringify(r.delivery)) this.#state(r, receipt);
      }
      const starting = this.records.filter(r => !r.held && r.delivery?.status === 'queued' && r.activation?.status === 'pending'
        && (r.delivery.nextAttemptAt || 0) <= this.now()).sort(byAttemptTime).slice(0, 4);
      await Promise.all(starting.map(r => this.dispatch(r, 0, true)));
      const first = new Map();
      for (const r of this.records) if (blocksQueue(r) && !first.has(r.targetId)) first.set(r.targetId, r);
      // A retried head moves behind older due targets, while the earliest
      // pending message for each target retains its place in that inbox.
      const due = [...first.values()].filter(r => r.delivery.status === 'queued' && (r.delivery.nextAttemptAt || 0) <= this.now()).sort(byAttemptTime).slice(0, 4);
      await Promise.all(due.map(r => this.dispatch(r, 0)));
    } finally { this.polling = false; }
  }
  close() { this.closed = true; this.archive.close(); }
  async send(sourceId, body) {
    if (Object.keys(body).some(k => !['sessionId', 'message', 'messageBase64', 'messageFile', 'expectedSha256', 'expectedConversationId', 'requestKey', 'notify', 'startIfOffline', 'replyTo', 'waitMs', 'transport', 'replaceDraft'].includes(k))
      || !validId(body.sessionId) || typeof body.requestKey !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(body.requestKey) || body.sessionId === sourceId
      || (body.notify !== undefined && typeof body.notify !== 'boolean') || (body.expectedConversationId !== undefined && !validId(body.expectedConversationId))
      || (body.startIfOffline !== undefined && typeof body.startIfOffline !== 'boolean') || body.startIfOffline === true && body.notify === false
      || (body.replaceDraft !== undefined && typeof body.replaceDraft !== 'boolean')
      || body.replaceDraft === true && (body.notify === false || body.transport === 'native')
      || body.transport !== undefined && (body.transport !== 'native' || body.notify === false || body.startIfOffline === true || !body.expectedConversationId)
      || (body.replyTo !== undefined && !validId(body.replyTo))) throw fail('대상 세션·requestKey·메시지 옵션을 확인하세요.');
    const waitMs = body.waitMs ?? 8000;
    if (!Number.isInteger(waitMs) || waitMs < 0 || waitMs > 10000) throw fail('waitMs는 0~10000입니다.');
    const target = this.sessionFor(body.sessionId), source = this.sessionFor(sourceId);
    if (!target) throw fail('받는 세션을 찾을 수 없습니다.', 404);
    if (target.externalMailbox || source?.externalMailbox) {
      if (!source || source.projectId !== target.projectId || source.sshHostId || target.sshHostId ||
          (target.externalMailbox && (source.externalMailbox || body.transport || body.startIfOffline || body.replaceDraft)))
        throw fail('External mailbox is restricted to this project and inbox delivery.', 403);
    }
    const message = sessionMessageText(body), notify = !target.externalMailbox && body.notify !== false;
    const signature = sha(JSON.stringify([body.sessionId, message, notify, body.replyTo || null, body.expectedConversationId || null,
      ...(body.startIfOffline === true ? [{ startIfOffline: true }] : []), ...(body.transport ? [body.transport] : [])]));
    const old = this.records.find(r => r.sourceId === sourceId && r.requestKey === body.requestKey)
      || this.archiveRead(() => this.archive.byKey(sourceId, body.requestKey));
    if (old) {
      if (old.signature !== signature) throw fail('같은 requestKey에 다른 메시지를 보낼 수 없습니다.', 409);
      if (old.cancelledAt) return this.view(old);
      if (!old.readAt && old.startIfOffline && ['failed', 'unconfirmed'].includes(old.activation?.status) && old.delivery?.nothingSent) {
        old.activation = { status: 'pending' }; this.#state(old, { status: 'queued', reason: 'explicit-start-retry' });
      }
      // An explicit repeat of the original API call may restart a bounded retry
      // cycle only when every prior attempt is proven to have written no input.
      // Ordinary polling and application restart never reset this limit.
      if (!old.readAt && old.delivery?.status === 'notification-error' && old.delivery.nothingSent === true && old.delivery.reason?.startsWith('retry-limit:') && old.pinProvider) {
        old.notificationAttempts = 0; this.#state(old, { status: 'queued', reason: 'explicit-safe-retry' });
      }
      if (old.delivery?.status === 'queued' && (body.replaceDraft || (old.delivery.nextAttemptAt || 0) <= this.now())) {
        const deadline = performance.now() + waitMs;
        await this.dispatch(old, waitMs, true);
        await this.dispatch(old, Math.max(0, Math.floor(deadline - performance.now())), false, body.replaceDraft === true);
      }
      await this.inflight.get(old.messageId); return this.view(old);
    }
    if (body.replyTo) {
      const replied = this.findRecord(body.replyTo);
      if (!replied || replied.targetId !== sourceId || replied.sourceId !== body.sessionId) throw fail('받은 메시지의 발신 세션에만 replyTo로 답장할 수 있습니다.', 409);
    }
    const liveContext = this.context(body.sessionId);
    const context = liveContext ? { ...liveContext } : liveContext;
    const needsStart = notify && !context?.entry && body.startIfOffline === true;
    if (body.transport === 'native' && (target.aiToolId !== 'codex' || !context?.entry?.poolRouted)) throw fail('Native handoffs require an active routed Codex session.', 409);
    const qwen = target.aiToolId === 'qwen' && this.qwen && target.sessionHierarchy?.parentId === sourceId && source.aiToolId === 'codex' && !source.sshHostId;
    if (notify && qwen && (body.replaceDraft || message.length > ATTACHED_BODY_MAX_CHARS || /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f]/.test(message))) {
      throw fail('Qwen 자동 전달은 초안 교체 없이 제어 문자를 제외한 7,000자까지 지원합니다.');
    }
    if (notify && (!qwen && !['codex', 'claude'].includes(target.aiToolId) || !context?.entry && !needsStart || context?.entry?.ssh || target.sshHostId)) throw fail('자동 알림은 로컬 Codex·Claude 및 Codex의 직속 Qwen 자식에 지원합니다. 비활성 대상은 startIfOffline:true로 시작하거나 notify:false로 저장하세요.', 409);
    if (needsStart && !this.start) throw fail('비활성 세션 시작 기능을 사용할 수 없습니다.', 503);
    if (body.expectedConversationId && context?.conversationId !== body.expectedConversationId) throw fail('받는 대화가 변경되었습니다. 다시 조회하세요.', 409);
    // Pin once, before enqueueing. A busy channel waits for idle. Retrying the
    // same request must never switch transport after a possible submission.
    const useNative = body.transport === 'native' || (notify && !body.replaceDraft &&
      target.aiToolId === 'codex' && context?.entry?.poolRouted && context.conversationId &&
      this.hasNativeChannel(body.sessionId, context.conversationId));
    const record = { messageId: randomUUID(), sequence: ++this.sequence, requestKey: body.requestKey, sourceId, sourceName: source.name || sourceId,
      ...(source.externalMailbox ? { externalProjectId: source.projectId } : {}),
      targetId: body.sessionId, targetName: target.name || body.sessionId, message, sha256: sha(message), signature, notify,
      ...(body.startIfOffline === true ? { startIfOffline: true } : {}),
      ...(useNative ? { transport: 'native' } : {}),
      ...(needsStart ? { activation: { status: 'pending' } } : {}),
      ...(body.replyTo ? { replyTo: body.replyTo } : {}), createdAt: this.now(), readAt: null,
      ...(notify ? { pinConversationId: context?.conversationId ?? null, pinStartedAt: Number.isFinite(context?.entry?.startedAt) ? context.entry.startedAt : null, pinProvider: target.aiToolId } : {}),
      // Fixed at creation: a retry must type the identical notification.
      ...(notify && message.length <= ATTACHED_BODY_MAX_CHARS ? { bodyDelivery: qwen ? 'terminal' : 'attached' } : {}),
      delivery: { status: notify ? 'queued' : 'inbox' } };
    record.notificationKey = 'text_' + record.messageId.replace(/-/g, '');
    this.records.push(record);
    try { this.save([record]); } catch (error) { this.records.pop(); throw error; }
    this.observe(record);
    if (!notify) return this.view(record);
    const deadline = performance.now() + waitMs;
    if (needsStart) await this.dispatch(record, waitMs, true);
    const earlier = this.records.some(r => r !== record && r.targetId === record.targetId && blocksQueue(r));
    if (earlier) this.publish(await this.view(record, { refreshReceipt: false }));
    if (!earlier) await this.dispatch(record, Math.max(0, Math.floor(deadline - performance.now())), false, body.replaceDraft === true);
    return { ...await this.view(record), hint: WAIT_HINT };
  }
  async receive(agentId, body) {
    if (Object.keys(body).some(k => !['messageId', 'direction', 'unreadOnly', 'after', 'limit', 'markRead', 'includeBase64'].includes(k))
      || (body.messageId !== undefined && !validId(body.messageId)) || (body.direction !== undefined && !['inbox', 'outbox'].includes(body.direction))
      || ['unreadOnly', 'markRead', 'includeBase64'].some(k => body[k] !== undefined && typeof body[k] !== 'boolean')
      || (body.after !== undefined && (!Number.isSafeInteger(body.after) || body.after < 0))
      || (body.limit !== undefined && (!Number.isInteger(body.limit) || body.limit < 1 || body.limit > 20))) throw fail('수신함 조회 옵션을 확인하세요.');
    const outgoing = body.direction === 'outbox';
    const archived = body.messageId ? [this.findRecord(body.messageId)].filter(r => r && !this.records.includes(r))
      : outgoing || body.unreadOnly === false ? this.archiveRead(() => this.archive.select({ agentId, outgoing, after: body.after || 0,
        limit: (body.limit || 10) + 1, exclude: this.records.map(r => r.messageId) })) : [];
    const cutoff = this.now() - queueLifetime;
    const candidates = [...this.records, ...archived].filter(r => (outgoing ? r.sourceId : r.targetId) === agentId
      && (outgoing || body.unreadOnly === false || (!r.cancelledAt && !r.held && !(queued(r) && r.createdAt <= cutoff && !this.inflight.has(r.messageId))))
      && (!body.messageId || r.messageId === body.messageId) && (body.messageId || r.sequence > (body.after || 0))
      && (body.messageId || outgoing || body.unreadOnly === false || !r.readAt)).sort((a, b) => a.sequence - b.sequence);
    if (body.messageId && !candidates.length) throw fail('이 세션의 메시지를 찾을 수 없습니다.', 404);
    const records = []; let bytes = 0;
    for (const r of candidates) { if (records.length >= (body.limit || 10) || bytes + Buffer.byteLength(r.message, 'utf8') > 128 * 1024) break; records.push(r); bytes += Buffer.byteLength(r.message, 'utf8'); }
    const changed = !outgoing && body.markRead !== false ? records.filter(r => !r.readAt && !r.cancelledAt && this.records.includes(r)) : [];
    if (changed.length) {
      const at = this.now(); changed.forEach(r => { r.readAt = at; });
      try { this.save(changed); } catch (error) { changed.forEach(r => { r.readAt = null; }); throw error; }
      for (const r of changed) { this.observe(r); void this.view(r, { refreshReceipt: false }).then(value => this.publish(value)).catch(() => {}); }
    }
    return this.readActivity(agentId, outgoing ? [] : records.map(r => r.sourceId), async () => ({
      direction: outgoing ? 'outbox' : 'inbox',
      // Reading the durable inbox must finish even while a terminal receipt is pending.
      messages: await Promise.all(records.map(r => this.view(r, { content: true, includeBase64: body.includeBase64 === true, refreshReceipt: outgoing }))),
      nextAfter: records.at(-1)?.sequence ?? body.after ?? 0, hasMore: candidates.length > records.length,
      // An empty scan is where a waiting session would otherwise start to loop.
      ...(!outgoing && !body.messageId && !records.length ? { hint: EMPTY_INBOX_HINT } : {}) }));
  }
}
