import { expect, it } from 'vitest';
import { matchesMessage } from './sessionTable';

it('separates held messages, delivery attempts, problems and actual reads', () => {
  const message = { id: 'm', from: 'a', to: 'b', status: 'queued', reason: 'legacy-backlog' };
  expect(matchesMessage(message, 'held')).toBe(true);
  expect(matchesMessage(message, 'queued')).toBe(false);
  expect(matchesMessage({ ...message, reason: 'target-starting' }, 'queued')).toBe(true);
  for (const status of ['failed', 'notification-error', 'unconfirmed'])
    expect(matchesMessage({ ...message, status }, 'attention')).toBe(true);
  expect(matchesMessage({ ...message, status: 'received' }, 'read')).toBe(false);
  expect(matchesMessage({ ...message, status: 'received', readAt: 1 }, 'read')).toBe(true);
});
