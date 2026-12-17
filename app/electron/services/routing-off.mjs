// Only existing routed processes are candidates. Never start a dormant
// registration or resend a prompt when changing the transport.
export class RoutingOff {
  constructor({ entries, disabled, reason, conversation, read, restart }) {
    Object.assign(this, { entries, disabled, reason, conversation, read, restart });
    this.pending = new Map();
  }

  snapshot() {
    return [...this.pending].map(([id, item]) => ({ id, reason: item.reason }));
  }

  async tick() {
    if (this.busy) return;
    if (!this.disabled()) { this.pending.clear(); return; }
    this.busy = true;
    try {
      for (const [id, item] of this.pending) {
        const live = this.entries.get(id);
        if (live !== item.entry && (live || item.reason !== 'failed')) this.pending.delete(id);
      }
      for (const [id, entry] of this.entries) {
        if (entry.aiToolId !== 'codex' || !entry.poolRouted || entry.ssh || !entry.process) continue;
        if (!this.pending.has(id)) this.pending.set(id, { entry, reason: 'waiting' });
      }
      for (const [id, item] of this.pending) {
        if (!this.disabled()) break;
        const { entry } = item;
        if (item.reason === 'failed' || this.entries.get(id) !== entry) continue;
        const expected = this.conversation(id);
        if (!expected) { item.reason = 'conversation'; continue; }
        const revision = entry.inputRevision;
        const check = () => {
          if (!this.disabled() || this.entries.get(id) !== entry || entry.inputRevision !== revision ||
              this.conversation(id) !== expected) return 'changed';
          return this.reason(id, entry, expected);
        };
        item.reason = check();
        if (item.reason) continue;
        item.reason = 'waiting';
        let state;
        try { state = await this.read(id); } catch { continue; }
        if (state?.question) { item.reason = 'question'; continue; }
        if (state?.lifecycle === 'working') { item.reason = 'working'; continue; }
        if (state?.sessionId !== expected || state.lifecycle !== 'idle') { item.reason = 'conversation'; continue; }
        item.reason = check();
        if (item.reason) continue;
        item.reason = 'switching';
        // The coordinator rechecks the same process, input and policy right
        // before shutdown, after resolving the transcript and saving the model.
        try {
          await this.restart(id, expected, check);
          const next = this.entries.get(id);
          if (!next || next === entry || next.poolRouted || next.resumeContext?.sessionId !== expected) {
            item.reason = 'failed';
          } else this.pending.delete(id);
        } catch {
          // A guard rejection before shutdown is safe to reconsider. Never
          // loop on a failed spawn, a missing transcript or an uncertain reply.
          item.reason = this.entries.get(id) === entry && check() || 'failed';
        }
        break;
      }
    } finally { this.busy = false; }
  }
}
