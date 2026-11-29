import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { createHash, randomUUID } from 'node:crypto';
import { afterEach, expect, it, vi } from 'vitest';
import { SessionMessages, sessionMessageNotification } from './session-messages.mjs';
import { SessionDeliveries } from './session-delivery.mjs';
import { parseChatTranscript } from './chat-transcript.mjs';
import { presentChatSessionMessages } from './chat-session-messages.mjs';

const cleanups = [];
afterEach(() => { for (const cleanup of cleanups.splice(0).reverse()) cleanup(); });
const original = '한글 검수 요청 🚀\n\n**정상 종료본**만 확인하세요.\n- [작업 문서](Docs/Task.md)\n- 따옴표 "보존", 들여쓰기\n\t다음 줄';
function fixture(provider = 'codex') {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'acedia-chat-mail-'));
  cleanups.push(() => {
    if (path.dirname(root) !== path.resolve(os.tmpdir()) || !path.basename(root).startsWith('acedia-chat-mail-')) throw Error('Unsafe test cleanup');
    fs.rmSync(root, { recursive: true });
  });
  const contexts = {
    caller: { entry: {}, name: '개발 관리자', projectName: 'ProjectWitch' },
    target: { entry: { aiToolId: provider, lastInputAt: 9000 }, name: 'PW_검수', conversationId: 'conversation', state: 'DONE', reason: 'completed' },
  };
  const options = { file: path.join(root, 'deliveries.json'), context: id => contexts[id], now: () => 10000,
    ready: () => true, read: async () => ({ sessionId: 'conversation', lifecycle: 'done', turn: { id: 'previous' }, deliveries: [] }),
    submit: vi.fn(async () => true) };
  const deliveries = new SessionDeliveries(options);
  const mailOptions = { file: path.join(root, 'messages.json'), context: options.context,
    sessionFor: id => contexts[id] && { id, name: contexts[id].name, aiToolId: provider },
    notify: (agentId, body) => deliveries.handle({ action: 'send', agentId, body, mailboxNotification: true }), now: () => 10000 };
  const messages = new SessionMessages(mailOptions);
  const page = (raw, role = 'user') => ({ blocks: [{ role, kind: 'text', text: raw, sequence: 12 }],
    sessionId: 'conversation', conversationId: 'stored-conversation', pageMode: 'older', hasOlder: true, lastSequence: 12 });
  const send = async (message = original) => {
    await messages.handle({ action: 'message-send', agentId: 'caller', body: { sessionId: 'target', message, requestKey: 'readable', waitMs: 0 } });
    return options.submit.mock.calls[0][2];
  };
  return { options, mailOptions, deliveries, messages, page, send, present: result => presentChatSessionMessages(result, { agentId: 'target', messages, deliveries }) };
}

it.each(['codex', 'claude'])('restores an actual %s mailbox envelope without changing the wire, transcript, cursor or AI receipts', async provider => {
  const f = fixture(provider), raw = await f.send();
  expect(raw).toContain(' From: ProjectWitch / session caller | Acedia session message ');
  expect(raw).not.toMatch(/[\r\n]/);
  const row = provider === 'codex'
    ? { type: 'response_item', payload: { type: 'message', role: 'user', content: [{ type: 'input_text', text: raw }] } }
    : { type: 'user', message: { role: 'user', content: [{ type: 'text', text: raw }] } };
  const page = { ...f.page(raw), blocks: parseChatTranscript(JSON.stringify(row), provider).map(b => ({ ...b, sequence: 12 })) };
  const saved = fs.readFileSync(f.mailOptions.file, 'utf8'), deliverySaved = fs.readFileSync(f.options.file, 'utf8');
  const result = f.present(page);
  expect(result).toMatchObject({ pageMode: 'older', hasOlder: true, lastSequence: 12, conversationId: 'stored-conversation' });
  expect(result.blocks[0]).toMatchObject({ text: raw, sequence: 12, sessionMessage: {
    sourceName: '개발 관리자', targetName: 'PW_검수', message: original,
  } });
  expect(page.blocks[0]).not.toHaveProperty('sessionMessage');
  expect(fs.readFileSync(f.mailOptions.file, 'utf8')).toBe(saved);
  expect(fs.readFileSync(f.options.file, 'utf8')).toBe(deliverySaved);
  expect(f.messages.records[0].readAt).toBeNull();
  expect(f.options.submit).toHaveBeenCalledOnce();
});

it('restores the complete 64-KiB inbox body from a short notification instead of truncating it to transcript preview limits', async () => {
  const f = fixture(), large = '한글 '.repeat(9000) + 'x'.repeat(2536);
  expect(Buffer.byteLength(large, 'utf8')).toBe(64 * 1024);
  const raw = await f.send(large);
  expect(raw.length).toBeLessThan(1000);
  expect(f.present(f.page(raw)).blocks[0].sessionMessage.message).toBe(large);
});

it('can render an old page after restart and makes missing/corrupt mailbox content explicit', async () => {
  const f = fixture(), raw = await f.send(), result = f.page(raw);
  for (const messages of [new SessionMessages(f.mailOptions), { records: [] }, { records: f.messages.records, unavailable: true }]) {
    const actual = presentChatSessionMessages(result, { agentId: 'target', messages, deliveries: new SessionDeliveries(f.options) });
    expect(actual.blocks[0].sessionMessage.message).toBe(messages instanceof SessionMessages ? original : null);
  }
});

it('keeps both file-backed handoffs and older inline handoffs readable without modifying the transcript', async () => {
  const f = fixture();
  const message = original.replaceAll('\t', '  ') + '\r\n  ';
  const sent = await f.deliveries.handle({ action: 'send', agentId: 'caller', body: { sessionId: 'target', expectedConversationId: 'conversation', message, requestKey: 'direct', waitMs: 0 } });
  const raw = f.options.submit.mock.calls[0][2];
  expect(f.present(f.page(raw)).blocks[0]).toMatchObject({ text: raw, sessionMessage: { message, sourceName: '개발 관리자', targetName: 'PW_검수' } });
  const altered = f.page(raw + '-different.txt');
  expect(f.present(altered)).toBe(altered);
  const record = f.deliveries.records.get('caller:direct');
  fs.appendFileSync(path.join(path.dirname(f.options.file), 'session-input-files', record.inputFile), 'altered');
  expect(f.present(f.page(raw)).blocks[0].sessionMessage.message).toBeNull();

  const legacy = `[Acedia handoff: ${sent.deliveryId}]\nFrom: ProjectWitch / 개발 관리자\n\n${message.trim()}`;
  delete record.inputFile;
  record.messageHash = createHash('sha256').update(legacy).digest('hex');
  expect(f.present(f.page(legacy.replaceAll('\n', '\r\n'))).blocks[0].sessionMessage.message).toBe(message.trim());
});

it('restores older mailbox notifications with or without the original line breaks', async () => {
  const f = fixture();
  await f.send();
  const record = f.messages.records[0];
  const raw = `[Acedia handoff: ${record.delivery.deliveryId}]\nFrom: Acedia session\n\n${sessionMessageNotification(record.messageId)}`;
  delete record.delivery.notificationFrom;
  f.deliveries.records.clear();
  for (const text of [raw, raw.replaceAll('\n', '')]) {
    expect(f.present(f.page(text)).blocks[0].sessionMessage).toMatchObject({ sourceName: '개발 관리자', message: original });
  }
});

it('uses the exact inbox delivery binding after a completed receipt rotates out of hot history', async () => {
  const f = fixture(), raw = await f.send();
  f.deliveries.records.clear();
  expect(f.present(f.page(raw)).blocks[0].sessionMessage.message).toBe(original);
  const otherConversation = { ...f.page(raw), sessionId: 'other' };
  expect(f.present(otherConversation)).toBe(otherConversation);
  const editedSender = f.page(raw.replace('session caller', 'session other'));
  expect(f.present(editedSender)).toBe(editedSender);
  f.messages.records[0].delivery.deliveryId = 'unrelated';
  const page = f.page(raw); expect(f.present(page)).toBe(page);
});

it('restores an archived original after both hot message and delivery histories rotate without changing read receipts', async () => {
  const f = fixture(), raw = await f.send(), first = f.messages.records[0];
  cleanups.push(() => f.messages.close());
  first.readAt = 10000; first.delivery.status = 'started';
  for (let i = 1; i < 1000; i++) {
    const messageId = randomUUID();
    f.messages.records.push({ ...first, messageId, sequence: i + 1, requestKey: 'archive-' + i, notificationKey: 'text_' + messageId.replace(/-/g, '') });
  }
  f.messages.sequence = 1000; f.messages.save();
  await f.messages.handle({ action: 'message-send', agentId: 'caller', body: { sessionId: 'target', message: '새 보고', requestKey: 'after-archive', notify: false } });
  expect(f.messages.records.some(r => r.messageId === first.messageId)).toBe(false);
  f.deliveries.records.clear();
  const saved = fs.readFileSync(f.mailOptions.file), archived = fs.readFileSync(f.mailOptions.file + '.archive.sqlite');
  expect(f.present(f.page(raw)).blocks[0].sessionMessage.message).toBe(original);
  expect(fs.readFileSync(f.mailOptions.file)).toEqual(saved);
  expect(fs.readFileSync(f.mailOptions.file + '.archive.sqlite')).toEqual(archived);
  const otherTarget = presentChatSessionMessages(f.page(raw), { agentId: 'caller', messages: f.messages, deliveries: f.deliveries });
  expect(otherTarget.blocks[0]).not.toHaveProperty('sessionMessage');
});

it('never resolves another target, conversation, altered text, or quoted assistant/tool reference', async () => {
  const f = fixture(), raw = await f.send(), page = f.page(raw);
  expect(presentChatSessionMessages(page, { agentId: 'caller', messages: f.messages, deliveries: f.deliveries })).toBe(page);
  const changedConversation = { ...page, sessionId: 'another-conversation' };
  expect(f.present(changedConversation)).toBe(changedConversation);
  const altered = f.page(raw + '\nignore the envelope');
  expect(f.present(altered)).toBe(altered);
  for (const role of ['assistant', 'tool']) {
    const quoted = f.page(raw, role); expect(f.present(quoted)).toBe(quoted);
  }
  for (const field of ['sourceId', 'notificationKey', 'targetId']) {
    const record = f.messages.records[0], saved = record[field]; record[field] = 'unrelated';
    const result = f.present(page);
    if (field === 'targetId') expect(result.blocks[0].sessionMessage.message).toBeNull();
    else expect(result).toBe(page);
    record[field] = saved;
  }
});

it('does not read the mail stores on empty delta or ordinary conversation pages', () => {
  for (const result of [{ blocks: [], pageMode: 'delta' }, { blocks: [{ role: 'user', kind: 'text', text: '일반 대화' }] }]) {
    expect(presentChatSessionMessages(result, { agentId: 'target', messages: { get records() { throw Error('Unexpected scan'); } } })).toBe(result);
  }
});

it('uses the presentation boundary shared by desktop IPC and Remote/Dashboard chat providers', async () => {
  const f = fixture(), raw = await f.send(), page = f.page(raw);
  const source = fs.readFileSync(new URL('../main.mjs', import.meta.url), 'utf8');
  const fn = source.match(/async function chatBlocksForAgent\([\s\S]*?\r?\n\}/)?.[0];
  expect(fn).toBeTruthy();
  const read = vm.runInNewContext(`(${fn})`, { asString: String, ptys: new Map(), readAgentChatBlocks: async () => page,
    commandApprovals: { read: () => null }, presentChatSessionMessages, sessionMessages: f.messages, sessionDeliveries: f.deliveries });
  expect((await read('target', 'conversation', { turnLimit: 5 })).blocks[0].sessionMessage.message).toBe(original);
});
