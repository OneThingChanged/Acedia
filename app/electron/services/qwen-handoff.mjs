import { normalizeQwenRecord } from './qwen-chat.mjs';
import { submitPtyMessage } from './pty-submit.mjs';

// Qwen keeps its composer visible during requests. Only accept the framed,
// empty CLI prompt, never a generic shell, steering input or a queued turn.
export function qwenComposer(entry) {
  const filter = entry?.filter;
  if (!filter || filter.pending || filter.depth || filter.resizeStart != null) return null;
  const rows = (filter.viewportText?.() || '').trimEnd().split('\n').map(s => s.trim());
  const bottom = rows.findLastIndex(r => /^─{6}/.test(r));
  if (bottom < 2 || rows.length - bottom > 6) return null;
  const footer = rows.slice(bottom + 1).join(' ');
  if (!/➜|Context .*used|\(tab to cycle\)/i.test(footer)
    || /enter to steer|to queue|queued|esc to cancel|ctrl\+f to focus|enter to (select|confirm)/i.test(rows.slice(Math.max(0, bottom - 4)).join(' '))) return null;
  if (!/^─{6}/.test(rows[bottom - 2])) return null;
  const input = rows[bottom - 1];
  if (!/^[>*✦❯]\s+/.test(input)) return null;
  return /^[>*✦❯]\s+Type your message or @path\/to\/file$/.test(input) ? 'ready' : 'draft';
}

export function qwenPrompt(record) {
  return '[Acedia ' + record.messageId + '] ' + record.message.replace(/\r\n?/g, '\n').trimEnd();
}

export async function submitQwen(record, context, ready) {
  const { entry, conversationId } = context(record.targetId);
  if (!entry || entry.aiToolId !== 'qwen' || entry.ssh || conversationId !== record.pinConversationId) return { status: 'failed', reason: 'not-sent' };
  const inputAt = entry.lastInputAt;
  const current = () => {
    const live = context(record.targetId);
    return live?.entry === entry && live.conversationId === conversationId && entry.lastInputAt === inputAt && !record.readAt && ready(entry);
  };
  if (!conversationId || !current() || qwenComposer(entry) !== 'ready') return { status: 'failed', reason: 'not-sent' };
  const sent = await submitPtyMessage({ ptyProcess: entry.process, message: qwenPrompt(record),
    forceBracketedPaste: true, isCurrent: current });
  if (!sent) return { status: 'failed', reason: 'not-sent' };
  entry.firstMessageSubmitted = true;
  return { status: 'sent', sentAt: Date.now(), conversationId };
}

// Only the exact user record and its own top-level descendants count.
// Keep evidence private to the host, outside serialized question responses.
export const qwenEvidence = Symbol('qwenEvidence');
export function qwenReceipts(text, sessionId, previous = []) {
  const receipts = previous.slice(-16).map(r => ({ ...r }));
  let active = receipts.at(-1);
  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    let row;
    try { row = JSON.parse(line); } catch { active = null; continue; }
    if (row.sessionId !== sessionId || !row.uuid || row.isSidechain || row.subagentId) continue;
    if (row.type === 'user') {
      const prompt = row.message?.parts?.map(p => p.text || '').join('') || '';
      const id = prompt.match(/^\[Acedia ([a-f0-9-]{36})\] /)?.[1];
      if (active && !active.answer && active.uuid !== row.uuid) active.interrupted = true;
      active = id ? receipts.find(r => r.uuid === row.uuid) : null;
      if (id && !active) {
        active = { id, prompt, uuid: row.uuid };
        receipts.push(active);
      }
      if (active) active.last = row.uuid;
      continue;
    }
    if (!active || active.answer || active.interrupted || row.parentUuid !== active.last) continue;
    active.last = row.uuid;
    const event = row.systemPayload?.uiEvent;
    if (event?.kind === 'request' && !event.subagentId) {
      if (event.phase === 'started') active.started = true;
      if (event.phase === 'ended' && event.outcome && event.outcome !== 'success') active.interrupted = true;
    }
    if (row.type === 'assistant') {
      active.started = true;
      const message = normalizeQwenRecord(row).message;
      if (message.stop_reason === 'end_turn') active.answer = message.content.filter(p => p.type === 'text').map(p => p.text).join('').trim();
    }
  }
  return receipts.slice(-16);
}
