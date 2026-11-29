import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import * as pty from 'node-pty';
import { AccountPool } from '../electron/services/account-pool.mjs';
import { ActiveQuestions } from '../electron/services/active-questions.mjs';
import { SessionDeliveries, codexDeliveryDraftReady, deliveryComposerReady } from '../electron/services/session-delivery.mjs';
import { SessionMessages } from '../electron/services/session-messages.mjs';
import { SessionReadiness } from '../electron/services/session-readiness.mjs';
import { WorkspaceManagement } from '../electron/services/workspace-management.mjs';
import { HookService } from '../electron/services/hook-service.mjs';
import { CodexScrollbackFilter } from '../electron/services/terminal-stream.mjs';
import { codexRetryPromptReady } from '../electron/services/codex-capacity-retry.mjs';
import { submitPtyMessage } from '../electron/services/pty-submit.mjs';
import { firstMessageSession, noteFirstMessageInput } from '../electron/services/session-first-message.mjs';
import { StartupAutomation, startupPrompt } from '../electron/services/startup-automation.mjs';
import { TaskOrchestration } from '../electron/services/task-orchestration.mjs';

// Installed native Codex, fake credentials, isolated profile and loopback model
// fixtures only. This never sends work to a user's existing session/account.
const binary = process.env.ACEDIA_CODEX_BINARY;
const messageApi = process.env.ACEDIA_SESSION_MESSAGE_API === '1';
const firstMessage = process.env.ACEDIA_DELIVERY_FIRST_MESSAGE === '1';
const immediate = process.env.ACEDIA_DELIVERY_IMMEDIATE === '1';
assert.ok(!immediate || firstMessage, 'Immediate notification fixture requires a first launch.');
assert.ok(!firstMessage || messageApi, 'First-message fixture uses the Unicode mailbox API.');
assert.ok(binary && path.isAbsolute(binary) && fs.existsSync(binary), 'Set ACEDIA_CODEX_BINARY to the installed Codex executable.');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'acedia-delivery-cli-'));
const home = path.join(root, 'cli'); fs.mkdirSync(home);
const projectFolder=firstMessage?path.join(root,'registered-project'):root;
const workingFolder=firstMessage?path.join(root,'dedicated-folder'):root;
if(firstMessage){
  fs.mkdirSync(projectFolder);fs.mkdirSync(workingFolder);
  fs.mkdirSync(path.join(workingFolder,'.codex'));
  fs.writeFileSync(path.join(workingFolder,'.codex/config.toml'),'[features]\nhooks=false\n');
}
fs.writeFileSync(path.join(home, 'config.toml'), firstMessage?'[windows]\nsandbox="unelevated"\n':`[projects.${JSON.stringify(root)}]\ntrust_level="trusted"\n`);
const catalog = () => ({ projects: [{ id: 'p', name: 'Fixture', folder: projectFolder }], agents: [{ id: 'caller', name: '한글 관리자', projectId: 'p', aiToolId: 'codex' }, { id: 'target', name: '수신자', folder:workingFolder, projectId: 'p', aiToolId: 'codex', sessionHierarchy:{createdById:'caller'} }] });
const calls = [], updates = [];
let terminal, service, hook, mcp, transcript, conversationId, polling, startupPolicy, confirmStartup;
const safeStorage = { isEncryptionAvailable: () => true, encryptString: s => Buffer.from(s), decryptString: b => b.toString() };
const pool = new AccountPool(path.join(root, 'pool'), { legacyModelProxy: true, port: 0, safeStorage, fetchImpl: async (url, options) => {
  if (url.includes('/models')) return new Response('{"models":[]}', { headers: { 'content-type': 'application/json' } });
  const request = JSON.parse(options.body); calls.push(request);
  const item = { id: 'msg_fixture', type: 'message', role: 'assistant', status: 'completed', content: [{ type: 'output_text', text: 'SESSION_DELIVERY_FIXTURE_OK', annotations: [] }] };
  const response = { id: 'resp_fixture', object: 'response', created_at: Math.floor(Date.now()/1000), status: 'completed', model: request.model, output: [item], usage: { input_tokens: 10, output_tokens: 5, total_tokens: 15 } };
  const events = [{ type: 'response.created', response: { ...response, status: 'in_progress', output: [] } },
    { type: 'response.output_item.added', output_index: 0, item: { ...item, status: 'in_progress' } },
    { type: 'response.output_item.done', output_index: 0, item }, { type: 'response.completed', response }];
  return new Response(events.map(e => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join(''), { headers: { 'content-type': 'text/event-stream' } });
} });
const cols = messageApi ? 96 : 140;
let filter = new CodexScrollbackFilter(34, cols);
let transcriptResolutions = 0;
const questions = new ActiveQuestions({ resolveTranscript: ({ root: scopedRoot, tool, sessionId }) => {
  transcriptResolutions++;
  return tool === 'codex' && scopedRoot === path.join(home, 'sessions') && transcript?.includes(sessionId) ? transcript : null;
} });
const wait = delay => new Promise(resolve => setTimeout(resolve, delay));
const waitFor = async (condition, label) => {
  const end = Date.now() + 30000;
  while (Date.now() < end) { if (await condition()) return; await wait(100); }
  const buffer = filter.shadow.buffer.active, line = buffer.getLine(buffer.baseY + buffer.cursorY);
  const cells = Array.from({ length: 32 }, (_, i) => { const c = line?.getCell(i); return c ? { chars: c.getChars(), color: c.getFgColor(), palette: c.isFgPalette(), rgb: c.isFgRGB(), dim: c.isDim() } : null; });
  throw new Error(`Timed out: ${label}\n${filter.viewportText()}\nCursor: ${buffer.cursorX},${buffer.cursorY}\n${JSON.stringify(cells)}`);
};
try {
  const a = pool.account(pool.create('local fixture'));
  a.auth = pool.seal(JSON.stringify({ tokens: { access_token: 'x.' + Buffer.from(JSON.stringify({ exp: Date.now()/1000 + 3600 })).toString('base64url') + '.x', refresh_token: 'fixture', account_id: 'fixture' } }));
  a.status = 'ready'; pool.update(a.id, true); await pool.setEnabled(true);
  const launch = await pool.launch('target');
  const env = { ...process.env, CODEX_HOME: home, ...launch.env, TERM: 'xterm-256color', COLORTERM: 'truecolor' };
  for (const key of Object.keys(env)) if (/^(OPENAI_API_KEY|CODEX_API_KEY|CODEX_ACCESS_TOKEN)$/i.test(key)) delete env[key];
  terminal = pty.spawn(binary, ['--no-alt-screen', '-m', 'gpt-6.1-sol', ...launch.args, '-c', 'model_reasoning_effort="high"',
    '-c', 'features.daemon_auto_start=false', '-c', 'features.hooks=false', '-c', 'features.plugins=false', '-c', 'analytics.enabled=false'],
    { cwd: workingFolder, env, cols, rows: 34, name: 'xterm-256color', useConpty: true });
  const entry = { id: 'target', cwd:workingFolder, aiToolId: 'codex', startedAt: Date.now(), lastInputAt: 0, process: terminal, filter }, caller = {};
  terminal.onData(data => { if (data.includes('\x1b[6n')) terminal.write('\x1b[1;1R'); filter.push(data); });
  const read = async () => {
    if(firstMessage&&!calls.length)return null; // Host has no published conversation identity before the first prompt.
    if (!transcript) {
      const folder = path.join(home, 'sessions'); if (!fs.existsSync(folder)) return null;
      const file = fs.readdirSync(folder, { recursive: true }).find(file => file.endsWith('.jsonl')); if (!file) return null;
      transcript = path.join(folder, file); conversationId = path.basename(file).match(/[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}/i)?.[0];
    }
    // Hooks are disabled: simulate a resumed background session whose catalog
    // knows the conversation ID but has never populated the hook path map.
    return questions.read({ id: entry.id, tool: 'codex', root: path.join(home, 'sessions'), sessionId: conversationId, startedAt: entry.startedAt });
  };
  if(firstMessage){
    await waitFor(()=>startupPrompt(entry)?.startupKind==='folder-trust','initial native folder trust');
    const policy=new TaskOrchestration({file:path.join(root,'trust-policy.json'),catalog}); startupPolicy=policy;
    const writes=[];
    try{
      assert.equal(policy.startupTrustRoot('target'),process.platform==='win32'?workingFolder.toLowerCase():workingFolder);
      const automation=new StartupAutomation({entry:()=>entry,allowedRoot:id=>policy.startupTrustRoot(id),write:(_id,key)=>{writes.push(key);noteFirstMessageInput(entry,key);terminal.write(key);}});
      const confirm=()=>{
        assert.equal(automation.check('target'),true);assert.equal(automation.check('target'),false);assert.deepEqual(writes,['\r']);
        policy.close(); startupPolicy=null;
        console.log('SESSION_MESSAGE_NATIVE_EXTERNAL_FOLDER_TRUST_ONCE_OK');
      };
      if(immediate) confirmStartup=confirm; else confirm();
    }finally{if(!immediate)policy.close();}
  }
  if(!immediate) await waitFor(() => codexRetryPromptReady(filter.viewportText()), 'initial composer');
  if(!firstMessage){
    const message = 'Remember ORIGINAL_CONTEXT_MARKER. Reply SESSION_DELIVERY_FIXTURE_OK. Do not call tools.';
    await submitPtyMessage({ ptyProcess: terminal, message, draftReady: () => codexDeliveryDraftReady(entry, message) });
    await waitFor(async () => (await read())?.turn?.status === 'done' && deliveryComposerReady(entry), 'completed native composer');
  }else{assert.equal(calls.length,0);assert.equal(conversationId,undefined);}
  if (process.env.ACEDIA_DELIVERY_RESUME === '1') {
    const stopped = new Promise(resolve => terminal.onExit(resolve)); terminal.kill(); await stopped;
    filter.dispose(); filter = new CodexScrollbackFilter(34, cols);
    terminal = pty.spawn(binary, ['resume', conversationId, '--cd', root, '--no-alt-screen', '-m', 'gpt-6.1-sol', ...launch.args,
      '-c', 'model_reasoning_effort="high"', '-c', 'features.daemon_auto_start=false', '-c', 'features.hooks=false',
      '-c', 'features.plugins=false', '-c', 'analytics.enabled=false'],
      { cwd: root, env, cols, rows: 34, name: 'xterm-256color', useConpty: true });
    Object.assign(entry, { process: terminal, filter, startedAt: Date.now(), lastInputAt: 0 });
    terminal.onData(data => { if (data.includes('\x1b[6n')) terminal.write('\x1b[1;1R'); filter.push(data); });
    await waitFor(() => codexRetryPromptReady(filter.viewportText()), 'resumed native composer');
    await waitFor(async () => (await read())?.lifecycle === 'idle' && deliveryComposerReady(entry), 'resumed account-scoped transcript and empty composer');
    console.log('RESUMED_DELIVERY_READINESS', JSON.stringify({ composer: deliveryComposerReady(entry), transcript: await read() }));
  }
  let submissions = 0;
  const options = { file: path.join(root, '한글 사용자 #100%', 'deliveries.json'), read,
    freshRead:()=>firstMessageSession({entry,agent:catalog().agents[1],conversationId:conversationId??null}),
    context: id => id === 'caller' ? { entry: caller, name: '한글 관리자', projectName: 'Fixture' }
      : id === 'target' ? { entry, name: 'UI', conversationId:conversationId??null } : null,
    ready: () => deliveryComposerReady(entry), publish: payload => updates.push(payload),
    submit: (_id, _entry, message, isCurrent, draftReady) => {
      submissions++;
      entry.firstMessageSubmitted = true;
      return submitPtyMessage({ ptyProcess: terminal, message, isCurrent, draftReady, forceBracketedPaste: !!draftReady });
    } };
  service = new SessionDeliveries(options);
  const readiness = new SessionReadiness({ context: options.context, read, freshRead: options.freshRead, ready: options.ready });
  let busy = false;
  polling = setInterval(async () => {
    if (busy) return; busy = true;
    try { service.poll(); const result = await read(); if (result) service.observe(entry.id, entry, result); } finally { busy = false; }
  }, 100);
  const messageOptions = { file: path.join(root, 'session-messages.json'), sessionFor: id => catalog().agents.find(a => a.id === id), context: options.context,
    prepare: async (id, { waitMs, context }) => {
      const awaitingTrust = immediate && Boolean(confirmStartup);
      if (awaitingTrust) {
        assert.equal((await readiness.inspect(id)).phase,'folder-trust');
        const confirm=confirmStartup;confirmStartup=null;setTimeout(confirm,100);
      }
      const status=await readiness.waitForReady(id,waitMs,context);
      if (awaitingTrust) {assert.equal(status.firstMessageReady,true);console.log('SESSION_MESSAGE_WAITED_FOR_NATIVE_STARTUP_BEFORE_NOTIFY_OK');}
      return status;
    },
    notify: (agentId, body) => service.handle({ action: 'send', agentId, body, mailboxNotification: true, freshSession:true }),
    receipt: (agentId, requestKey) => service.handle({ action: 'delivery', agentId, body: { requestKey, waitMs: 0 } }) };
  const messages = new SessionMessages(messageOptions);
  const workspace = new WorkspaceManagement({ catalog: () => ({ projects: [{ id: 'p', name: 'Fixture', folder: root }],
    agents: [{ id: 'caller', name: 'ProjectWitch', projectId: 'p', aiToolId: 'codex' }, { id: 'target', name: 'UI', projectId: 'p', aiToolId: 'codex' }] }),
    isActive: id => ['caller', 'target'].includes(id), deliveries: service, messages, sessionState: id => ({ conversationId: id === 'target' ? conversationId??null : null }) });
  hook = new HookService({ baseDir: path.join(root, 'hook'), workspaceProvider: request => workspace.handle(request) }); await hook.start();
  mcp = spawn(process.execPath, [path.resolve(import.meta.dirname, '../electron/services/browser-mcp-server.mjs')], { windowsHide: true,
    env: { ...process.env, MULTIAGENT_PORT: String(hook.port), MULTIAGENT_TOKEN: hook.token, MULTIAGENT_AGENT_ID: 'caller',
      MULTIAGENT_RUNTIME_FILE: hook.infoPath, MULTIAGENT_RUNTIME_ID: hook.runtimeId }, stdio: ['pipe', 'pipe', 'ignore'] });
  let nextId = 0, buffer = ''; const pending = new Map();
  mcp.stdout.on('data', chunk => { buffer += chunk; let newline;
    while ((newline = buffer.indexOf('\n')) >= 0) { const message = JSON.parse(buffer.slice(0, newline)); buffer = buffer.slice(newline + 1); pending.get(message.id)?.(message.result); pending.delete(message.id); }
  });
  const rpc = (method, params = {}) => new Promise((resolve, reject) => {
    const id = ++nextId, timer = setTimeout(() => { pending.delete(id); reject(Error('MCP response timeout')); }, 15000);
    pending.set(id, result => { clearTimeout(timer); resolve(result); }); mcp.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
  });
  await rpc('initialize');
  assert.ok((await rpc('tools/list')).tools.some(t => t.name === 'acedia_session_send'));
  const listed = await rpc('tools/call', { name: 'acedia_projects' }); assert.equal(listed.structuredContent.sessions[1].conversationId, conversationId??null);
  if (messageApi) {
    const message = '한글 작업 지시: 전용 폴더의 문서를 확인해 주세요. 🚀\n\t들여쓰기·따옴표·여러 줄도 그대로 보존합니다.';
    const body = { sessionId: 'target', message, requestKey: 'native-utf8-1', waitMs: 10000 };
    const sent = await rpc('tools/call', { name: 'acedia_session_message_send', arguments: body });
    assert.ok(!sent.isError, JSON.stringify(sent)); let stored = sent.structuredContent;
    if(firstMessage&&stored.delivery.status!=='started'){
      console.log('FIRST_MESSAGE_INITIAL_RECEIPT',JSON.stringify({stored,evidence:await read(),updates,calls:calls.length,screen:filter.viewportText()}));
      await waitFor(async()=>{const response=await rpc('tools/call',{name:'acedia_session_message_send',arguments:{...body,waitMs:0}});assert.ok(!response.isError,JSON.stringify(response));stored=response.structuredContent;return stored.delivery.status==='started';},'first notification exact started receipt');
    }
    assert.equal(stored.saved, true); assert.equal(stored.delivery.status, 'started'); assert.equal(stored.readAt, null);
    if(firstMessage){assert.ok(stored.delivery.conversationId);assert.ok(stored.delivery.turnId);console.log('SESSION_MESSAGE_NATIVE_FIRST_CONVERSATION_BOUND_TO_EXACT_NOTIFICATION_OK');}
    await waitFor(async () => (await read())?.turn?.status === 'done', 'completed mailbox notification turn');
    const userRows = fs.readFileSync(transcript, 'utf8').split('\n').flatMap(line => { try { const r = JSON.parse(line); return r.type === 'response_item' && r.payload?.role === 'user' ? r.payload.content.map(c => c.text || '') : []; } catch { return []; } });
    const reference = userRows.find(value => value.includes(stored.messageId));
    assert.ok(reference); assert.ok(reference.includes(' From: Fixture / session caller | Acedia session message '));
    assert.match(reference, /^[\x20-\x7e]+$/);
    assert.equal(stored.delivery.notificationFrom, 'Fixture / 한글 관리자');
    const headers = { authorization: 'Bearer ' + hook.token, 'x-acedia-agent-id': 'target', 'content-type': 'application/json; charset=utf-8' };
    const response = await fetch(`http://127.0.0.1:${hook.port}/integration/v1/workspace/messages/receive`, { method: 'POST', headers, body: JSON.stringify({ messageId: stored.messageId, includeBase64: true }) });
    assert.equal(response.status, 200); const original = (await response.json()).messages[0];
    assert.equal(original.message, message); assert.equal(Buffer.from(original.messageBase64, 'base64').toString('utf8'), message); assert.ok(original.readAt);
    const again = await rpc('tools/call', { name: 'acedia_session_message_send', arguments: body });
    assert.equal(again.structuredContent.messageId, stored.messageId); assert.ok(again.structuredContent.readAt);
    await new SessionMessages(messageOptions).handle({ action: 'message-send', agentId: 'caller', body });
    assert.equal(submissions, 1, 'Message replay submitted a second terminal notification');
    const reply = await fetch(`http://127.0.0.1:${hook.port}/integration/v1/workspace/messages/send`, { method: 'POST', headers, body: JSON.stringify({ sessionId: 'caller', message: '한글 답장도 정상입니다.', replyTo: stored.messageId, requestKey: 'reply-native', notify: false }) });
    assert.equal(reply.status, 200);
    const inbox = await rpc('tools/call', { name: 'acedia_session_message_receive', arguments: {} });
    assert.equal(inbox.structuredContent.messages[0].message, '한글 답장도 정상입니다.');
    console.log('SESSION_MESSAGE_REAL_CODEX_NAMED_NOTIFICATION_UTF8_INBOX_READ_REPLY_AND_NO_REPLAY_OK');
    await waitFor(() => deliveryComposerReady(entry), 'empty composer before testing the preserved draft');
    const draft = 'preserve my input';
    terminal.write(draft);
    await waitFor(() => filter.viewportText().includes(draft) && !deliveryComposerReady(entry), 'unsubmitted draft');
    const queued = await rpc('tools/call', { name: 'acedia_session_message_send', arguments: { ...body, requestKey: 'draft-present', waitMs: 0 } });
    assert.equal(queued.structuredContent.saved, true);
    assert.equal(queued.structuredContent.delivery.status, 'queued');
    const queuedResponse = await fetch(`http://127.0.0.1:${hook.port}/integration/v1/workspace/messages/receive`, { method: 'POST', headers,
      body: JSON.stringify({ messageId: queued.structuredContent.messageId }) });
    assert.equal(queuedResponse.status, 200);
    assert.equal((await queuedResponse.json()).messages[0].message, message);
    assert.equal(submissions, 1);
    assert.ok(filter.viewportText().includes(draft));
    console.log('SESSION_MESSAGE_REAL_CODEX_READS_API_INBOX_WITH_UNSUBMITTED_DRAFT_OK');
  } else {
  const message = '노드 선택 UI 초안: 인벤토리·캐릭터·지도 A02 → 확인! 🚀\n1~3개 후보, 준비 중/실패 상태를 HTML로 보여 주세요. 원래 작업 문맥을 유지해 주세요.';
  const body = { sessionId: 'target', expectedConversationId: conversationId, message, requestKey: 'node-ui-1', waitMs: 10000 };
  assert.equal((await rpc('tools/call', { name: 'acedia_session_send', arguments: { ...body, message: 'tab\tinput', requestKey: 'invalid-tab' } })).isError, true);
  const sent = await rpc('tools/call', { name: 'acedia_session_send', arguments: body });
  assert.ok(!sent.isError, JSON.stringify(sent)); const receipt = sent.structuredContent;
  if (receipt.status !== 'started') {
    console.log('DELIVERY_DIAGNOSTIC', JSON.stringify({ receipt, evidence: await read(), updates, screen: filter.viewportText(),
      userMessages: fs.readFileSync(transcript, 'utf8').split('\n').flatMap(line => { try { const r = JSON.parse(line); return r.type === 'response_item' && r.payload?.type === 'message' && r.payload.role === 'user' ? [r.payload.content] : []; } catch { return []; } }).slice(-2) }));
  }
  assert.equal(receipt.status, 'started'); assert.ok(receipt.sentAt && receipt.receivedAt && receipt.startedAt && receipt.turnId);
  await waitFor(async () => (await read())?.turn?.status === 'done', 'completed handoff task');
  const generations = () => calls.filter(c => !JSON.stringify(c.input).includes('Generate a concise, single-line task title'));
  const last = generations().at(-1);
  assert.ok(last.input.some(item => JSON.stringify(item).includes('ORIGINAL_CONTEXT_MARKER')));
  const wire = last.input.filter(item => item.role === 'user').flatMap(item => item.content).map(c => c.text)
    .find(value => value?.startsWith(`[Acedia handoff: ${receipt.deliveryId}]`));
  assert.match(wire, /^[\x20-\x7e]+$/);
  const file = fileURLToPath(wire.match(/file:\/\/\/\S+$/)[0]);
  assert.deepEqual(fs.readFileSync(file), Buffer.from(`[Acedia handoff: ${receipt.deliveryId}]\nFrom: Fixture / 한글 관리자\n\n${message}`, 'utf8'));
  const count = generations().length;
  const again = await rpc('tools/call', { name: 'acedia_session_send', arguments: body });
  assert.equal(again.structuredContent.deliveryId, receipt.deliveryId); assert.equal(again.structuredContent.status, 'started');
  assert.equal((await rpc('tools/call', { name: 'acedia_session_delivery', arguments: { requestKey: 'node-ui-1' } })).structuredContent.status, 'started');
  const restarted = new SessionDeliveries(options); assert.equal((await restarted.handle({ action: 'send', agentId: 'caller', body })).deliveryId, receipt.deliveryId);
  await wait(800); assert.equal(generations().length, count);
  assert.ok(generations().every(c => c.model === 'gpt-6.1-sol' && c.reasoning.effort === 'high'));
  assert.ok(updates.some(u => u.status === 'received')); assert.ok(updates.some(u => u.status === 'started'));
  assert.ok(transcriptResolutions > 0);
  console.log('SESSION_DELIVERY_WITHOUT_HOOK_PATH_OR_CHAT_OPEN_OK');
  console.log('SESSION_DELIVERY_REAL_MCP_CODEX_RECEIPT_START_UNICODE_CONTEXT_AND_NO_REPLAY_OK');
  }
} finally {
  startupPolicy?.close();
  clearInterval(polling); service?.dispose();
  if (mcp) { mcp.stdin.end(); mcp.kill(); }
  if (hook) await new Promise(resolve => { hook.server.closeAllConnections(); hook.server.close(resolve); });
  if (terminal) { const closed = new Promise(resolve => { const timer = setTimeout(resolve, 2000); terminal.onExit(() => { clearTimeout(timer); resolve(); }); }); terminal.kill(); await closed; }
  filter.dispose(); pool.close();
  assert.equal(path.dirname(root), path.resolve(os.tmpdir())); assert.ok(path.basename(root).startsWith('acedia-delivery-cli-'));
  await fs.promises.rm(root, { recursive: true, maxRetries: 10, retryDelay: 200 });
}
