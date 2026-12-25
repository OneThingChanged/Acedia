import { describe, expect, it } from 'vitest';
import { displayCredit, creditPresentation, quotaPresentation, recordedTokens, requestStatus, routingPresentation, usageRoute, setUsageRoute } from './account-pool.js';
import { claudeStatus, claudeSummary } from './claude-accounts.js';

it('restores account tabs across navigation and clears only usage parameters when leaving', () => {
  const url = new URL('https://example.org/acedia/?usage=1&filter=active&sessions=1');
  expect(usageRoute(url).view).toBe('sessions');
  for (const provider of ['claude', 'codex']) {
    expect(usageRoute(setUsageRoute(url, 'accounts', provider))).toEqual({ provider, view: 'accounts' });
    expect(url.searchParams.has('sessions')).toBe(false);
  }
  setUsageRoute(url, null);
  expect(url.search).toBe('?usage=1&filter=active');
  url.searchParams.set('poolLogin', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa');
  expect(usageRoute(setUsageRoute(url, 'accounts', 'claude')).provider).toBe('codex');
});

it('distinguishes a saved login from an eligible login and keeps unknown counters unknown', () => {
  const account = { id: 'a', state: 'saved', available: true, active: 2 };
  const other = { id: 'default', available: false, active: 1, usage: 100 };
  expect(claudeSummary([account, other])).toEqual({ registered: 1, active: 3, available: 1 });
  expect(claudeSummary([{ id: 'default' }])).toEqual({ registered: 0, active: null, available: null });
  expect(claudeStatus(account)).toBe('자동 배정 가능');
  expect(claudeStatus(other)).toBe('한도 소진');
  expect(claudeStatus({ ...other, state: 'pending' })).toBe('로그인 대기');
  expect(claudeStatus({ ...account, available: false })).toBe('자동 배정 제외');
});

describe('Routing status summary', () => {
  const account = { enabled: true, available: true, active: 0 };
  it('distinguishes routing enabled with no live requests from actual processing and disabled routing', () => {
    expect(routingPresentation({ canManage: true, enabled: true, running: true, accounts: [account] }).state).toBe('ready');
    expect(routingPresentation({ canManage: true, enabled: true, running: true, accounts: [{ ...account, active: 2 }] })).toMatchObject({ state: 'working', active: 2, available: 1 });
    expect(routingPresentation({ canManage: true, enabled: false, running: true, accounts: [account] }).state).toBe('off');
  });
  it('does not claim readiness when routing is enabled but the server or eligible accounts are unavailable', () => {
    expect(routingPresentation({ canManage: true, enabled: true, running: false, accounts: [account] }).state).toBe('connecting');
    expect(routingPresentation({ canManage: true, enabled: true, running: true, accounts: [{ ...account, available: false }] })).toMatchObject({ state: 'unavailable', available: 0, participating: 1 });
    expect(routingPresentation({ canManage: false, enabled: true, accounts: [] }).state).toBe('enabled');
    expect(routingPresentation(null).state).toBe('loading');
  });
  it('shows storage faults and request failures instead of leaving the routing state loading', () => {
    expect(routingPresentation(null, true).state).toBe('error');
    expect(routingPresentation({ canManage: true, enabled: true, running: true, storage: { writable: false }, accounts: [account] }))
      .toMatchObject({ state: 'storage-error', participating: 1, available: 1 });
    expect(routingPresentation({ canManage: true, enabled: true, running: true, accounts: [account] }, true).state).toBe('error');
  });
});

describe('Remote account quota labels', () => {
  it('reports extra credits separately while leaving the included quota exhausted', () => {
    const limits = { rateLimits: { primary: { usedPercent: 100 }, credits: { hasCredits: true, unlimited: false, balance: '25.5' } } };
    expect(creditPresentation(limits)).toMatchObject({ creditFallbackAvailable: true, balance: '25.5', unlimited: false });
    expect(quotaPresentation(limits.rateLimits.primary, Date.now()).remaining).toBe(0);
    expect(creditPresentation({ rateLimits: { ...limits.rateLimits, credits: { balance: '25.5' } } }).creditsAvailable).toBe(false);
    expect(creditPresentation({ rateLimitsByLimitId: { codex: { credits: { unlimited: true } } } }).unlimited).toBe(true);
  });
  it('shows a recently checked percentage as remaining quota', () => {
    const now = Date.now();
    expect(quotaPresentation({ usedPercent: 93, resetsAt: Math.floor((now + 3600_000) / 1000) }, now - 30_000, now))
      .toEqual({ state: 'current', remaining: 7 });
  });
  it('does not present an expired reset as a current zero or seven percent balance', () => {
    const now = Date.now();
    expect(quotaPresentation({ usedPercent: 100, resetsAt: Math.floor((now - 1000) / 1000) }, now - 86_400_000, now).state).toBe('expired');
    expect(quotaPresentation({ usedPercent: 93, resetsAt: Math.floor((now + 3600_000) / 1000) }, now - 86_400_000, now))
      .toEqual({ state: 'stale', remaining: 7 });
  });
});

describe('Routed request token availability', () => {
  it('distinguishes missing usage from an actual measured zero', () => {
    expect(recordedTokens({ inputTokens: 0, outputTokens: 0 })).toBeNull();
    expect(recordedTokens({ usageReported: false, inputTokens: 0, outputTokens: 0 })).toBeNull();
    expect(recordedTokens({ usageReported: true, inputTokens: 0, outputTokens: 0 })).toBe(0);
    expect(recordedTokens({ inputTokens: 12, outputTokens: 3 })).toBe(15);
  });
  it('does not turn invalid or absent token values into a measured zero', () => {
    expect(recordedTokens({ usageReported: true })).toBeNull();
    expect(recordedTokens({ usageReported: true, inputTokens: -1, outputTokens: 3 })).toBeNull();
    expect(recordedTokens({ usageReported: true, inputTokens: 12, outputTokens: NaN })).toBeNull();
    expect(recordedTokens({ usageReported: true, inputTokens: Number.MAX_SAFE_INTEGER, outputTokens: 1 })).toBeNull();
    expect(recordedTokens({ usageReported: false, inputTokens: 12, outputTokens: 3 })).toBeNull();
  });
  it('keeps historical disconnects distinct from newly confirmed interruptions', () => {
    expect(requestStatus({ status: 'cancelled', httpStatus: 200 })).toBe('연결 종료 (완료 여부 미확인)');
    expect(requestStatus({ status: 'cancelled', completionObserved: false })).toBe('완료 전 연결 종료');
    expect(requestStatus({ status: 'completed', completionObserved: true })).toBe('완료');
    expect(requestStatus({ status: 'failed' })).toBe('실패');
  });
});

it('rounds balances for display without hiding small positive credits', () => {
  expect(displayCredit('58706.5543745000')).toBe('58,706.55');
  expect(displayCredit('0.00019')).toBe('<0.01');
  expect(displayCredit('0')).toBe('0');
});
it('keeps existing activity visible when routing is disabled for new sessions', () => {
  expect(routingPresentation({ canManage: true, enabled: false, directModelRequests: true, accounts: [
    { enabled: true, available: true, active: 3 }, { enabled: false, available: false, active: 2 },
  ] })).toMatchObject({ state: 'off', active: 5, available: 1, participating: 1 });
});
