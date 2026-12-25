import { qwenReceipts, qwenEvidence } from './qwen-handoff.mjs';
import fs from 'node:fs/promises';
import { derivePendingQuestions, deriveTurnLifecycle, deriveTurnLifecycleDetails } from './chat-transcript.mjs';
import { isTranscriptInsideRoot } from './transcript-path.mjs';
import { codexRetryTurn } from './codex-capacity-retry.mjs';
import { deliveryEvidence, claudeDeliveryEvidence } from './session-delivery.mjs';

export const QUESTION_TAIL_BYTES = 256 * 1024;

// Async questions need an alert without publishing a blocking waiting hook.
// Remember call identities across partial answers and other queued questions.
export class AsyncQuestionNotifier {
  constructor(notify) { this.notify = notify; this.seen = new Map(); }
  prune(ids) {
    const live = new Set(ids);
    for (const id of this.seen.keys()) if (!live.has(id)) this.seen.delete(id);
  }
  async publish(id, result) {
    const q = result?.question;
    if (!id || !result?.sessionId || !q?.async || !q.id || !q.question) return false;
    let record = this.seen.get(id);
    if (record?.sessionId !== result.sessionId) {
      record = { sessionId: result.sessionId, calls: new Set() };
      this.seen.set(id, record);
    }
    if (record.calls.has(q.id)) return false;
    record.calls.add(q.id);
    try {
      await this.notify({ id, event: 'waiting', session_id: result.sessionId,
        question_id: q.id, tool_name: q.toolName, interactive_question: q.question });
    } catch (error) {
      record.calls.delete(q.id);
      throw error;
    }
    if (record.calls.size > 256) record.calls.delete(record.calls.values().next().value);
    return true;
  }
}

// Only live, account-scoped transcripts. No catalog scan or whole-file read.
export class ActiveQuestions {
  constructor({ resolveTranscript = () => null } = {}) { this.resolveTranscript = resolveTranscript; this.cache = new Map(); this.pending = new Map(); }
  prune(ids) {
    const live = new Set(ids);
    for (const id of this.cache.keys()) if (!live.has(id)) this.cache.delete(id);
  }
  async read({ id, tool, root, transcriptPath, sessionId, startedAt = 0, resumeSessionId = null }) {
    if (!['codex', 'claude', 'qwen'].includes(tool) || !sessionId || !root) return null;
    const scoped = candidate => typeof candidate === 'string' && candidate.toLowerCase().includes(sessionId.toLowerCase()) && isTranscriptInsideRoot(root, candidate);
    if (!scoped(transcriptPath)) {
      try { transcriptPath = this.resolveTranscript({ id, tool, root, sessionId }); }
      catch { return null; }
    }
    if (!scoped(transcriptPath)) return null;
    if (this.pending.has(id)) { await this.pending.get(id); return this.read({ id, tool, root, transcriptPath, sessionId, startedAt, resumeSessionId }); }
    const operation = this.#read({ id, tool, transcriptPath, sessionId, startedAt, resumed: ['codex', 'claude', 'qwen'].includes(tool) && resumeSessionId === sessionId });
    this.pending.set(id, operation);
    try { return await operation; } finally { this.pending.delete(id); }
  }
  async #read({ id, tool, transcriptPath, sessionId, startedAt, resumed }) {
    let handle;
    try {
      handle = await fs.open(transcriptPath, 'r');
      const stat = await handle.stat();
      // Only a launch whose argv pins this exact conversation may inspect its
      // older history. Keep new launches and other account roots fail-closed.
      if (!stat.isFile() || stat.mtimeMs < startedAt && !resumed) return null;
      const previous = this.cache.get(id);
      const same = previous?.path === transcriptPath && previous.startedAt === startedAt && previous.resumed === resumed;
      if (same && previous.size === stat.size && previous.mtime === stat.mtimeMs) return previous.result;
      const length = Math.min(stat.size, QUESTION_TAIL_BYTES);
      const bytes = Buffer.alloc(length);
      const { bytesRead } = await handle.read(bytes, 0, length, stat.size - length);
      let text = bytes.subarray(0, bytesRead).toString('utf8');
      if (stat.size > length) text = text.slice(text.indexOf('\n') + 1);
      // An append in progress must not erase a question or fabricate an answer.
      text = text.slice(0, text.lastIndexOf('\n') + 1);
      const questions = derivePendingQuestions(text, tool, same && stat.size >= previous.size ? previous.questions : []);
      const question = questions.find(q => !q.async) || questions.find(q => q.async) || null;
      const hasTurnMarker = tool === 'codex' && /"type"\s*:\s*"(?:task_started|task_complete|turn_aborted)"/.test(text);
      const claudeTurn = tool === 'claude' ? deriveTurnLifecycleDetails(text, tool) : null;
      // Claude can touch a resumed log with bookkeeping before accepting input.
      // Use the time of the actual turn when present, keeping questions and receipts.
      const resumedHistory = resumed && (Number.isFinite(claudeTurn?.lifecycleAt) ? claudeTurn.lifecycleAt < startedAt
        : stat.mtimeMs < startedAt ||
        tool === 'codex' && !hasTurnMarker && /"type"\s*:\s*"thread_settings_applied"/.test(text)
          && deriveTurnLifecycleDetails(text, tool).lifecycleAt < startedAt);
      const lifecycle = resumedHistory ? 'idle'
        : tool === 'codex' && !hasTurnMarker ? same && !previous.result.resumedHistory ? previous.result.lifecycle : 'working'
        : claudeTurn ? claudeTurn.lifecycle || 'idle'
        : deriveTurnLifecycle(text, tool);
      const delivery = ['codex', 'claude'].includes(tool) ? (tool === 'claude' ? claudeDeliveryEvidence : deliveryEvidence)(text, same && stat.size >= previous.size ? previous.delivery : undefined) : undefined;
      const turn = tool === 'codex' ? codexRetryTurn(text, same && stat.size >= previous.size ? previous.result.turn : null) : delivery?.turn || null;
      const result = { question, lifecycle, sessionId, turn,
        ...(claudeTurn?.claudeLimitError ? { claudeLimitError: true } : {}),
        ...(Number.isFinite(claudeTurn?.lifecycleAt) ? { lifecycleAt: claudeTurn.lifecycleAt } : {}),
        ...(resumedHistory ? { resumedHistory: true } : {}),
        ...(delivery ? { deliveries: delivery.receipts } : {}) };
      if (tool === 'qwen') {
        // Only advance past complete lines, even if a UTF-8 character spans reads.
        const end = bytes.subarray(0, bytesRead).lastIndexOf(10) + 1;
        const offset = stat.size - length + end;
        const delta = offset - previous?.offset;
        const incremental = same && stat.size > previous.size && delta >= 0 && delta <= end;
        const update = incremental ? bytes.subarray(end - delta, end).toString('utf8') : text;
        result[qwenEvidence] = qwenReceipts(update, sessionId, incremental ? previous.result[qwenEvidence] : []);
        this.cache.set(id, { path: transcriptPath, startedAt, resumed, size: stat.size, mtime: stat.mtimeMs, questions, result, offset });
        return result;
      }
      this.cache.set(id, { path: transcriptPath, startedAt, resumed, size: stat.size, mtime: stat.mtimeMs, questions, delivery, result });
      return result;
    } catch { return null; } finally { await handle?.close(); }
  }
}
