import { describe, expect, it, vi } from 'vitest';
import { claudeHandoffText } from "../shared/claude-handoff.mjs";
import { ClaudeRouting, claudeQuota } from './claude-routing.mjs';
import { deriveTurnLifecycleDetails } from './chat-transcript.mjs';

const now = 2_000_000_000_000;
const row = (id, percent, extra) => ({
  limit_id: id, primary_used_percent: percent, updated_at: now / 1000, ...extra,
});
const live = (id = 'default') => ({
  aiToolId: 'claude', claudeAutoRoute: true, claudeAccountId: id, startedAt: now - 5000, inputRevision: 1,
});
function fixture() {
  const entries = new Map();
  const profiles = [{ id: 'default', available: true }, { id: 'b', available: true }, { id: 'c', available: false }];
  const rows = [row('claude', 10), row('claude:b', 15), row('claude:c', 0)];
  const router = new ClaudeRouting({ entries, profiles: () => profiles, refresh: vi.fn(), rows: () => rows, now: () => now });
  const plan = (id, opts) => router.plan({ id, accountId: 'default', ...opts });
  return { router, plan, entries, rows, profiles };
}

describe('Claude account balancing', () => {
  it('groups only live local Claude sessions and unexpired launches under the effective account', () => {
    const { entries, router } = fixture();
    router.reserve('art', 'default');
    router.reserve('pending', 'b');
    entries.set('art', live('b'));
    entries.set('dev', { ...live(), claudeAutoRoute: false });
    entries.set('remote', { ...live(), ssh: true });
    entries.set('other', { aiToolId: 'codex' });
    expect(router.choices().map(a => a.sessionIds)).toEqual([['dev'], ['art', 'pending'], []]);
    expect(router.sessionsByAccount('dev', now + 31_000)).toEqual(new Map([['b', ['art']]]));
    entries.delete('art');
    expect(router.sessionsByAccount()).toEqual(new Map([['default', ['dev']]]));
  });
  it('accounts for in-flight assignments across all windows and releases without double counting', async () => {
    const { plan, entries, router } = fixture();
    const assigned = await Promise.all(Array.from({ length: 8 }, (_, i) => plan(String(i))));
    expect(assigned.map(c => c.accountId)).toEqual(Array(4).fill(['default', 'b']).flat());
    entries.set('0', live());
    expect(router.choices('other').map(c => c.active)).toEqual([4, 4, 0]);
    router.release('1');
    expect(await plan('new')).toEqual({ accountId: 'b' });
  });
  it('counts manual terminals, ignores SSH and Codex, and keeps healthy resumes sticky', async () => {
    const { plan, entries, rows } = fixture();
    entries.set('ssh', { ...live('b'), ssh: true });
    entries.set('local', { ...live(), claudeAutoRoute: false });
    entries.set('codex', { aiToolId: 'codex' });
    expect(await plan('new')).toEqual({ accountId: 'b' });
    rows[0].secondary_used_percent = 98;
    expect(await plan('resume', { continuing: true })).toEqual({ accountId: 'default' });
    rows[0].secondary_used_percent = 100;
    expect(await plan('again', { continuing: true })).toEqual({ accountId: 'b' });
    rows[1].primary_used_percent = 101;
    await expect(plan('none')).rejects.toThrow('No available');
    expect(await plan('local')).toEqual({ accountId: 'default', reattached: true });
  });
  it('isolates account/model limits and expires windows using seconds', () => {
    const rows = [row('claude', 12), row('claude:b', 20), row('claude:b:weekly:opus', 100),
      row('claude:weekly:opus', 90, { primary_resets_at: now / 1000 }),
      row('claude', 99, { updated_at: now / 1000 - 3600 })];
    expect(claudeQuota(rows, 'default', 'opus', now)).toBe(12);
    expect(claudeQuota(rows, 'b', 'sonnet', now)).toBe(20);
    expect(claudeQuota(rows, 'b', 'claude-opus-4-6', now)).toBe(100);
    expect(claudeQuota([], 'b', 'opus', now)).toBeNull();
  });
});

describe('Claude quota interruption', () => {
  const failure = { type: 'assistant', timestamp: new Date(now).toISOString(), isApiErrorMessage: true,
    error: 'rate_limit', message: { content: "You've hit your limit" } };
  const state = { ...deriveTurnLifecycleDetails(JSON.stringify(failure), 'claude'), sessionId: 'thread' };
  it('requires current assistant API evidence, never a user quote or earlier error', () => {
    expect(state).toMatchObject({ lifecycle: 'idle', claudeLimitError: true, lifecycleAt: now });
    for (const record of [{ ...failure, type: 'user' }, { ...failure, isApiErrorMessage: false },
      { ...failure, isSidechain: true }]) {
      expect(deriveTurnLifecycleDetails(JSON.stringify(record), 'claude').claudeLimitError).toBeUndefined();
    }
    expect(deriveTurnLifecycleDetails([failure, { type: 'user', message: { content: 'next' } }]
      .map(r => JSON.stringify(r)).join('\n'), 'claude').claudeLimitError).toBeUndefined();
  });
  it('rechecks the generation and input after refresh and at the actual shutdown boundary', async () => {
    const { router, rows, entries } = fixture();
    rows[0].primary_used_percent = 100;
    const entry = live();
    entries.set('s', entry);
    const restart = vi.fn(async (id, session, check) => {
      expect([id, session, check()]).toEqual(['s', 'thread', 'b']);
      entry.inputRevision++;
      expect(check()).toBe(false);
    });
    const observe = () => router.observe('s', entry, state, { ready: () => true, restart });
    await Promise.all([observe(), observe()]);
    await observe();
    expect(router.refresh).toHaveBeenCalledWith(true);
    expect(restart).toHaveBeenCalledTimes(1);
  });
  it.each(['working', 'question', 'resume', 'manual', 'draft', 'input', 'replaced', 'no-target', 'no-proof'])('blocks unsafe switch for %s', async scenario => {
    const { router, rows, entries } = fixture();
    rows[0].primary_used_percent = scenario === 'no-proof' ? 99 : 100;
    if (scenario === 'no-target') rows[1].primary_used_percent = 100;
    const entry = { ...live(), claudeAutoRoute: scenario !== 'manual' };
    entries.set('s', entry);
    router.refresh.mockImplementation(() => {
      if (scenario === 'input') entry.inputRevision++;
      if (scenario === 'replaced') entries.set('s', live());
    });
    const restart = vi.fn();
    await router.observe('s', entry, { ...state, lifecycle: scenario === 'working' ? 'working' : 'idle',
      question: scenario === 'question', resumedHistory: scenario === 'resume' },
      { ready: () => scenario !== 'draft', restart });
    expect(restart).not.toHaveBeenCalled();
  });
});

it('keeps the latest request through long tool runs and refuses a partial image handoff', () => {
  const user = { kind: 'text', role: 'user', text: 'run final checks' };
  const response = { kind: 'text', role: 'assistant', text: 'running' };
  const blocks = [{ ...user, text: 'old' }, user, ...Array(12).fill(response),
    { role: 'tool', kind: 'tool-result', text: 'secret' }, { ...response, text: "You've hit your limit" }];
  expect(claudeHandoffText(blocks)).toEqual([user, response]);
  expect(claudeHandoffText([...blocks, { role: 'user', kind: 'image' }])).toEqual([]);
  expect(claudeHandoffText([...blocks, { ...user, text: '[Account switch handoff] ...' }])).toEqual([]);
});
