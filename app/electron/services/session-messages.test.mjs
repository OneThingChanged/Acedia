import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { afterEach, expect, it, vi } from 'vitest';
import { ATTACHED_BODY_MAX_CHARS, SessionMessages, attachedMessageContext, sessionMessageNotification, sessionMessageText } from './session-messages.mjs';
import { SessionDeliveries, claudeDeliveryEvidence, deliveryComposerReady, deliveryComposerHasDraft } from './session-delivery.mjs';
import { TrackedTerminalFilter } from './terminal-stream.mjs';
import { submitPtyMessage } from './pty-submit.mjs';
import { SessionReadiness } from './session-readiness.mjs';
import { WorkspaceManagement } from './workspace-management.mjs';
import { HookService } from './hook-service.mjs';

const cleanups = [], hash = value => createHash('sha256').update(value, 'utf8').digest('hex');
afterEach(async () => { for (const cleanup of cleanups.splice(0).reverse()) await cleanup(); });
const text = '한글 명령: 폴더·세션을 확인해 주세요. 🚀\n\t들여쓰기와 줄바꿈, "따옴표", ${변수}도 그대로 보존합니다.';
it('delivers durable work after the sender goes offline without bypassing receiver questions', async () => {
  const f = fixture();
  f.service.prepare = async () => ({ ready: false, reason: 'question-pending' });
  await f.call('message-send', { sessionId: 'receiver', message: text, requestKey: 'offline-source' });
  f.active.delete('sender');
  await f.service.wake('receiver', [0]);
  expect(f.service.queueSummary('receiver')).toMatchObject({ count: 1, reason: 'question-pending' });
  f.service.prepare = async () => ({ ready: true });
  await f.service.wake('receiver', [0]);
  expect(f.notify).toHaveBeenCalledTimes(1);
  expect(f.service.queueSummary('receiver').count).toBe(0);
});

it('clears only the confirmed waiting range and keeps idempotency across restart', async () => {
  const f = fixture();
  f.service.prepare = async () => ({ ready: false, reason: 'turn-working' });
  const msg = { sessionId: 'receiver', message: text, requestKey: 'one' };
  await f.call('message-send', msg);
  const { through } = f.service.queueSummary('receiver');
  f.options.context('other').entry.aiToolId = 'claude';
  await f.call('message-send', { ...msg, requestKey: 'two' });
  await f.call('message-send', { ...msg, sessionId: 'other', requestKey: 'three' });
  expect(f.service.clearQueue('receiver', through)).toBe(1);
  f.service.close();
  const restarted = new SessionMessages(f.options);
  expect(restarted.queueSummary('receiver').count).toBe(1);
  expect(restarted.queueSummary('other').count).toBe(1);
  expect((await restarted.receive('receiver', { markRead: false })).messages.map(m => m.requestKey)).toEqual(['two']);
  expect((await restarted.send('sender', msg)).delivery.reason).toBe('queue-cleared');
  expect(restarted.records[0].message).toBe('');
  expect(f.notify).not.toHaveBeenCalled();
  restarted.close();
});

it('expires untouched notifications before waking and keeps fresh work and inbox-only messages', async () => {
  const f = fixture();
  f.service.prepare = async () => ({ ready: false, reason: 'turn-working' });
  const msg = { sessionId: 'receiver', message: text, requestKey: 'stale' };
  await f.call('message-send', msg);
  await f.call('message-send', { ...msg, requestKey: 'manual', notify: false });
  f.service.now = () => 1000 + 86400000;
  await f.call('message-send', { ...msg, requestKey: 'fresh' });
  await f.service.wake('receiver', [0]);
  expect(f.service.records[0].delivery.reason).toBe('queue-expired');
  expect(f.service.records[0].message).toBe(text);
  expect((await f.service.receive('receiver', { markRead: false })).messages.map(m => m.requestKey)).toEqual(['manual', 'fresh']);
  expect(f.service.records[1].message).toBe(text);
  expect(f.service.queueSummary('receiver').count).toBe(1);
  expect(f.notify).not.toHaveBeenCalled();
});

it('never clears a notification while readiness is being checked', async () => {
  const f = fixture();
  f.service.prepare = async () => {
    expect(f.service.clearQueue('receiver', 99)).toBe(0);
    return { ready: true };
  };
  await f.call('message-send', { sessionId:'receiver', message:text, requestKey:'busy' });
  expect(f.notify).toHaveBeenCalledTimes(1);
});

it('holds a legacy offline backlog across restart without blocking fresh requests', async () => {
  const f = fixture();
  f.service.prepare = async () => ({ ready: false, reason: 'sender-offline' });
  const msg = { sessionId: 'receiver', message: text, requestKey: 'old' };
  await f.call('message-send', msg);
  await f.call('message-send', { ...msg, requestKey: 'old2' });
  f.service.close();
  const first = new SessionMessages(f.options);
  await first.poll();
  expect(first.queueSummary('receiver')).toMatchObject({ count: 2, held: 2 });
  expect(first.boardQueues().get('receiver')).toEqual({ waiting: 0, held: 2, through: 2 });
  expect(first.queuePreviews('receiver').map(r => r.sequence)).toEqual([1, 2]);
  expect(first.queuedText('receiver', 1)).toBe(text);
  expect(first.queuedText('sender', 1)).toBeNull();
  expect(first.queueSummary('receiver').count).toBe(2);
  expect((await first.receive('receiver', {})).messages).toHaveLength(0);
  expect(f.notify).not.toHaveBeenCalled();
  first.close();
  const next = new SessionMessages(f.options);
  f.receipt.mockResolvedValue(null);
  await next.send('sender', { ...msg, requestKey: 'fresh' });
  expect(f.notify).toHaveBeenCalledTimes(1);
  expect(next.resumeQueue('receiver', 1)).toBe(1);
  await next.poll();
  expect(f.notify).toHaveBeenCalledTimes(2);
  expect(next.clearQueue('receiver', 2)).toBe(1);
  expect(next.queueSummary('receiver').count).toBe(0);
  next.close();
});

it('does not notify after a manual receive during readiness', async () => {
  const f = fixture();
  f.service.prepare = async () => {
    await f.service.receive('receiver', {});
    return { ready: true };
  };
  const result = await f.call('message-send', { sessionId: 'receiver', message: text, requestKey: 'read' });
  expect(result.delivery.reason).toBe('already-read');
  expect(f.notify).not.toHaveBeenCalled();
});

it('rotates the eight receipt slots even while earlier deliveries are waiting', async () => {
  const f = fixture();
  for (let i = 0; i < 12; i++) {
    const id = 'target-' + i;
    f.active.add(id);
    f.agents.push({ id, aiToolId: 'codex' });
    await f.call('message-send', { sessionId: id, message: text, requestKey: id, notify: false });
  }
  f.service.records.forEach((r, i) => {
    r.notify = true;
    r.delivery = { status: i === 11 ? 'unconfirmed' : 'sent' };
  });
  f.receipt.mockClear();
  await f.service.poll();
  expect(f.receipt).toHaveBeenCalledTimes(8);
  await f.service.poll();
  expect(new Set(f.receipt.mock.calls.map(call => call[1])).size).toBe(12);
});

function fixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'acedia-session-text-'));
  cleanups.push(() => { if (path.dirname(root) !== path.resolve(os.tmpdir()) || !path.basename(root).startsWith('acedia-session-text-')) throw Error('Unexpected cleanup path'); fs.rmSync(root, { recursive: true }); });
  const agents = [{ id: 'sender', name: '한글 관리자', projectId: 'p', aiToolId: 'codex' }, { id: 'receiver', name: '수신자', projectId: 'p', aiToolId: 'codex' }, { id: 'other', name: 'Other', projectId: 'p', aiToolId: 'claude' }];
  const active = new Set(['sender', 'receiver', 'other']);
  const entries = new Map();
  const context = id => {
    if (!active.has(id)) return null;
    if (!entries.has(id)) entries.set(id, { aiToolId: 'codex' });
    return { entry: entries.get(id), conversationId: 'conversation' };
  };
  let notified = false;
  const notify = vi.fn(async () => { notified = true; return { deliveryId: 'notification', status: 'started', turnId: 'turn' }; });
  const receipt = vi.fn(async () => notified ? { deliveryId: 'notification', status: 'started', turnId: 'turn' } : null);
  const options = { file: path.join(root, 'messages.json'), sessionFor: id => agents.find(a => a.id === id), context, notify, receipt, now: () => 1000 };
  const service = new SessionMessages(options), call = (action, body, agentId = 'sender') => service.handle({ action, body, agentId });
  return { root, options, service, call, active, agents, notify, receipt };
}
it('retries one saved handoff with an explicitly authorized draft replacement and the original notification key', async () => {
  const f = fixture();
  f.service.prepare = async () => ({ ready: false, reason: 'composer-draft' });
  const body = { sessionId: 'receiver', message: text, requestKey: 'replace-draft', waitMs: 0 };
  const queued = await f.call('message-send', body);
  expect(queued.delivery).toMatchObject({ status: 'queued', reason: 'composer-draft' });
  expect(f.notify).not.toHaveBeenCalled();

  const retried = await f.call('message-send', { ...body, replaceDraft: true });
  expect(retried.messageId).toBe(queued.messageId);
  expect(f.notify).toHaveBeenCalledExactlyOnceWith('sender', expect.objectContaining({
    replaceDraft: true, requestKey: 'text_' + queued.messageId.replace(/-/g, ''),
  }));
  await f.call('message-send', { ...body, replaceDraft: true });
  expect(f.notify).toHaveBeenCalledOnce();
});

it('does not carry draft replacement authorization from a question into a later automatic attempt', async () => {
  const f = fixture();
  let now = 1000, reason = 'question-pending';
  f.service.now = () => now;
  f.service.prepare = async () => ({ ready: false, reason });
  const queued = await f.call('message-send', { sessionId: 'receiver', message: text, requestKey: 'question', waitMs: 0, replaceDraft: true });
  expect(queued.delivery).toMatchObject({ status: 'queued', reason: 'question-pending' });
  reason = 'composer-draft'; now += 2000;
  await f.service.poll();
  expect(f.notify).not.toHaveBeenCalled();
  expect(f.service.records[0].delivery.reason).toBe('composer-draft');
});
it('reports only inbox source IDs while reading and never treats outbox delivery polling as a reference', async () => {
  const f = fixture(), reads = [];
  f.service.readActivity = async (id, targets, task) => { reads.push({ id, targets }); return task(); };
  await f.call('message-send', { sessionId: 'receiver', message: text, requestKey: 'read-evidence', notify: false });
  await f.call('message-receive', {}, 'receiver');
  expect(reads[0]).toEqual({ id: 'receiver', targets: ['sender'] });
  await f.call('message-receive', { direction: 'outbox' });
  expect(reads[1]).toEqual({ id: 'sender', targets: [] });
  expect(f.notify).not.toHaveBeenCalled();
});
it('dispatches past offline targets and clears older messages already read from the receiving inbox', async () => {
  const f = fixture(), contexts = new Map();
  let now = 1000, ready = false;
  f.service.now = () => now;
  f.service.receipt = async () => null;
  f.service.prepare = async () => ({ ready, reason: 'turn-working' });
  f.service.context = id => f.active.has(id) ? contexts.get(id) : null;
  for (let i = 1; i <= 4; i++) {
    const id = 'offline-' + i;
    f.agents.push({ id, aiToolId: 'codex' }); f.active.add(id);
  }
  for (const agent of f.agents) contexts.set(agent.id, { entry: { aiToolId: agent.aiToolId }, conversationId: 'conversation' });
  for (let i = 1; i <= 4; i++) {
    await f.call('message-send', { sessionId: 'offline-' + i, message: text, requestKey: 'offline-' + i, waitMs: 0 });
    f.active.delete('offline-' + i);
  }
  const previous = await f.call('message-send', { sessionId: 'receiver', message: text, requestKey: 'old-read', waitMs: 0 });
  await f.call('message-receive', { messageId: previous.messageId }, 'receiver');
  const next = await f.call('message-send', { sessionId: 'receiver', message: 'New task', requestKey: 'new-task', waitMs: 0 });
  expect(next.delivery.status).toBe('queued');
  ready = true;
  now = 2500; await f.service.poll();
  now = 4100; await f.service.poll(); await f.service.poll();
  expect(f.notify).toHaveBeenCalledExactlyOnceWith('sender', expect.objectContaining({ sessionId: 'receiver', message: expect.stringContaining(next.messageId) }));
  expect(f.service.findRecord(previous.messageId).delivery).toMatchObject({ status: 'inbox', reason: 'already-read' });
});
it('waits for startup once, captures the first bound conversation and never replays the notification', async () => {
  const f = fixture(), entry = { aiToolId: 'codex' };
  let conversationId = null;
  f.service.context = () => ({ entry, conversationId });
  let release;
  const prepared = new Promise(resolve => { release = resolve; });
  f.service.prepare = vi.fn(async () => { await prepared; conversationId = 'new-conversation'; return { ready: true, firstMessageReady: true }; });
  const body = { sessionId: 'receiver', message: text, requestKey: 'startup-once', waitMs: 1000 };
  const a = f.call('message-send', body), b = f.call('message-send', body);
  await vi.waitFor(() => expect(f.service.prepare).toHaveBeenCalledOnce());
  expect(f.notify).not.toHaveBeenCalled(); release();
  const [one, two] = await Promise.all([a, b]);
  expect(one.messageId).toBe(two.messageId);
  expect(f.notify).toHaveBeenCalledExactlyOnceWith('sender', expect.objectContaining({ expectedConversationId: 'new-conversation' }));
  await f.call('message-send', body); expect(f.notify).toHaveBeenCalledOnce();
});
it('keeps a native handoff pinned to one conversation and retries the original queued ID once', async () => {
  const f = fixture();
  let ready = false;
  const entry = { aiToolId: 'codex', poolRouted: true };
  f.service.context = id => f.active.has(id) ? { entry, conversationId: 'conversation' } : null;
  f.service.prepare = async (_id, options) => { expect(options.transport).toBe('native'); return { ready, reason: 'native-turn-not-ready' }; };
  const body = { sessionId: 'receiver', expectedConversationId: 'conversation', requestKey: 'native-once', message: text, transport: 'native', waitMs: 0 };
  const queued = await f.call('message-send', body);
  expect(queued.delivery).toMatchObject({ status: 'queued', reason: 'native-turn-not-ready' });
  ready = true;
  await expect(f.service.retryQueued(queued.messageId)).resolves.toMatchObject({ status: 'started' });
  expect(f.notify).toHaveBeenCalledExactlyOnceWith('sender', expect.objectContaining({ transport: 'native', expectedConversationId: 'conversation', message: expect.stringContaining(queued.messageId) }));
  expect((await f.call('message-send', body)).messageId).toBe(queued.messageId);
  await expect(f.service.retryQueued(queued.messageId)).rejects.toMatchObject({ statusCode: 409 });
  expect(f.notify).toHaveBeenCalledOnce();
});
it('queues initialization timeouts but refuses another runtime or conversation', async () => {
  for (const change of ['timeout', 'runtime', 'conversation']) {
    const f = fixture(), entry = { aiToolId: 'codex' }; let current = { entry, conversationId: null };
    f.service.context = () => current;
    f.service.prepare = async () => {
      if (change === 'runtime') current = { entry: {}, conversationId: null };
      if (change === 'conversation') current = { entry, conversationId: 'someone-elses-turn' };
      return { ready: change !== 'timeout', reason: 'folder-trust', firstMessageReady: false };
    };
    const body = { sessionId: 'receiver', message: text, requestKey: 'not-sent' };
    const result = await f.call('message-send', body);
    expect(result.saved).toBe(true); expect(result.delivery.status).toBe(change === 'timeout' ? 'queued' : 'notification-error');
    expect(f.notify).not.toHaveBeenCalled();
    await f.call('message-send', body); expect(f.notify).not.toHaveBeenCalled();
  }
});
it('keeps Unicode verbatim in durable storage and passes only the message reference to the notifier', async () => {
  const f = fixture(), result = await f.call('message-send', { sessionId: 'receiver', message: text, requestKey: 'ko-1' });
  expect(result).toMatchObject({ saved: true, sha256: hash(text), bytes: Buffer.byteLength(text), readAt: null, delivery: { status: 'started' } });
  const [sourceId, notification] = f.notify.mock.calls[0];
  expect(sourceId).toBe('sender'); expect(notification.expectedConversationId).toBe('conversation');
  expect(notification.message).toMatch(/^[\x00-\x7f]+$/); expect(notification.message).not.toContain(text);
  expect(notification.message).toContain(result.messageId);
  expect(fs.readFileSync(f.options.file, 'utf8')).toContain('한글 명령');
  const peek = await f.call('message-receive', { messageId: result.messageId, markRead: false, includeBase64: true }, 'receiver');
  expect(peek.messages[0]).toMatchObject({ message: text, readAt: null });
  expect(Buffer.from(peek.messages[0].messageBase64, 'base64').toString('utf8')).toBe(text);
  const read = await f.call('message-receive', { messageId: result.messageId }, 'receiver');
  expect(read.messages[0].readAt).toBe(1000);
  expect((await f.call('message-receive', { direction: 'outbox' })).messages[0].readAt).toBe(1000);
  expect((await f.call('message-receive', {}, 'receiver')).messages).toEqual([]);
});
it('preserves the same message ID and one notification across concurrent sends, alternate encodings and app restart', async () => {
  const f = fixture(), body = { sessionId: 'receiver', message: text, requestKey: 'same' };
  const [a, b] = await Promise.all([f.call('message-send', body), f.call('message-send', body)]);
  expect(a.messageId).toBe(b.messageId); expect(f.notify).toHaveBeenCalledOnce();
  const restarted = new SessionMessages(f.options);
  const again = await restarted.handle({ action: 'message-send', agentId: 'sender', body: { sessionId: 'receiver', messageBase64: Buffer.from(text).toString('base64'), requestKey: 'same' } });
  expect(again.messageId).toBe(a.messageId); expect(f.notify).toHaveBeenCalledOnce();
  await expect(f.call('message-send', { ...body, message: '다른 본문' })).rejects.toMatchObject({ statusCode: 409 });
});
it('can notify a live pre-first-conversation session without guessing its conversation ID',async()=>{
  const f=fixture();f.service.context=id=>f.active.has(id)?{entry:{aiToolId:'codex'},conversationId:null}:null;
  const body={sessionId:'receiver',message:text,requestKey:'first'};
  const result=await f.call('message-send',body);
  expect(result).toMatchObject({saved:true,delivery:{status:'started'}});
  expect(f.notify.mock.calls[0][1]).toMatchObject({expectedConversationId:null});
  await f.call('message-send',body);expect(f.notify).toHaveBeenCalledOnce();
  await expect(f.call('message-send',{...body,requestKey:'stale',expectedConversationId:'old'})).rejects.toMatchObject({statusCode:409});
  f.active.delete('receiver');
  await expect(f.call('message-send',{...body,requestKey:'offline-first'})).rejects.toMatchObject({statusCode:409});
});
it('reconciles a crash between notification acceptance and mailbox receipt persistence without sending again', async () => {
  const f = fixture(), body = { sessionId: 'receiver', message: text, requestKey: 'crash' };
  await f.call('message-send', body);
  const records = JSON.parse(fs.readFileSync(f.options.file, 'utf8')); records[0].delivery = { status: 'notifying' }; fs.writeFileSync(f.options.file, JSON.stringify(records));
  const restarted = new SessionMessages(f.options);
  const restored = await restarted.handle({ action: 'message-send', agentId: 'sender', body });
  expect(restored.delivery.status).toBe('started'); expect(f.notify).toHaveBeenCalledOnce();
});
it('supports UTF-8 files, BOM, strict base64 and checksum verification before any notification', async () => {
  const f = fixture(), file = path.join(f.root, '본문.txt'); fs.writeFileSync(file, '\ufeff' + text, 'utf8');
  expect(sessionMessageText({ messageFile: file, expectedSha256: hash(text) })).toBe(text);
  await expect(f.call('message-send', { sessionId: 'receiver', messageBase64: Buffer.from(text).toString('base64'), expectedSha256: '0'.repeat(64), requestKey: 'bad-sha' })).rejects.toMatchObject({ statusCode: 409 });
  expect(f.notify).not.toHaveBeenCalled(); expect(fs.existsSync(f.options.file)).toBe(false);
  await f.call('message-send', { sessionId: 'receiver', messageFile: file, expectedSha256: hash(text), requestKey: 'file' });
});
it.each([{ message: '' }, { message: '\ud800' }, { message: 'a', messageBase64: 'YQ==' }, { messageBase64: '!!!!' }, { messageBase64: '/w==' }, { messageFile: '.' }, { message: 'a'.repeat(65537) }, {}])('rejects malformed or oversized input case %#', body => {
  expect(() => sessionMessageText(body)).toThrow();
});
it('stores for offline/other-provider inboxes without typing, permits replies, and isolates both participants', async () => {
  const f = fixture(); f.active.delete('receiver');
  const a = await f.call('message-send', { sessionId: 'receiver', message: text, requestKey: 'offline', notify: false });
  const b = await f.call('message-send', { sessionId: 'other', message: 'Claude 본문', requestKey: 'claude', notify: false });
  expect(f.notify).not.toHaveBeenCalled();
  await expect(f.call('message-receive', { messageId: a.messageId }, 'other')).rejects.toMatchObject({ statusCode: 404 });
  await expect(f.call('message-send', { sessionId: 'other', message: '누설', requestKey: 'wrong-reply', replyTo: a.messageId, notify: false }, 'receiver')).rejects.toMatchObject({ statusCode: 409 });
  await f.call('message-send', { sessionId: 'sender', message: '확인했습니다.', requestKey: 'reply', replyTo: a.messageId, notify: false }, 'receiver');
  const inbox = await f.call('message-receive', {});
  expect(inbox.messages[0]).toMatchObject({ message: '확인했습니다.', replyTo: a.messageId });
  expect((await f.call('message-receive', { messageId: b.messageId }, 'other')).messages[0].message).toBe('Claude 본문');
});
it('does not conflate notification start with body read, and does not replay uncertain notification failures', async () => {
  const f = fixture(); f.notify.mockRejectedValue(new Error('notification outcome unknown'));
  const body = { sessionId: 'receiver', message: text, requestKey: 'uncertain' };
  const result = await f.call('message-send', body);
  expect(result).toMatchObject({ saved: true, readAt: null, delivery: { status: 'unconfirmed' } });
  await f.call('message-send', body); expect(f.notify).toHaveBeenCalledOnce();
  const inbox = await f.call('message-receive', {}, 'receiver'); expect(inbox.messages[0].message).toBe(text);
});
it('reads and acknowledges the original while terminal receipt lookup is unavailable', async () => {
  const f = fixture();
  const entry = { aiToolId: 'codex' };
  f.service.context = () => ({ entry, conversationId: 'conversation' });
  f.service.prepare = async () => ({ ready: false, reason: 'composer-or-runtime-not-ready' });
  const queued = await f.call('message-send', { sessionId: 'receiver', message: text, requestKey: 'busy-composer' });
  expect(queued).toMatchObject({ saved: true, delivery: { status: 'queued' } });
  f.receipt.mockReset().mockImplementation(() => new Promise(() => {}));
  const inbox = await f.call('message-receive', { messageId: queued.messageId }, 'receiver');
  expect(inbox.messages[0]).toMatchObject({ message: text, readAt: 1000 });
  expect(f.receipt).not.toHaveBeenCalled();
  expect(f.notify).not.toHaveBeenCalled();
});
it.each(['codex', 'claude'])('durably queues busy %s input, resumes in order, and preserves original text without replay', async aiToolId => {
  const f = fixture(), entry = { aiToolId, startedAt: 1 }; let clock = 1000, ready = false;
  f.agents[1].aiToolId = aiToolId; f.service.now = () => clock;
  f.service.context = () => ({ entry, conversationId: 'conversation' });
  f.service.prepare = async () => ({ ready, reason: 'turn-working' });
  f.service.receipt = async () => null;
  const one = await f.call('message-send', { sessionId: 'receiver', message: text, requestKey: 'queue-1', waitMs: 0 });
  const two = await f.call('message-send', { sessionId: 'receiver', message: 'second', requestKey: 'queue-2', waitMs: 0 });
  expect(one.delivery.status).toBe('queued'); expect(two.delivery.status).toBe('queued'); expect(f.notify).not.toHaveBeenCalled();
  const restored = new SessionMessages({ ...f.options, context: f.service.context, now: () => clock, prepare: f.service.prepare, receipt: async () => null });
  ready = true; clock = 10000; await restored.poll();
  expect(f.notify).toHaveBeenCalledOnce(); expect(f.notify.mock.calls[0][1].message).toContain(one.messageId);
  await restored.poll(); expect(f.notify).toHaveBeenCalledTimes(2); expect(f.notify.mock.calls[1][1].message).toContain(two.messageId);
  await restored.poll(); expect(f.notify).toHaveBeenCalledTimes(2);
  const inbox = await restored.receive('receiver', { messageId: one.messageId }); expect(inbox.messages[0].message).toBe(text);
  expect(restored.notice(inbox.messages[0])).toMatchObject({ readAt: clock, savedAt: 1000, isMessage: true });
});
it('retries only definite non-input failures with backoff and never replays unknown outcomes after restart', async () => {
  const f = fixture(); let clock = 1000;
  f.service.now = () => clock; f.service.receipt = async () => null;
  f.notify.mockRejectedValueOnce(Object.assign(Error('capacity temporarily full'), { statusCode: 503, nothingSent: true, code: 'DELIVERY_HISTORY_FULL' }));
  const body = { sessionId: 'receiver', message: text, requestKey: 'retry-safe', waitMs: 0 };
  expect((await f.call('message-send', body)).delivery).toMatchObject({ status: 'queued', reason: 'DELIVERY_HISTORY_FULL' });
  await f.service.poll(); expect(f.notify).toHaveBeenCalledOnce();
  clock = 10000; await Promise.all([f.service.poll(), f.call('message-send', body)]); expect(f.notify).toHaveBeenCalledTimes(2);
  f.notify.mockRejectedValueOnce(Error('paste may have happened'));
  expect((await f.call('message-send', { ...body, requestKey: 'uncertain' })).delivery.status).toBe('unconfirmed');
  const restored = new SessionMessages({ ...f.options, now: () => 99999, receipt: async () => null });
  await restored.poll(); expect(f.notify).toHaveBeenCalledTimes(3);
  expect((await restored.list('sender'))[0].delivery.status).toBe('unconfirmed');
});
it.each([true, false])('waits for a routed account cooldown and submits the same handoff once (active: %s)', async active => {
  const f = fixture(), entry = { id: 'receiver', aiToolId: 'codex', startedAt: 1, poolRouted: true };
  const retryAt = 121_000;
  let now = 1000;
  if (!active) f.active.delete('receiver');
  f.service.now = () => now;
  f.service.context = id => f.active.has(id) ? { entry: id === 'receiver' ? entry : {}, conversationId: 'conversation' } : null;
  const accountBlock = () => now < retryAt ? { reason: 'rate-limited', retryAt } : null;
  const readiness = new SessionReadiness({ context: f.service.context,
    read: async () => ({ sessionId: 'conversation', lifecycle: 'done' }),
    freshRead: () => null, ready: () => true, deliveryBlock: accountBlock });
  f.service.prepare = (id, { waitMs, context }) => readiness.waitForReady(id, waitMs, context);
  f.service.startBlocker = accountBlock;
  f.service.start = vi.fn(async id => { f.active.add(id); return { active: true, started: true }; });
  const body = { sessionId: 'receiver', message: text, requestKey: 'rate-limit-queue', waitMs: 0, startIfOffline: !active };
  const waiting = await f.call('message-send', body);
  expect(waiting.delivery).toMatchObject({ status: 'queued', reason: 'rate-limited', nextAttemptAt: retryAt, retryAt });
  now = retryAt - 1;
  await f.service.poll();
  expect(f.service.start).not.toHaveBeenCalled();
  expect(f.notify).not.toHaveBeenCalled();
  now = retryAt;
  await f.service.poll();
  const done = await f.call('message-send', body);
  expect(done.messageId).toBe(waiting.messageId);
  expect(done.delivery.status).toBe('started');
  await f.service.poll();
  expect(f.service.start).toHaveBeenCalledTimes(active ? 0 : 1);
  expect(f.notify).toHaveBeenCalledOnce();
});
it('uses the same native delivery key for a definite non-input retry and never executes it twice', async () => {
  const f = fixture(), entry = { id: 'receiver', aiToolId: 'codex', startedAt: 1, lastInputAt: 1 }; let clock = 1000, writes = 0;
  const contexts = { sender: { entry: {} }, receiver: { entry, conversationId: 'conversation' } };
  const native = new SessionDeliveries({ file: path.join(f.root, 'native.json'), context: id => contexts[id], now: () => clock,
    read: async () => ({ sessionId: 'conversation', lifecycle: 'done', turn: { id: 'prior' } }), ready: () => true,
    submit: async () => { writes++; return writes > 1; } });
  f.service.context = id => contexts[id]; f.service.now = () => clock;
  f.service.notify = (agentId, body) => native.handle({ action: 'send', agentId, body, retryNotSent: true });
  f.service.receipt = (agentId, requestKey) => native.handle({ action: 'delivery', agentId, body: { requestKey, waitMs: 0 } });
  const body = { sessionId: 'receiver', expectedConversationId: 'conversation', message: text, requestKey: 'native-retry', waitMs: 0 };
  expect((await f.call('message-send', body)).delivery).toMatchObject({ status: 'queued', reason: 'not-sent' });
  clock = 10000; await Promise.all([f.service.poll(), f.call('message-send', body)]);
  expect(writes).toBe(2); expect(native.records.size).toBe(1);
  expect((await f.call('message-send', body)).delivery.status).toBe('sent');
  clock = 99999; await f.service.poll(); expect(writes).toBe(2);
});
it('bounds automatic non-input retries and resumes only on an explicit same-key call after recovery', async () => {
  const f = fixture(); let clock = 1000;
  f.service.now = () => clock; f.service.receipt = async () => null;
  f.notify.mockRejectedValue(Object.assign(Error('temporary failure before input'), { statusCode: 503, nothingSent: true }));
  const body = { sessionId: 'receiver', message: text, requestKey: 'bounded', waitMs: 0 };
  await f.call('message-send', body);
  for (let i = 0; i < 6; i++) { clock += 100000; await f.service.poll(); }
  expect(f.notify).toHaveBeenCalledTimes(5); expect(f.service.records[0].delivery.status).toBe('notification-error');
  f.notify.mockResolvedValue({ status: 'started' });
  await f.call('message-send', body); await f.call('message-send', body);
  expect(f.notify).toHaveBeenCalledTimes(6); expect(f.service.records).toHaveLength(1);
});
it.each(['offline', 'missing-id', 'same-id', 'changed-id', 'changed-provider'])(
  'Claude to Claude: rechecks an unsent handoff when restart overlaps readiness (%s)', async change => {
    const f = fixture();
    f.agents[0].aiToolId = f.agents[1].aiToolId = 'claude';
    const replacement = { aiToolId: change === 'changed-provider' ? 'codex' : 'claude', startedAt: 2 };
    let receiver = { entry: { aiToolId: 'claude', startedAt: 1 }, conversationId: 'original' };
    f.service.context = () => receiver;
    const read = vi.fn(async () => ({ sessionId: 'original', lifecycle: 'idle' }));
    read.mockImplementationOnce(async () => {
      receiver = change === 'offline' ? null : { entry: replacement,
        conversationId: change === 'missing-id' ? null : change === 'changed-id' ? 'different' : 'original' };
      return { sessionId: 'original', lifecycle: 'idle' };
    });
    const readiness = new SessionReadiness({ context: f.service.context, read, freshRead: () => null, ready: () => true });
    f.service.prepare = (id, opts) => readiness.waitForReady(id, opts.waitMs, opts.context);
    const msg = { sessionId: 'receiver', expectedConversationId: 'original', requestKey: 'restart', message: text, waitMs: 0 };
    const saved = await f.call('message-send', msg);
    expect(f.notify).not.toHaveBeenCalled();
    if (change === 'changed-id' || change === 'changed-provider') {
      expect(saved.delivery).toMatchObject({ status: 'notification-error', nothingSent: true });
      await f.service.wake('receiver', [0]);
      expect(f.notify).not.toHaveBeenCalled();
      return;
    }
    expect(saved.delivery.status).toBe('queued');
    const list = await f.call('queue-list', { sessionId: 'receiver' });
    expect(list.messages.map(row => row.messageId)).toEqual([saved.messageId]);
    receiver = { entry: replacement, conversationId: null };
    await f.service.wake('receiver', [0]);
    expect(f.service.queueSummary('receiver').count).toBe(1);
    expect(f.notify).not.toHaveBeenCalled();
    receiver.conversationId = 'original';
    await Promise.all([f.service.wake('receiver', [0]), f.service.retryQueued(saved.messageId), f.service.poll()]);
    expect((await f.call('message-send', msg)).messageId).toBe(saved.messageId);
    expect(f.notify).toHaveBeenCalledExactlyOnceWith('sender', expect.objectContaining({
      expectedConversationId: 'original', message: expect.stringContaining(saved.messageId),
    }));
  });

it('Claude to Claude: never transfers a draft-clear request across a restart or replays uncertain writes', async () => {
  const f = fixture();
  f.agents[0].aiToolId = f.agents[1].aiToolId = 'claude';
  let entry = { aiToolId: 'claude', startedAt: 1 };
  f.service.context = () => ({ entry, conversationId: 'original' });
  f.service.prepare = vi.fn().mockImplementationOnce(async () => {
    entry = { aiToolId: 'claude', startedAt: 2 };
    return { ready: false, reason: 'composer-draft' };
  }).mockResolvedValueOnce({ ready: false, reason: 'composer-draft' }).mockResolvedValue({ ready: true });
  const msg = { sessionId: 'receiver', requestKey: 'draft-restart', message: text, waitMs: 0 };
  const saved = await f.call('message-send', { ...msg, replaceDraft: true });
  expect(saved.delivery).toMatchObject({ status: 'queued', reason: 'conversation-restoring' });
  await f.service.wake('receiver', [0]);
  expect(f.service.queueSummary('receiver').reason).toBe('composer-draft');
  expect(f.notify).not.toHaveBeenCalled();
  f.notify.mockRejectedValueOnce(Error('write outcome unknown'));
  await f.service.wake('receiver', [0]);
  expect(f.notify.mock.calls[0][1]).not.toHaveProperty('replaceDraft');
  expect(f.service.findRecord(saved.messageId).delivery.status).toBe('unconfirmed');
  entry = { aiToolId: 'claude', startedAt: 3 };
  await f.service.poll();
  await f.call('message-send', msg);
  expect(f.notify).toHaveBeenCalledOnce();
});

it('Claude to Claude: a restarting A does not block B, reorder the queue or duplicate parallel sends', async () => {
  const f = fixture();
  cleanups.push(() => f.service.close());
  const [a, b] = ['receiver', 'other'];
  const entries = new Map(f.agents.map(agent => {
    agent.aiToolId = 'claude';
    return [agent.id, { aiToolId: 'claude', startedAt: 1 }];
  }));
  f.service.context = id => ({ entry: entries.get(id), conversationId: 'conversation-' + id });
  f.service.receipt = async () => null;
  const paused = Promise.withResolvers(), resume = Promise.withResolvers();
  let first = true;
  f.service.prepare = async id => {
    if (id === a && first) {
      first = false;
      paused.resolve();
      await resume.promise;
    }
    return { ready: true };
  };
  const send = (sessionId, n) => f.call('message-send', { sessionId, message: text + n, requestKey: sessionId + n, waitMs: 0 });
  const head = send(a, 0);
  await paused.promise;
  const tail = await Promise.all(Array.from({ length: 15 }, (_, i) => send(a, i + 1)));
  const completed = await send(b, 0);
  expect(completed.delivery.status).toBe('started');
  entries.set(a, { aiToolId: 'claude', startedAt: 2 });
  resume.resolve();
  const work = [await head, ...tail];
  expect(f.service.queueSummary(a).count).toBe(work.length);
  for (const [i, item] of work.entries()) {
    await Promise.all([f.service.wake(a, [0]), f.service.poll(), f.service.retryQueued(item.messageId), send(a, i)]);
  }
  expect(f.service.queueSummary(a).count).toBe(0);
  const writes = f.notify.mock.calls.map(([, body]) => body);
  expect(writes.map(body => body.sessionId)).toEqual([b, ...work.map(() => a)]);
  expect(writes.map(body => body.requestKey)).toEqual([completed, ...work].map(item => 'text_' + item.messageId.replaceAll('-', '')));
});

it.each([
  ['branch', '──── Motion (Branch) ───────', '⏵⏵ auto mode on (shift+tab to cycle)'],
  ['multiline status', '───────────────────────────', [
    '  [Opus 5.6] | Motion_C | 1m',
    '  Context 5% | Usage Weekly 7%',
    '  1 CLAUDE.md | 3 MCPs | 10 hooks',
    '  ✓ ToolSearch x1 | ✓ acedia_inbox_list x1 | ✓ acedia_session_queue_list x1 | ✓ CronList x1',
    '  ⏵⏵ bypass permissions on (shift+tab to cycle)',
  ].join('\r\n')],
])('Claude to Claude: sends one terminal envelope, attaches the original text and requires a matching assistant turn (%s)', async (_, top, footer) => {
  const f = fixture(), filter = new TrackedTerminalFilter(12, 90);
  cleanups.push(() => { f.service.close(); filter.dispose(); });
  f.agents[0].aiToolId = f.agents[1].aiToolId = 'claude';
  const sender = { name: 'Animation_Worker', entry: { aiToolId: 'claude' }, conversationId: 'worker' };
  const receiver = { entry: { aiToolId: 'claude', startedAt: 1, filter, resumeContext: { sessionId: 'target' } }, conversationId: 'target' };
  const context = id => id === 'sender' ? sender : receiver;
  const transcript = { sessionId: 'target', lifecycle: 'working', turn: { id: 'prior' } };
  const read = async () => transcript;
  const ready = ({ entry }, opts) => !!opts?.resumedSession &&
    (deliveryComposerReady(entry) || opts.allowDraft && deliveryComposerHasDraft(entry));
  const readiness = new SessionReadiness({ context, read, freshRead: () => null, ready });
  const writes = [];
  let clock = 1000;
  const deliveries = new SessionDeliveries({ file: path.join(f.root, 'deliveries.json'), context, read, ready, now: () => clock,
    publish: value => f.service.applyReceipt(value),
    submit: (_id, _entry, message, isCurrent) => submitPtyMessage({ ptyProcess: { write: chunk => writes.push(chunk) },
      message, isCurrent, now: () => clock, wait: async ms => { clock += ms; } }) });
  cleanups.push(() => deliveries.dispose());
  f.service.context = context;
  f.service.now = () => clock;
  f.service.prepare = (id, opts) => readiness.waitForReady(id, opts.waitMs, opts.context);
  f.service.notify = (agentId, body) => deliveries.handle({ action: 'send', agentId, body, mailboxNotification: true, freshSession: true, retryNotSent: true });
  f.service.receipt = (agentId, requestKey) => deliveries.handle({ action: 'delivery', agentId, body: { requestKey, waitMs: 0 } });
  const paint = draft => filter.push('\x1b[2J\x1b[H' + top + '\r\n❯ ' + draft +
    '\r\n───────────────────────────\r\n' + footer + '\x1b[12;80H');
  const msg = { sessionId: 'receiver', requestKey: 'original', message: text, waitMs: 0 };
  paint('');
  const saved = await f.call('message-send', msg);
  expect(saved.delivery.reason).toBe('turn-working');
  transcript.lifecycle = 'idle';
  transcript.question = { id: 'approval' };
  await f.service.wake('receiver', [0]);
  expect(f.service.queueSummary('receiver').reason).toBe('question-pending');
  transcript.question = null;
  paint('대기열 확인해봐');
  await f.service.wake('receiver', [0]);
  expect(f.service.queueSummary('receiver').reason).toBe('composer-draft');
  expect(await f.call('inbox-list', {}, 'receiver')).toMatchObject({ total: 1, sessionQueue: { count: 1, held: 0 } });
  expect(f.service.findRecord(saved.messageId).readAt).toBeFalsy();
  expect(writes).toEqual([]);
  paint('');
  await Promise.all([f.service.wake('receiver', [0]), f.service.wake('receiver', [0])]);
  expect(writes).toEqual([expect.stringContaining(saved.messageId), '\r']);
  expect(f.service.findRecord(saved.messageId).delivery.status).toBe('sent');
  const receipt = deliveries.hookReceipt('receiver', writes[0], { conversationId: 'target' });
  expect(receipt.status).toBe('received');
  expect(f.service.attachment('receiver', receipt.requestKey, 'target')).toMatchObject({ messageId: saved.messageId, message: text });
  const user = { uuid: 'u1', type: 'user', timestamp: new Date(clock).toISOString(), message: { role: 'user', content: writes[0] } };
  const assistant = { uuid: 'a1', parentUuid: 'u1', type: 'assistant', timestamp: new Date(clock + 10).toISOString(),
    message: { role: 'assistant', id: 'reply' } };
  const started = claudeDeliveryEvidence([user, assistant].map(row => JSON.stringify(row)).join('\n'));
  deliveries.observe('receiver', receiver.entry, { ...transcript, deliveries: started.receipts });
  expect((await f.call('message-send', msg)).delivery.status).toBe('started');
  expect(writes).toHaveLength(2);
});

it('does not bypass drafts or questions and cancels a queued message if its pinned conversation changes', async () => {
  const f = fixture(), entry = { aiToolId: 'codex', startedAt: 1 }; let clock = 1000, conversationId = 'conversation';
  f.service.context = () => ({ entry, conversationId }); f.service.now = () => clock;
  f.service.prepare = async () => ({ ready: false, reason: 'question-pending' });
  f.service.receipt = async () => null;
  expect((await f.call('message-send', { sessionId: 'receiver', message: text, requestKey: 'question-queue', waitMs: 0 })).delivery.status).toBe('queued');
  clock = 10000; conversationId = 'different'; await f.service.poll();
  expect(f.notify).not.toHaveBeenCalled(); expect(f.service.records[0].delivery).toMatchObject({ status: 'notification-error', reason: 'session-or-conversation-changed', nothingSent: true });
});
it('pages without truncating Unicode bodies and rejects stale conversations, bad keys and cross-session sends', async () => {
  const f = fixture();
  for (const extra of [{ requestKey: ['bad'] }, { sessionId: 'sender' }, { expectedConversationId: 'old' }, { notify: 'false' }]) {
    await expect(f.call('message-send', { sessionId: 'receiver', message: text, requestKey: 'bad', ...extra })).rejects.toThrow();
  }
  const large = '한'.repeat(20000);
  for (let i = 0; i < 3; i++) await f.call('message-send', { sessionId: 'receiver', message: large, requestKey: 'large-' + i, notify: false });
  const first = await f.call('message-receive', {}, 'receiver'); expect(first.messages).toHaveLength(2); expect(first.hasMore).toBe(true);
  const next = await f.call('message-receive', { after: first.nextAfter }, 'receiver'); expect(next.messages).toHaveLength(1); expect(next.messages[0].message).toBe(large);
});
it('fails closed for corrupt stored content and after a persistence failure', async () => {
  const f = fixture(); await f.call('message-send', { sessionId: 'receiver', message: text, requestKey: 'one', notify: false });
  const records = JSON.parse(fs.readFileSync(f.options.file, 'utf8')); records[0].message = '변조'; fs.writeFileSync(f.options.file, JSON.stringify(records));
  expect(new SessionMessages(f.options).unavailable).toBe(true);
  const g = fixture(); fs.mkdirSync(g.options.file + '.tmp');
  await expect(g.call('message-send', { sessionId: 'receiver', message: text, requestKey: 'fail' })).rejects.toMatchObject({ statusCode: 503 });
  expect(g.notify).not.toHaveBeenCalled();
});
it('delivers a waiting message when the receiver is woken, and does not rewrite the store while it stays busy', async () => {
  const f = fixture(), entry = { aiToolId: 'codex', startedAt: 1 }; let ready = false;
  f.service.context = () => ({ entry, conversationId: 'conversation' });
  f.service.prepare = vi.fn(async () => ({ ready, reason: 'turn-working' }));
  f.service.receipt = async () => null; f.service.wait = async () => {};
  const queued = await f.call('message-send', { sessionId: 'receiver', message: text, requestKey: 'wake', waitMs: 0 });
  expect(queued.delivery).toMatchObject({ status: 'queued', reason: 'turn-working' });
  const save = vi.spyOn(f.service, 'save'), publish = vi.fn(); f.service.publish = publish;
  f.service.prepare.mockClear();
  await f.service.wake('receiver');
  expect(f.service.prepare).toHaveBeenCalledTimes(4);
  expect(save).not.toHaveBeenCalled(); expect(publish).not.toHaveBeenCalled(); expect(f.notify).not.toHaveBeenCalled();
  await f.service.poll(); expect(save).not.toHaveBeenCalled();
  ready = true;
  await Promise.all([f.service.wake('receiver'), f.service.wake('receiver')]);
  expect(f.notify).toHaveBeenCalledExactlyOnceWith('sender', expect.objectContaining({ sessionId: 'receiver', message: expect.stringContaining(queued.messageId) }));
  expect(f.service.records[0].delivery.status).toBe('started');
  await f.service.wake('receiver'); await f.service.wake('other');
  expect(f.notify).toHaveBeenCalledOnce();
});
it('attaches a short body to the prompt of the exact receiver and conversation being notified, and counts it as read', async () => {
  const f = fixture(); let release;
  f.notify.mockImplementation(() => new Promise(resolve => { release = resolve; }));
  const sending = f.call('message-send', { sessionId: 'receiver', message: text, requestKey: 'attach' });
  await vi.waitFor(() => expect(f.notify).toHaveBeenCalled());
  const record = f.service.records[0], notification = f.notify.mock.calls[0][1];
  expect(notification.message).toBe(sessionMessageNotification(record.messageId, { attached: true }));
  expect(notification.message).toMatch(/^[\x20-\x7e]+$/);
  expect(f.service.attachment('other', notification.requestKey, 'conversation')).toBeNull();
  expect(f.service.attachment('receiver', notification.requestKey, 'another-conversation')).toBeNull();
  expect(f.service.attachment('receiver', 'text_' + '0'.repeat(32), 'conversation')).toBeNull();
  expect(record.readAt).toBeNull();
  const attached = f.service.attachment('receiver', notification.requestKey, 'conversation');
  expect(attached).toMatchObject({ messageId: record.messageId, sourceId: 'sender', sourceName: '한글 관리자', message: text, bytes: Buffer.byteLength(text) });
  const context = attachedMessageContext(attached);
  expect(context).toContain(text); expect(context).toContain('sessionId sender'); expect(context).not.toContain('[Acedia handoff:');
  release({ deliveryId: 'notification', status: 'received', receivedAt: 1000 });
  expect(await sending).toMatchObject({ readAt: 1000, readVia: 'hook', bodyDelivery: 'attached', delivery: { status: 'received' }, hint: expect.stringContaining('finish your turn') });
  expect((await f.call('message-receive', {}, 'receiver')).messages).toEqual([]);
  expect((await f.call('message-receive', { messageId: record.messageId }, 'receiver')).messages[0].message).toBe(text);
  const restarted = new SessionMessages(f.options);
  expect(restarted.records[0]).toMatchObject({ readVia: 'hook', bodyDelivery: 'attached' });
});
it('keeps a long body in the inbox and types the plain reference for it', async () => {
  const f = fixture(), long = '가'.repeat(ATTACHED_BODY_MAX_CHARS + 1);
  const sent = await f.call('message-send', { sessionId: 'receiver', message: long, requestKey: 'long' });
  const notification = f.notify.mock.calls[0][1];
  expect(notification.message).toBe(sessionMessageNotification(sent.messageId));
  expect(sent.bodyDelivery).toBeUndefined();
  f.service.records[0].delivery = { status: 'sent' };
  expect(f.service.attachment('receiver', notification.requestKey, 'conversation')).toBeNull();
  expect(f.service.records[0].readAt).toBeNull();
});
it('follows pushed terminal receipts for the same sender and receiver without polling', async () => {
  const f = fixture(); f.service.receipt = async () => null;
  f.notify.mockResolvedValue({ deliveryId: 'd', status: 'received', receivedAt: 1000 });
  expect((await f.call('message-send', { sessionId: 'receiver', message: text, requestKey: 'push' })).delivery.status).toBe('received');
  const record = f.service.records[0], receipt = { requestKey: record.notificationKey, sourceId: 'sender', targetId: 'receiver', deliveryId: 'd' };
  f.service.applyReceipt({ ...receipt, sourceId: 'other', status: 'started', startedAt: 1100 });
  f.service.applyReceipt({ ...receipt, status: 'failed', reason: 'not-sent' });
  expect(record.delivery.status).toBe('received');
  f.service.applyReceipt({ ...receipt, status: 'started', startedAt: 1100, turnId: 'turn' });
  expect(record.delivery).toMatchObject({ status: 'started', startedAt: 1100, turnId: 'turn' });
  f.service.applyReceipt({ ...receipt, status: 'unconfirmed', reason: 'late' });
  expect(record.delivery.status).toBe('started');
  expect(JSON.parse(fs.readFileSync(f.options.file, 'utf8'))[0].delivery.status).toBe('started');
});
it('tells a session that finds its inbox empty to stop polling, and stops rechecking old uncertain receipts', async () => {
  const f = fixture(); let clock = 1000; f.service.now = () => clock;
  expect((await f.call('message-receive', {}, 'receiver')).hint).toMatch(/finish your turn/);
  expect(await f.call('message-receive', { direction: 'outbox' })).not.toHaveProperty('hint');
  f.notify.mockRejectedValue(Error('paste may have happened'));
  const uncertain = await f.call('message-send', { sessionId: 'receiver', message: text, requestKey: 'uncertain-age' });
  expect(uncertain.delivery.status).toBe('unconfirmed');
  expect(await f.call('message-receive', { messageId: uncertain.messageId, markRead: false }, 'receiver')).not.toHaveProperty('hint');
  f.service.receipt = vi.fn(async () => null);
  await f.service.poll(); expect(f.service.receipt).toHaveBeenCalledOnce();
  clock += 7 * 60 * 60 * 1000;
  await f.service.poll(); expect(f.service.receipt).toHaveBeenCalledOnce();
});

async function integration() {
  const f = fixture();
  const workspace = new WorkspaceManagement({ catalog: () => ({ projects: [{ id: 'p', name: 'Fixture', folder: f.root }], agents: f.agents }), isActive: id => f.active.has(id), messages: f.service });
  const hook = new HookService({ baseDir: path.join(f.root, 'hook'), workspaceProvider: request => workspace.handle(request) });
  await hook.start(); cleanups.push(() => new Promise(resolve => { hook.server.closeAllConnections(); hook.server.close(resolve); }));
  const headers = { authorization: 'Bearer ' + hook.token, 'x-acedia-agent-id': 'sender', 'content-type': 'application/json; charset=utf-8' };
  const base = `http://127.0.0.1:${hook.port}/integration/v1/workspace/messages`;
  const client = agentId => {
    const child = spawn(process.execPath, [fileURLToPath(new URL('./browser-mcp-server.mjs', import.meta.url))], { windowsHide: true,
      env: { ...process.env, MULTIAGENT_PORT: String(hook.port), MULTIAGENT_TOKEN: hook.token, MULTIAGENT_AGENT_ID: agentId,
        MULTIAGENT_RUNTIME_FILE: hook.infoPath, MULTIAGENT_RUNTIME_ID: hook.runtimeId }, stdio: ['pipe', 'pipe', 'ignore'] });
    cleanups.push(() => { child.stdin.end(); child.kill(); });
    child.stdout.setEncoding('utf8'); let buffer = '', next = 0; const pending = new Map();
    child.stdout.on('data', chunk => { buffer += chunk; let end; while ((end = buffer.indexOf('\n')) >= 0) { const row = JSON.parse(buffer.slice(0, end)); buffer = buffer.slice(end + 1); pending.get(row.id)?.(row.result); pending.delete(row.id); } });
    return (method, params = {}, split = false) => new Promise(resolve => {
      const id = ++next; pending.set(id, resolve); const bytes = Buffer.from(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
      if (split) { for (const byte of bytes) child.stdin.write(Buffer.from([byte])); } else child.stdin.write(bytes);
    });
  };
  return { ...f, hook, headers, base, client };
}
it('round-trips split UTF-8 through real stdio MCP and HTTP, rejects origins/auth and invalid UTF-8, and exposes read receipts', async () => {
  const f = await integration(), sender = f.client('sender'), receiver = f.client('receiver');
  await sender('initialize'); await receiver('initialize');
  expect((await sender('tools/list')).tools.map(t => t.name)).toContain('acedia_session_message_receive');
  for (const endpoint of ['send', 'receive', 'queue-list', 'queue-retry', 'queue-clear', 'queue-cancel']) {
    expect((await fetch(f.base + '/' + endpoint, { method: 'POST', body: '{}' })).status).toBe(401);
    expect((await fetch(f.base + '/' + endpoint, { method: 'POST', headers: { ...f.headers, origin: 'https://elsewhere.invalid' }, body: '{}' })).status).toBe(403);
    expect((await fetch(f.base + '/' + endpoint, { method: 'POST', headers: { ...f.headers, 'x-acedia-agent-id': 'inactive' }, body: '{}' })).status).toBe(409);
  }
  const bad = Buffer.concat([Buffer.from('{"x":"'), Buffer.from([0xff]), Buffer.from('"}')]);
  expect((await fetch(f.base + '/send', { method: 'POST', headers: f.headers, body: bad })).status).toBe(400);
  const sent = await sender('tools/call', { name: 'acedia_session_message_send', arguments: { sessionId: 'receiver', message: text, requestKey: 'unicode', notify: false, expectedSha256: hash(text) } }, true);
  expect(sent.isError).not.toBe(true); expect(sent.structuredContent.sha256).toBe(hash(text));
  const received = await receiver('tools/call', { name: 'acedia_session_message_receive', arguments: { messageId: sent.structuredContent.messageId } });
  expect(received.structuredContent.messages[0]).toMatchObject({ message: text, sha256: hash(text), readAt: 1000 });
  expect((await sender('tools/call', { name: 'acedia_session_message_receive', arguments: { direction: 'outbox' } })).structuredContent.messages[0].readAt).toBe(1000);
}, 15000);
it.runIf(process.platform === 'win32')('verifies Windows PowerShell callers against SHA-256 and explicit UTF-8 byte bodies', async () => {
  const f = await integration();
  const payload = { sessionId: 'receiver', requestKey: 'powershell', message: text, expectedSha256: hash(text), notify: false };
  const encoded = Buffer.from(JSON.stringify(payload)).toString('base64');
  const invoke = correct => new Promise((resolve, reject) => {
    const script = `[Console]::OutputEncoding=New-Object Text.UTF8Encoding($false);$json=[Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${encoded}'));$headers=@{Authorization='Bearer ${f.hook.token}';'x-acedia-agent-id'='sender'};try{$result=Invoke-RestMethod -Uri '${f.base}/send' -Method Post -Headers $headers -ContentType '${correct ? 'application/json; charset=utf-8' : 'application/json'}' -Body ${correct ? '([Text.Encoding]::UTF8.GetBytes($json))' : '$json'};@{status=200;sha256=$result.sha256}|ConvertTo-Json -Compress}catch{@{status=[int]$_.Exception.Response.StatusCode}|ConvertTo-Json -Compress}`;
    const child = spawn(path.join(process.env.SystemRoot || 'C:/Windows', 'System32/WindowsPowerShell/v1.0/powershell.exe'), ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')], { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let output = '', error = ''; child.stdout.setEncoding('utf8'); child.stderr.setEncoding('utf8'); child.stdout.on('data', c => { output += c; }); child.stderr.on('data', c => { error += c; });
    child.on('error', reject); child.on('exit', code => { try { if (code) throw Error(error); resolve(JSON.parse(output.trim())); } catch (e) { reject(e); } });
  });
  const legacy = await invoke(false), fixed = await invoke(true);
  expect(fixed).toEqual({ status: 200, sha256: hash(text) });
  expect((await f.call('message-receive', {}, 'receiver')).messages[0].message).toBe(text);
  console.log('POWERSHELL_SESSION_MESSAGE_UTF8', JSON.stringify({ legacyStatus: legacy.status, explicitUtf8Status: fixed.status, preserved: fixed.sha256 === hash(text) }));
}, 20000);

it('pins automatic native handoffs even while busy and keeps the original read-only', async () => {
  const f = fixture();
  f.options.context('receiver').entry.poolRouted = true;
  f.service.hasNativeChannel = (id, thread) => id === 'receiver' && thread === 'conversation';
  f.service.prepare = async () => ({ ready: false, reason: 'turn-working' });
  const body = { sessionId: 'receiver', message: text, requestKey: 'auto-busy', waitMs: 0 };
  const result = await f.call('message-send', body);
  expect(result.transport).toBe('native');
  expect(f.notify).not.toHaveBeenCalled();
  expect(f.service.notice(result)).toMatchObject({ messageId: result.messageId, transport: 'native' });
  expect(f.service.originalFor('other', result.messageId)).toBeNull();
  for (const id of ['sender', 'receiver']) expect(f.service.originalFor(id, result.messageId)).toBe(text);
  expect(f.service.findRecord(result.messageId).readAt).toBeNull();
  f.service.hasNativeChannel = () => false;
  f.service.prepare = async (_, options) => ({ ready: options.transport === 'native' });
  f.notify.mockResolvedValue({ status: 'unconfirmed', reason: 'timeout' });
  await f.service.wake('receiver', [0]);
  await f.call('message-send', body);
  expect(f.notify).toHaveBeenCalledTimes(1);
  expect(f.notify).toHaveBeenCalledWith('sender', expect.objectContaining({ transport: 'native', expectedConversationId: 'conversation' }));
});

it('uses the normal notification path without an eligible native channel', async () => {
  const f = fixture();
  f.options.context('receiver').entry.poolRouted = true;
  await f.call('message-send', { sessionId: 'receiver', message: text, requestKey: 'no-channel' });
  expect(f.notify).toHaveBeenCalledTimes(1);
  expect(f.notify.mock.calls[0][1].transport).toBeUndefined();
});

it('manages only the caller outgoing queue through stdio and the authenticated workspace', async () => {
  const f = await integration(), sender = f.client('sender');
  const tool = async (action, args) => (await sender('tools/call', { name: 'acedia_session_queue_' + action, arguments: args })).structuredContent;
  f.service.prepare = async () => ({ ready: false, reason: 'turn-working' });
  const sessionId = 'receiver';
  const save = (requestKey, from) => f.call('message-send', {sessionId, message:text, requestKey}, from);
  const a = await save('a'), b = await save('b'), foreign = await save('foreign','other');
  const page = await tool('list', {sessionId, limit:1});
  expect(page).toMatchObject({count:2, hasMore:true, through:a.sequence, messages:[{messageId:a.messageId,reason:'turn-working'}]});
  expect((await tool('list', {after:page.nextAfter})).messages[0].messageId).toBe(b.messageId);
  for (const action of ['queue-cancel','queue-retry'])
    await expect(f.call(action,{messageId:foreign.messageId})).rejects.toMatchObject({statusCode:404});
  await expect(f.call('queue-clear',{sessionId})).rejects.toMatchObject({statusCode:400});
  expect(await tool('cancel',{messageId:a.messageId})).toMatchObject({cleared:1});
  const {through} = await tool('list',{sessionId});
  const c = await save('c');
  expect(await tool('clear',{sessionId,through:c.sequence})).toMatchObject({cleared:2});
  expect((await f.call('queue-list',{},'other')).count).toBe(1);
  await f.call('queue-cancel',{messageId:foreign.messageId},'other');
  const d = await save('d');
  expect(await tool('clear',{sessionId,through})).toMatchObject({cleared:0});
  expect((await save('a')).messageId).toBe(a.messageId);
  f.service.prepare = async () => ({ready:true});
  expect(await tool('retry',{messageId:d.messageId})).toMatchObject({status:'started',messageId:d.messageId});
  expect(f.notify).toHaveBeenCalledTimes(1);
  expect((await tool('list',{})).count).toBe(0);
}, 15000);

it('offers a single backlog hint, then acknowledges only reviewed queued originals', async () => {
  const f = fixture();
  f.service.prepare = async () => ({ ready: false, reason: 'turn-working' });
  for (let i = 0; i < 4; i++)
    await f.call('message-send', { sessionId: 'receiver', requestKey: 'batch-' + i, message: text + i });
  f.service.prepare = async () => ({ ready: true });
  await f.service.wake('receiver', [0]);
  expect(f.notify).toHaveBeenCalledTimes(1);
  expect(f.notify.mock.calls[0][1].message).toContain('acedia_inbox_list');
  const inbox = (action, body) => f.call('inbox-' + action, body, 'receiver');
  const page = await inbox('list', { limit: 2 });
  expect(page).toMatchObject({ total: 3, hasMore: true, nextAfter: 3 });
  expect(page.groups[0].messages.map(m => m.sequence)).toEqual([2, 3]);
  expect((await inbox('list', { after: page.nextAfter })).groups[0].messages[0].sequence).toBe(4);
  await expect(inbox('ack-batch', { sequences: [2] })).rejects.toMatchObject({ statusCode: 409 });
  const batch = await inbox('read-batch', { sequences: [2, 3] });
  expect(batch.messages.map(m => m.message)).toEqual([text + 1, text + 2]);
  await expect(f.call('inbox-ack-batch', { sequences: [2] }, 'other')).rejects.toThrow();
  await expect(inbox('ack-batch', { sequences: [2, 4] })).rejects.toThrow();
  expect(f.service.queueSummary('receiver').count).toBe(3);
  await inbox('ack-batch', { sequences: [2, 3] });
  expect(f.service.queueSummary('receiver').count).toBe(1);
  expect(f.service.records[1]).toMatchObject({ message: text + 1, readAt: 1000, delivery: { status: 'inbox' } });
  expect(f.notify).toHaveBeenCalledTimes(1);
});

it('excludes held, expired, in-flight and mismatched conversations from batch reads', async () => {
  const f = fixture();
  f.service.prepare = async () => ({ ready: false, reason: 'turn-working' });
  for (let i = 0; i < 4; i++)
    await f.call('message-send', { sessionId: 'receiver', requestKey: 'guard-' + i, message: text });
  const [a, b, c, d] = f.service.records;
  a.held = true;
  b.createdAt -= 86400000;
  c.pinConversationId = 'another';
  f.service.inflight.set(d.messageId, Promise.resolve());
  const inbox = await f.call('inbox-list', {}, 'receiver');
  expect(inbox).toMatchObject({ total: 0, groups: [] });
  expect(inbox.sessionQueue).toEqual({ count: 4, held: 1 });
  expect(JSON.stringify(inbox)).not.toContain(c.messageId);
  await expect(f.call('inbox-read-batch', { sequences: [1, 2, 3, 4] }, 'receiver')).rejects.toThrow();
});

it('drains 214 handoffs in one notified turn when the receiver reviews the entire backlog', async () => {
  const f = fixture();
  f.service.prepare = async () => ({ ready: false, reason: 'turn-working' });
  for (let i = 1; i <= 214; i++)
    await f.call('message-send', { sessionId: 'receiver', requestKey: 'load-' + i, message: text + i });
  f.service.prepare = async () => ({ ready: true });
  await f.service.wake('receiver', [0]);
  let after = 0, batches = 0;
  const ids = [];
  for (;;) {
    const page = await f.call('inbox-list', { after }, 'receiver');
    ids.push(...page.groups.flatMap(g => g.messages.map(m => m.sequence)));
    if (!page.hasMore) break;
    expect(page.nextAfter).toBeGreaterThan(after);
    after = page.nextAfter;
  }
  expect(ids).toHaveLength(213);
  while (ids.length) {
    const sequences = ids.splice(0, 20);
    const batch = await f.call('inbox-read-batch', { sequences }, 'receiver');
    expect(batch.messages.map(m => m.message)).toEqual(sequences.map(seq => text + seq));
    await f.call('inbox-ack-batch', { sequences }, 'receiver');
    batches++;
  }
  expect(batches).toBe(11);
  await f.service.wake('receiver', [0]);
  expect(f.notify).toHaveBeenCalledTimes(1);
  expect(f.service.queueSummary('receiver').count).toBe(0);
  expect(f.service.records.filter(r => r.message === text + r.sequence)).toHaveLength(214);
}, 30000);
