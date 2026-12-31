import { qwenComposer } from './qwen-handoff.mjs';
import { startupPrompt } from './startup-automation.mjs';
import { claudeInputCheck } from './session-delivery.mjs';

const fail = (message, statusCode = 400) => Object.assign(new Error(message), { statusCode });
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
export function startupBlocker(entry) {
  if (entry?.aiToolId !== 'claude') return null;
  const screen = entry.filter?.viewportText?.() || '';
  if (/^\s*(?:Not logged in|Login expired)\s*·\s*Please run \/login\b/im.test(screen)) {
    return { kind: 'authentication', text: 'Claude 로그인 필요 · 계정 설정에서 로그인하세요.', answerStyle: 'terminal' };
  }
  if (screen.includes('Detected a custom API key in your environment') && screen.includes('Do you want to use this API key?') && screen.includes('Enter to confirm · Esc to cancel')) {
    return { kind: 'authentication', text: 'Claude의 사용자 API 키 확인이 필요합니다. 원래 계정 설정에서 선택하세요.', answerStyle: 'terminal' };
  }
  return null;
}

// Read the same transcript, fresh-launch and native-composer gates as delivery.
// Acedia's stable session ID is sufficient; a CLI conversation need not exist.
export class SessionReadiness {
  constructor({ context, read, freshRead, ready, nativeReady = () => false, deliveryBlock = () => null, now = () => performance.now(), wait = delay }) {
    Object.assign(this, { context, read, freshRead, ready, nativeReady, deliveryBlock, now, wait });
  }
  canWait(id) {
    const entry = this.context(id)?.entry;
    return !!entry && ['codex', 'claude', 'qwen'].includes(entry.aiToolId) && !entry.ssh && !entry.resumeContext
      && Number.isFinite(entry.startedAt) && !entry.firstMessageInput && !entry.firstMessageSubmitted;
  }
  async inspect(sessionId) {
    const target = this.context(sessionId);
    if (!target) throw fail('세션을 찾을 수 없습니다.', 404);
    const base = { sessionId, conversationId: target.conversationId || null, active: !!target.entry,
      ready: false, firstMessageReady: false };
    const result = (phase, reason, extra = {}) => ({ ...base, phase, reason, ...extra });
    const entry = target.entry;
    if (!entry) return result('offline', 'inactive');
    if (!['codex', 'claude', 'qwen'].includes(entry.aiToolId) || entry.ssh) return result('unsupported', 'local-codex-claude-or-qwen-required');
    const startup = startupPrompt(entry);
    if (startup) return result(startup.startupKind, startup.startupKind, {
      startup: { kind: startup.startupKind, folder: startup.folder || null, trustRoot: startup.trustRoot || null },
    });
    const blocker = startupBlocker(entry);
    if (blocker) return result('question', 'authentication-required', { question: blocker });
    const current = await this.read(sessionId);
    const after = this.context(sessionId);
    if (after?.entry !== entry || after.conversationId !== target.conversationId) return result('changed', 'session-changed');
    if (current && current.sessionId !== target.conversationId) return result('changed', 'conversation-changed');
    if (current?.question) return result('question', 'question-pending', { question: current.question });
    const route = this.deliveryBlock(entry);
    if (route && current?.lifecycle !== 'working') return result('blocked', route.reason, { retryAt: route.retryAt });
    if (entry.aiToolId === 'qwen') {
      if (current?.lifecycle === 'working') return result('working', 'turn-working');
      if (qwenComposer(entry) === 'draft') return result('blocked', 'composer-draft');
      const first = this.canWait(sessionId) && !current?.turn;
      if (target.conversationId && (current || first) && this.ready(target)) {
        return result('ready', first ? 'first-message-ready' : 'ready', { ready: true, firstMessageReady: first });
      }
      return first ? result('starting', 'first-message-initializing') : result('blocked', 'composer-or-runtime-not-ready');
    }
    const fresh = this.freshRead(sessionId);
    if (fresh && fresh.sessionId === (target.conversationId ?? null) && !current?.turn && !fresh.turn && !fresh.question
      && this.ready(target, { freshSession: true })) {
      return result('ready', 'first-message-ready', { ready: true, firstMessageReady: true });
    }
    if (current?.lifecycle === 'working') return result('working', 'turn-working');
    // Resumption is not a pristine first prompt: clearing a draft must not
    // disable this path. Transcript questions/work and the live composer gate
    // remain authoritative even if no new SessionStart hook was emitted.
    const resumedSession = !!current?.sessionId && entry.resumeContext?.sessionId === current.sessionId && current.sessionId === target.conversationId;
    const cancellation = current?.turn?.status === 'cancelled' ? { cancelledAt: current.turn.at } : {};
    const native = current && target.conversationId && this.nativeReady(after) ? { nativeReady: true } : {};
    if (current && target.conversationId && current.sessionId === target.conversationId && this.ready(target, { resumedSession, ...cancellation })) {
      return result('ready', 'ready', { ready: true, ...native });
    }
    if (!native.nativeReady && this.canWait(sessionId)) return result('starting', 'first-message-initializing');
    if (!current) return result('blocked', 'transcript-unavailable');
    if (this.ready(target, { resumedSession, ...cancellation, allowDraft: true })) {
      return result('blocked', 'composer-draft', native);
    }
    return result('blocked', current.sessionId !== target.conversationId ? 'conversation-changed' : 'composer-or-runtime-not-ready', native);
  }
  async waitForReady(sessionId, waitMs, pinned = this.context(sessionId)) {
    const deadline = this.now() + waitMs;
    const expectedEntry = pinned?.entry, expectedConversationId = pinned?.conversationId;
    for (;;) {
      const status = await this.inspect(sessionId), context = this.context(sessionId);
      if (expectedEntry !== context?.entry || (expectedConversationId && expectedConversationId !== context?.conversationId)) {
        throw fail('준비를 기다리는 동안 실행 세션 또는 대화가 변경되었습니다.', 409);
      }
      if (status.ready || !this.canWait(sessionId) || !['starting', 'folder-trust', 'cli-update'].includes(status.phase) || this.now() >= deadline) return status;
      await this.wait(Math.min(100, Math.max(0, deadline - this.now())));
    }
  }
  async handle(body) {
    if (!body || typeof body !== 'object' || Array.isArray(body) || Object.keys(body).some(key => !['sessionId', 'waitMs'].includes(key))
      || typeof body.sessionId !== 'string' || !body.sessionId.trim() || body.sessionId.length > 256 || /[\x00-\x1f]/.test(body.sessionId)
      || (body.waitMs !== undefined && (!Number.isInteger(body.waitMs) || body.waitMs < 0 || body.waitMs > 10000))) {
      throw fail('sessionId와 0~10000 범위의 waitMs를 지정하세요.');
    }
    const id = body.sessionId.trim();
    const pinned = this.context(id);
    const status = await this.waitForReady(id, body.waitMs || 0, pinned);
    if (pinned?.entry?.aiToolId === 'claude' && ['starting', 'blocked'].includes(status.phase)
      && this.context(id)?.entry === pinned.entry) {
      return { ...status, inputCheck: claudeInputCheck(pinned.entry) };
    }
    return status;
  }
}
