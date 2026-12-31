import fs from 'node:fs';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { parseTerminalStartupPrompt } from '../shared/terminal-startup-prompt.mjs';
import { sessionMessageNotification, sessionMessageText } from './session-messages.mjs';
import { saveTerminalInputReference } from './pasted-text.mjs';

const hash = value => createHash('sha256').update(value.replace(/\r\n?/g, '\n').trim()).digest('hex');
const fail = (message, statusCode = 409) => Object.assign(new Error(message), { statusCode });
const keyPattern = /^[a-zA-Z0-9_-]{1,128}$/;
const watching = r => ['sending', 'sent', 'received', 'unconfirmed'].includes(r.status);
const inputFileName = /^pasted-text-[a-f0-9-]{36}\.txt$/;
const bytesHash = value => createHash('sha256').update(value, 'utf8').digest('hex');
const validRecord = r => r && /^[0-9a-f-]{36}$/.test(r.deliveryId || '') && typeof r.sourceId === 'string' && typeof r.targetId === 'string'
  && keyPattern.test(r.requestKey || '') && /^[0-9a-f]{64}$/.test(r.signature || '') && /^[0-9a-f]{64}$/.test(r.messageHash || '')
  && (r.summary === undefined || typeof r.summary === 'string' && r.summary.length <= 200 && r.summary.isWellFormed())
  && ['sending', 'sent', 'received', 'started', 'failed', 'unconfirmed'].includes(r.status) && Number.isFinite(r.createdAt);
const marker = /\[Acedia handoff: ([0-9a-f-]{36})\]/;
const promptMarker = /^\s*\[Acedia handoff: ([0-9a-f-]{36})\]/;
const envelopeText = (id, from, body) => `[Acedia handoff: ${id}]\nFrom: ${from}\n\n${body}`;
const flatMailbox = /^\[Acedia handoff: ([0-9a-f-]{36})\]From: Acedia sessionAcedia session message ([0-9a-f-]{36})\./;
const label = value => String(value).replace(/[\x00-\x1f\x7f]/g, ' ');
const notificationLabel = value => String(value).toWellFormed().replace(/[\x00-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069\s]+/gu, ' ').trim()
  .slice(0, 200).toWellFormed();
const printableAscii = value => !/[^\x20-\x7e]/.test(value);

export function normalizeHandoffText(text) {
  const value = text.replace(/\r\n?/g, '\n').trim();
  const legacy = flatMailbox.exec(value);
  if (!legacy) return value;
  // Older Codex pastes could omit the line breaks. Restore only an exact
  // legacy notification so arbitrary appended text never matches its receipt.
  const [, id, messageId] = legacy;
  const envelope = envelopeText(id, 'Acedia session', sessionMessageNotification(messageId));
  return envelope.replaceAll('\n', '') === value ? envelope : value;
}
export function deliverySummary(message) {
  const line = message.split(/\r?\n/).find(value => value.trim()) || '';
  return line.trim().replace(/\s+/g, ' ').slice(0, 200).replace(/[\uD800-\uDBFF]$/, '');
}

// Claude embeds the conversation title in the upper rule of a branch.
// Only this rule can carry text. The lower rule must still be uninterrupted.
export function isClaudeComposerTop(line) {
  return /^─+\s*$/.test(line) || /^─{3,}\s[^\r\n]*\S\s\(Branch\)\s─+\s*$/.test(line);
}

function hasClaudeComposerFooter(lineText, start, rows) {
  // Custom status lines (including wrapped tool lists) precede Ink's controls.
  // Follow this frame's contiguous status block, never a later prompt or panel.
  for (let i = start; i < rows; i++) {
    const line = lineText(i).trim();
    if (!line || /^(?:─{3,}|❯|›)/.test(line)) return false;
    if (/^\? for shortcuts\b/i.test(line) || /^⏵⏵\s+(?:bypass permissions|auto mode|accept edits) on$/i.test(line)) return true;
    if (/^shift\+tab to cycle\b|(?:^|\s)\(shift\+tab to cycle\)(?:\s|$)/i.test(line)) return true;
  }
  return false;
}

function deliveryComposerState(entry, { allowWorking = false, detectDraft = false } = {}) {
  if (entry.outputChunks?.length) return 'output-pending';
  const screen = entry.filter?.viewportText?.() || '';
  const claude = entry.aiToolId === 'claude';
  if (parseTerminalStartupPrompt(screen, claude ? 'claude' : 'codex')) return 'startup-prompt';
  if (!allowWorking && /esc to interrupt|Queued follow-up inputs|shift\+.*answer/i.test(screen)) return 'busy-indicator';
  if (claude && /waiting for .*background/i.test(screen)) return 'background-wait';
  if (claude && /Enter to (?:select|confirm)|Esc to cancel/i.test(screen)) return 'selection-pending';
  const buffer = entry.filter?.shadow?.buffer.active;
  if (!buffer) return 'terminal-unavailable';
  let row = buffer?.cursorY, end = row;
  if (claude && buffer) {
    // Ink parks the hardware cursor on the status row. Its empty framed input
    // is authoritative; do not confuse that parked cursor with a user draft.
    const rows = entry.filter.shadow.rows;
    row = -1;
    // Ink can move across the blank after ❯ instead of printing a space.
    // Keep the cell so both encodings produce the same prompt prefix.
    const lineText = i => buffer.getLine(buffer.baseY + i)?.translateToString(false) || '';
    const separator = i => /^─+\s*$/.test(lineText(i));
    for (let i = 1; i < rows - 1; i++) if (/^\s*❯\s/.test(lineText(i)) && isClaudeComposerTop(lineText(i - 1))) row = i;
    if (row < 0) return 'prompt-frame-missing';
    if (!detectDraft && !separator(row + 1)) return 'input-boundary-missing';
    end = row;
    while (end + 1 < rows && !separator(end + 1)) end++;
    if (end + 1 >= rows) return 'input-boundary-missing';
    if (!hasClaudeComposerFooter(lineText, end + 2, rows)) return 'footer-unrecognized';
  }
  if (!claude && buffer) {
    const line = i => buffer.getLine(buffer.baseY + i);
    if (detectDraft) while (row > 0 && line(row)?.isWrapped) row--;
    // Codex also repaints multiline input with explicit cursor moves, so
    // continuation rows need not be marked wrapped. Stay inside the frame
    // containing the cursor, never search the transcript for an old prompt.
    const textAt = i => line(i)?.translateToString(true) || '';
    const border = i => /^─{3,}\s*$/.test(textAt(i));
    let first = row, last = end;
    if (detectDraft) while (first > 0 && !border(first - 1)) first--;
    if (first > 0 && border(first - 1) && /^\s*›\s/.test(textAt(first))) {
      while (last + 1 < entry.filter.shadow.rows && !border(last + 1)) last++;
      if (last + 1 < entry.filter.shadow.rows) {
        if (!detectDraft && first !== last) return 'multiline-input';
        row = first;
        end = last;
      }
    }
  }
  const line = buffer?.getLine(buffer.baseY + row);
  const text = line?.translateToString(!claude) || '';
  const prefix = text.match(claude ? /^\s*❯\s/ : /^\s*›\s/);
  if (!prefix) return 'prompt-missing';
  const beforeBlank = claude && buffer.cursorX === prefix[0].length - 1 && !text.slice(prefix[0].length).trim();
  if (!detectDraft && (!claude || row === buffer.cursorY) && buffer.cursorX !== prefix[0].length && !beforeBlank) return 'cursor-position';
  if (detectDraft && /Enter to (?:select|confirm|accept)|Esc to cancel|reverse[- ]search|search (?:command )?history/i.test(screen)) return 'selection-pending';
  // An empty Codex composer displays a dim/gray placeholder. Reject an
  // existing draft even when the user has moved its caret back to the start.
  for (let y = row; y <= end; y++) {
    const inputLine = buffer.getLine(buffer.baseY + y);
    const start = y === row ? prefix[0].length : 0;
    for (let i = start; i < inputLine.length; i++) {
      const cell = inputLine.getCell(i);
      if (cell?.getChars().trim() && !cell.isDim() && (!cell.isFgPalette() || cell.getFgColor() !== 8)
        && !(claude && cell.isFgRGB?.() && cell.getFgColor() === 0x999999)) return 'draft';
    }
  }
  return 'ready';
}

export function deliveryComposerReady(entry, options) {
  return deliveryComposerState(entry, options) === 'ready';
}

export function deliveryComposerHasDraft(entry) {
  return deliveryComposerState(entry, { detectDraft: true }) === 'draft';
}

// Diagnostics are codes only. Never expose viewport text or authorize input
// based on this second observation of a possibly repainting terminal.
export function claudeInputCheck(entry) {
  const state = deliveryComposerState(entry);
  if (state === 'ready') return 'frame-ready';
  if ((state === 'cursor-position' || state === 'input-boundary-missing') && deliveryComposerHasDraft(entry)) return 'draft';
  return state;
}

export async function clearDeliveryDraft(entry, { isCurrent, ready, onClear = () => {},
  wait = ms => new Promise(resolve => setTimeout(resolve, ms)), now = () => performance.now() }) {
  if (!isCurrent()) return false;
  if (ready()) return true;
  if (!ready(true) || !deliveryComposerHasDraft(entry) || !isCurrent()) return false;
  // Both CLIs clear a nonempty idle composer on the first Ctrl+C. Never repeat
  // this key or use it on a question, empty input or running turn.
  entry.process.write('\x03');
  const deadline = now() + 2000;
  while (isCurrent() && now() < deadline) {
    if (ready()) { onClear(); return true; }
    await wait(50);
  }
  return false;
}

export function codexDeliveryDraftReady(entry, message) {
  const buffer = entry.filter?.shadow?.buffer.active;
  if (!buffer) return false;
  const lastRow = buffer.baseY + buffer.cursorY;
  const line = buffer.getLine(lastRow);
  if (!line || line.translateToString(true, buffer.cursorX).trim()) return false;
  const expected = message.replace(/\s/g, '');
  let draft = '';
  // Codex may reflow the one-line draft across several terminal rows. Its
  // cursor and input prefix distinguish the draft from the transcript above it.
  for (let row = lastRow; row >= buffer.baseY && draft.length <= expected.length; row--) {
    const text = buffer.getLine(row)?.translateToString(true) || '';
    const prefix = text.match(/^\s*›\s/);
    if (prefix) return text.slice(prefix[0].length).replace(/\s/g, '') + draft === expected;
    draft = text.replace(/\s/g, '') + draft;
  }
  return false;
}

// Claude has no Codex task_started event. Bind a real top-level user UUID to
// an assistant whose parent chain descends from it. A user append alone is
// received, never started. Keep bounded ancestry across incremental tail reads.
export function claudeDeliveryEvidence(text, previous = { turn: null, receipts: [], parents: [] }) {
  let turn = previous.turn;
  const receipts = new Map(previous.receipts.map(r => [r.deliveryId, { ...r }]));
  const parents = new Map(previous.parents || []), rows = [];
  for (const line of text.split('\n')) {
    let row; try { row = JSON.parse(line); } catch { continue; }
    if (row.isSidechain || !['user', 'assistant', 'attachment', 'system'].includes(row.type) || typeof row.uuid !== 'string' || !Number.isFinite(Date.parse(row.timestamp))) continue;
    rows.push(row);
    if (!parents.get(row.uuid)?.id) parents.set(row.uuid, { parentId: row.parentUuid });
    if (row.type !== 'user' || row.message?.role !== 'user') continue;
    const content = row.message.content;
    const value = typeof content === 'string' ? content : (Array.isArray(content) ? content : []).filter(c => c?.type === 'text').map(c => c.text || '').join('\n');
    if (!value.trim() || /^\s*\[Request interrupted/i.test(value)) continue;
    const at = Date.parse(row.timestamp);
    parents.set(row.uuid, { id: row.uuid, at });
    if (!turn || at > turn.at) turn = { id: row.uuid, at };
    const id = value.match(marker)?.[1];
    if (id && !receipts.has(id)) {
      // Claude wraps long terminal pastes in the user transcript. Remove an
      // exact outer wrapper so the original envelope still has to match.
      const pasted = /^<pasted_content id="([0-9a-f]{4})">\n([\s\S]*)\n<\/pasted_content id="\1">$/.exec(value.replace(/\r\n?/g, '\n').trim());
      const envelope = pasted?.[2].startsWith(`[Acedia handoff: ${id}]`) ? pasted[2] : value;
      receipts.set(id, { deliveryId: id, receivedAt: at, messageHash: hash(envelope), userId: row.uuid });
    }
  }
  for (const row of rows) {
    if (row.type !== 'assistant' || row.message?.role !== 'assistant' || !row.message?.id) continue;
    let ancestor = parents.get(row.parentUuid), depth = 0;
    while (ancestor && !ancestor.id && depth++ < 128) ancestor = parents.get(ancestor.parentId);
    if (depth >= 128) continue;
    if (!ancestor) continue;
    parents.set(row.uuid, ancestor);
    for (const receipt of receipts.values()) if (receipt.userId === ancestor.id && !receipt.startedAt) {
      receipt.turnId = ancestor.id; receipt.startedAt = Date.parse(row.timestamp);
    }
  }
  return { turn, receipts: [...receipts.values()].slice(-16), parents: [...parents].slice(-128) };
}

// Only real user messages and identified turn-start events count as receipts.
// Keep a bounded cache across tail reads; quoted assistant/tool output is ignored.
export function deliveryEvidence(text, previous = { turn: null, receipts: [] }) {
  let turn = previous.turn;
  const receipts = new Map(previous.receipts.map(r => [r.deliveryId, r]));
  for (const line of text.split('\n')) {
    let row; try { row = JSON.parse(line); } catch { continue; }
    const at = Date.parse(row.timestamp), p = row.payload;
    if (!Number.isFinite(at)) continue;
    if (row.type === 'event_msg' && p?.type === 'task_started' && typeof p.turn_id === 'string') {
      turn = { id: p.turn_id, at };
    }
    if (row.type !== 'response_item' || p?.type !== 'message' || p.role !== 'user') continue;
    const value = (Array.isArray(p.content) ? p.content : []).filter(c => ['input_text', 'text'].includes(c?.type)).map(c => c.text || '').join('\n');
    const id = value.match(marker)?.[1];
    if (!id) continue;
    const receipt = { deliveryId: id, receivedAt: at, messageHash: hash(normalizeHandoffText(value)) };
    if (turn && turn.at <= at) Object.assign(receipt, { turnId: turn.id, startedAt: turn.at });
    const old = receipts.get(id);
    if (!old || old.receivedAt === at) receipts.set(id, { ...old, ...receipt });
  }
  return { turn, receipts: [...receipts.values()].slice(-16) };
}

/** Persist intent before touching the PTY. Success requires a matching user
 * record and a NEW task_started, not merely a successful terminal write. */
export class SessionDeliveries {
  constructor({ file, context, read, ready, submit, nativeReady = () => false, nativeSubmit = async () => null, freshRead = () => null, publish = () => {}, now = Date.now, timeoutMs = 15000 }) {
    Object.assign(this, { file, context, read, ready, submit, nativeReady, nativeSubmit, freshRead, publish, now, timeoutMs });
    this.records = new Map(); this.live = new Map(); this.waiters = new Set(); this.locks = new Set(); this.inflight = new Map();
    try {
      const records = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (!Array.isArray(records) || records.length > 1000 || records.some(r => !validRecord(r))) throw Error('Invalid delivery history');
      for (const record of records) {
        if (watching(record) && record.status !== 'unconfirmed') Object.assign(record, { status: 'unconfirmed', reason: 'app-restarted' });
        this.records.set(this.#key(record.sourceId, record.requestKey), record);
      }
    } catch (error) { if (error.code !== 'ENOENT') this.unavailable = true; }
  }
  #key(sourceId, requestKey) { return sourceId + ':' + requestKey; }
  #archived(key) {
    const file = path.join(this.file + '.archive', createHash('sha256').update(key).digest('hex') + '.json');
    try {
      if (fs.statSync(file).size > 32 * 1024) throw Error('Invalid archived delivery');
      const record = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (!validRecord(record) || this.#key(record.sourceId, record.requestKey) !== key) throw Error('Invalid archived delivery');
      return record;
    } catch (error) { if (error.code === 'ENOENT') return null; this.unavailable = true; throw Object.assign(fail('Delivery history unavailable; nothing sent', 503), { nothingSent: true, code: 'DELIVERY_HISTORY_UNAVAILABLE' }); }
  }
  #record(key) { return this.records.get(key) || this.#archived(key); }
  #compact() {
    if (this.records.size < 1000) return;
    // Retain complete per-key receipts on disk. Removing keys outright would
    // permit an old request to execute again after the hot history is rotated.
    const terminal = [...this.records].filter(([, r]) => ['started', 'failed'].includes(r.status)).sort((a, b) => a[1].createdAt - b[1].createdAt);
    for (const [key, record] of terminal.slice(0, Math.max(1, this.records.size - 800))) {
      const file = path.join(this.file + '.archive', createHash('sha256').update(key).digest('hex') + '.json');
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file + '.tmp', JSON.stringify(record), { mode: 0o600 }); fs.renameSync(file + '.tmp', file);
      this.records.delete(key);
    }
  }
  #save() {
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    fs.writeFileSync(this.file + '.tmp', JSON.stringify([...this.records.values()]), { mode: 0o600 });
    fs.renameSync(this.file + '.tmp', this.file);
  }
  #view(record) {
    const { signature, messageHash, previousTurnId, inputFile, inputFileHash, ...view } = record;
    return { ...view };
  }
  readInputFile(record) {
    if (!inputFileName.test(record.inputFile || '')) return null;
    try {
      const messageFile = path.resolve(path.dirname(this.file), 'session-input-files', record.inputFile);
      const text = sessionMessageText({ messageFile });
      return bytesHash(text) === record.inputFileHash ? text : null;
    } catch { return null; }
  }
  #update(record, status, extra = {}) {
    Object.assign(record, { status, updatedAt: this.now(), ...extra });
    try { this.#save(); } catch { this.unavailable = true; }
    this.publish(this.#view(record));
    for (const listener of this.waiters) listener();
  }
  list(id) {
    return [...this.records.values()].filter(r => r.sourceId === id || r.targetId === id)
      .sort((a, b) => b.createdAt - a.createdAt).slice(0, 20).map(r => this.#view(r));
  }
  async reconcile(sourceId, requestKey) {
    const record = this.#record(this.#key(sourceId, requestKey));
    if (!record || !watching(record) || this.unavailable) return;
    const target = this.context(record.targetId);
    if (!target?.entry || record.conversationId && target.conversationId !== record.conversationId) return;
    const result = await this.read(record.targetId);
    if (this.context(record.targetId)?.entry !== target.entry) return;
    // Rechecking a saved receipt does not attach it to the new PTY's
    // live timeout or report a later restart as another failed delivery.
    this.#observeRecord(record, result);
  }
  /** `until: 'received'` lets a mailbox notification return once the CLI has
   * accepted the prompt; the new turn is reported later through `publish`. */
  async handle({ action, agentId, body, freshSession = false, mailboxNotification = false, retryNotSent = false, until = 'started' }) {
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw fail('JSON object required', 400);
    const allowed = action === 'send' ? ['sessionId', 'expectedConversationId', 'message', 'requestKey', 'waitMs', 'replaceDraft'] : ['requestKey', 'waitMs'];
    if (action === 'send' && mailboxNotification && body.transport === 'native') allowed.push('transport');
    if (Object.keys(body).some(k => !allowed.includes(k)) || typeof body.requestKey !== 'string' || !keyPattern.test(body.requestKey)) throw fail('Invalid delivery options or requestKey', 400);
    if ((body.replaceDraft !== undefined && typeof body.replaceDraft !== 'boolean') || (body.replaceDraft && body.transport === 'native')) {
      throw fail('replaceDraft requires terminal delivery', 400);
    }
    const waitMs = body.waitMs ?? (action === 'send' ? 8000 : 0);
    if (!Number.isInteger(waitMs) || waitMs < 0 || waitMs > 10000) throw fail('waitMs must be between 0 and 10000', 400);
    if (action === 'send') await this.#send(agentId, body, freshSession, mailboxNotification, retryNotSent);
    const record = this.#record(this.#key(agentId, body.requestKey));
    if (!record) throw fail('Delivery not found for this calling session', 404);
    const pending = until === 'received' ? ['sending', 'sent'] : ['sending', 'sent', 'received'];
    if (waitMs && pending.includes(record.status)) await new Promise(resolve => {
      const finish = () => { clearTimeout(timer); this.waiters.delete(check); resolve(); };
      const check = () => { if (!pending.includes(record.status)) finish(); };
      const timer = setTimeout(finish, waitMs); this.waiters.add(check); check();
    });
    return this.#view(record);
  }
  async #send(sourceId, body, freshSession, mailboxNotification, retryNotSent) {
    if (typeof body.sessionId !== 'string' || !body.sessionId || body.sessionId.length > 256
      || (!(freshSession && body.expectedConversationId == null) && (typeof body.expectedConversationId !== 'string' || !body.expectedConversationId || body.expectedConversationId.length > 256))
      || typeof body.message !== 'string' || !body.message.isWellFormed() || !body.message.trim() || /[\x00-\x09\x0b\x0c\x0e-\x1f\x7f]/.test(body.message)
      || Buffer.byteLength(body.message, 'utf8') > 8192) throw fail('Invalid target, conversation or message (maximum 8 KiB; no terminal controls)', 400);
    if (sourceId === body.sessionId) throw fail('Select a different receiving session', 400);
    const key = this.#key(sourceId, body.requestKey);
    const signature = hash(JSON.stringify([body.sessionId, body.expectedConversationId, body.message, ...(body.transport ? [body.transport] : [])]));
    const old = this.#record(key);
    if (old) {
      if (old.signature !== signature) throw fail('requestKey was already used with different content');
      if (!(retryNotSent && old.status === 'failed' && old.reason === 'not-sent')) return;
      // Only the durable mailbox scheduler enables this internal flag. Unknown
      // outcomes, sent messages and recovered receipts are never replayed.
    }
    const pending = this.inflight.get(key);
    if (pending) {
      if (pending.signature !== signature) throw fail('requestKey was already used with different content');
      return pending.operation;
    }
    if (this.unavailable) throw Object.assign(fail('Delivery history unavailable; nothing sent', 503), { nothingSent: true, code: 'DELIVERY_HISTORY_UNAVAILABLE' });
    try { this.#compact(); } catch { this.unavailable = true; throw Object.assign(fail('Cannot archive delivery history; nothing sent', 503), { nothingSent: true, code: 'DELIVERY_HISTORY_UNAVAILABLE' }); }
    if (this.records.size >= 1000) throw Object.assign(fail('Delivery history has 1000 unresolved entries; nothing sent', 503), { nothingSent: true, code: 'DELIVERY_HISTORY_FULL' });
    const operation = this.#deliver(sourceId, body, key, signature, freshSession, mailboxNotification);
    this.inflight.set(key, { signature, operation });
    try { await operation; } finally { this.inflight.delete(key); }
  }
  async #deliver(sourceId, body, key, signature, freshSession, mailboxNotification) {
    if (this.locks.has(body.sessionId)) throw Object.assign(fail('A delivery to this session is already being submitted'), { nothingSent: true });
    this.locks.add(body.sessionId); let inputAttempted = false;
    try {
      const source = this.context(sourceId), target = this.context(body.sessionId);
      // Only an internal, durable mailbox notification can outlive its sender PTY.
      if (!source || (!mailboxNotification && !source.entry)) throw fail('Calling session is not active');
      if (!target?.entry || target.entry.ssh || !['codex', 'claude'].includes(target.entry.aiToolId)) throw fail('Receiving session must be an active local Codex or Claude session');
      const unbound = freshSession && body.expectedConversationId == null && target.conversationId == null;
      if (!unbound && target.conversationId !== body.expectedConversationId) throw fail('Receiving conversation changed; refresh acedia_projects');
      const entry = target.entry, inputAt = entry.lastInputAt;
      const observed = await this.read(body.sessionId);
      const fresh = freshSession ? this.freshRead(body.sessionId) : null;
      const current = observed || fresh;
      // Only host-verified fresh launches can use the pre-first-turn path.
      // External callers cannot set this flag. Existing transcripts, resumed
      // conversations, drafts, questions and managed worker model checks stay
      // authoritative even when no conversation has been published yet.
      const firstTurn = !!fresh && fresh.sessionId === target.conversationId && !current?.turn;
      const resumedSession = !!current?.sessionId && entry.resumeContext?.sessionId === current.sessionId && current.sessionId === target.conversationId;
      const cancellation = current?.turn?.status === 'cancelled' ? { cancelledAt: current.turn.at } : {};
      const native = body.transport === 'native';
      const ready = (allowDraft = false) => {
        const live = this.context(body.sessionId);
        return live?.entry === entry && this.ready(live, {
          freshSession: firstTurn, resumedSession, ...cancellation, ...(allowDraft ? { allowDraft: true } : {}),
        });
      };
      const replaceDraft = body.replaceDraft === true;
      const blocked = !current ? 'transcript-unavailable'
        : current.sessionId !== target.conversationId ? 'conversation-changed'
        : unbound && !firstTurn ? 'first-message-not-ready'
        : current.question ? 'question-pending'
        : current.lifecycle === 'working' && !firstTurn ? 'turn-working'
        : native && !this.nativeReady(target) ? 'native-turn-not-ready'
        : !native && !ready(replaceDraft) ? 'composer-or-runtime-not-ready'
        : this.context(body.sessionId)?.entry !== entry ? 'session-changed'
        : entry.lastInputAt !== inputAt ? 'input-changed' : null;
      if (blocked) throw fail(`Receiving session is not ready (${blocked}); nothing sent`);
      const isCurrent = () => (mailboxNotification ? !!this.context(sourceId) : this.context(sourceId)?.entry === source.entry)
        && this.context(body.sessionId)?.entry === entry && (unbound || this.context(body.sessionId)?.conversationId === target.conversationId)
        && entry.lastInputAt === inputAt;
      const deliveryId = randomUUID();
      const projectName = notificationLabel(source.projectName || '');
      const sourceName = notificationLabel(source.name || sourceId) || sourceId;
      const notificationFrom = [projectName, sourceName].filter(Boolean).join(' / ');
      let message = mailboxNotification
        ? `[Acedia handoff: ${deliveryId}] From: ${notificationFrom} | ${body.message}`
        : envelopeText(deliveryId, `${label(source.projectName || 'Project')} / ${label(source.name || sourceId)}`, body.message);
      let terminalFrom, inputFile, inputFileHash;
      if (Buffer.byteLength(message, 'utf8') > 12288) throw fail('Delivery envelope too large', 400);
      if (!native && mailboxNotification && printableAscii(body.message)) {
        // The inbox and the app retain the exact sender names. The terminal
        // only needs an ASCII sender reference and the durable inbox ID.
        const sender = printableAscii(sourceName) ? sourceName : printableAscii(sourceId) ? `session ${sourceId}` : 'session';
        terminalFrom = [printableAscii(projectName) && projectName, sender].filter(Boolean).join(' / ');
        message = `[Acedia handoff: ${deliveryId}] From: ${terminalFrom} | ${body.message}`;
      } else if (!native) {
        const directory = path.join(path.dirname(this.file), 'session-input-files');
        let saved;
        try { saved = await saveTerminalInputReference(directory, message); }
        catch { throw fail('Cannot save UTF-8 delivery file; nothing sent', 503); }
        if (!isCurrent() || !ready(replaceDraft)) {
          throw fail('Receiving session changed while preparing the delivery file; nothing sent');
        }
        inputFile = path.basename(saved.file);
        inputFileHash = bytesHash(message);
        message = `[Acedia handoff: ${deliveryId}] ${saved.reference}`;
      }
      const record = { deliveryId, requestKey: body.requestKey, sourceId, sourceName: source.name || sourceId,
        targetId: body.sessionId, targetName: target.name || body.sessionId, conversationId: target.conversationId ?? null,
        ...(mailboxNotification ? { notificationFrom } : { summary: deliverySummary(body.message) }),
        ...(terminalFrom && terminalFrom !== notificationFrom ? { terminalFrom } : {}),
        ...(inputFile ? { inputFile, inputFileHash } : {}),
        ...(unbound ? { freshUnbound: true } : {}),
        signature, messageHash: hash(message), previousTurnId: current.turn?.id || null,
        status: 'sending', createdAt: this.now(), updatedAt: this.now() };
      this.records.set(key, record);
      try { this.#save(); } catch { this.records.delete(key); this.unavailable = true; throw fail('Cannot record delivery; nothing sent', 503); }
      this.live.set(deliveryId, { entry, record }); this.publish(this.#view(record));
      try {
        inputAttempted = true;
        const draftReady = !native && entry.aiToolId === 'codex' ? () => codexDeliveryDraftReady(entry, message) : null;
        const nativeTurnId = native && isCurrent() ? await this.nativeSubmit(target, message, deliveryId) : null;
        const prepare = () => clearDeliveryDraft(entry, { isCurrent, ready, onClear: () => { record.draftCleared = true; } });
        const submitted = native ? !!nativeTurnId : await this.submit(body.sessionId, entry, message, isCurrent, draftReady,
          ...(replaceDraft ? [prepare] : []));
        if (nativeTurnId) record.nativeTurnId = nativeTurnId;
        if (!submitted) this.#update(record, 'failed', { reason: 'not-sent' });
        else if (record.status === 'sending') this.#update(record, 'sent', { sentAt: this.now() });
        else this.#update(record, record.status, { sentAt: this.now() });
      } catch { if (record.status !== 'started') this.#update(record, 'unconfirmed', { reason: 'submission-uncertain' }); }
      this.observe(body.sessionId, entry, await this.read(body.sessionId).catch(() => null));
    } catch (error) { if (!inputAttempted) error.nothingSent = true; throw error; }
    finally { this.locks.delete(body.sessionId); }
  }
  observe(id, entry, result) {
    if (!result) return;
    for (const { record, entry: expected } of this.live.values()) {
      if (record.targetId === id && expected === entry) this.#observeRecord(record, result);
    }
  }
  /** Whether a delivery to this session still awaits transcript evidence. */
  watches(id) {
    for (const { record } of this.live.values()) if (record.targetId === id && watching(record)) return true;
    return false;
  }
  /** A prompt-submit hook means the CLI accepted exactly this terminal input.
   * That confirms receipt at once; only the transcript can prove the new turn. */
  hookReceipt(targetId, prompt, { at = this.now(), conversationId = null } = {}) {
    const deliveryId = promptMarker.exec(typeof prompt === 'string' ? prompt : '')?.[1];
    const live = deliveryId && this.live.get(deliveryId);
    if (!live || live.record.targetId !== targetId || !watching(live.record) || this.context(targetId)?.entry !== live.entry
      || conversationId && live.record.conversationId && conversationId !== live.record.conversationId) return null;
    if (!live.record.receivedAt && ['sending', 'sent'].includes(live.record.status)) {
      this.#update(live.record, 'received', { receivedAt: at, receivedVia: 'hook', reason: undefined });
    }
    return this.#view(live.record);
  }
  #observeRecord(record, result) {
    if (!result || !watching(record) || (!record.freshUnbound && result.sessionId !== record.conversationId)) return;
    const receipt = result.deliveries?.find(r => r.deliveryId === record.deliveryId && r.messageHash === record.messageHash && r.receivedAt >= record.createdAt);
    if (!receipt) return;
    if (record.freshUnbound) {
      if (!result.sessionId || !receipt.turnId || !(receipt.startedAt >= record.createdAt)) return;
      // Bind the first conversation to the exact envelope and its new turn.
      record.conversationId = result.sessionId; record.freshUnbound = false;
    }
    if (!record.receivedAt) this.#update(record, 'received', { receivedAt: receipt.receivedAt, reason: undefined });
    if (receipt.turnId && receipt.turnId !== record.previousTurnId && (!record.nativeTurnId || receipt.turnId === record.nativeTurnId) && receipt.startedAt >= record.createdAt) {
      this.#update(record, 'started', { startedAt: receipt.startedAt, turnId: receipt.turnId, reason: undefined });
      this.live.delete(record.deliveryId);
    }
  }
  poll() {
    for (const { entry, record } of this.live.values()) {
      if (!watching(record)) { this.live.delete(record.deliveryId); continue; }
      const target = this.context(record.targetId);
      if (target?.entry !== entry || (!record.freshUnbound && target?.conversationId !== record.conversationId)) {
        if (record.status !== 'unconfirmed') this.#update(record, 'unconfirmed', { reason: 'session-changed' });
        this.live.delete(record.deliveryId);
      } else if (record.status !== 'unconfirmed' && this.now() - record.createdAt >= this.timeoutMs) {
        this.#update(record, 'unconfirmed', { reason: record.receivedAt ? 'start-not-confirmed' : 'receipt-not-confirmed' });
      }
    }
  }
  dispose() {
    for (const { record } of this.live.values()) if (watching(record) && record.status !== 'unconfirmed') this.#update(record, 'unconfirmed', { reason: 'app-restarted' });
    this.live.clear();
  }
}
