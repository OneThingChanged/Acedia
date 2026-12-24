import { randomUUID } from 'node:crypto';

// Native requests use the owning TUI's subscribed upstream socket. This keeps
// permissions, model settings and credentials bound to its existing thread.
export class CodexNativeHandoff {
  constructor(send) {
    this.send = send;
    this.threadId = null;
    this.state = 'unknown';
    this.turnId = null;
    this.nativeTurnId = null;
    this.uncertainStart = false;
    this.pendingStarts = new Set();
    this.requests = new Set();
    this.pending = null;
  }
  bind(thread) {
    if (!thread?.id) return;
    if (this.threadId !== thread.id) {
      this.close();
      this.threadId = thread.id;
      this.turnId = null;
      this.nativeTurnId = null;
      this.uncertainStart = false;
      this.state = thread.status?.type ?? 'unknown';
    }
  }
  outbound(message) {
    if (message.method === 'turn/start' && message.params?.threadId === this.threadId) {
      if (this.pending) throw new Error('A native handoff is being submitted.');
      if (message.id != null) this.pendingStarts.add(message.id);
    }
    // Keep permission and question requests out of the native dispatch path.
    if (!message.method && message.id != null) this.requests.delete(message.id);
  }
  // Goal mutations are only issued from explicit operator actions on the board.
  goal(threadId, patch) {
    if (!threadId || threadId !== this.threadId || this.goalPending) throw Error('Codex Goal 연결을 확인하세요.');
    const id = 'acedia-goal-' + randomUUID();
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.goalPending = null;
        reject(Error('Goal 응답 지연. 재시도 전에 상태를 확인하세요.'));
      }, 10000);
      this.goalPending = { id, timer, resolve, reject };
      try {
        this.send({ id, method: patch ? 'thread/goal/set' : 'thread/goal/get',
          params: patch ? { threadId, ...patch, origin: 'user' } : { threadId } });
      } catch (error) { clearTimeout(timer); this.goalPending = null; reject(error); }
    });
  }
  inbound(message) {
    if (!message.method && typeof message.id === 'string' && message.id.startsWith('acedia-goal-')) {
      const pending = this.goalPending;
      if (pending?.id === message.id) {
        clearTimeout(pending.timer);
        this.goalPending = null;
        if (message.error || !Object.hasOwn(message.result ?? {}, 'goal')) pending.reject(Error('Codex에서 Goal 요청을 거절했습니다.'));
        else pending.resolve(message.result.goal);
      }
      return true;
    }
    if (!message.method && message.id != null) {
      if (this.pending?.id === message.id) {
        const { kind, previousTurnId, resolve, reject, timer } = this.pending;
        clearTimeout(timer);
        this.pending = null;
        if (kind === 'interrupt') {
          if (message.error) reject(new Error('The native interrupt was refused.'));
          else resolve(true);
          return true;
        }
        const turn = message.result?.turn;
        if (message.error || typeof turn?.id !== 'string' || !turn.id || turn.id === previousTurnId) {
          this.uncertainStart = true;
          reject(new Error('The native turn could not be confirmed.'));
        } else {
          // A start/complete event can precede its matching reply.
          if (this.turnId !== turn.id) {
            this.turnId = turn.id;
            this.state = 'active';
          }
          this.nativeTurnId = turn.id;
          resolve(turn.id);
        }
        return true;
      }
      if (typeof message.id === 'string' && message.id.startsWith('acedia-handoff-')) return true;
      if (this.pendingStarts.delete(message.id) && typeof message.result?.turn?.id === 'string' && this.turnId !== message.result.turn.id) {
        this.turnId = message.result.turn.id;
        this.state = 'active';
      }
    }
    const params = message.params;
    if (message.method === 'serverRequest/resolved') this.requests.delete(params?.requestId);
    if (!this.threadId || params?.threadId !== this.threadId) return false;
    if (message.id != null && message.method) this.requests.add(message.id);
    if (message.method === 'thread/status/changed') this.state = params.status?.type ?? 'unknown';
    if (message.method === 'turn/started' && typeof params.turn?.id === 'string') {
      this.turnId = params.turn.id;
      this.state = 'active';
    }
    if (message.method === 'turn/completed' && this.turnId && params.turn?.id === this.turnId) this.state = 'idle';
    return false;
  }
  ready(threadId) {
    return !!threadId && threadId === this.threadId && this.state === 'idle' && !this.uncertainStart && !this.pending && !this.pendingStarts.size && !this.requests.size;
  }
  start(threadId, text, deliveryId, timeout = 8000) {
    if (!this.ready(threadId)) return Promise.resolve(null);
    this.state = 'unknown';
    return this.request('start', 'turn/start', { threadId, clientUserMessageId: deliveryId, input: [{ type: 'text', text, text_elements: [] }] }, timeout);
  }
  interrupt(threadId, timeout = 8000) {
    if (this.pending || this.state !== 'active' || !this.nativeTurnId || this.turnId !== this.nativeTurnId || threadId !== this.threadId) return null;
    return this.request('interrupt', 'turn/interrupt', { threadId, turnId: this.nativeTurnId }, timeout);
  }
  request(kind, method, params, timeout) {
    const id = `acedia-handoff-${randomUUID()}`;
    return new Promise((resolve, reject) => {
      const failed = error => {
        clearTimeout(timer);
        this.pending = null;
        if (kind === 'start') this.uncertainStart = true;
        reject(error);
      };
      const timer = setTimeout(() => failed(new Error('Native turn receipt timed out.')), timeout);
      this.pending = { id, kind, previousTurnId: this.turnId, resolve, reject, timer };
      try { this.send({ id, method, params }); }
      catch (error) { failed(error); }
    });
  }
  close() {
    if (this.goalPending) {
      clearTimeout(this.goalPending.timer);
      this.goalPending.reject(Error('Codex Goal 연결이 종료되었습니다.'));
      this.goalPending = null;
    }
    if (this.pending) {
      clearTimeout(this.pending.timer);
      this.pending.reject(new Error('Native turn transport closed.'));
      this.pending = null;
    }
    this.pendingStarts.clear();
    this.requests.clear();
    this.state = 'unknown';
  }
}
