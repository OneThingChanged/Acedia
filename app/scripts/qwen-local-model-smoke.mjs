// Run against a real loopback GGUF server. No desktop windows or live profile.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import { createRequire } from 'node:module';
import net from 'node:net';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { createChatMessageSubmitter } from '../electron/services/chat-message-submission.mjs';
import { deriveTurnLifecycleDetails } from '../electron/services/chat-transcript.mjs';
import { ConversationStore } from '../electron/services/conversation-store.mjs';
import { HookService } from '../electron/services/hook-service.mjs';
import { ownedQwenTranscript } from '../electron/services/qwen-chat.mjs';
import { SessionLaunchSettings } from '../electron/services/session-launch-settings.mjs';
import { SessionService } from '../electron/services/session-service.mjs';
import { createTerminalLauncher } from '../electron/services/terminal-launcher.mjs';
import { TerminalSessionService } from '../electron/services/terminal-session-service.mjs';
import { LocalDashboardService } from '../electron/services/web-services.mjs';
import { WorkspaceManagement } from '../electron/services/workspace-management.mjs';
import { normalizeQwenLocalModel } from '../electron/shared/qwen-local-model.mjs';

import { ActiveQuestions } from '../electron/services/active-questions.mjs';
import { SessionMessages } from '../electron/services/session-messages.mjs';
import { SessionReadiness } from '../electron/services/session-readiness.mjs';
import { qwenComposer, submitQwen } from '../electron/services/qwen-handoff.mjs';

const handoff = process.argv.includes('--handoff');
let lastHook;
const require = createRequire(import.meta.url);
const selected = normalizeQwenLocalModel({ baseUrl: process.env.ACEDIA_LOCAL_QWEN_URL, model: process.env.ACEDIA_LOCAL_QWEN_MODEL });
const directory = process.env.ACEDIA_LOCAL_QWEN_RESULTS, workspace = process.env.ACEDIA_LOCAL_QWEN_WORKSPACE;
const serverLog = process.env.ACEDIA_LOCAL_QWEN_SERVER_LOG;
assert.ok(selected && directory && workspace && (handoff || serverLog), 'Set the local URL, model, server log, scratch workspace and results directory.');
assert.ok(path.isAbsolute(directory) && path.isAbsolute(workspace) && (handoff || path.isAbsolute(serverLog)), 'Use absolute fixture paths.');
// The launcher writes project hooks. Require a fresh folder to avoid changing
// any existing project's hook or trust configuration.
await fs.mkdir(workspace);
const root = await fs.mkdtemp(path.join(path.resolve(directory), 'qwen-acedia-'));
const home = path.join(root, 'home'), qwenHome = path.join(home, '.qwen'), requestLogs = path.join(root, 'requests');
await fs.mkdir(qwenHome, { recursive: true });
await fs.mkdir(requestLogs);
const userSettings = path.join(qwenHome, 'settings.json');
const excludedTools = ['agent', 'cron_create', 'cron_delete', 'cron_list', 'enter_worktree', 'exit_worktree', 'get_goal', 'glob',
  'grep_search', 'list_agents', 'loop_wakeup', 'read_mcp_resource', 'record_artifact', 'report_findings', 'send_message',
  'skill', 'task_stop', 'update_goal', 'web_fetch', 'zoom_image', 'run_shell_command', 'write_file', 'edit'];
// These settings keep this independent fixture within 4K and leave Qwen hooks
// and its default tool approvals enabled. They never touch the installed home.
await fs.writeFile(userSettings, JSON.stringify({
  general: { enableAutoUpdate: false },
  security: { folderTrust: { enabled: false } },
  context: { fileName: ['ACEDIA_LOCAL_SMOKE.md'] },
  skills: { disabledLevels: ['user', 'project', 'extension', 'bundled'] },
  memory: { enableManagedAutoMemory: false, enableManagedAutoDream: false },
  tools: { toolSearch: { enabled: false }, visible: ['read_file', 'glob'] },
}));
const baseEnv = Object.fromEntries(Object.entries(process.env).filter(([key]) =>
  !/TOKEN|API_KEY|AUTH|CODEX|CLAUDE|QWEN|GEMINI|ACEDIA/i.test(key)));
Object.assign(baseEnv, { HOME: home, USERPROFILE: home, APPDATA: path.join(home, 'AppData/Roaming'),
  LOCALAPPDATA: path.join(home, 'AppData/Local'), QWEN_HOME: qwenHome, QWEN_RUNTIME_DIR: qwenHome,
  QWEN_CODE_USER_SETTINGS_PATH: userSettings });
const caller = { id: 'fixture-controller', projectId: 'local-model-check', aiToolId: 'codex' };
const projects = [{ id: caller.projectId, name: 'Local model verification', folder: workspace }];
const agents = [caller], availableTools = [{ id: 'qwen', label: 'Qwen' }];
const terminalSessions = new TerminalSessionService(), sessionService = new SessionService(path.join(root, 'sessions'));
const agentFor = id => agents.find(agent => agent.id === id);
const saveRegistry = () => fs.writeFile(path.join(root, 'registry.json'), JSON.stringify({ projects, agents }, null, 2));
let workspaceApi, dashboard, targetId, output = '';
const hook = new HookService({ baseDir: path.join(root, 'hooks'), sessionService, sendEvent: () => {}, onHook: event => { lastHook = event; },
  workspaceProvider: request => workspaceApi.handle(request) });
const store = new ConversationStore(path.join(root, 'conversations'));
const settings = new SessionLaunchSettings({ agentFor, active: id => terminalSessions.has(id),
  dispatch: payload => { setImmediate(() => void settings.complete({ ...payload, ok: true })); return true; },
  verifySaved: async payload => { agentFor(payload.id).qwenLocalModel = payload.qwenLocalModel; await saveRegistry(); } });
const launch = createTerminalLauncher({
  terminalSessions, hookService: hook, ensureBrowserIntegrationReady: async () => {}, waitForHooks: async () => {},
  accountsForTool: () => null, accountBindings: new Map(), accountSwitches: new Set(), sshPasswords: new Map(),
  defaultShell: () => path.join(process.env.SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'),
  browserMcpScriptPath: '', baseEnv, spawnProcess: require('node-pty').spawn,
});
const start = (agent) => launch({ id: agent.id, aiToolId: 'qwen', cwd: agent.folder, initCommand: 'qwen --approval-mode=default',
  launchOptions: { qwenLocalModel: agent.qwenLocalModel, args: [
    '--system-prompt', 'You are a local coding assistant. Follow the user request.',
    '--openai-logging', '--openai-logging-dir', requestLogs, '--exclude-tools', ...excludedTools,
  ] } });
workspaceApi = new WorkspaceManagement({ catalog: () => ({ projects, agents, availableTools }), sessionSettings: settings,
  isActive: id => id === caller.id || terminalSessions.has(id),
  create: async payload => {
    const agent = { id: randomUUID(), projectId: payload.projectId, name: payload.name, aiToolId: payload.aiToolId,
      folder: payload.sessionHierarchy.folderOverride || workspace, sessionHierarchy: payload.sessionHierarchy, dangerous: false };
    agents.push(agent);
    await saveRegistry();
    return agent;
  },
});

const readTranscript = id => ownedQwenTranscript(sessionService.notes.get(id), {
  roots: [path.join(qwenHome, 'projects')], folder: agentFor(id)?.folder,
});
async function waitFor(get, label, timeout = 45_000) {
  const deadline = Date.now() + timeout;
  do {
    const result = await get();
    if (result) return result;
    await delay(120);
  } while (Date.now() < deadline);
  throw Error('Timed out waiting for ' + label);
}
function closeFixtureTerminal() {
  const entry = terminalSessions.get(targetId);
  terminalSessions.closeAll();
  // The app terminates the process tree. Also dispose the standalone Node
  // ConPTY handle so the isolated CLI harness can exit on Windows.
  try { entry?.process.kill(); } catch { /* already exited */ }
}
try {
  await hook.start();
  const api = async (route, payload) => {
    const response = await fetch(`http://127.0.0.1:${hook.port}/integration/v1/workspace/${route}`, {
      method: 'POST', headers: { Authorization: 'Bearer ' + hook.token, 'x-acedia-agent-id': caller.id, 'content-type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const result = await response.json();
    assert.ok(response.ok, result.error);
    return result;
  };
  assert.equal((await api('list-sessions', { projectId: caller.projectId, aiToolId: 'qwen' })).sessions.length, 0);
  const registration = await api('sessions', { projectId: caller.projectId, name: 'Qwen local GGUF verification',
    aiToolId: 'qwen', requestKey: 'local-model-smoke', folder: workspace, start: false });
  targetId = registration.sessionId;
  assert.equal((await api('list-sessions', { projectId: caller.projectId, aiToolId: 'qwen' })).sessions[0].id, targetId);
  const saved = await api('session-settings', { sessionId: targetId, qwenLocalModel: selected, expectedQwenLocalModel: null });
  assert.deepEqual(saved.qwenLocalModel, selected);
  assert.equal(saved.dangerous, false);
  assert.ok((await api('session-settings', { sessionId: targetId, probeQwenLocalModel: true })).connection.ready);
  const bridge = spawn(process.execPath, [fileURLToPath(new URL('../electron/services/browser-mcp-server.mjs', import.meta.url))], {
    windowsHide: true, stdio: ['pipe', 'pipe', 'inherit'], env: { ...baseEnv, MULTIAGENT_AGENT_ID: caller.id,
      MULTIAGENT_RUNTIME_FILE: hook.infoPath, MULTIAGENT_RUNTIME_ID: hook.runtimeId },
  });
  try {
    let output = '', error;
    bridge.on('error', value => { error = value; });
    bridge.stdout.on('data', chunk => { output += chunk; });
    bridge.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call',
      params: { name: 'acedia_session_settings', arguments: { sessionId: targetId, probeQwenLocalModel: true } } }) + '\n');
    const reply = await waitFor(() => {
      if (error) throw error;
      return output.includes('\n') ? JSON.parse(output.split('\n')[0]) : null;
    }, 'the isolated MCP settings reply', 6000);
    assert.equal(reply.result?.isError, undefined);
    assert.deepEqual(reply.result?.structuredContent?.qwenLocalModel, selected);
    assert.equal(reply.result?.structuredContent?.connection?.ready, true);
  } finally { bridge.stdin.end(); }
  const logStart = handoff ? 0 : (await fs.readFile(serverLog, 'utf8')).length;
  await start(agentFor(targetId));
  terminalSessions.subscribeData(targetId, { onData: ({ data }) => { output = (output + data).slice(-24_000); } });
  await waitFor(() => sessionService.notes.get(targetId)?.sessionId && /\? for shortcuts|Type your message|Ask anything|Tab to/i.test(output),
    'registered Qwen SessionStart and composer');
  if (handoff) {
    await verifyHandoff(api);
  } else await verifyDashboard();
  async function verifyDashboard() {
  const send = createChatMessageSubmitter({ terminalSessions, isClosing: () => false, questionResponder: { isBusy: () => false },
    currentQuestion: async () => null, getSessionId: id => sessionService.notes.get(id)?.sessionId, cancelRetry: () => {} });
  dashboard = new LocalDashboardService({ baseDir: root, defaultPort: 0, configName: 'monitor.json', providers: {
    submitPty: (id, message, options) => send({ id, message, ...options }),
    chatProvider: async id => {
      const source = readTranscript(id);
      if (!source) return { blocks: [], missing: true };
      const text = await fs.readFile(source.path, 'utf8');
      const target = { agentId: id, provider: 'qwen', sessionId: source.sessionId };
      await store.ingestTranscript({ ...target, projectPath: workspace, transcriptPath: source.path });
      return { ...(await store.listBlocks({ ...target, turnLimit: 1 })), ...deriveTurnLifecycleDetails(text, 'qwen') };
    },
  } });
  const { url } = await dashboard.start();
  const sessionId = sessionService.notes.get(targetId).sessionId;
  const marker = 'ACEDIA_GGUF_' + randomUUID().slice(0, 8).toUpperCase();
  const message = 'Reply with exactly ' + marker + ' and no other text.';
  const response = await fetch(url + '/api/session/submit', { method: 'POST', headers: { origin: url, 'content-type': 'application/json' },
    body: JSON.stringify({ id: targetId, sessionId, requestId: Date.now() + '-' + randomUUID(), message }) });
  assert.equal(response.status, 200, await response.text());
  const page = await waitFor(async () => {
    const chat = await fetch(url + '/api/chat?id=' + targetId).then(response => response.json());
    return chat.lifecycle === 'idle' && chat.blocks?.some(block => block.role === 'user' && block.text === message)
      && chat.blocks.some(block => block.role === 'assistant' && block.text?.trim() === marker) ? chat : null;
  }, 'the real model reply, exact Chat record and idle lifecycle', 90_000);
  const qwenLogs = await fs.readdir(requestLogs);
  const requests = await Promise.all(qwenLogs.map(name => fs.readFile(path.join(requestLogs, name), 'utf8').then(JSON.parse)));
  const request = requests.find(item => item.request?.model === selected.model && JSON.stringify(item.request.messages).includes(message));
  assert.ok(request?.response?.usage?.prompt_tokens, 'The Qwen OpenAI request log is missing the sent prompt or server usage.');
  // llama.cpp b13171 writes the parsed assistant result and stream terminator
  // for SSE, but it does not write a conventional HTTP access log line.
  const llamaTrace = (await fs.readFile(serverLog, 'utf8')).slice(logStart);
  const lines = llamaTrace.split(/\r?\n/);
  const llamaEvents = lines.filter(line => {
    const parsed = line.split('Parsed message: ')[1];
    if (!parsed) return false;
    try { return JSON.parse(parsed).content?.trim() === marker; } catch { return false; }
  });
  const finished = lines.some(line => line.includes('"finish_reason":"stop"') && line.includes(request.response.id));
  assert.ok(llamaEvents.length && finished && llamaTrace.includes('data: [DONE]'),
    'llama-server did not log this exact assistant reply and a complete SSE stream');
  closeFixtureTerminal();
  const unused = net.createServer();
  await new Promise(resolve => unused.listen(0, '127.0.0.1', resolve));
  const port = unused.address().port;
  await new Promise(resolve => unused.close(resolve));
  const disconnected = { ...selected, baseUrl: `http://127.0.0.1:${port}/v1` };
  await api('session-settings', { sessionId: targetId, qwenLocalModel: disconnected, expectedQwenLocalModel: selected });
  const failure = await api('session-settings', { sessionId: targetId, probeQwenLocalModel: true });
  assert.deepEqual(failure.connection, { ready: false, reason: 'unreachable' });
  await assert.rejects(start(agentFor(targetId)), /로컬 모델 연결 실패 \(unreachable\)/);
  assert.equal(terminalSessions.has(targetId), false);
  await api('session-settings', { sessionId: targetId, qwenLocalModel: selected, expectedQwenLocalModel: disconnected });
  const result = { targetId, sessionId, marker, model: selected.model, url: selected.baseUrl,
    lifecycle: page.lifecycle, blocks: page.blocks.length, usage: request.response.usage,
    llamaEvents: llamaEvents.map(line => line.split('Parsed message:')[0] + 'Parsed assistant reply ' + marker),
    disconnected: failure.connection, mcpConnectionVerified: true };
  await fs.writeFile(path.join(root, 'verified.json'), JSON.stringify(result, null, 2) + '\n');
  console.log(JSON.stringify({ root, ...result }));
  }
} catch (error) {
  await fs.writeFile(path.join(root, 'terminal.log'), output);
  console.error('Local verification evidence:', root);
  throw error;
} finally {
  closeFixtureTerminal();
  await dashboard?.stop();
  await hook.stop();
  settings.close();
  store.close();
}

async function verifyHandoff(api) {
  const child = terminalSessions.get(targetId), questions = new ActiveQuestions();
  const context = id => id === caller.id ? { entry: caller } : { entry: child, conversationId: sessionService.notes.get(id)?.sessionId };
  const read = id => questions.read({ id, tool: 'qwen', root: path.join(qwenHome, 'projects'),
    sessionId: context(id).conversationId, transcriptPath: sessionService.notes.get(id)?.transcriptPath, startedAt: child.startedAt });
  const idle = () => lastHook?.event === 'session-start';
  const ready = () => idle() && qwenComposer(child) === 'ready';
  const readiness = new SessionReadiness({ context, read, ready });
  const mailbox = new SessionMessages({ file: path.join(root, 'messages.json'), context, sessionFor: agentFor,
    prepare: id => id === targetId ? readiness.inspect(id) : { ready: false, reason: 'turn-working' },
    qwen: { read, submit: record => submitQwen(record, context, idle) } });
  workspaceApi.messages = mailbox;
  try {
    assert.equal(agentFor(targetId).sessionHierarchy.parentId, caller.id);
    const startup = await readiness.handle({ sessionId: targetId, waitMs: 10000 });
    assert.ok(startup.ready, JSON.stringify(startup));
    const marker = '수신완료' + randomUUID().slice(0, 6);
    const body = { sessionId: targetId, requestKey: 'qwen-round-trip', message: '다음 문자열만 그대로 답하세요.\n' + marker };
    const sent = await api('messages/send', body);
    assert.equal(sent.delivery.status, 'sent', JSON.stringify(sent));
    assert.equal((await api('messages/send', body)).messageId, sent.messageId);
    const reply = await waitFor(async () => {
      await mailbox.poll();
      return mailbox.records.find(item => item.replyTo === sent.messageId);
    }, 'Korean Qwen reply in the parent inbox', 60000);
    const original = mailbox.findRecord(sent.messageId);
    assert.ok(original.readAt && original.delivery.startedAt && original.delivery.replyMessageId === reply.messageId);
    const inbox = await api('messages/receive', { messageId: reply.messageId });
    assert.equal(inbox.messages[0].message.trim(), marker);
    assert.equal(mailbox.records.length, 2);
    console.log(JSON.stringify({ root, startup, delivery: original.delivery, reply: marker }));
  } finally { mailbox.close(); }
}
