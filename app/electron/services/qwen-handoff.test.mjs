import { expect, it, vi } from 'vitest';
import { qwenComposer, qwenPrompt, qwenReceipts, submitQwen } from './qwen-handoff.mjs';
import { SessionReadiness } from './session-readiness.mjs';
import { SynchronizedTerminalFilter } from './terminal-stream.mjs';

const messageId = '628daec5-75b0-4168-bb99-9b7a4ecf9462';
const prompt = qwenPrompt({ messageId, message: '한글 지시' });
const screen = (input = 'Type your message or @path/to/file') =>
  ['────────────────', '>   ' + input, '────────────────', '➜ workspace', 'YOLO mode (tab to cycle)'].join('\r\n');

it('accepts only an empty framed local composer, blocking incomplete renders, steering, queues and drafts', () => {
  const filter = new SynchronizedTerminalFilter({ track: { rows: 20, cols: 100 } });
  try {
    filter.push(screen());
    expect(qwenComposer({ filter })).toBe('ready');
    filter.push('\x1b[?2026h');
    expect(qwenComposer({ filter })).toBeNull();
    filter.push('\x1b[?2026l');
    expect(qwenComposer({ filter })).toBe('ready');
    for (const footer of ['Enter to steer', '1 queued', 'Esc to cancel', 'Enter to confirm']) {
      expect(qwenComposer({ filter: { viewportText: () => screen() + footer } })).toBeNull();
    }
  } finally { filter.dispose(); }
});

it('preserves questions, running turns and drafts and checks the last moment before writing', async () => {
  const entry = { aiToolId: 'qwen', filter: { viewportText: () => screen('아직 작성 중') }, process: { write: vi.fn() } };
  const context = () => ({ entry, conversationId: 'c' });
  const current = { sessionId: 'c', lifecycle: 'working', question: { id: 'approval' } };
  const readiness = new SessionReadiness({ context, read: async () => current, ready: () => true });
  expect((await readiness.inspect('child')).phase).toBe('question');
  delete current.question;
  expect((await readiness.inspect('child')).phase).toBe('working');
  current.lifecycle = 'idle';
  expect((await readiness.inspect('child')).reason).toBe('composer-draft');
  expect(await submitQwen({ pinConversationId: 'c' }, context, () => true)).toMatchObject({ reason: 'not-sent' });
  expect(entry.process.write).not.toHaveBeenCalled();
});

it('tracks the exact request across appends, excluding thoughts, tools, other conversations and subsequent turns', () => {
  const line = (type, uuid, parentUuid, parts, sessionId = 'c') => JSON.stringify({ type, uuid, parentUuid, sessionId, message: { parts } }) + '\n';
  const received = qwenReceipts(line('user', '1', null, [{ text: prompt }]), 'c');
  expect(received[0]).toMatchObject({ id: messageId, prompt });
  expect(received[0].started).toBeUndefined();
  const started = qwenReceipts(line('assistant', '2', '1', [{ text: '진행 중' }, { functionCall: { name: 'test' } }]), 'c', received);
  expect(started[0].started).toBe(true);
  expect(started[0].answer).toBeUndefined();
  const final = line('assistant', '3', '2', [{ text: 'private', thought: true }, { text: '완료' }]);
  expect(qwenReceipts(final, 'c', started)[0].answer).toBe('완료');
  expect(qwenReceipts(final, 'other', started)[0].answer).toBeUndefined();
  const interrupted = qwenReceipts(line('user', '4', '2', [{ text: '새 대화' }]) + final, 'c', started);
  expect(interrupted[0].interrupted).toBe(true);
  expect(interrupted[0].answer).toBeUndefined();
});
