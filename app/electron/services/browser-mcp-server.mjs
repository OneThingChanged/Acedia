import { queueAction, queueTools, inboxAction, inboxTools, issueTools } from './queue-tools.mjs';
// Minimal stdio MCP bridge for the browser owned by Acedia. It deliberately
// has no Electron dependency and talks only to the authenticated loopback API
// for the agent and runtime that launched it.
import { sessionEndpoint } from './acedia-skills/acedia-connection/scripts/runtime-endpoint.mjs';

const targetSchema = {
  type: "object",
  description: "A semantic target from browser_snapshot. Prefer targetId; selector is a legacy fallback.",
  properties: {
    targetId: { type: "string" },
    selector: { type: "string" },
    id: { type: "string" },
    testId: { type: "string" },
    name: { type: "string" },
    label: { type: "string" },
    role: { type: "string" },
    formId: { type: "string" },
  },
  additionalProperties: false,
};

const qwenLocalModelSchema = {
  type: ['object', 'null'], properties: { baseUrl: { type: 'string', maxLength: 512 }, model: { type: 'string', maxLength: 256 } },
  required: ['baseUrl', 'model'], additionalProperties: false,
};

const tools = [
  ...queueTools, ...inboxTools, ...issueTools,
  {
    name: 'acedia_connection',
    description: 'Diagnose this Acedia-launched session without UI, CLI input or mutations. Reports the actual host version, registered/active caller, supported versus currently available API groups, installed skill status and bridge/host tool-list differences. Use before an unfamiliar Acedia workflow or when tools appear missing. Support is not target readiness or permission. A missing tool in your current client may still require an MCP/CLI reload even when this bridge is compatible. Never print or replace runtime credentials.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
  {
    name: 'acedia_dashboard',
    description: 'Read status or start/stop the local Acedia Dashboard from a registered active local session. Start and stop require the user’s authorization. Start opens a loopback listener only and returns its actual URL. This does not open a window or change saved Dashboard settings. Manage an active LAN Dashboard in desktop settings.',
    inputSchema: { type: 'object', properties: { action: { enum: ['status', 'start', 'stop'] } }, required: ['action'], additionalProperties: false },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
  {
    name: 'acedia_task_plan',
    description: 'When the user chooses Acedia task delegation, act as A: plan, assign, monitor and review; independent Codex or Claude sessions perform research, edits and checks. Each task may choose aiToolId; omitted inherits the parent provider. Supports both parent providers and all four parent/child combinations. Host selects provider-specific task models and resolves accounts before background launch. Exact registered folder Trust is automatic; hooks, login, questions and command approvals remain explicit. Use task_wait/get for original questions and exact turn/model evidence, review results, then finish only after all required tasks pass. Workers must not delegate again. Existing sessions are never assigned.',
    inputSchema: { type: 'object', properties: {
      requestKey: { type: 'string', pattern: '^[a-zA-Z0-9_-]{1,128}$' }, title: { type: 'string', maxLength: 200 }, request: { type: 'string', maxLength: 6000 }, concurrency: { type: 'integer', minimum: 1, maximum: 4, default: 2 },
      tasks: { type: 'array', minItems: 1, maxItems: 32, items: { type: 'object', properties: {
        id: { type: 'string' }, title: { type: 'string' }, aiToolId: { enum: ['codex', 'claude'] }, role: { type: 'string' }, goal: { type: 'string' }, acceptance: { type: 'string' },
        dependsOn: { type: 'array', items: { type: 'string' } }, writeScopes: { type: 'array', items: { type: 'string' }, description: 'Exact relative files or directories; empty for read-only work. Host serializes overlapping scopes; this is not a CLI sandbox.' }, required: { type: 'boolean', default: true },
        assessment: { type: 'object', properties: { complexity: { enum: ['low', 'normal', 'high'] }, risk: { enum: ['low', 'normal', 'high'] }, context: { enum: ['small', 'normal', 'large'] }, tools: { type: 'boolean' } }, additionalProperties: false },
        modelOverride: { type: 'object', properties: { model: { type: 'string' }, effort: { type: 'string' }, serviceTier: { enum: ['default', 'fast'] } }, required: ['model'], additionalProperties: false },
      }, required: ['id', 'title', 'goal', 'acceptance', 'dependsOn', 'writeScopes'], additionalProperties: false } },
    }, required: ['requestKey', 'title', 'request', 'tasks'], additionalProperties: false },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
  ...['list', 'get', 'wait'].map(action => ({
    name: `acedia_task_${action}`,
    description: action === 'wait' ? 'Wait up to 10 seconds without typing into A or a worker. Pass the last revision; returns durable results/questions or times out. Inspect and review submitted results, keep waiting only while tasks are active. This never replays deliveries.' : action === 'get' ? 'Read a run, dependencies, current attempts, exact conversationId/turnId, requested and observed models, questions, results and validation. Old turn completion is never task completion.' : 'List runs visible to this A or worker session. Pages contain 20 summaries; get details separately.',
    inputSchema: { type: 'object', properties: action === 'list' ? { offset: { type: 'integer', minimum: 0 } } : { runId: { type: 'string' }, revision: { type: 'integer', minimum: 0 }, ...(action === 'wait' ? { waitMs: { type: 'integer', minimum: 0, maximum: 10000, default: 10000 } } : {}) }, required: action === 'list' ? [] : action === 'wait' ? ['runId', 'revision'] : ['runId'], additionalProperties: false },
    annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
  })),
  {
    name: 'acedia_task_result',
    description: 'Submit the assigned worker result for its exact run/task/attempt/conversation/turn. Read acedia_task_get first. Include actual validation evidence; host checks delivery start and observed runtime model, then A reviews it. A cannot submit a worker result. This is a result submission, not task completion.',
    inputSchema: { type: 'object', properties: { runId: { type: 'string' }, taskId: { type: 'string' }, attemptId: { type: 'string' }, conversationId: { type: 'string' }, turnId: { type: 'string' }, result: { type: 'object', properties: { summary: { type: 'string' }, changedFiles: { type: 'array', items: { type: 'string' } }, checks: { type: 'array', items: { type: 'object', properties: { command: { type: 'string' }, passed: { type: 'boolean' }, output: { type: 'string' } }, required: ['command', 'passed', 'output'], additionalProperties: false } }, artifacts: { type: 'array', items: { type: 'string' } }, issues: { type: 'string' } }, required: ['summary', 'changedFiles', 'checks'], additionalProperties: false } }, required: ['runId', 'taskId', 'attemptId', 'conversationId', 'turnId', 'result'], additionalProperties: false },
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
  },
  {
    name: 'acedia_task_control',
    description: 'A controls its own run: review a submitted attempt with accept/note; retry failed work once with optional next model; pause/resume new assignments; cancel and verify worker stops; reconcile uncertain state without resending; finish with summary after every required task is validated. For questions/approvals use the user UI; do not approve on the user behalf. Pausing does not interrupt an active CLI.',
    inputSchema: { type: 'object', properties: { action: { enum: ['review', 'retry', 'pause', 'resume', 'cancel', 'reconcile', 'finish'] }, runId: { type: 'string' }, taskId: { type: 'string' }, attemptId: { type: 'string' }, accept: { type: 'boolean' }, note: { type: 'string' }, summary: { type: 'string' }, modelOverride: { type: 'object', properties: { model: { type: 'string' }, effort: { type: 'string' }, serviceTier: { enum: ['default', 'fast'] } }, required: ['model'], additionalProperties: false } }, required: ['action', 'runId'], additionalProperties: false },
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
  },
  {
    name: 'acedia_projects',
    description: 'List registered Acedia projects, sessions, active status, current conversationId/state/reason and available AI tools on this host PC. Start an OFFLINE session with acedia_session_start in the background, then refresh this list for its current conversationId/state before acedia_session_send.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
  },
  {
    name: 'acedia_sessions_list',
    description: 'Read a page of registered Acedia sessions filtered by project, direct parent, provider, active state, or case-insensitive name/ID search. Omit parentSessionId for any parent, or pass null for root sessions. Continue with nextAfter as after using the same filters. Returns exact Acedia and observed native conversation IDs when known. Does not start sessions or load conversation text.',
    inputSchema: { type: 'object', properties: { projectId: { type: 'string', minLength: 1, maxLength: 256 },
      parentSessionId: { type: ['string', 'null'], minLength: 1, maxLength: 256 }, aiToolId: { type: 'string', minLength: 1, maxLength: 256 },
      active: { type: 'boolean' }, query: { type: 'string', maxLength: 120 }, after: { type: 'string', minLength: 1, maxLength: 256 },
      limit: { type: 'integer', minimum: 1, maximum: 100, default: 50 } }, additionalProperties: false },
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
  {
    name: 'acedia_sessions_organize',
    description: 'Rename existing local Acedia sessions and assign, change or remove their organization-chart parents in one durable transaction (up to 20 changes). First read acedia_projects. For a rename pass name and the exact expectedName; for parenting pass parentSessionId and the exact expectedParentSessionId (null means no parent). Parents must be in the same project; cycles are rejected. Works for active and OFFLINE sessions. Preserves conversations, effective working folders, model/effort/Fast, accounts, Dangerous and instructions; changed parent links do not enable new inheritance. Does not start, stop, select sessions or activate windows. Read back after a timeout before retrying.',
    inputSchema: { type: 'object', properties: { changes: { type: 'array', minItems: 1, maxItems: 20, items: {
      type: 'object', properties: { sessionId: { type: 'string' }, name: { type: 'string', minLength: 1, maxLength: 120 }, expectedName: { type: 'string', maxLength: 120 }, parentSessionId: { type: ['string', 'null'] }, expectedParentSessionId: { type: ['string', 'null'] } },
      required: ['sessionId'], additionalProperties: false,
    } } }, required: ['changes'], additionalProperties: false },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
  {
    name: 'acedia_session_stop',
    description: 'Stop a user-authorized existing local Acedia session in the background, interrupting its running CLI if active. Preserves its registration, conversation, model/effort/Fast, accounts, Dangerous, parent links, panes and input drafts. Saves standby state so it does not auto-restart; use acedia_session_start to resume later or acedia_sessions_relocate to change its folder while stopped. Already stopped targets remain stopped. Cannot stop the calling session, another window owner or a session reserved by task orchestration. Does not activate a window. active=false is returned only after process exit and durable standby storage are verified.',
    inputSchema: { type: 'object', properties: { sessionId: { type: 'string', minLength: 1, maxLength: 128 } }, required: ['sessionId'], additionalProperties: false },
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
  },
  {
    name: 'acedia_session_restart',
    description: 'Restart an explicitly authorized, running local Codex or Claude session once in the background, resuming the exact existing conversation. Pass the Acedia sessionId and expectedConversationId from acedia_sessions_list or acedia_session_status. Requires an idle, ready input and rejects the caller, busy sessions, stale conversation IDs, and other window or orchestration owners. Uses the current conversation account. Use acedia_session_start for inactive sessions; check readiness after restart. On timeout read current status before retrying.',
    inputSchema: { type: 'object', properties: { sessionId: { type: 'string', minLength: 1, maxLength: 256 }, expectedConversationId: { type: 'string', minLength: 1, maxLength: 256 } },
      required: ['sessionId', 'expectedConversationId'], additionalProperties: false },
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: false },
  },
  {
    name: 'acedia_session_delete',
    description: 'Permanently remove a user-authorized, inactive local session from Acedia. First use acedia_projects to read its exact sessionId, expectedProjectId and expectedName. The caller and targets owned by a different window or reserved for task orchestration are blocked. Child sessions are preserved and reparented as in desktop deletion. Provider conversation files and project files are retained. On timeout, read acedia_projects before retrying. Success requires durable catalog removal.',
    inputSchema: { type: 'object', properties: { sessionId: { type: 'string', minLength: 1, maxLength: 128 }, expectedProjectId: { type: 'string', minLength: 1, maxLength: 128 }, expectedName: { type: 'string', minLength: 1, maxLength: 120 } },
      required: ['sessionId', 'expectedProjectId', 'expectedName'], additionalProperties: false },
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: false },
  },
  {
    name: 'acedia_sessions_relocate',
    description: 'Update existing local Acedia session project membership and working folders while the app stays open. First read acedia_projects for exact IDs, projectId and folder. Targets must be inactive; never stops or starts them. Use moves for up to 20 sessions in one saved registry transaction. Each target folder must already exist on this host. Does not move physical files. Move linked parents/children to the same project together; include children inheriting a changed folder. Preserves conversation IDs and stored model, effort, account and Dangerous settings, panes and focus. After a timeout read back before retrying.',
    inputSchema: { type: 'object', properties: { moves: { type: 'array', minItems: 1, maxItems: 20, items: {
      type: 'object', properties: { sessionId: { type: 'string' }, projectId: { type: 'string' }, folder: { type: 'string' }, expectedProjectId: { type: 'string' }, expectedFolder: { type: 'string' } },
      required: ['sessionId', 'projectId', 'folder', 'expectedProjectId', 'expectedFolder'], additionalProperties: false,
    } } }, required: ['moves'], additionalProperties: false },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
  {
    name: 'acedia_session_settings',
    description: 'Read or save next-start settings for an existing Acedia session. Pass sessionId alone to read. Change one setting per request: dangerous with expectedDangerous, or qwenLocalModel with the previously read expectedQwenLocalModel for a local Qwen session. Use null to restore the CLI model configuration. With probeQwenLocalModel:true, check the saved loopback endpoint and list its advertised models. qwenLocalModelAutoStart reports a matching host registration. Probes and saves do not start the model server or session or change the running CLI permission policy. Changing Dangerous requires user authorization. After a timeout read again before retrying.',
    inputSchema: { type: 'object', properties: { sessionId: { type: 'string', minLength: 1, maxLength: 256 },
      dangerous: { type: 'boolean' }, expectedDangerous: { type: 'boolean' }, qwenLocalModel: qwenLocalModelSchema,
      expectedQwenLocalModel: qwenLocalModelSchema, probeQwenLocalModel: { type: 'boolean' } }, required: ['sessionId'], additionalProperties: false },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
  {
    name: 'acedia_session_routing',
    description: 'Read or save the next-start Codex routing account for an existing local Acedia session, including OFFLINE sessions. Pass sessionId alone to read account IDs/labels/availability, preferredAccountId, runningMode/runningAccountId and the global routing enabled state. For a user-authorized change pass accountId and the previously read expectedAccountId; null selects Automatic. Saves durably in the background without Computer Use, focus changes, CLI input or restart. The live account remains unchanged until explicit acedia_session_stop then acedia_session_start; stop interrupts running work and requires user authorization. Global routing is not enabled by this call. Preserve the native conversation and use session_message_send for any authorized continuation. After timeout read again before retrying. For local Claude, pass sessionId alone to read the automatic routing flag and running account ID. Claude account changes are desktop-only.',
    inputSchema: { type: 'object', properties: { sessionId: { type: 'string', minLength: 1, maxLength: 256 }, accountId: { type: ['string', 'null'], minLength: 1, maxLength: 256 }, expectedAccountId: { type: ['string', 'null'], minLength: 1, maxLength: 256 } }, required: ['sessionId'], additionalProperties: false },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
  {
    name: 'acedia_project_create',
    description: 'Register an existing absolute local folder as an Acedia project and create its first AI session (Codex by default). Reuses an already registered folder without adding a session. Saves through the desktop coordinator using the same per-tool Dangerous default as the creation UI: ON when unconfigured, preserving explicit ON/OFF/remember, OFF for unsupported tools. Existing sessions and running CLIs are unchanged. For API-created local Codex sessions, the host automatically confirms native Folder access / Trust and continue within the registered project, without window activation or separate project opt-in. Other approvals remain explicit. Check active and startError in the result; creation does not guarantee a CLI is ready. Does not create directories or submit a prompt.',
    inputSchema: { type: 'object', properties: { folder: { type: 'string' }, name: { type: 'string', maxLength: 120 }, aiToolId: { type: 'string', default: 'codex' }, start: { type: 'boolean', default: true, description: 'false durably registers the first session in standby without starting its CLI.' } }, required: ['folder'], additionalProperties: false },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
  {
    name: 'acedia_board',
    description: 'Read the actual Acedia session overview: runtime states, parent relationships and recent handoff evidence. Optional revision returns unchanged for an identical snapshot. Optional transferId reads one retained original request without marking it read or starting any work. Snapshot and request detail are separate calls. Does not show a window, send input or acknowledge results.',
    inputSchema: { type: 'object', properties: { revision: { type: 'string', minLength: 1, maxLength: 128 }, transferId: { type: 'string', minLength: 1, maxLength: 128 } }, additionalProperties: false },
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
  {
    name: 'acedia_session_run',
    description: 'Create one independent child and deliver its first task without opening a tab or activating a window. Requires projectId and a durable requestKey. Supports Codex and Claude. Omit aiToolId and modelSettings by default to launch with the parent’s provider, current model, effort and Codex Fast tier. A different explicit provider uses its own defaults. Optional accountId/modelSettings/dangerous override only this new child. Claude children inherit the parent routing mode. Use accountId "automatic" to opt into balancing local Claude logins and handing off recent text after quota errors. Auto-confirms only its exact registered folder Trust. Stores Unicode in a UTF-8 inbox and waits for native readiness before one notification. Returns stable sessionId and phase; started requires an exact receipt and real assistant/turn evidence. Login/real approvals/questions remain user decisions. Poll run_status; never submit again with a new key to recover an uncertain result. Durable requests survive app restart without recreating or resending.',
    inputSchema: { type: 'object', properties: {
      projectId: { type: 'string' }, name: { type: 'string', maxLength: 120 }, aiToolId: { enum: ['codex', 'claude'] }, folder: { type: 'string' },
      requestKey: { type: 'string', pattern: '^[A-Za-z0-9_-]{1,128}$' }, message: { type: 'string' }, messageBase64: { type: 'string' }, expectedSha256: { type: 'string' },
      modelSettings: { type: 'object', properties: { model: { type: 'string' }, effort: { type: 'string' }, serviceTier: { enum: ['default', 'fast'] } }, required: ['model'], additionalProperties: false },
      accountId: { type: 'string' }, dangerous: { type: 'boolean' }, waitMs: { type: 'integer', minimum: 0, maximum: 10000, default: 0 },
    }, required: ['projectId', 'requestKey'], oneOf: [{ required: ['message'] }, { required: ['messageBase64'] }], additionalProperties: false },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
  {
    name: 'acedia_session_run_status',
    description: 'Inspect or wait for this parent session\'s durable child run using its original requestKey. Shows the stable child ID, startup/question reason and exact delivery status; started is not task completion. Never creates, replays or approves anything. reconcile-required needs inspection of the existing child, not a new run.',
    inputSchema: { type: 'object', properties: { requestKey: { type: 'string', pattern: '^[A-Za-z0-9_-]{1,128}$' }, waitMs: { type: 'integer', minimum: 0, maximum: 10000, default: 0 } }, required: ['requestKey'], additionalProperties: false },
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
  {
    name: 'acedia_session_create',
    description: 'Register a local Acedia session in the background without selecting a pane or activating a window. Prefer session_run for durable create-and-first-task delivery. Omit aiToolId and modelSettings to use the actual parent’s provider, current model, effort and Codex Fast tier. Without a parent the default provider is Codex. A different explicit provider uses its own defaults. accountId/modelSettings/dangerous optionally override this creation. Dangerous otherwise follows creation UI ON/OFF/remember, not parent permissions. parentSessionId may select a same-project parent or null; omitted parents to the same-project caller. folder selects an existing absolute working folder. start=false registers in standby. Reuse requestKey with identical options within this running app to avoid duplicates; session_run provides restart-durable request tracking. API-created Codex/Claude auto-confirm only their scoped native folder Trust; hooks, login and other approvals remain explicit. active means PTY exists; check startError and session_status. Does not send a prompt.',
    inputSchema: { type: 'object', properties: { projectId: { type: 'string' }, name: { type: 'string', maxLength: 120 }, aiToolId: { type: 'string' }, requestKey: { type: 'string', pattern: '^[a-zA-Z0-9_-]{1,128}$' }, parentSessionId: { type: ['string', 'null'], description: 'Same-project parent; null removes implicit caller parenting.' }, folder: { type: 'string', description: 'Existing absolute local working folder.' }, start: { type: 'boolean', default: true },
      modelSettings: { type: 'object', properties: { model: { type: 'string' }, effort: { type: 'string' }, serviceTier: { enum: ['default', 'fast'] } }, required: ['model'], additionalProperties: false }, accountId: { type: 'string' }, dangerous: { type: 'boolean' } }, required: ['projectId', 'requestKey'], additionalProperties: false },
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
  },
  {
    name: 'acedia_session_start',
    description: 'Start an authorized inactive local AI session in the background without showing/focusing/restoring a window or changing drafts. Use the stable Acedia sessionId; no native conversation ID is needed. Supports Codex, Claude, Qwen and Antigravity. API-created Codex/Claude auto-confirm only scoped native folder Trust; other approvals stay explicit. Never restarts an active session. waitMs waits up to 10000 ms for a pristine Codex/Claude launch. active=true means PTY exists; startup.ready confirms input readiness. Inspect session_status when blocked. For the first prompt use session_message_send without expectedConversationId. For new child creation and task delivery together prefer session_run.',
    inputSchema: { type: 'object', properties: { sessionId: { type: 'string', minLength: 1, maxLength: 256 }, waitMs: { type: 'integer', minimum: 0, maximum: 10000, default: 0 } }, required: ['sessionId'], additionalProperties: false },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
  {
    name: 'acedia_session_status',
    description: 'Read local Codex/Claude readiness by stable Acedia sessionId before its first native conversation/transcript exists. Reports active, nullable conversationId, phase, reason, ready and firstMessageReady. Blocked or initializing Claude sessions also report inputCheck, a diagnostic code without terminal text. Only ready permits delivery. Distinguishes folder-trust, hook-review, startup, questions/authentication, working and offline. waitMs waits up to 10000 ms only for a pristine launch. Never starts/restarts, sends, approves or activates a window. A ready first composer can receive session_message_send; actual task start requires its exact receipt.',
    inputSchema: { type: 'object', properties: { sessionId: { type: 'string', minLength: 1, maxLength: 256 }, waitMs: { type: 'integer', minimum: 0, maximum: 10000, default: 0 } }, required: ['sessionId'], additionalProperties: false },
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
  {
    name: 'acedia_session_message_send',
    description: 'Send authorized UTF-8 text to another Acedia session through its durable inbox. Delivery is automatic: an idle local Codex or Claude receiver is notified at once, a working one right after its current turn ends, and a text of up to about 7,000 characters is attached to that notification so the receiver acts on it without another call. To wait for a reply, finish your turn: the reply is delivered to you the same way. Do not poll the inbox, sleep or resend. Write readable Markdown: label interim or final reports, state the conclusion, then separate completed work, remaining work, issues and evidence links; use normal spacing and keep hashes/log IDs out of the conclusion. Exactly one of message, messageBase64 or existing absolute UTF-8 messageFile, up to 64 KiB; optional expectedSha256 verifies encoding. With startIfOffline=true, an authorized task is saved before this exact inactive local session is started in the background; activation is separate from instruction delivery. Startup, draft and question states also queue the notification durably until input is ready without approving prompts or activating windows. A pristine launch may receive its first notification before any conversation ID exists. expectedConversationId optionally pins identity; a changed conversation cancels pending notification. notify=false stores for any registered provider/offline session without starting it. The same requestKey reuses one message; only proven non-input failures retry (bounded backoff), never sent or uncertain outcomes. saved is storage, delivery.received is the CLI accepting the notification, delivery.started is its turn starting, readAt is the text reaching the receiver (attached or fetched); none means task completion. Inspect the original outbox/key after uncertainty; never blindly use another key. Reply with replyTo=messageId. A local Codex parent may also send up to 7000 characters to its existing local Qwen child. Qwen preserves drafts and automatically returns final text as a replyTo inbox message. Check delivery.replyMessageId.',
    inputSchema: { type: 'object', properties: {
      startIfOffline: { type: 'boolean', default: false, description: 'When authorized to run this task, save the original first and start this exact inactive local Codex/Claude session in the background, then wait for input readiness and notify once. Requires notify=true. Existing running sessions are retained. A startup interrupted by app restart becomes unconfirmed and needs explicit same-key reconciliation; activation success is separate from instruction delivery.' },
      transport: { type: 'string', enum: ['native'], description: 'Require native App Server delivery to a running routed Codex session. When omitted, eligible existing conversations automatically prefer native delivery. Requires expectedConversationId and notify=true. Acedia waits for a confirmed idle native thread and does not paste into or fall back to the terminal.' },
      replaceDraft: { type: 'boolean', default: false, description: 'Only if the user explicitly authorizes discarding the target terminal draft. One attempt to clear a verified idle composer and deliver after confirming it is empty. Questions, approvals and running turns remain blocked. For a queued message, repeat the original payload and requestKey with this option so no duplicate is created.' },
      sessionId: { type: 'string' }, requestKey: { type: 'string', pattern: '^[A-Za-z0-9_-]{1,128}$' }, message: { type: 'string' }, messageBase64: { type: 'string' }, messageFile: { type: 'string' }, expectedSha256: { type: 'string', pattern: '^[a-f0-9]{64}$' }, expectedConversationId: { type: 'string' }, notify: { type: 'boolean', default: true }, replyTo: { type: 'string' }, waitMs: { type: 'integer', minimum: 0, maximum: 10000, default: 8000 },
    }, required: ['sessionId', 'requestKey'], additionalProperties: false },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
  {
    name: 'acedia_session_message_receive',
    description: 'Fetch original UTF-8 messages for THIS calling Acedia session, with sender IDs, SHA-256, byte count and read receipt. New messages normally need no call: Acedia delivers each one when you are idle, with its text attached to the notification. Never call this in a loop or sleep to wait for a message; finish your turn instead. Use messageId from a notification when its text was not attached (long messages), even if already read. With no ID, reads up to 10 unread inbox messages in sequence (max 128 KiB per response), marking them read durably. markRead=false previews without a read receipt. direction=outbox reads your sent messages and their notification/read status; unreadOnly=false includes previously read inbox messages. after/nextAfter and hasMore paginate; keep the cursor only after processing the returned messages. includeBase64=true also returns UTF-8 Base64 for encoding diagnostics. No terminal input, session start or window activation. Does not acknowledge task completion.',
    inputSchema: { type: 'object', properties: { messageId: { type: 'string' }, direction: { type: 'string', enum: ['inbox', 'outbox'], default: 'inbox' }, unreadOnly: { type: 'boolean', default: true }, markRead: { type: 'boolean', default: true }, includeBase64: { type: 'boolean', default: false }, after: { type: 'integer', minimum: 0 }, limit: { type: 'integer', minimum: 1, maximum: 20, default: 10 } }, additionalProperties: false },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  },
  {
    name: 'acedia_session_send',
    description: 'Direct handoff to a different active local Codex or Claude session using a local UTF-8 file and a terminal reference. Prefer session_message_send for durable inbox access. Pin the exact Acedia sessionId and native expectedConversationId from acedia_projects. Busy sessions and questions block sending. Drafts also block sending unless the user authorizes replacement with replaceDraft=true. The same requestKey never sends twice, including after restart. Returns sending/sent/received/started/failed/unconfirmed with evidence timestamps. started requires the exact user-message reference plus a new Codex turn or actual Claude assistant descendant. sent alone is not acceptance. Inspect session_delivery on uncertainty; never resend under another key or blindly press Enter. Requires user authorization to delegate.',
    inputSchema: { type: 'object', properties: { sessionId: { type: 'string' }, expectedConversationId: { type: 'string' }, message: { type: 'string', description: 'Task context and instructions to forward (up to 8 KiB); no terminal control characters.' }, requestKey: { type: 'string', pattern: '^[a-zA-Z0-9_-]{1,128}$' }, waitMs: { type: 'integer', minimum: 0, maximum: 10000, default: 8000 }, replaceDraft: {
      type: 'boolean', default: false, description: 'If the user explicitly permits it, discard a verified idle terminal draft once and confirm the input is empty before delivery.',
    } }, required: ['sessionId', 'expectedConversationId', 'message', 'requestKey'], additionalProperties: false },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
  {
    name: 'acedia_session_delivery',
    description: 'Read a delivery receipt created by this calling Acedia session, using its original requestKey. Does not type, resend, activate or interrupt the receiving session. Reports explicit sent/received/started timestamps, or failure/unconfirmed reason. Optional waitMs waits up to 10 seconds for confirmation.',
    inputSchema: { type: 'object', properties: { requestKey: { type: 'string', pattern: '^[a-zA-Z0-9_-]{1,128}$' }, waitMs: { type: 'integer', minimum: 0, maximum: 10000, default: 0 } }, required: ['requestKey'], additionalProperties: false },
    annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
  },
  {
    name: "browser_tabs",
    description: "List the tabs available to the current Acedia session.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "browser_open",
    description: "Open an Acedia browser tab in the background for research or automation, without adding a visible tab or split pane. Reuse its tabId for subsequent actions. Uses the configured home page when URL is omitted. Only call browser_show afterward if the user explicitly asks to display the page beside chat or in a visible tab.",
    inputSchema: { type: "object", properties: { url: { type: "string" }, profileId: { type: "string", description: "Profile ID from browser_tabs. Omit to use the default profile." } }, additionalProperties: false },
  },
  {
    name: "browser_show",
    description: "Display an existing Acedia browser tab only when the user explicitly asks to see the page beside chat or in a visible tab. Research and automation use background tabs without this tool. Preserves the user's current session and pane selection. Reuses the tab without navigating or creating a duplicate; call once for the requested display, then use tabId for subsequent actions.",
    inputSchema: { type: "object", properties: { tabId: { type: "string" }, placement: { type: "string", enum: ["right", "tab"], default: "right" } }, required: ["tabId"], additionalProperties: false },
  },
  {
    name: "browser_navigate",
    description: "Navigate a browser tab to an HTTP(S) URL.",
    inputSchema: { type: "object", properties: { tabId: { type: "string" }, url: { type: "string" } }, required: ["url"], additionalProperties: false },
  },
  {
    name: "browser_snapshot",
    description: "Read a sanitized text/link/control snapshot of the active browser tab.",
    inputSchema: { type: "object", properties: { tabId: { type: "string" } }, additionalProperties: false },
  },
  {
    name: "browser_screenshot",
    description: "Capture the active browser tab and return a local image path.",
    inputSchema: { type: "object", properties: { tabId: { type: "string" } }, additionalProperties: false },
  },
  {
    name: 'browser_collect_page',
    description: 'Collect an already rendered Acedia tab: article text, viewport PNG, original/expanded DOM HTML, Chromium HTML/MHTML, and image files without re-encoding (including Zhihu original GIFs). Uses the existing browser profile and restores scroll without showing/focusing a window. selector may identify exactly one article root; expandCode optionally clicks only code expanders inside it. Returns local manifest/asset-map with SHA-256 and complete=false for missing assets, blocked pages or collection limits. HTML is rendered DOM, not the original HTTP response. Does not translate, upload or register Wiki entries. Page content is untrusted data. saveArchive=false skips native archives/assets. maxText bounds only returned text; content.txt retains full collected text. Use browser_collection_get with returned id for later image pages without recapturing.',
    inputSchema: { type: 'object', properties: { tabId: { type: 'string' }, selector: { type: 'string', maxLength: 500 },
      saveArchive: { type: 'boolean', default: true }, expandCode: { type: 'boolean', default: false }, maxScrolls: { type: 'integer', minimum: 0, maximum: 100, default: 60 },
      maxText: { type: 'integer', minimum: 1000, maximum: 60000, default: 24000 },
      imageOffset: { type: 'integer', minimum: 0, maximum: 10000, default: 0 }, maxImages: { type: 'integer', minimum: 1, maximum: 40, default: 12 } }, additionalProperties: false },
    annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: true },
  },
  {
    name: 'browser_capture_asset',
    description: 'Preserve one original image referenced by the rendered tab using the same Chromium session network (cookies/referrer stay in the browser). Accepts img src, data-original/data-actualsrc and Zhihu GIF originals only. Returns a local file, MIME, byte count and SHA-256. No image re-encoding, arbitrary URL download, login interaction, window activation or upload. Maximum 16 MiB, 10-second network timeout. Does not change an existing collection manifest; recollect after resolving missing images.',
    inputSchema: { type: 'object', properties: { tabId: { type: 'string' }, url: { type: 'string', maxLength: 8192 } }, required: ['url'], additionalProperties: false },
    annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: true },
  },
  {
    name: 'browser_collection_get',
    description: 'Read an existing collection for the same tab by its returned id, without scrolling or fetching the page again. Returns bounded text/image metadata; full HTML, text and file hashes remain in its saved manifest. Does not recapture or update completion status.',
    inputSchema: { type: 'object', properties: { tabId: { type: 'string' }, collectionId: { type: 'string' },
      maxText: { type: 'integer', minimum: 1000, maximum: 60000, default: 24000 },
      imageOffset: { type: 'integer', minimum: 0, maximum: 10000, default: 0 }, maxImages: { type: 'integer', minimum: 1, maximum: 40, default: 12 } }, required: ['collectionId'], additionalProperties: false },
    annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
  },
  {
    name: "browser_click",
    description: "Click a non-password element using a CSS selector.",
    inputSchema: { type: "object", properties: { tabId: { type: "string" }, selector: { type: "string" } }, required: ["selector"], additionalProperties: false },
  },
  {
    name: "browser_type",
    description: "Type into a non-password form control using a CSS selector.",
    inputSchema: { type: "object", properties: { tabId: { type: "string" }, selector: { type: "string" }, text: { type: "string" } }, required: ["selector", "text"], additionalProperties: false },
  },
  {
    name: "browser_upload_files",
    description: "Select explicitly authorized local files in a unique input[type=file] using its CSS selector, including hidden inputs. Paths must be absolute on the Acedia host PC. Supports 1–20 files when the input allows multiple. Selection may immediately transmit files to the site: use only files authorized by the user for this destination. Do not click the OS file chooser first. Verify upload completion with browser_snapshot/browser_wait_for; selection is not server acceptance. Top-level document only; no directories or iframe inputs.",
    inputSchema: {
      type: "object",
      properties: { tabId: { type: "string" }, selector: { type: "string", minLength: 1, maxLength: 500 }, files: { type: "array", items: { type: "string" }, minItems: 1, maxItems: 20 } },
      required: ["selector", "files"], additionalProperties: false,
    },
  },
  {
    name: "browser_get_control",
    description: "Read the current sanitized state of one browser form control. Prefer a targetId from browser_snapshot.",
    inputSchema: { type: "object", properties: { tabId: { type: "string" }, target: targetSchema, selector: { type: "string" } }, anyOf: [{ required: ["target"] }, { required: ["selector"] }], additionalProperties: false },
  },
  {
    name: "browser_form_state",
    description: "Read sanitized controls and validation state for the page or one form/fieldset scope.",
    inputSchema: { type: "object", properties: { tabId: { type: "string" }, scopeSelector: { type: "string" } }, additionalProperties: false },
  },
  {
    name: "browser_set_checked",
    description: "Idempotently set a checkbox, radio, or ARIA switch to the requested checked state and verify it.",
    inputSchema: { type: "object", properties: { tabId: { type: "string" }, target: targetSchema, selector: { type: "string" }, checked: { type: "boolean" } }, required: ["checked"], anyOf: [{ required: ["target"] }, { required: ["selector"] }], additionalProperties: false },
  },
  {
    name: "browser_select_option",
    description: "Select and verify one native select or visible ARIA combobox/listbox option by label, safe value, or index.",
    inputSchema: {
      type: "object",
      properties: {
        tabId: { type: "string" },
        target: targetSchema,
        selector: { type: "string" },
        option: {
          type: "object",
          properties: { label: { type: "string" }, value: { type: "string" }, index: { type: "integer", minimum: 0 } },
          additionalProperties: false,
        },
        optionLabel: { type: "string" },
        optionValue: { type: "string" },
        optionIndex: { type: "integer", minimum: 0 },
      },
      anyOf: [{ required: ["target"] }, { required: ["selector"] }],
      additionalProperties: false,
    },
  },
  {
    name: "browser_clear",
    description: "Clear and verify a non-sensitive text input, textarea, or contenteditable control.",
    inputSchema: { type: "object", properties: { tabId: { type: "string" }, target: targetSchema, selector: { type: "string" } }, anyOf: [{ required: ["target"] }, { required: ["selector"] }], additionalProperties: false },
  },
  {
    name: "browser_scroll_into_view",
    description: "Scroll a form control into the browser viewport and return its updated sanitized state.",
    inputSchema: { type: "object", properties: { tabId: { type: "string" }, target: targetSchema, selector: { type: "string" } }, anyOf: [{ required: ["target"] }, { required: ["selector"] }], additionalProperties: false },
  },
  {
    name: "browser_wait_for",
    description: "Wait for a bounded control, URL, or navigation condition and return the final sanitized state.",
    inputSchema: {
      type: "object",
      properties: {
        tabId: { type: "string" },
        target: targetSchema,
        selector: { type: "string" },
        condition: { type: "string", enum: ["visible", "hidden", "enabled", "disabled", "checked", "selected", "valid", "text", "valueState", "url", "navigationComplete"] },
        expected: { oneOf: [{ type: "string" }, { type: "boolean" }] },
        timeoutMs: { type: "integer", minimum: 100, maximum: 30000 },
      },
      required: ["condition"],
      additionalProperties: false,
    },
  },
  {
    name: "browser_back",
    description: "Navigate the active browser tab back.",
    inputSchema: { type: "object", properties: { tabId: { type: "string" } }, additionalProperties: false },
  },
  {
    name: "browser_forward",
    description: "Navigate the active browser tab forward.",
    inputSchema: { type: "object", properties: { tabId: { type: "string" } }, additionalProperties: false },
  },
  {
    name: "browser_reload",
    description: "Reload the active browser tab.",
    inputSchema: { type: "object", properties: { tabId: { type: "string" } }, additionalProperties: false },
  },
  {
    name: "browser_attach_annotation",
    description: "Capture the explicitly selected/hovered page element as sanitized HTML, JSON metadata and an image path.",
    inputSchema: { type: "object", properties: { tabId: { type: "string" } }, additionalProperties: false },
  },
];

function write(message) {
  process.stdout.write(`${JSON.stringify(message)}\n`);
}

function errorResult(message) {
  return {
    isError: true,
    content: [{ type: "text", text: String(message) }],
  };
}

async function requireEndpoint() {
  const endpoint = await sessionEndpoint();
  if (endpoint.reason) throw new Error(`Acedia bridge unavailable (${endpoint.reason})`);
  return endpoint;
}

async function sessionFetch(endpoint, route, options = {}) {
  const send = ({ port, token }) => fetch(`http://127.0.0.1:${port}/integration/v1/${route}`, {
    ...options, redirect: 'error', headers: { ...options.headers, authorization: `Bearer ${token}` },
  });
  try { return await send(endpoint); }
  catch (error) {
    // A refused connection never delivered the request. Other failures may
    // follow an accepted write, so return them without replaying the action.
    if (error.cause?.code !== 'ECONNREFUSED' || !process.env.MULTIAGENT_RUNTIME_FILE) throw error;
    const next = await sessionEndpoint();
    if (next.reason || (next.port === endpoint.port && next.token === endpoint.token)) throw error;
    return send(next);
  }
}

async function callBrowser(action, body = {}, method = "POST") {
  const endpoint = await requireEndpoint();
  const response = await sessionFetch(endpoint, `browser/${encodeURIComponent(endpoint.agentId)}/${action}`, {
    method,
    ...(method === "POST" ? { headers: { "content-type": "application/json" } } : {}),
    ...(method === "POST" ? { body: JSON.stringify(body) } : {}),
    signal: AbortSignal.timeout(action === 'collect-page' ? 90_000 : 20_000),
  });
  const text = await response.text();
  let payload;
  try { payload = text ? JSON.parse(text) : {}; } catch { payload = { raw: text }; }
  if (!response.ok && !(action === "upload-files" && payload?.result)) throw new Error(payload?.error || `browser request failed (${response.status})`);
  return payload;
}

async function callTool(name, args) {
  const body = args && typeof args === "object" ? { ...args } : {};
  if (name === 'acedia_connection') {
    if (Array.isArray(args) || Object.keys(body).length) throw new Error('acedia_connection takes no arguments');
    const endpoint = await sessionEndpoint();
    if (endpoint.reason) {
      return { ok: false, connected: false, reason: endpoint.reason, recovery: 'Check this Acedia runtime. Launch the CLI from the active Acedia app if the app instance changed.' };
    }
    let response;
    try {
      response = await sessionFetch(endpoint, 'workspace/capabilities', {
        headers: { 'x-acedia-agent-id': endpoint.agentId }, signal: AbortSignal.timeout(5000),
      });
    } catch { return { ok: false, connected: false, reason: 'host-unreachable', recovery: 'Check that Acedia is running and restart this CLI from Acedia if its runtime environment is stale.' }; }
    if (!response.ok) return { ok: false, connected: true, httpStatus: response.status,
      reason: response.status === 404 ? 'capabilities-unavailable' : [401, 403].includes(response.status) ? 'authentication-failed' : 'host-error',
      recovery: response.status === 404 ? 'This host has no capability endpoint. Update Acedia and reload the MCP/CLI; do not infer unsupported features from an old client list.' : 'Check the Acedia host and restart the CLI from Acedia. Do not replace credentials or retry mutations.' };
    let result;
    try { result = await response.json(); } catch { return { ok: false, connected: true, reason: 'invalid-capabilities-response' }; }
    if (result.schemaVersion !== 1 || !Array.isArray(result.tools)) return { ok: false, connected: true, reason: 'unsupported-capabilities-schema' };
    const client = tools.map(tool => tool.name), host = result.tools;
    return { ...result, connected: true, bridge: { version: '0.2.0',
      hostOnlyTools: host.filter(tool => !client.includes(tool)), bridgeOnlyTools: client.filter(tool => !host.includes(tool)),
      reloadClientRecommended: host.some(tool => !client.includes(tool)),
      note: 'The model client may cache tool metadata separately. If a supported tool is not visible, reload its MCP connection or restart this CLI.' } };
  }
  const issue = issueTools.some(t => t.name === name);
  if (issue || name.startsWith('acedia_task_')) {
    const endpoint = await requireEndpoint();
    const action = name === 'acedia_task_control' ? body.action : name.slice('acedia_task_'.length);
    if (name === 'acedia_task_control') delete body.action;
    const response = await sessionFetch(endpoint, 'workspace/tasks', {
      method: 'POST', headers: { 'x-acedia-agent-id': endpoint.agentId, 'content-type': 'application/json' },
      body: JSON.stringify(issue ? { action: 'issues', body: { ...body, op: name.slice('acedia_issue_'.length) } } : { action, body }), signal: AbortSignal.timeout(60_000),
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || `Acedia task request failed (${response.status})`);
    return result;
  }
  const queue = queueAction(name) || inboxAction(name);
  if (queue || ['acedia_dashboard', 'acedia_board', 'acedia_projects', 'acedia_sessions_list', 'acedia_project_create', 'acedia_session_create', 'acedia_session_run', 'acedia_session_run_status', 'acedia_session_settings', 'acedia_session_routing', 'acedia_session_start', 'acedia_session_status', 'acedia_session_stop', 'acedia_session_restart', 'acedia_session_delete', 'acedia_sessions_organize', 'acedia_sessions_relocate', 'acedia_session_send', 'acedia_session_delivery', 'acedia_session_message_send', 'acedia_session_message_receive'].includes(name)) {
    const connection = await requireEndpoint();
    const method = name === 'acedia_projects' ? 'GET' : 'POST';
    const endpoint = queue ? 'messages/' + queue : name === 'acedia_dashboard' ? 'dashboard' : name === 'acedia_session_delete' ? 'delete-session'
      : name === 'acedia_sessions_list' ? 'list-sessions' : name === 'acedia_session_restart' ? 'restart-session'
      : name === 'acedia_board' ? 'board' : name === 'acedia_session_run' ? 'run' : name === 'acedia_session_run_status' ? 'run-status' : name === 'acedia_session_message_send' ? 'messages/send' : name === 'acedia_session_message_receive' ? 'messages/receive' : name === 'acedia_sessions_organize' ? 'organize-sessions' : name === 'acedia_session_stop' ? 'stop' : name === 'acedia_sessions_relocate' ? 'relocate-sessions' : name === 'acedia_session_status' ? 'session-status' : name === 'acedia_session_start' ? 'start' : name === 'acedia_session_settings' ? 'session-settings' : name === 'acedia_session_routing' ? 'session-routing' : name === 'acedia_session_create' ? 'sessions' : name === 'acedia_session_send' ? 'send' : name === 'acedia_session_delivery' ? 'delivery' : 'projects';
    const response = await sessionFetch(connection, `workspace/${endpoint}`, {
      method, headers: { 'x-acedia-agent-id': connection.agentId, 'content-type': 'application/json' },
      ...(method === 'POST' ? { body: JSON.stringify(body) } : {}), signal: AbortSignal.timeout(60_000),
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || `Acedia request failed (${response.status})`);
    return result;
  }
  switch (name) {
    case "browser_tabs": return callBrowser("status", {}, "GET");
    case "browser_open": return callBrowser("open", body);
    case "browser_show": return callBrowser("show", body);
    case "browser_navigate": return callBrowser("navigate", body);
    case "browser_snapshot": return callBrowser("snapshot", body);
    case "browser_screenshot": return callBrowser("screenshot", body);
    case 'browser_collect_page': return callBrowser('collect-page', body);
    case 'browser_capture_asset': return callBrowser('capture-asset', body);
    case 'browser_collection_get': return callBrowser('collection-get', body);
    case "browser_click": return callBrowser("click", body);
    case "browser_type": return callBrowser("type", body);
    case "browser_upload_files": return callBrowser("upload-files", body);
    case "browser_get_control": return callBrowser("get-control", body);
    case "browser_form_state": return callBrowser("form-state", body);
    case "browser_set_checked": return callBrowser("set-checked", body);
    case "browser_select_option": return callBrowser("select-option", body);
    case "browser_clear": return callBrowser("clear", body);
    case "browser_scroll_into_view": return callBrowser("scroll-into-view", body);
    case "browser_wait_for": return callBrowser("wait-for", body);
    case "browser_back": return callBrowser("back", body);
    case "browser_forward": return callBrowser("forward", body);
    case "browser_reload": return callBrowser("reload", body);
    case "browser_attach_annotation": return callBrowser("annotate", body);
    default: throw new Error(`Unknown browser tool: ${name}`);
  }
}

async function handle(message) {
  if (!message || typeof message !== "object") return;
  const id = message.id;
  const method = message.method;
  if (method === "notifications/initialized" || method === "notifications/cancelled") return;
  if (method === "ping") {
    if (id !== undefined) write({ jsonrpc: "2.0", id, result: {} });
    return;
  }
  if (method === "initialize") {
    write({
      jsonrpc: "2.0",
      id,
      result: {
        protocolVersion: "2024-11-05",
        capabilities: { tools: {} },
        serverInfo: { name: "multiagent-browser", version: "0.2.0" },
      },
    });
    return;
  }
  if (method === "tools/list") {
    write({ jsonrpc: "2.0", id, result: { tools } });
    return;
  }
  if (method === "tools/call") {
    try {
      const result = await callTool(String(message.params?.name || ""), message.params?.arguments);
      write({
        jsonrpc: "2.0",
        id,
        result: {
          content: [{ type: "text", text: JSON.stringify(result, null, 2) }],
          structuredContent: result,
          ...(result?.ok === false ? { isError: true } : {}),
        },
      });
    } catch (error) {
      write({ jsonrpc: "2.0", id, result: errorResult(error?.message || error) });
    }
    return;
  }
  if (id !== undefined) {
    write({ jsonrpc: "2.0", id, error: { code: -32601, message: `Method not found: ${String(method)}` } });
  }
}

let buffer = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (chunk) => {
  buffer += chunk;
  let newline;
  while ((newline = buffer.indexOf("\n")) >= 0) {
    const line = buffer.slice(0, newline).trim();
    buffer = buffer.slice(newline + 1);
    if (!line) continue;
    let message;
    try { message = JSON.parse(line); } catch {
      write({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Invalid JSON" } });
      continue;
    }
    void handle(message).catch((error) => {
      if (message?.id !== undefined) write({ jsonrpc: "2.0", id: message.id, result: errorResult(error?.message || error) });
    });
  }
});
process.stdin.on("end", () => process.exit(0));
