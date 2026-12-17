import { expect, it, vi } from 'vitest';
import { RoutingOff } from './routing-off.mjs';
import { RemoteSessionActivationBroker } from './remote-session-activation-broker.mjs';

function fixture() {
  const entry = { aiToolId: 'codex', poolRouted: true, process: {}, inputRevision: 0 };
  const entries = new Map([['qa', entry]]);
  const read = vi.fn(async id => ({ sessionId: id + '-thread', lifecycle: 'idle' }));
  const restart = vi.fn(async (id, sessionId, check) => {
    expect(check()).toBeNull();
    entries.set(id, { ...entry, poolRouted: false, resumeContext: { sessionId } });
  });
  const service = new RoutingOff({ entries, disabled: () => true, reason: () => null,
    conversation: id => id + '-thread', read, restart });
  return { service, entries, entry, read, restart };
}

it('resumes only live local routed Codex processes, one at a time', async () => {
  const { service, entries, entry, restart } = fixture();
  for (const patch of [{ ssh: true }, { aiToolId: 'claude' }, { poolRouted: false }, { process: null }])
    entries.set(String(entries.size), { ...entry, ...patch });
  entries.set('dev', { ...entry });
  await Promise.all([service.tick(), service.tick()]);
  expect(restart).toHaveBeenCalledTimes(1);
  expect(restart).toHaveBeenCalledWith('qa', 'qa-thread', expect.any(Function));
  expect(service.snapshot()).toEqual([{ id: 'dev', reason: 'waiting' }]);
  await service.tick();
  expect(service.snapshot()).toEqual([]);
  expect(restart).toHaveBeenCalledTimes(2);
});

it('protects drafts, questions, active turns and uncertain transcript identity', async () => {
  const { service, read, restart } = fixture();
  service.reason = () => 'input';
  await service.tick();
  expect(read).not.toHaveBeenCalled();
  service.reason = () => null;
  for (const [state, reason] of [[{ question: {} }, 'question'], [{ lifecycle: 'working' }, 'working'],
    [{ lifecycle: 'idle', sessionId: 'other' }, 'conversation']]) {
    read.mockResolvedValueOnce(state);
    await service.tick();
    expect(service.snapshot()).toEqual([{ id: 'qa', reason }]);
  }
  expect(restart).not.toHaveBeenCalled();
  await service.tick();
  expect(restart).toHaveBeenCalledOnce();
});

it.each(['input', 'routing', 'runtime', 'thread'])('cancels on %s changes during transcript lookup', async kind => {
  const { service, entries, entry, read, restart } = fixture();
  read.mockImplementationOnce(async () => {
    if (kind === 'input') entry.inputRevision++;
    if (kind === 'routing') service.disabled = () => false;
    if (kind === 'runtime') entries.set('qa', { ...entry });
    if (kind === 'thread') service.conversation = () => 'different';
    return { sessionId: 'qa-thread', lifecycle: 'idle' };
  });
  await service.tick();
  expect(restart).not.toHaveBeenCalled();
});

it('keeps the final guard in the main process and catches new input after dispatch', async () => {
  const { service, entries, entry } = fixture();
  let payload;
  const broker = new RemoteSessionActivationBroker({ runtimeIdentity: id => entries.get(id),
    isActive: id => entries.has(id), dispatch: event => { payload = event; } });
  service.restart = (id, expectedConversationId, directGuard) =>
    broker.activate(id, { restart: true, expectedConversationId, directGuard });
  const done = service.tick();
  await vi.waitFor(() => expect(payload?.expectedConversationId).toBe('qa-thread'));
  expect(payload).not.toHaveProperty('directGuard');
  entry.inputRevision++;
  expect(broker.pending.get(payload.requestId).directGuard()).toBe('changed');
  broker.complete({ ...payload, ok: false });
  await done;
  expect(service.snapshot()[0].reason).toBe('changed');
});

it('does not loop after an unconfirmed restart', async () => {
  const { service, restart } = fixture();
  restart.mockRejectedValueOnce(new Error('timeout'));
  await service.tick();
  await service.tick();
  expect(restart).toHaveBeenCalledOnce();
  expect(service.snapshot()[0].reason).toBe('failed');
  service.disabled = () => false;
  await service.tick();
  expect(service.snapshot()).toEqual([]);
});
