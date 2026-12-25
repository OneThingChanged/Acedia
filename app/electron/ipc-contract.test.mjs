import { createRequire } from "node:module";
import fs from "node:fs";
import { describe, expect, it } from "vitest";

const require = createRequire(import.meta.url);
const contract = require("./ipc-contract.cjs");

describe("Electron IPC contract", () => {
  it('requires a positive queue boundary when clearing an inbox', () => {
    expect(contract.assertInvokeRequest('session_queue_get', { id: 'receiver' })).toBeTruthy();
    expect(contract.assertInvokeRequest('session_queue_clear', { id: 'receiver', through: 20482 })).toBeTruthy();
    for (const through of [undefined, 0, -1, 2.5, '5']) {
      expect(() => contract.assertInvokeRequest('session_queue_clear', { id: 'receiver', through })).toThrow();
    }
  });
  it('accepts bounded resume metadata and rejects malformed identity or folders', () => {
    const base = { id: 'fixture', cols: 120, rows: 30 };
    expect(contract.assertInvokeRequest('spawn_pty', { ...base, resumeContext: { sessionId: 'existing-thread', folder: 'C:/fixture' } })).toBeTruthy();
    for (const resumeContext of [null, [], {}, { sessionId: '../other', folder: 'C:/fixture' },
      { sessionId: 'existing', folder: '' }, { sessionId: 'existing', folder: 'C:/fixture\0' },
      { sessionId: 'existing', folder: 'C:/fixture', extra: true }]) {
      expect(() => contract.assertInvokeRequest('spawn_pty', { ...base, resumeContext })).toThrow();
    }
  });
  it('accepts bounded local board placement and rejects malformed coordinates or ordering', () => {
    for (const viewMode of ['sessions', 'transfers', 'board'])
      expect(contract.assertInvokeRequest('project_board_preferences', { preferences: { viewMode } }).preferences.viewMode).toBe(viewMode);
    for (const viewMode of ['unknown', '', null, 42])
      expect(() => contract.assertInvokeRequest('project_board_preferences', { preferences: { viewMode } })).toThrow();
    expect(contract.assertInvokeRequest('project_board_preferences', { preferences: { projectPositions: { p: { x: -30, y: 750 } }, sessionOrder: ['b', 'a'] } })).toBeTruthy();
    expect(contract.assertInvokeRequest('project_board_preferences', { preferences: { projectPositions: {}, sessionOrder: [] } })).toBeTruthy();
    expect(contract.assertInvokeRequest('project_board_preferences', { preferences: { showSleeping: true, showStopped: false } })).toBeTruthy();
    for (const preferences of [{ showSleeping: 'yes' }, { showStopped: 0 }, { showSleeping: null }]) expect(() => contract.assertInvokeRequest('project_board_preferences', { preferences })).toThrow();
    for (const projectPositions of [null, [], { p: { x: 3 } }, { p: { x: '3', y: 4 } }, { p: { x: 3, y: Infinity } }, { p: { x: 1000001, y: 2 } }, { p: { x: 3, y: 4, run: 'unsafe' } }, { 'bad\n': { x: 3, y: 4 } }])
      expect(() => contract.assertInvokeRequest('project_board_preferences', { preferences: { projectPositions } })).toThrow();
    for (const sessionOrder of [null, {}, [''], [4], ['bad\n'], Array(2001).fill('a')])
      expect(() => contract.assertInvokeRequest('project_board_preferences', { preferences: { sessionOrder } })).toThrow();
  });
  it('bounds board-only commands to metadata, exact result identity and navigation', () => {
    expect(contract.assertInvokeRequest('open_project_board', {})).toEqual({});
    expect(contract.assertInvokeRequest('project_board_open_session', { id: 'a', compose: true })).toEqual({ id: 'a', compose: true });
    expect(contract.assertInvokeRequest('project_board_manage_project', { id: 'project', action: 'new-session' })).toEqual({ id: 'project', action: 'new-session' });
    expect(contract.assertInvokeRequest('project_board_manage_project', { action: 'hierarchy' })).toEqual({ action: 'hierarchy' });
    for (const args of [{ action: 'new-session' }, { id: 'project', action: 'delete' }, { id: 'project', action: 'hierarchy', settings: {} }]) {
      expect(() => contract.assertInvokeRequest('project_board_manage_project', args)).toThrow();
    }
    expect(contract.assertInvokeRequest('project_board_preferences', { preferences: { edgeStyle: 'curved' } })).toBeTruthy();
    expect(() => contract.assertInvokeRequest('project_board_preferences', { preferences: { edgeStyle: 'unknown' } })).toThrow();
    expect(contract.assertInvokeRequest('session_recovery', { action: 'offer' })).toEqual({ action: 'offer' });
    const checkpointId = '11111111-1111-4111-8111-111111111111';
    expect(contract.assertInvokeRequest('session_recovery', { action: 'decide', checkpointId, restore: false }).restore).toBe(false);
    const restore = { action: 'decide', checkpointId, restore: true, ids: ['a'], continueIds: [] };
    expect(contract.assertInvokeRequest('session_recovery', restore)).toEqual(restore);
    for (const args of [{ action: 'decide', checkpointId }, { ...restore, ids: [] }, { ...restore, continueIds: [5] },
      { ...restore, ids: ['x\ny'] }, { ...restore, restore: false }, { action: 'decide', checkpointId, restore: true }, { action: 'claim', checkpointId, id: 'a', command: 'run' },
      { action: 'launched', checkpointId: 'wrong', id: 'a' }, { action: 'offer', restore: true }, { action: 'kill' }])
      expect(() => contract.assertInvokeRequest('session_recovery', args)).toThrow();
    expect(contract.assertInvokeRequest('project_board_session_action', { id: 'a', action: 'stop', expectedActive: true }).action).toBe('stop');
    for (const args of [{ id: 'a', action: 'kill', expectedActive: true }, { id: 'a', action: 'start' }, { id: 'a', action: 'start', expectedActive: false, command: 'echo hi' }])
      expect(() => contract.assertInvokeRequest('project_board_session_action', args)).toThrow();
    for (const action of ['properties', 'rename', 'delete'])
      expect(contract.assertInvokeRequest('project_board_manage_session', { id: 'a', action })).toEqual({ id: 'a', action });
    for (const args of [{ id: 'a', action: 'stop' }, { id: 'a', action: 'delete', confirmed: true }, { id: '', action: 'delete' }])
      expect(() => contract.assertInvokeRequest('project_board_manage_session', args)).toThrow();
    expect(contract.assertInvokeRequest('project_board_ack_results', { id: 'a', results: [{ id: 'a'.repeat(64), fingerprint: 'b'.repeat(64) }] })).toBeTruthy();
    expect(contract.assertInvokeRequest('project_board_ack_results', { results: [{ id: 'a'.repeat(64), fingerprint: 'b'.repeat(64) }] })).toBeTruthy();
    expect(() => contract.assertInvokeRequest('project_board_ack_results', { id: null, results: [] })).toThrow();
    for (const results of [null, [{ id: 'a'.repeat(64) }], [{ id: 'a'.repeat(64), fingerprint: 'b'.repeat(64), execute: true }], Array(1501).fill({})]) expect(() => contract.assertInvokeRequest('project_board_ack_results', { id: 'a', results })).toThrow();
    expect(contract.assertInvokeRequest('project_board_ack', { id: 'a', fingerprint: 'a'.repeat(64) })).toBeTruthy();
    expect(contract.assertInvokeRequest('project_board_ack', { id: 'a', fingerprint: 'a'.repeat(64), itemId: 'b'.repeat(64) })).toBeTruthy();
    expect(contract.assertInvokeRequest('project_board_preferences', { preferences: { zoom: .5, collapsed: ['a'], x: -200, y: 100 } })).toBeTruthy();
    expect(contract.assertInvokeRequest('project_board_preferences', { preferences: { collapsedProjects: ['p'], motion: false } })).toBeTruthy();
    expect(contract.assertInvokeRequest('project_board_preferences', { preferences: { layoutVersion: 2, zoom: .8 } })).toBeTruthy();
    for (const layoutVersion of [1, '2', {}, Infinity]) expect(() => contract.assertInvokeRequest('project_board_preferences', { preferences: { layoutVersion } })).toThrow();
    for (const preferences of [{ collapsedProjects: [2] }, { collapsedProjects: Array(2001).fill('p') }, { motion: 'yes' }]) expect(() => contract.assertInvokeRequest('project_board_preferences', { preferences })).toThrow();
    for (const itemId of ['', 1, '../other', 'a'.repeat(65)]) expect(() => contract.assertInvokeRequest('project_board_ack', { id: 'a', fingerprint: 'a'.repeat(64), itemId })).toThrow();
    for (const args of [{ preferences: { zoom: 0 } }, { preferences: { x: Infinity } }, { preferences: { bounds: {} } }, { preferences: { collapsed: [1] } }]) expect(() => contract.assertInvokeRequest('project_board_preferences', args)).toThrow();
    for (const [command, args] of [['project_board_ack', { id: 'a', fingerprint: 'stale' }], ['project_board_open_session', { id: 'a', command: 'run' }], ['project_board_snapshot', { revision: 2 }]]) expect(() => contract.assertInvokeRequest(command, args)).toThrow();
  });
  it('bounds Windows startup to explicit booleans with no caller-controlled executable or registry name',()=>{
    expect(contract.assertInvokeRequest('app_startup_get',{})).toEqual({});
    expect(contract.assertInvokeRequest('app_startup_set',{enabled:true})).toEqual({enabled:true});
    for(const args of [{},{enabled:'yes'},{enabled:true,path:'C:/other.exe'},{enabled:false,name:'other'}])expect(()=>contract.assertInvokeRequest('app_startup_set',args)).toThrow();
    expect(()=>contract.assertInvokeRequest('app_startup_get',{enabled:true})).toThrow();
    expect(contract.assertInvokeRequest('remote_config_set',{config:{auto_start:true,auto_start_tunnel:false}})).toBeTruthy();
    for(const config of [null,[],{auto_start:'yes'},{auto_start_tunnel:1}])expect(()=>contract.assertInvokeRequest('remote_config_set',{config})).toThrow();
  });
  it('bounds human notes by UTF-8 bytes and revision, separate from chat submissions', () => {
    const args={id:'a',text:'사람이 참고할 메모\n',revision:0};
    expect(contract.assertInvokeRequest('session_notes_get',{id:'a'})).toEqual({id:'a'});
    expect(contract.assertInvokeRequest('session_notes_save',args)).toEqual(args);
    for(const patch of [{id:''},{text:3},{revision:-1},{revision:0.5},{text:'가'.repeat(22000)}])expect(()=>contract.assertInvokeRequest('session_notes_save',{...args,...patch})).toThrow();
  });
  it('validates independent history cursors and identity-bound work details', () => {
    const page = { id: 'a', conversationId: 'c', afterSequence: 10, turnLimit: 5 };
    expect(contract.assertInvokeRequest('chat_blocks', page)).toEqual(page);
    for (const patch of [{ beforeSequence: 4 }, { afterSequence: 0 }, { afterSequence: 1.5 },
      { turnLimit: 21 }, { turnLimit: '5' }, { conversationId: '' }]) {
      expect(() => contract.assertInvokeRequest('chat_blocks', { ...page, ...patch })).toThrow();
    }
    const details = { id: 'a', sessionId: 's', conversationId: 'c', sequences: [10, 11] };
    expect(contract.assertInvokeRequest('chat_block_details', details)).toEqual(details);
    for (const patch of [{ id: '' }, { sessionId: null }, { conversationId: '' },
      { sequences: [] }, { sequences: [0] }, { sequences: ['10'] }, { sequences: Array(21).fill(1) }]) {
      expect(() => contract.assertInvokeRequest('chat_block_details', { ...details, ...patch })).toThrow();
    }
  });
  it("bounds app model defaults to supported providers, account identities and valid settings", () => {
    const args = { provider: "codex", accountId: "default", settings: { model: "gpt-6.1-sol", effort: "xhigh", serviceTier: "fast" }, revision: 0 };
    expect(contract.assertInvokeRequest("set_model_defaults", args)).toEqual(args);
    expect(contract.assertInvokeRequest("get_model_defaults", { provider: "claude" })).toEqual({ provider: "claude" });
    for (const patch of [{ provider: "shell" }, { accountId: "../profile" }, { revision: -1 }, { codexPoolAccountId: "../pool" },
      { provider: "claude" }, { settings: { ...args.settings, effort: "invalid" } }, { settings: { ...args.settings, serviceTier: "unknown" } }]) {
      expect(() => contract.assertInvokeRequest("set_model_defaults", { ...args, ...patch })).toThrow();
    }
  });
  it("validates whole Chat submissions before any paste or Enter can reach a terminal", () => {
    const args = { id: "session", sessionId: "native-conversation", message: "첫 줄\n둘째 줄", replaceDraft: true };
    expect(contract.assertInvokeRequest("submit_chat_message", args)).toEqual(args);
    for (const invalid of [{ ...args, id: "" }, { ...args, message: " " }, { ...args, message: 123 },
      { ...args, message: "x".repeat(1024 * 1024 + 1) }, { ...args, sessionId: 123 }, { ...args, steering: "yes" }, { ...args, replaceDraft: "yes" }]) {
      expect(() => contract.assertInvokeRequest("submit_chat_message", invalid)).toThrow();
    }
  });
  it("requires a valid session and an immediate model change from Chat", () => {
    const args = { id: "session", settings: { model: "gpt-fixture", effort: "xhigh" }, restart: true };
    expect(contract.assertInvokeRequest("get_session_model", { id: "session" })).toEqual({ id: "session" });
    expect(contract.assertInvokeRequest("set_session_model", args)).toEqual(args);
    for (const invalid of [{ ...args, id: "" }, { ...args, restart: false }, { ...args, settings: null },
      { ...args, settings: { model: "$(unsafe)" } }, { ...args, settings: { model: "safe", effort: "invalid" } }]) {
      expect(() => contract.assertInvokeRequest("set_session_model", invalid)).toThrow();
    }
  });
  it("requires an owned image block identity instead of a caller-provided transcript path", () => {
    expect(contract.assertInvokeRequest("read_chat_images", { id: "session", sequence: 23 })).toEqual({ id: "session", sequence: 23 });
    for (const args of [{ id: "", sequence: 23 }, { id: "session", sequence: -1 }, { id: "session", sequence: 0.5 }, { id: "session", sequence: "23" }, { id: "session" }]) {
      expect(() => contract.assertInvokeRequest("read_chat_images", args)).toThrow();
    }
  });
  it("keeps renderer declarations aligned with the production preload allowlists", () => {
    const source = fs.readFileSync(new URL("../src/platform/ipcContract.ts", import.meta.url), "utf8");
    const names = type => new Set([...source.match(new RegExp(`export type ${type} =([\\s\\S]+?);`))[1].matchAll(/"([^"]+)"/g)].map(match => match[1]));
    expect(names("RuntimeCommand")).toEqual(new Set(contract.INVOKE_COMMANDS));
    expect(names("RuntimeEventName")).toEqual(new Set(contract.DELIVERED_EVENTS));
  });
  it("allows LAN controls and session notification synchronization with explicit values", () => {
    expect(contract.assertInvokeRequest("monitor_lan_set", { enabled: true })).toEqual({ enabled: true });
    expect(contract.assertInvokeRequest("monitor_lan_set", { directAccess: true })).toEqual({ directAccess: true });
    expect(() => contract.assertInvokeRequest("monitor_lan_set", { enabled: true, directAccess: true })).toThrow();
    expect(() => contract.assertInvokeRequest("monitor_lan_set", { directAccess: "yes" })).toThrow();
    expect(contract.assertInvokeRequest("monitor_lan_set", { allowedNetworks: ["172.28.37.0/24"] })).toEqual({ allowedNetworks: ["172.28.37.0/24"] });
    expect(() => contract.assertInvokeRequest("monitor_lan_set", { allowedNetworks: "172.28.37.0/24" })).toThrow();
    expect(() => contract.assertInvokeRequest("monitor_lan_set", { enabled: true, allowedNetworks: [] })).toThrow();
    expect(contract.assertInvokeRequest("monitor_lan_reset_link", {})).toEqual({});
    expect(() => contract.assertInvokeRequest("monitor_lan_set", { enabled: "yes" })).toThrow();
    expect(contract.assertInvokeRequest("session_notifications_get", { id: "session" })).toEqual({ id: "session" });
    expect(contract.assertInvokeRequest("session_notifications_set", { id: "session", enabled: false, revision: 1 })).toMatchObject({ enabled: false });
    expect(() => contract.assertInvokeRequest("session_notifications_set", { id: "session", enabled: false })).toThrow();
    expect(() => contract.assertAllowed(contract.deliveredSet, "session:notifications", "event")).not.toThrow();
  });
  it("accepts native question answers and rejects missing identity or terminal controls", () => {
    const args = { id: "session", sessionId: "cli-session", questionId: "call-1", answers: [{ id: "q1", optionIndex: 1, text: "선택" }] };
    expect(contract.assertInvokeRequest("answer_question", args)).toEqual(args);
    expect(contract.assertInvokeRequest('answer_question',{...args,answers:[{id:'claude-0',optionIndex:null,optionIndices:[0,2],text:'기타'}]})).toBeTruthy();
    for(const optionIndices of [[0,0],[-1],[12],['0']]) expect(()=>contract.assertInvokeRequest('answer_question',{...args,answers:[{id:'claude-0',optionIndex:null,optionIndices}]})).toThrow();
    expect(() => contract.assertInvokeRequest("answer_question", { ...args, questionId: "" })).toThrow();
    expect(() => contract.assertInvokeRequest("answer_question", { ...args, answers: [{ id: "q1", optionIndex: null, text: "first\nsecond" }] })).toThrow();
  });
  it("validates extension management requests", () => {
    expect(contract.assertInvokeRequest('browser_extensions_list', { profileId: 'multiagent-browser' })).toBeTruthy();
    expect(() => contract.assertInvokeRequest('browser_extensions_change', { profileId: 'multiagent-browser', action: 'unknown' })).toThrow();
    expect(() => contract.assertInvokeRequest('browser_extensions_change', { profileId: 'multiagent-browser', action: 'toggle', id: 'fixture', enabled: 'yes' })).toThrow();
    expect(() => contract.assertInvokeRequest('browser_extensions_list', {})).toThrow();
  });
  it("allows Antigravity session resolution without enabling account relinking", () => {
    const args = { aiToolId: "agy", agentId: "session", folder: "project" };
    expect(contract.assertInvokeRequest("resolve_cli_session", args)).toMatchObject(args);
    expect(() => contract.assertInvokeRequest("relink_cli_session", args)).toThrow("Invalid account provider");
    expect(() => contract.assertInvokeRequest("resolve_cli_session", { ...args, aiToolId: "unknown" })).toThrow("Invalid account provider");
    expect(() => contract.assertInvokeRequest("resolve_cli_session", { ...args, folder: {} })).toThrow();
  });

  it("allows Claude account management while rejecting malformed profile identifiers", () => {
    const accountId = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";
    expect(contract.assertInvokeRequest("claude_accounts_create", { label: "Work" })).toMatchObject({ label: "Work" });
    expect(contract.assertInvokeRequest("claude_accounts_switch", { id: "session", accountId, folder: "project" })).toMatchObject({ accountId });
    expect(() => contract.assertInvokeRequest("claude_accounts_login", { accountId: "../outside" })).toThrow();
    expect(() => contract.assertInvokeRequest("claude_accounts_create", { label: " " })).toThrow();
    expect(() => contract.assertInvokeRequest("spawn_pty", { id: "session", cols: 80, rows: 24, claudeAccountId: "../outside" })).toThrow();
    expect(() => contract.assertInvokeRequest("spawn_pty", { id: "session", cols: 80, rows: 24, codexPoolAccountId: "../outside" })).toThrow();
    expect(() => contract.assertInvokeRequest("resolve_cli_session", { aiToolId: "claude", folder: "project", claudeAccountId: "../outside" })).toThrow();
  });

  it("validates a session account lookup without accepting arbitrary providers or account paths", () => {
    expect(contract.assertInvokeRequest("account_session_status", { id: "session", aiToolId: "codex", accountId: "default" })).toMatchObject({ id: "session" });
    expect(contract.assertInvokeRequest("account_pool_choices", {})).toEqual({});
    const id = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";
    for (const command of ["account_pool_manage", "claude_web_settings"]) {
      expect(contract.assertInvokeRequest(command, { action: "list" })).toEqual({ action: "list" });
      expect(contract.assertInvokeRequest(command, { action: "configure", enabled: true }).enabled).toBe(true);
      for (const body of [{ action: "configure", enabled: "false" }, { action: "list", id }, { action: "__proto__" }]) {
        expect(() => contract.assertInvokeRequest(command, body)).toThrow();
      }
    }
    expect(contract.assertInvokeRequest("account_pool_manage", { action: "login", id, method: "device" }).id).toBe(id);
    expect(() => contract.assertInvokeRequest("claude_web_settings", { action: "remove", id })).toThrow();
    for (const body of [{ action: "create", label: " " }, { action: "update", id }, { action: "remove", id: "../" },
      { action: "login", id, method: "browser", url: "https://example.org/" }, { action: "login", id, method: "other" }]) {
      expect(() => contract.assertInvokeRequest("account_pool_manage", body)).toThrow();
    }
    expect(() => contract.assertInvokeRequest("account_session_status", { id: "session", aiToolId: "codex", accountId: "default", codexPoolAccountId: "../outside" })).toThrow();
    expect(() => contract.assertInvokeRequest("account_session_status", { id: "session", aiToolId: "agy", accountId: "default" })).toThrow();
    expect(() => contract.assertInvokeRequest("account_session_status", { id: "session", aiToolId: "codex", accountId: "../other" })).toThrow();
  });

  it("shares the terminal command allowlist with preload and main", () => {
    expect(contract.INVOKE_COMMANDS).toContain("attach_terminal");
    expect(contract.INVOKE_COMMANDS).toContain("detach_terminal");
    expect(contract.INVOKE_COMMANDS).toContain("terminal_session_action");
    expect(contract.INVOKE_COMMANDS).toContain("get_agent_window_usage");
    expect(contract.INVOKE_COMMANDS).toContain("claim_agent_for_window");
    expect(contract.INVOKE_COMMANDS).toContain("list_git_submodules");
    expect(contract.INVOKE_COMMANDS).toContain("conversation_storage_get");
    expect(contract.INVOKE_COMMANDS).toContain("conversation_storage_set");
    expect(contract.INVOKE_COMMANDS).toContain("conversation_record_user_message");
    expect(contract.INVOKE_COMMANDS).toContain("complete_remote_session_create");
    expect(contract.INVOKE_COMMANDS).toContain("complete_remote_session_activation");
    expect(contract.INVOKE_COMMANDS).toContain("complete_session_launch_settings");
    expect(contract.INVOKE_COMMANDS).toContain("validate_session_relocation");
    expect(contract.INVOKE_COMMANDS).toContain("complete_session_relocation");
    expect(contract.INVOKE_COMMANDS).toContain("validate_session_registry_change");
    expect(contract.INVOKE_COMMANDS).toContain("complete_session_registry_change");
    expect(contract.DELIVERED_EVENTS).toContain("remote:session-registry-change");
    expect(contract.INVOKE_COMMANDS).toContain("open_store_product");
    expect(contract.INVOKE_COMMANDS).toContain("document_browser_list");
    expect(contract.INVOKE_COMMANDS).toContain("document_browser_attach");
    expect(contract.INVOKE_COMMANDS).toContain("document_browser_hub_close");
    expect(contract.DELIVERED_EVENTS).toContain("remote:create-session");
    expect(contract.DELIVERED_EVENTS).toContain("remote:rename-session");
    expect(contract.DELIVERED_EVENTS).toContain("remote:session-launch-settings");
    expect(contract.DELIVERED_EVENTS).toContain("remote:relocate-sessions");
    expect(contract.DELIVERED_EVENTS).toContain("document-browser:catalog-updated");
    expect(contract.DELIVERED_EVENTS).toContain("document-browser:show-tab");
  });

  it("does not expose the retired local installer commands", () => {
    for (const command of [
      "get_developer_update_settings",
      "set_developer_update_directory",
      "check_for_developer_update",
      "install_developer_update",
    ]) {
      expect(contract.INVOKE_COMMANDS).not.toContain(command);
    }
  });

  it("exposes a dedicated Store product command without broadening URL schemes", () => {
    expect(contract.assertInvokeRequest("open_store_product", {})).toEqual({});
    expect(() => contract.assertInvokeRequest("open_external_url", {
      url: "ms-windows-store://pdp/?ProductId=9NVBSGNRTPLR",
    })).toThrow("http or https");
  });

  it("validates acknowledged remote session creation results", () => {
    expect(
      contract.assertInvokeRequest("complete_remote_session_create", {
        requestId: "11111111-1111-4111-8111-111111111111",
        id: "22222222-2222-4222-8222-222222222222",
        ok: true,
      })
    ).toMatchObject({ ok: true });
    expect(() =>
      contract.assertInvokeRequest("complete_remote_session_create", {
        requestId: "not-a-uuid",
        id: "22222222-2222-4222-8222-222222222222",
        ok: false,
      })
    ).toThrow(/requestId/);
  });

  it("validates acknowledged remote session activation results", () => {
    expect(
      contract.assertInvokeRequest("complete_remote_session_activation", {
        requestId: "11111111-1111-4111-8111-111111111111",
        id: "22222222-2222-4222-8222-222222222222",
        ok: true,
      })
    ).toMatchObject({ ok: true });
    expect(() =>
      contract.assertInvokeRequest("complete_remote_session_activation", {
        requestId: "not-a-uuid",
        id: "22222222-2222-4222-8222-222222222222",
        ok: false,
      })
    ).toThrow(/requestId/);
  });
  it("validates read-only restart request checks without accepting another request kind", () => {
    const args = { requestId: "11111111-1111-4111-8111-111111111111", id: "22222222-2222-4222-8222-222222222222", kind: "activation" };
    expect(contract.assertInvokeRequest("session_restart_request_pending", args)).toMatchObject(args);
    expect(() => contract.assertInvokeRequest("session_restart_request_pending", { ...args, kind: "delete" })).toThrow(/kind/);
    expect(() => contract.assertInvokeRequest("session_restart_request_pending", { ...args, requestId: "bad" })).toThrow(/UUID/);
  });

  it('validates session launch-settings acknowledgements', () => {
    const result = { requestId: '11111111-1111-4111-8111-111111111111', id: '22222222-2222-4222-8222-222222222222', ok: true };
    expect(contract.assertInvokeRequest('complete_session_launch_settings', result)).toMatchObject({ ok: true });
    for (const patch of [{ requestId: 'wrong' }, { ok: 'true' }, { statusCode: 200 }]) {
      expect(() => contract.assertInvokeRequest('complete_session_launch_settings', { ...result, ...patch })).toThrow();
    }
  });

  it("validates submodule discovery roots", () => {
    expect(
      contract.assertInvokeRequest("list_git_submodules", {
        folder: "K:\\AI\\MultiAgent",
      })
    ).toMatchObject({ folder: "K:\\AI\\MultiAgent" });
    expect(() =>
      contract.assertInvokeRequest("list_git_submodules", { folder: "" })
    ).toThrow("folder");
  });

  it("limits session storage access to explicit current session ids", () => {
    const sessionId = "11111111-1111-4111-8111-111111111111";
    expect(contract.assertInvokeRequest("session_storage_list", {
      folder: "K:\\AI\\MultiAgent",
      sessions: [{ aiToolId: "codex", sessionId }],
    })).toMatchObject({ sessions: [{ aiToolId: "codex", sessionId }] });
    expect(contract.assertInvokeRequest("session_storage_list", {
      folder: "K:\\AI\\MultiAgent",
      includeAllProjectSessions: true,
    })).toMatchObject({ includeAllProjectSessions: true });
    expect(contract.assertInvokeRequest("session_storage_delete", {
      folder: "K:\\AI\\MultiAgent",
      aiToolId: "claude",
      sessionId,
      agentId: "agent-a",
    })).toMatchObject({ aiToolId: "claude", sessionId });
    expect(() => contract.assertInvokeRequest("session_storage_list", {
      folder: "K:\\AI\\MultiAgent",
      sessions: [],
    })).toThrow("queries");
    expect(() => contract.assertInvokeRequest("session_storage_delete", {
      folder: "K:\\AI\\MultiAgent",
      aiToolId: "codex",
      sessionId: "../../other-project",
    })).toThrow("id");
  });

  it("validates terminal cursors, actions and write bounds", () => {
    expect(contract.assertInvokeRequest("attach_terminal", {
      id: "agent", afterSequence: 12,
    })).toMatchObject({ afterSequence: 12 });
    expect(() => contract.assertInvokeRequest("attach_terminal", {
      id: "agent", afterSequence: -1,
    })).toThrow("sequence");
    expect(() => contract.assertInvokeRequest("terminal_session_action", {
      id: "agent", action: "destroy-everything",
    })).toThrow("action");
    expect(() => contract.assertInvokeRequest("write_pty", {
      id: "agent", data: "x".repeat(1024 * 1024 + 1),
    })).toThrow("1 MiB");
    expect(contract.assertInvokeRequest("claim_agent_for_window", {
      agentId: "agent",
    })).toMatchObject({ agentId: "agent" });
    expect(() => contract.assertInvokeRequest("claim_agent_for_window", {
      agentId: "",
    })).toThrow("agent id");
  });

  it("bounds the optional account handoff prompt on PTY spawn", () => {
    expect(contract.assertInvokeRequest("spawn_pty", {
      id: "agent", cols: 80, rows: 24, initialPrompt: "continue current work",
    })).toMatchObject({ initialPrompt: "continue current work" });
    expect(() => contract.assertInvokeRequest("spawn_pty", {
      id: "agent", cols: 80, rows: 24, initialPrompt: "x".repeat(4097),
    })).toThrow("handoff prompt");
  });
  it("bounds multiline session instructions without permitting NUL or invalid types", () => {
    const args = { id: "agent", cols: 80, rows: 24 };
    expect(contract.assertInvokeRequest("spawn_pty", { ...args, sessionInstructions: "Parent rules\nChild rules" }).sessionInstructions).toContain("\n");
    for (const sessionInstructions of [false, "\0", "x".repeat(20001)]) expect(() => contract.assertInvokeRequest("spawn_pty", { ...args, sessionInstructions })).toThrow("session instructions");
  });

  it("validates embedded document browser bounds", () => {
    expect(contract.assertInvokeRequest("document_browser_bounds", {
      browserId: "browser",
      x: 0,
      y: 36,
      width: 640,
      height: 480,
    })).toMatchObject({ width: 640, height: 480 });
    expect(() => contract.assertInvokeRequest("document_browser_bounds", {
      browserId: "browser",
      x: -1,
      y: 0,
      width: 640,
      height: 480,
    })).toThrow("non-negative");
    expect(() => contract.assertInvokeRequest("document_browser_bounds", {
      browserId: "browser",
      x: 0,
      y: 0,
      width: 0,
      height: 480,
    })).toThrow("positive");
  });

  it("validates embedded document browser visibility", () => {
    expect(contract.assertInvokeRequest("document_browser_visibility", {
      browserId: "browser",
      visible: false,
    })).toMatchObject({ browserId: "browser", visible: false });
    expect(() => contract.assertInvokeRequest("document_browser_visibility", {
      browserId: "browser",
      visible: "false",
    })).toThrow("visibility flag");
  });

  it("validates browser hub catalog commands", () => {
    expect(contract.assertInvokeRequest("document_browser_list", {})).toEqual({});
    expect(contract.assertInvokeRequest("document_browser_attach", {
      browserId: "browser-a",
    })).toMatchObject({ browserId: "browser-a" });
    expect(contract.assertInvokeRequest("document_browser_hub_close", {
      browserId: "browser-a",
    })).toMatchObject({ browserId: "browser-a" });
    expect(() => contract.assertInvokeRequest("document_browser_attach", {
      browserId: "",
    })).toThrow("browser id");
  });

  it("supports document previews and standalone HTTP(S) browser tabs", () => {
    expect(contract.assertInvokeRequest("document_browser_open", {
      folder: "K:\\AI\\MultiAgent",
      relativePath: "docs/index.html",
      sourceTabId: "doc:project-1:docs/index.html",
    })).toMatchObject({
      relativePath: "docs/index.html",
      sourceTabId: "doc:project-1:docs/index.html",
    });
    expect(contract.assertInvokeRequest("document_browser_open", {
      folder: "",
      relativePath: "",
      initialUrl: "https://www.google.com/",
    })).toMatchObject({ initialUrl: "https://www.google.com/" });
    expect(() => contract.assertInvokeRequest("document_browser_open", {
      folder: "",
      relativePath: "docs/index.html",
      initialUrl: "https://www.google.com/",
    })).toThrow("provided together");
    expect(() => contract.assertInvokeRequest("document_browser_open", {
      folder: "",
      relativePath: "",
      initialUrl: "file:///C:/secret.txt",
    })).toThrow("http or https");
    expect(() => contract.assertInvokeRequest("document_browser_open", {
      folder: "",
      relativePath: "",
      sourceTabId: "doc:project-1:docs/index.html",
      initialUrl: "https://www.google.com/",
    })).toThrow("source tab id");
  });

  it("allows only HTTP(S) navigation in the embedded browser", () => {
    expect(contract.assertInvokeRequest("document_browser_navigate", {
      browserId: "browser",
      url: "https://example.com/docs?q=multiagent",
    })).toMatchObject({ url: "https://example.com/docs?q=multiagent" });
    expect(() => contract.assertInvokeRequest("document_browser_navigate", {
      browserId: "browser",
      url: "file:///C:/secret.txt",
    })).toThrow("http or https");
    expect(() => contract.assertInvokeRequest("document_browser_navigate", {
      browserId: "browser",
      url: "not a url",
    })).toThrow("valid HTTP(S)");
  });

  it("validates browser element inspection mode and delivery intent", () => {
    expect(contract.assertInvokeRequest("document_browser_inspect", {
      browserId: "browser",
      enabled: true,
      sendToSession: true,
    })).toMatchObject({ enabled: true, sendToSession: true });
    expect(() => contract.assertInvokeRequest("document_browser_inspect", {
      browserId: "browser",
      enabled: "yes",
    })).toThrow("inspection flag");
    expect(() => contract.assertInvokeRequest("document_browser_inspect", {
      browserId: "browser",
      enabled: true,
      sendToSession: "yes",
    })).toThrow("delivery flag");
  });

  it("rejects commands and emitted events outside the contract", () => {
    expect(() => contract.assertInvokeRequest("shell_exec", {})).toThrow("Blocked");
    expect(() => contract.assertAllowed(
      contract.emittedSet,
      "pty:data",
      "event emission"
    )).toThrow("Blocked");
  });
});
