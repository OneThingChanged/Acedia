// All windows share this scheduler. Decisions and reservations are synchronous
// after quota refresh so simultaneous launches cannot all pick the first login.
const MAX_AGE = 15 * 60_000;
const RESERVATION = 30_000;

export function claudeQuota(rows, accountId, model, now) {
  const base = accountId === 'default' ? 'claude' : 'claude:' + accountId;
  let usage = null;
  for (const row of rows) {
    if (row.limit_id !== base) {
      if (!row.limit_id.startsWith(base + ':')) continue;
      const scope = row.limit_id.slice(base.length + 1).split(':');
      if (scope.length !== 2 || !scope[1] || !model?.toLowerCase().includes(scope[1])) continue;
    }
    for (const prefix of ['primary', 'secondary']) {
      const used = row[prefix + '_used_percent'];
      const reset = row[prefix + '_resets_at'] * 1000;
      if (!Number.isFinite(used) || (reset && reset <= now)) continue;
      // Keep a known hard ceiling until reset, even during a refresh outage.
      if (now - row.updated_at * 1000 > MAX_AGE && !(used >= 100 && reset > now)) continue;
      usage = Math.max(usage ?? 0, used);
    }
  }
  return usage;
}

export class ClaudeRouting {
  constructor({ entries, profiles, refresh, rows, now = Date.now }) {
    Object.assign(this, { entries, profiles, refresh, rows, now });
    this.reservations = new Map();
    this.attempts = new WeakSet();
    this.cooldown = new Map();
  }

  release(id) { this.reservations.delete(id); }

  reserve(id, accountId) {
    this.reservations.set(id, { accountId, until: this.now() + RESERVATION });
  }

  sessionsByAccount(id, now = this.now()) {
    const grouped = new Map();
    const add = (key, sessionId) => {
      if (!grouped.has(key)) grouped.set(key, []);
      grouped.get(key).push(sessionId);
    };
    for (const [other, entry] of this.entries) {
      if (id !== other && entry.aiToolId === 'claude' && !entry.ssh) add(entry.claudeAccountId || 'default', other);
    }
    for (const [other, reservation] of this.reservations) {
      if (reservation.until <= now || this.entries.has(other)) this.release(other);
      else if (id !== other) add(reservation.accountId, other);
    }
    return grouped;
  }

  choices(id, model) {
    const now = this.now(), sessions = this.sessionsByAccount(id, now), rows = this.rows();
    return this.profiles().map(profile => {
      const usage = claudeQuota(rows, profile.id, model, now);
      const sessionIds = sessions.get(profile.id) || [];
      const active = sessionIds.length;
      return { ...profile, usage, active, sessionIds, score: (usage ?? 100) + 20 * active };
    });
  }

  async plan({ id, accountId, continuing, model }) {
    const live = this.entries.get(id);
    if (live) return { accountId: live.claudeAccountId, reattached: true };
    await this.refresh();
    if (this.entries.has(id)) throw new Error('Claude 세션이 이미 시작되었습니다.');
    const choices = this.choices(id, model);
    const current = choices.find(c => c.id === accountId);
    // A transient lookup failure must never move a conversation.
    const eligible = choices.filter(c => c.available && (c.usage ?? 0) < 100);
    const best = continuing && current?.available && (current.usage ?? 0) < 100
      ? current : eligible.sort((a, b) => a.score - b.score || a.active - b.active)[0];
    if (!best) throw new Error('Claude 자동 분산에 사용할 계정이 없습니다. 로그인과 사용 한도를 확인하세요. No available Claude account.');
    this.reserve(id, best.id);
    return { accountId: best.id };
  }

  // Only an actual failed turn can trigger a live handoff. A completed
  // response that happens to consume the last credit must never be replayed.
  async observe(id, entry, state, { ready, restart }) {
    if (!entry.claudeAutoRoute || entry.ssh || entry.aiToolId !== 'claude'
      || entry.claudeLastLimitAt === state.lifecycleAt || !state.claudeLimitError || state.lifecycle !== 'idle' || state.question || state.resumedHistory
      || !state.sessionId || !(state.lifecycleAt >= entry.startedAt) || this.attempts.has(entry)
      || (this.cooldown.get(id) || 0) > this.now()) return;
    const revision = entry.inputRevision;
    const valid = () => this.entries.get(id) === entry && entry.inputRevision === revision
      && !(entry.lastInputAt > state.lifecycleAt) && ready(id, entry, state.sessionId);
    if (!valid()) return;
    this.attempts.add(entry);
    try {
      await this.refresh(true);
      const canMove = () => {
        if (!valid()) return false;
        const choices = this.choices(id, entry.runtimeModelSettings?.model || entry.modelSettings?.model);
        if (!choices.some(c => c.id === entry.claudeAccountId && c.usage >= 100)) return false;
        return choices.filter(c => c.id !== entry.claudeAccountId && c.available && c.usage != null && c.usage < 100)
          .sort((a, b) => a.score - b.score || a.active - b.active)[0]?.id;
      };
      if (!canMove()) return;
      for (const [key, until] of this.cooldown) if (until <= this.now()) this.cooldown.delete(key);
      this.cooldown.set(id, this.now() + 5 * 60_000);
      await restart(id, state.sessionId, canMove, state.lifecycleAt);
    } finally {
      // Observe a subsequent failed turn, but never loop on this one.
      entry.claudeLastLimitAt = state.lifecycleAt;
      this.attempts.delete(entry);
    }
  }
}
