import { expect, it, vi } from 'vitest';
import { CodexNativeHandoff } from './codex-native-handoff.mjs';

it('starts only the pinned idle thread, guards concurrent TUI starts, and interrupts its native turn by ID', async () => {
  const send = vi.fn(), channel = new CodexNativeHandoff(send);
  channel.bind({ id: 'thread', status: { type: 'idle' } });
  expect(await channel.start('different', 'work', 'message')).toBeNull();
  channel.outbound({ id: 1, method: 'turn/start', params: { threadId: 'thread' } });
  expect(channel.ready('thread')).toBe(false);
  channel.inbound({ id: 1, error: { message: 'refused' } });
  channel.inbound({ id: 'question', method: 'item/tool/requestUserInput', params: { threadId: 'thread' } });
  expect(channel.ready('thread')).toBe(false);
  channel.outbound({ id: 'question', result: {} });
  const submitted = channel.start('thread', '한글 요청', 'message');
  expect(send).toHaveBeenCalledWith(expect.objectContaining({ method: 'turn/start', params: { threadId: 'thread', clientUserMessageId: 'message', input: [{ type: 'text', text: '한글 요청', text_elements: [] }] } }));
  expect(() => channel.outbound({ id: 2, method: 'turn/start', params: { threadId: 'thread' } })).toThrow();
  channel.inbound({ method: 'turn/started', params: { threadId: 'thread', turn: { id: 'turn' } } });
  expect(channel.inbound({ id: send.mock.lastCall[0].id, result: { turn: { id: 'turn' } } })).toBe(true);
  expect(await submitted).toBe('turn');
  const interrupted = channel.interrupt('thread');
  expect(send).toHaveBeenLastCalledWith(expect.objectContaining({ method: 'turn/interrupt', params: { threadId: 'thread', turnId: 'turn' } }));
  channel.inbound({ id: send.mock.lastCall[0].id, result: {} });
  expect(await interrupted).toBe(true);
  expect(channel.ready('thread')).toBe(false);
  channel.inbound({ method: 'turn/completed', params: { threadId: 'thread', turn: { id: 'turn' } } });
  expect(channel.ready('thread')).toBe(true);
});

it('does not send another native turn after an uncertain write, even after a late reply', async () => {
  const send = vi.fn(), channel = new CodexNativeHandoff(send);
  channel.bind({ id: 'thread', status: { type: 'idle' } });
  await expect(channel.start('thread', 'work', 'message', 1)).rejects.toThrow('timed out');
  expect(channel.inbound({ id: send.mock.lastCall[0].id, result: { turn: { id: 'late' } } })).toBe(true);
  channel.inbound({ method: 'thread/status/changed', params: { threadId: 'thread', status: { type: 'idle' } } });
  expect(await channel.start('thread', 'second', 'next')).toBeNull();
  expect(send).toHaveBeenCalledOnce();
});
