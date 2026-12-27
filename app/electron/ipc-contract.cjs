const INVOKE_COMMANDS = Object.freeze([
  "subagent_list",
  "collector_status", "collector_enroll", "collector_accounts", "collector_configure", "collector_flush", "collector_sources", "collector_pause",
  "accounts_removed", "codex_accounts_rename", "claude_accounts_rename", "codex_accounts_remove", "claude_accounts_remove",
  "browser_preferences_get",
  "browser_preferences_set",
  "browser_extensions_list", "browser_extensions_change",
  "idle_preferences_get", "idle_preferences_set", "idle_view_update", "idle_session_suspend",
  "notification_preferences_get", "notification_preferences_set", "power_policy_status", "notification_policy_check",
  "session_notifications_get", "session_notifications_set", "session_favorites_init", "session_favorite_set", "session_notes_get", "session_notes_save", "answer_question",
  "capacity_retry_get", "capacity_retry_cancel",
  "external_mailbox", "session_delivery_text", "session_deliveries_get", "session_queue_get", "session_queue_clear", "session_queue_resume",
  "voice_sessions",
  "voice_transcribe",
  "task_orchestration",
  "open_project_board", "project_board_snapshot", "project_board_delegated_wait", "project_board_transfer_detail", "project_board_ack", "project_board_ack_results", "project_board_preferences", "project_board_open_session", "project_board_session_action", "project_board_manage_session", "project_board_manage_project",
  "project_board_question", "project_board_retry_transfer",
  "saved_commands_get", "saved_commands_set", "saved_command_resolve", "project_startup_claim",
  "runtime_flags", "session_recovery",
  "app_startup_get", "app_startup_set",
  "codex_accounts_switch",
  "claude_accounts_switch",
  "claude_route_plan",
  "codex_accounts_list",
  "claude_accounts_list",
  "account_session_status",
  "account_pool_choices",
  "account_pool_manage",
  "claude_web_settings",
  "codex_accounts_create",
  "codex_accounts_add_api_key",
  "claude_accounts_create",
  "codex_accounts_login",
  "claude_accounts_login",
  "codex_accounts_cancel_login",
  "claude_accounts_cancel_login",
  "renderer_ready",
  "spawn_pty",
  "attach_terminal",
  "detach_terminal",
  "terminal_session_action",
  "write_pty",
  "submit_chat_message",
  "resize_pty",
  "kill_pty",
  "confirm_close",
  "show_main_window",
  "open_new_app_window",
  "get_detached_agents",
  "get_agent_window_usage",
  "get_active_codex_context_usage",
  "get_sidebar_session_models",
  "claim_agent_for_window",
  "set_desktop_pet_enabled",
  "update_desktop_pet",
  "desktop_pet_snapshot",
  "reset_desktop_pet_position",
  "show_open_dialog",
  "open_external_url",
  "open_store_product",
  "open_local_path",
  "open_folder_path",
  "reveal_local_path",
  "list_markdown_files",
  "document_browser_open",
  "document_browser_list",
  "document_browser_activity_list",
  "document_browser_activity_action",
  "document_browser_attach",
  "document_browser_hub_close",
  "document_browser_ready",
  "document_browser_bounds",
  "document_browser_visibility",
  "document_browser_back",
  "document_browser_forward",
  "document_browser_reload",
  "document_browser_navigate",
  "document_browser_open_external",
  "document_browser_inspect",
  "document_browser_attach_annotation",
  "document_browser_close",
  "read_markdown_file",
  "resolve_markdown_path",
  "list_directory",
  "list_git_submodules",
  "search_files",
  "read_text_file",
  "read_chat_transcript",
  "chat_blocks",
  "chat_block_details",
  "read_chat_images",
  "conversation_record_user_message",
  "conversation_storage_get",
  "conversation_storage_set",
  "session_storage_list",
  "session_storage_delete",
  "git_status",
  "git_changes",
  "git_stage",
  "git_unstage",
  "git_discard",
  "git_commit",
  "git_branches",
  "git_checkout",
  "git_diff_tool",
  "git_file_history",
  "git_log",
  "git_commit_files",
  "git_commit_diff",
  "git_create_session_worktree",
  "kill_resource_process",
  "resource_usage",
  "set_titlebar_overlay",
  "list_ports",
  "session_web_servers", "open_server_chrome",
  "kill_port_process",
  "create_file",
  "create_directory",
  "rename_path",
  "duplicate_path",
  "delete_path",
  "resolve_terminal_path",
  "read_image_data_url",
  "play_system_sound",
  "read_audio_file",
  "clipboard_read_text",
  "clipboard_write_text",
  "clipboard_write_image",
  "save_clipboard_image",
  "save_pasted_text",
  "check_tools",
  "qwen_region_get",
  "qwen_region_set",
  "show_native_notification",
  "resolve_cli_session",
  "resolve_cline_session",
  "relink_cli_session",
  "sync_remote_agents",
  "sync_remote_view",
  "sync_usage_catalog",
  "sync_monitor_state",
  "complete_remote_session_create",
  "complete_remote_session_activation",
  "session_restart_request_pending",
  "complete_remote_session_model",
  "complete_session_launch_settings",
  "validate_session_routing",
  "complete_session_routing",
  "validate_session_relocation",
  "complete_session_relocation",
  "validate_session_registry_change",
  "complete_session_registry_change",
  "restart_session_model",
  "get_session_model",
  "get_model_defaults",
  "get_default_model_catalog",
  "set_model_defaults",
  "set_session_model",
  "repair_active_hooks",
  "export_diagnostics",
  "usage_ingest_now",
  "usage_rate_limits_get",
  "usage_profile_visibility_set",
  "usage_config_get",
  "usage_config_set",
  "usage_server_status",
  "start_usage_server",
  "stop_usage_server",
  "remote_config_get",
  "remote_config_set",
  "remote_server_status",
  "start_remote_server",
  "stop_remote_server",
  "tunnel_status",
  "start_tunnel",
  "stop_tunnel",
  "remote_access_list",
  "remote_access_approve",
  "remote_access_revoke",
  "monitor_config_get",
  "monitor_config_set",
  "monitor_server_status",
  "monitor_lan_set", "monitor_lan_reset_link",
  "start_monitor_server",
  "stop_monitor_server",
  "ssh_password_set",
  "ssh_password_clear",
  "ssh_password_has",
  "ssh_test",
  "get_ssh_public_key",
  "generate_ssh_key",
  "check_for_update",
  "startup_update_check",
  "startup_update_dismiss",
  "download_and_install_update",
  "storage_snapshot_get",
  "persist_storage_snapshot",
  "reopen_state_get",
  "reopen_state_clear",
  "relaunch",
]);

const DELIVERED_EVENTS = Object.freeze([
  "project-board:open-session",
  "project-board:manage-session",
  "project-board:manage-project",
  "project-board:completions-reviewed",
  "accounts:changed",
  "usage:changed",
  "pty:data",
  "agent:idle-suspended", "agent:capacity-retry", "session:favorites", "agent:session-delivery", "terminal:bell", "pty:exit",
  "desktop-pet:update",
  "desktop-pet:position-reset",
  "desktop-pet:activate",
  "desktop-pet:close-requested",
  "remote:access-request",
  "remote:restart-session",
  "remote:create-session",
  "remote:rename-session",
  "remote:deactivate-session",
  "remote:session-model",
  "remote:session-launch-settings",
  "remote:session-routing",
  "remote:relocate-sessions",
  "remote:session-registry-change",
  "chat:changed",
  "app:close-requested",
  "app:close-cancelled",
  "agent:hook-event",
  "session:notifications",
  "session:notes",
  "native-notification:clicked",
  "update:progress",
  "session-detached",
  "sessions-reattached",
  "workspace:coordinator-changed",
  "document-browser:update",
  "document-browser:catalog-updated",
  "document-browser:show-tab",
]);

const EMITTED_EVENTS = Object.freeze([
  "desktop-pet:activate",
  "desktop-pet:close-requested",
]);

const invokeSet = new Set(INVOKE_COMMANDS);
const deliveredSet = new Set(DELIVERED_EVENTS);
const emittedSet = new Set(EMITTED_EVENTS);
const SESSION_ACTIONS = new Set(["sleep", "close", "restart", "quit"]);
const SESSION_STORAGE_TOOLS = new Set(["codex", "claude"]);
const SESSION_STORAGE_ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function assertAllowed(set, value, kind) {
  if (typeof value !== "string" || !set.has(value)) {
    throw new Error(`Blocked Electron ${kind}: ${String(value)}`);
  }
}

function assertObject(value) {
  if (value === undefined || value === null) return {};
  if (typeof value !== "object" || Array.isArray(value)) {
    throw new TypeError("Electron IPC args must be an object");
  }
  return value;
}

function assertId(args) {
  if (typeof args.id !== "string" || args.id.trim().length < 1 || args.id.length > 256) {
    throw new TypeError("Electron terminal id must be a non-empty string");
  }
}

function assertPositiveInteger(value, name, maximum = 10000) {
  if (!Number.isInteger(value) || value < 1 || value > maximum) {
    throw new TypeError(`Electron ${name} must be a positive integer`);
  }
}

function assertNonNegativeInteger(value, name, maximum = 10000) {
  if (!Number.isInteger(value) || value < 0 || value > maximum) {
    throw new TypeError(`Electron ${name} must be a non-negative integer`);
  }
}

function assertHttpUrl(value, name = "document browser URL") {
  if (typeof value !== "string" || value.trim().length < 1 || value.length > 8192) {
    throw new TypeError(`Electron ${name} must be a non-empty URL up to 8192 chars`);
  }
  let parsed;
  try {
    parsed = new URL(value);
  } catch {
    throw new TypeError(`Electron ${name} must be a valid HTTP(S) URL`);
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new TypeError(`Electron ${name} must use http or https`);
  }
}

function assertInvokeRequest(command, rawArgs) {
  assertAllowed(invokeSet, command, "command");
  const args = assertObject(rawArgs);
  switch (command) {
    case "save_pasted_text":
      if (typeof args.text !== "string" || !args.text.length || args.text.length > 8 * 1024 * 1024) {
        throw new TypeError("Pasted text must be a non-empty string up to 8 MiB.");
      }
      break;
    case 'session_recovery': {
      const keys = { offer: [], status: [], decide: ['checkpointId', 'restore', 'ids', 'continueIds'], claim: ['checkpointId', 'id'], launched: ['checkpointId', 'id', 'failed'] };
      const validIds = list => Array.isArray(list) && list.length <= 10000 && list.every(id => typeof id === 'string' && id && id.length <= 256 && !/[\x00-\x1f]/.test(id));
      if (!Object.hasOwn(keys, args.action) || Object.keys(args).some(k => k !== 'action' && !keys[args.action].includes(k))
        || !['offer', 'status'].includes(args.action) && (typeof args.checkpointId !== 'string' || !/^[a-f0-9-]{36}$/.test(args.checkpointId))
        || args.action === 'decide' && (typeof args.restore !== 'boolean' || (args.restore
          ? !validIds(args.ids) || !args.ids.length || !validIds(args.continueIds)
          : args.ids !== undefined || args.continueIds !== undefined))
        || ['claim', 'launched'].includes(args.action) && (typeof args.id !== 'string' || !args.id || args.id.length > 256 || /[\x00-\x1f]/.test(args.id))
        || args.failed !== undefined && typeof args.failed !== 'boolean') throw new TypeError('Invalid session recovery request');
      break;
    }
    case 'project_board_session_action':
      assertId(args);
      if (Object.keys(args).some(k => !['id', 'action', 'expectedActive'].includes(k)) || !['start', 'stop'].includes(args.action)
        || typeof args.expectedActive !== 'boolean') throw new TypeError('Invalid board session action');
      break;
    case 'project_board_manage_session':
      assertId(args);
      if (Object.keys(args).some(k => k !== 'id' && k !== 'action') || !['properties', 'rename', 'delete', 'hierarchy'].includes(args.action))
        throw new TypeError('Invalid board management request');
      break;
    case 'project_board_manage_project':
      if (Object.keys(args).some(key => key !== 'id' && key !== 'action') || !['new-session', 'hierarchy'].includes(args.action))
        throw new TypeError('Invalid board project management request');
      if (args.action === 'new-session' || args.id !== undefined) assertId(args);
      break;
    case 'open_project_board':
    case 'project_board_snapshot':
    case 'project_board_delegated_wait':
      if (Object.keys(args).some(key => command === 'open_project_board' || key !== 'revision')
        || args.revision !== undefined && !/^[a-f0-9]{64}$/.test(args.revision)) throw new TypeError('Invalid board snapshot');
      break;
    case "get_active_codex_context_usage":
      if (Object.keys(args).length) throw new TypeError("Unexpected context usage arguments");
      break;
    case "get_sidebar_session_models":
      if (Object.keys(args).length) throw new TypeError("Unexpected sidebar model arguments");
      break;
    case 'project_board_question':
    case 'project_board_ack':
    case 'project_board_ack_results':
    case 'project_board_open_session':
      if (command !== 'project_board_ack_results' || args.id !== undefined) assertId(args);
      if (Object.keys(args).some(key => !['id', ...(['project_board_ack', 'project_board_question'].includes(command) ? ['fingerprint', 'itemId'] : command === 'project_board_ack_results' ? ['results'] : ['compose', 'reviewResults'])].includes(key))
        || args.itemId !== undefined && (typeof args.itemId !== 'string' || !/^[a-f0-9]{64}$/.test(args.itemId))
        || ['project_board_ack', 'project_board_question'].includes(command) && (typeof args.fingerprint !== 'string' || !/^[a-f0-9]{64}$/.test(args.fingerprint))
        || command === 'project_board_question' && !args.itemId
        || command === 'project_board_open_session' && args.compose !== undefined && typeof args.compose !== 'boolean') throw new TypeError('Invalid board session');
      { const results = command === 'project_board_ack_results' ? args.results : args.reviewResults;
        if ((command === 'project_board_ack_results' || results !== undefined) && (!Array.isArray(results) || results.length > 1500 || results.some(r => !r || typeof r !== 'object' || Object.keys(r).some(k => !['id', 'fingerprint'].includes(k)) || typeof r.id !== 'string' || typeof r.fingerprint !== 'string' || !/^[a-f0-9]{64}$/.test(r.id) || !/^[a-f0-9]{64}$/.test(r.fingerprint)))) throw new TypeError('Invalid board result list'); }
      break;
    case 'project_board_retry_transfer':
    case 'project_board_transfer_detail':
      if (Object.keys(args).some(key => key !== 'id') || typeof args.id !== 'string' || !args.id || args.id.length > 128 || /[\x00-\x1f]/.test(args.id)) throw new TypeError('Invalid board transfer');
      break;
    case 'project_board_preferences': {
      const p = args.preferences;
      if (Object.keys(args).some(key => key !== 'preferences') || !p || typeof p !== 'object' || Array.isArray(p)
          || Object.keys(p).some(key => !['viewMode', 'edgeStyle', 'layoutVersion', 'zoom', 'x', 'y', 'collapsed', 'projectId', 'collapsedProjects', 'motion', 'projectPositions', 'sessionOrder', 'showSleeping', 'showStopped', 'activeOnly'].includes(key))
          || p.viewMode !== undefined && !['sessions', 'transfers', 'board'].includes(p.viewMode)
          || p.edgeStyle !== undefined && !['orthogonal', 'curved'].includes(p.edgeStyle)
          || ['showSleeping', 'showStopped', 'activeOnly'].some(key => p[key] !== undefined && typeof p[key] !== 'boolean')
          || p.sessionOrder !== undefined && (!Array.isArray(p.sessionOrder) || p.sessionOrder.length > 2000 || p.sessionOrder.some(id => typeof id !== 'string' || !id || id.length > 256 || /[\x00-\x1f]/.test(id)))
          || p.projectPositions !== undefined && (!p.projectPositions || typeof p.projectPositions !== 'object' || Array.isArray(p.projectPositions)
            || Object.keys(p.projectPositions).length > 2000 || Object.entries(p.projectPositions).some(([id, value]) => !id || id.length > 256 || /[\x00-\x1f]/.test(id)
              || !value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).length !== 2 || Object.keys(value).some(key => !['x', 'y'].includes(key))
              || ['x', 'y'].some(key => !Number.isFinite(value[key]) || Math.abs(value[key]) > 1000000)))
          || p.layoutVersion !== undefined && ![2, 3].includes(p.layoutVersion)
          || p.motion !== undefined && typeof p.motion !== 'boolean'
          || p.collapsedProjects !== undefined && (!Array.isArray(p.collapsedProjects) || p.collapsedProjects.length > 2000 || p.collapsedProjects.some(id => typeof id !== 'string' || id.length > 256))
        || ['zoom', 'x', 'y'].some(key => p[key] !== undefined && (!Number.isFinite(p[key]) || Math.abs(p[key]) > 1000000))
        || p.zoom !== undefined && (p.zoom < .2 || p.zoom > 2)
        || p.projectId !== undefined && p.projectId !== null && (typeof p.projectId !== 'string' || p.projectId.length > 256)
        || p.collapsed !== undefined && (!Array.isArray(p.collapsed) || p.collapsed.length > 2000 || p.collapsed.some(id => typeof id !== 'string' || id.length > 256))) throw new TypeError('Invalid board preferences');
      break;
    }
    case 'app_startup_get':
    case 'app_startup_set':
      if (Object.keys(args).some(key => command === 'app_startup_get' || !['enabled', 'background'].includes(key))
        || command === 'app_startup_set' && (typeof args.enabled !== 'boolean' || args.background !== undefined && typeof args.background !== 'boolean')) throw new TypeError('Invalid app startup setting');
      break;
    case 'remote_config_set':
      if (!args.config || typeof args.config !== 'object' || Array.isArray(args.config)
        || ['auto_start', 'auto_start_tunnel'].some(key => args.config[key] !== undefined && typeof args.config[key] !== 'boolean')) throw new TypeError('Invalid Remote startup setting');
      break;
    case "get_model_defaults":
    case "get_default_model_catalog":
    case "set_model_defaults":
      if (!["codex", "claude"].includes(args.provider)) throw new TypeError("Invalid model defaults provider");
      if (command !== "get_model_defaults") {
        if (typeof args.accountId !== "string" || !/^(?:default|[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})$/i.test(args.accountId)) throw new TypeError("Invalid model catalog account");
        if (args.codexPoolAccountId != null && (typeof args.codexPoolAccountId !== "string" || !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(args.codexPoolAccountId))) throw new TypeError("Invalid pool catalog account");
      }
      if (command !== "set_model_defaults") break;
      if (!Number.isSafeInteger(args.revision) || args.revision < 0 || !args.settings
        || (args.provider === "claude" && Object.hasOwn(args.settings, "serviceTier"))
        || (args.provider === "codex" && !["default", "fast"].includes(args.settings.serviceTier))) throw new TypeError("Invalid model defaults");
      if (typeof args.settings.model !== "string" || !/^[a-zA-Z0-9][a-zA-Z0-9._:/-]{0,127}$/.test(args.settings.model)
        || (args.settings.effort != null && (typeof args.settings.effort !== "string" || !/^(none|minimal|low|medium|high|xhigh|max|ultra)$/.test(args.settings.effort)))) throw new TypeError("Invalid model defaults");
      break;
    case "get_session_model":
      assertId(args);
      break;
    case "voice_sessions":
      assertId(args);
      break;
    case "voice_transcribe":
      assertId(args);
      if (!['base','small'].includes(args.model) || typeof args.pcm !== 'string' || args.pcm.length>640000)
        throw new TypeError('Invalid speech request');
      break;
    case "task_orchestration":
      if (typeof args.action !== 'string' || !['issues', 'list', 'get', 'navigation', 'catalog', 'policy', 'policy-save', 'plan', 'pause', 'resume', 'cancel', 'retry', 'override', 'review', 'answer', 'reconcile', 'finish'].includes(args.action)
        || !args.body || typeof args.body !== 'object' || Array.isArray(args.body) || JSON.stringify(args.body).length > 65536) throw new TypeError('Invalid task orchestration request');
      break;
    case "set_session_model":
      assertId(args);
      if (args.live === true ? args.restart != null : args.live != null || args.restart !== true) {
        throw new TypeError("Chat model changes must apply to the session");
      }
      if (!args.settings || typeof args.settings.model !== "string" || !/^[a-zA-Z0-9][a-zA-Z0-9._:/-]{0,127}$/.test(args.settings.model)
        || (args.settings.effort != null && (typeof args.settings.effort !== "string" || !/^(none|minimal|low|medium|high|xhigh|max|ultra)$/.test(args.settings.effort)))) {
        throw new TypeError("Invalid session model settings");
      }
      break;
    case "monitor_lan_set":
      if (args.allowedNetworks !== undefined) {
        if (args.enabled !== undefined || args.directAccess !== undefined || !Array.isArray(args.allowedNetworks) || args.allowedNetworks.length > 32 ||
            args.allowedNetworks.some(value => typeof value !== "string" || value.length > 64)) throw new TypeError("Invalid LAN allowed networks");
      } else if (args.directAccess !== undefined) {
        if (args.enabled !== undefined || typeof args.directAccess !== "boolean") throw new TypeError("Invalid LAN direct access state");
      } else if (typeof args.enabled !== "boolean") throw new TypeError("Invalid LAN access state");
      break;
    case "session_notes_save":
      assertId(args);
      assertNonNegativeInteger(args.revision, 'note revision', Number.MAX_SAFE_INTEGER);
      if (typeof args.text !== 'string' || Buffer.byteLength(args.text, 'utf8') > 65536) throw new TypeError('Session note exceeds 64 KB');
      break;
    case "session_queue_resume":
    case "session_queue_clear":
      assertId(args);
      assertPositiveInteger(args.through, "queue sequence", Number.MAX_SAFE_INTEGER);
      break;
    case "session_favorites_init":
      if (!Array.isArray(args.ids) || args.ids.length > 50000) throw new TypeError("Invalid favorites");
      for (const id of args.ids) assertId({ id });
      break;
    case "session_favorite_set":
      assertId(args);
      if (typeof args.favorite !== 'boolean') throw new TypeError("Invalid favorite");
      break;
    case "external_mailbox":
      if (!['list','register','revoke'].includes(args.action)) throw new TypeError('Invalid mailbox action');
      if (args.action === 'revoke') assertId(args);
      if (args.action === 'register' && (typeof args.projectId !== 'string' || typeof args.name !== 'string'))
        throw new TypeError('Missing registration fields');
      break;
    case "session_delivery_text":
      assertId(args);
      if (typeof args.messageId !== "string" || !/^[a-f0-9-]{36}$/.test(args.messageId)) throw new TypeError("Invalid message ID");
      break;
    case "session_queue_get":
      assertId(args);
      if (args.sequence !== undefined && (!Number.isSafeInteger(args.sequence) || args.sequence < 1)) throw new TypeError('Invalid message sequence');
      if (args.previews !== undefined && typeof args.previews !== 'boolean') throw new TypeError('Invalid queue preview flag');
      break;
    case "session_notes_get":
    case "session_notifications_get":
    case "capacity_retry_get":
    case "capacity_retry_cancel":
    case "session_deliveries_get":
    case "session_notifications_set":
      assertId(args);
      if (command === "session_notifications_set") {
        if (typeof args.enabled !== "boolean") throw new TypeError("Invalid session notification state");
        assertNonNegativeInteger(args.revision, "notification revision", Number.MAX_SAFE_INTEGER);
      }
      break;
    case "answer_question":
      assertId(args);
      for (const name of ["sessionId", "questionId"]) {
        if (typeof args[name] !== "string" || !args[name] || args[name].length > 200) throw new TypeError("Invalid question identity");
      }
      if (!Array.isArray(args.answers) || !args.answers.length || args.answers.length > 32) throw new TypeError("Invalid question answers");
      for (const answer of args.answers) {
        if (!answer || typeof answer.id !== "string" || !answer.id || answer.id.length > 200) throw new TypeError("Invalid answer identity");
        if (answer.optionIndex !== null) assertNonNegativeInteger(answer.optionIndex, "answer choice", 1000);
        if (answer.optionIndices != null) {
          if (answer.optionIndex !== null || !Array.isArray(answer.optionIndices) || answer.optionIndices.length > 12 || new Set(answer.optionIndices).size !== answer.optionIndices.length) throw new TypeError('Invalid multiple answer choices');
          for(const index of answer.optionIndices) assertNonNegativeInteger(index,'answer choice',11);
        }
        if (answer.text != null && (typeof answer.text !== "string" || answer.text.length > 2000 || /[\x00-\x1f\x7f]/.test(answer.text))) throw new TypeError("Invalid answer text");
      }
      break;
    case "account_session_status":
      assertId(args);
      if (!["codex", "claude"].includes(args.aiToolId)) throw new TypeError("Invalid account provider");
      if (typeof args.accountId !== "string" || (args.accountId !== "default" && !SESSION_STORAGE_ID_RE.test(args.accountId))) throw new TypeError("Invalid account id");
      if (args.codexPoolAccountId != null && (typeof args.codexPoolAccountId !== "string" || !SESSION_STORAGE_ID_RE.test(args.codexPoolAccountId))) throw new TypeError("Invalid routed account id");
      break;
    case "browser_extensions_list":
    case "browser_extensions_change":
      if (typeof args.profileId !== "string" || !args.profileId || args.profileId.length > 128) throw new TypeError("Invalid browser profile");
      if (command === "browser_extensions_change") {
        if (!["add", "remove", "toggle"].includes(args.action)) throw new TypeError("Invalid extension action");
        if (args.action === "add") assertPathString(args.directory, "extension directory");
        else assertId(args);
        if (args.action === "toggle" && typeof args.enabled !== "boolean") throw new TypeError("Invalid extension state");
      }
      break;
    case "codex_accounts_rename":
    case "claude_accounts_rename":
      if (typeof args.label !== "string" || !args.label.trim() || args.label.length > 80) throw new TypeError("Invalid account label");
      // falls through
    case "codex_accounts_remove":
    case "claude_accounts_remove":
      if (typeof args.accountId !== "string" || !SESSION_STORAGE_ID_RE.test(args.accountId)) throw new TypeError("Select an additional account");
      break;
    case "codex_accounts_add_api_key":
      if (Object.keys(args).some(key => !["label", "apiKey"].includes(key)) ||
        typeof args.apiKey !== "string" || !/^sk-[a-zA-Z0-9_-]{12,1021}$/.test(args.apiKey)) throw new TypeError("Invalid OpenAI API key format");
      // falls through
    case "codex_accounts_create":
    case "claude_accounts_create":
      if (typeof args.label !== "string" || !args.label.trim() || args.label.length > 80) throw new TypeError("Invalid Codex account label");
      break;
    case "account_pool_manage":
    case "claude_web_settings": {
      const keys = { list: [], configure: ["enabled"] };
      if (command === "account_pool_manage") Object.assign(keys, {
        create: ["label"], login: ["id", "method"], cancel: ["id"], update: ["id", "enabled"], rename: ["id", "label"],
        remove: ["id"], refresh_all: [], retry_storage: [],
      });
      const action = args.action;
      if (typeof action !== "string" || !Object.hasOwn(keys, action)
        || Object.keys(args).some(key => key !== "action" && !keys[action].includes(key))
        || keys[action].includes("id") && (typeof args.id !== "string" || !SESSION_STORAGE_ID_RE.test(args.id))
        || keys[action].includes("enabled") && typeof args.enabled !== "boolean"
        || keys[action].includes("label") && (typeof args.label !== "string" || !args.label.trim() || args.label.length > 80)
        || action === "login" && !["browser", "device"].includes(args.method)) throw new TypeError("Invalid account settings request");
      break;
    }
    case "claude_route_plan":
      assertId(args);
      if (typeof args.continuing !== "boolean" || (args.model != null &&
          (typeof args.model !== "string" || args.model.length > 160)) ||
          typeof args.accountId !== "string" || (args.accountId !== "default" && !SESSION_STORAGE_ID_RE.test(args.accountId))) {
        throw new TypeError("Invalid Claude routing request");
      }
      break;
    case "codex_accounts_switch":
    case "claude_accounts_switch":
      assertId(args);
      assertPathString(args.folder, "Codex session folder", true);
      if (args.sessionId != null && (typeof args.sessionId !== "string" || !SESSION_STORAGE_ID_RE.test(args.sessionId))) throw new TypeError("Invalid Codex session id");
      // falls through
    case "codex_accounts_login":
    case "claude_accounts_login":
      if (typeof args.accountId !== "string" || (args.accountId !== "default" && !SESSION_STORAGE_ID_RE.test(args.accountId))) throw new TypeError("Invalid Codex account id");
      break;
    case "resolve_cli_session":
    case "relink_cli_session":
      if (!["codex", "claude"].includes(args.aiToolId)
        && !(command === "resolve_cli_session" && args.aiToolId === "agy")) throw new TypeError("Invalid account provider");
      assertPathString(args.folder, "session folder", true);
      for (const key of ["codexAccountId", "claudeAccountId"]) {
        if (args[key] != null && (typeof args[key] !== "string" || (args[key] !== "default" && !SESSION_STORAGE_ID_RE.test(args[key])))) throw new TypeError("Invalid account id");
      }
      break;
    case "spawn_pty":
      assertId(args);
      if (args.claudeAutoRoute != null && (typeof args.claudeAutoRoute !== "boolean" || args.aiToolId !== "claude" || args.ssh)) throw new TypeError("Invalid Claude automatic routing");
      if (args.resumeContext !== undefined) {
        const resume = args.resumeContext;
        if (!resume || typeof resume !== 'object' || Array.isArray(resume)
          || Object.keys(resume).some(key => !['sessionId', 'folder'].includes(key))
          || typeof resume.sessionId !== 'string' || !/^[A-Za-z0-9_-]{1,256}$/.test(resume.sessionId)) throw new TypeError('Invalid session resume context');
        assertPathString(resume.folder, 'resume folder');
        if (/[\x00-\x1f]/.test(resume.folder)) throw new TypeError('Invalid resume folder');
      }
      if (args.initialPrompt != null && (typeof args.initialPrompt !== "string" || !args.initialPrompt.trim() || args.initialPrompt.length > 4096 || args.initialPrompt.includes("\0"))) throw new TypeError("Invalid initial handoff prompt");
      if (args.sessionInstructions != null && (typeof args.sessionInstructions !== "string" || !args.sessionInstructions.trim() || args.sessionInstructions.length > 20000 || args.sessionInstructions.includes("\0"))) throw new TypeError("Invalid session instructions");
      if (args.codexAccountId != null && (typeof args.codexAccountId !== "string" || (args.codexAccountId !== "default" && !SESSION_STORAGE_ID_RE.test(args.codexAccountId)))) throw new TypeError("Invalid Codex account id");
      if (args.codexPoolAccountId != null && (typeof args.codexPoolAccountId !== "string" || !SESSION_STORAGE_ID_RE.test(args.codexPoolAccountId))) throw new TypeError("Invalid routed account id");
      if (args.codexPoolDefaultAccountId != null && (typeof args.codexPoolDefaultAccountId !== "string" || !SESSION_STORAGE_ID_RE.test(args.codexPoolDefaultAccountId))) throw new TypeError("Invalid default routed account id");
      if (args.claudeAccountId != null && (typeof args.claudeAccountId !== "string" || (args.claudeAccountId !== "default" && !SESSION_STORAGE_ID_RE.test(args.claudeAccountId)))) throw new TypeError("Invalid Claude account id");
      assertPositiveInteger(args.cols, "terminal cols");
      assertPositiveInteger(args.rows, "terminal rows");
      break;
    case "attach_terminal":
      assertId(args);
      if (!Number.isInteger(args.afterSequence) || args.afterSequence < 0) {
        throw new TypeError("Electron terminal sequence must be a non-negative integer");
      }
      break;
    case "detach_terminal":
    case "kill_pty":
      assertId(args);
      break;
    case "claim_agent_for_window":
      if (
        typeof args.agentId !== "string" ||
        args.agentId.trim().length < 1 ||
        args.agentId.length > 256
      ) {
        throw new TypeError("Electron window agent id must be a non-empty string");
      }
      break;
    case "validate_session_relocation":
    case "validate_session_registry_change":
    case "validate_session_routing":
      for (const key of ["requestId", "id"]) {
        if (typeof args[key] !== 'string' || !SESSION_STORAGE_ID_RE.test(args[key])) throw new TypeError(`Electron relocation ${key} must be a UUID`);
      }
      break;
    case "session_restart_request_pending":
      for (const key of ["requestId", "id"]) {
        if (typeof args[key] !== "string" || !SESSION_STORAGE_ID_RE.test(args[key])) throw new TypeError(`Electron restart ${key} must be a UUID`);
      }
      if (!["activation", "model"].includes(args.kind)) throw new TypeError("Invalid restart request kind");
      break;
    case "restart_session_model":
      assertId(args);
      if (args.activationRequestId !== undefined && (typeof args.activationRequestId !== 'string' || !SESSION_STORAGE_ID_RE.test(args.activationRequestId))) throw new TypeError("Invalid activation request id");
      if (args.codexPoolAccountId != null && (typeof args.codexPoolAccountId !== "string" || !SESSION_STORAGE_ID_RE.test(args.codexPoolAccountId))) throw new TypeError("Invalid routed account id");
      break;
    case "complete_remote_session_create":
    case "complete_remote_session_activation":
    case "complete_remote_session_model":
    case "complete_session_launch_settings":
    case "complete_session_routing":
    case "complete_session_relocation":
    case "complete_session_registry_change":
      for (const key of ["requestId", "id"]) {
        if (
          typeof args[key] !== "string" ||
          !SESSION_STORAGE_ID_RE.test(args[key].trim())
        ) {
          throw new TypeError(`Electron remote session ${key} must be a UUID`);
        }
      }
      if (typeof args.ok !== "boolean") {
        throw new TypeError("Electron remote session result must include an ok flag");
      }
      if (
        args.error !== undefined &&
        (typeof args.error !== "string" || args.error.length > 1000)
      ) {
        throw new TypeError("Electron remote session error must be a string up to 1000 chars");
      }
      if (
        args.statusCode !== undefined &&
        ![400, 404, 409, 500, 503].includes(args.statusCode)
      ) {
        throw new TypeError("Electron remote session status code is invalid");
      }
      break;
    case "document_browser_open":
      assertPathString(args.folder, "document browser folder", true);
      assertPathString(args.relativePath, "document browser relative path", true);
      {
        const hasFolder = args.folder.trim().length > 0;
        const hasRelativePath = args.relativePath.trim().length > 0;
        if (hasFolder !== hasRelativePath) {
          throw new TypeError(
            "Electron document browser folder and relative path must be provided together"
          );
        }
        if (!hasFolder && args.useHome !== true) {
          assertHttpUrl(args.initialUrl, "document browser initial URL");
        } else if (args.initialUrl !== undefined && args.initialUrl !== "") {
          assertHttpUrl(args.initialUrl, "document browser initial URL");
        }
        if (args.sourceTabId !== undefined && (
          !hasFolder ||
          typeof args.sourceTabId !== "string" ||
          !args.sourceTabId.startsWith("doc:") ||
          args.sourceTabId.length > 8192
        )) {
          throw new TypeError("Electron document browser source tab id is invalid");
        }
      }
      if (args.agentId !== undefined && (
        typeof args.agentId !== "string" ||
        args.agentId.trim().length < 1 ||
        args.agentId.length > 256
      )) {
        throw new TypeError("Electron document browser agent id must be a non-empty string");
      }
      break;
    case "document_browser_bounds":
      if (
        typeof args.browserId !== "string" ||
        args.browserId.trim().length < 1 ||
        args.browserId.length > 128
      ) {
        throw new TypeError("Electron document browser id must be a non-empty string");
      }
      assertNonNegativeInteger(args.x, "document browser x");
      assertNonNegativeInteger(args.y, "document browser y");
      assertPositiveInteger(args.width, "document browser width");
      assertPositiveInteger(args.height, "document browser height");
      break;
    case "document_browser_activity_action":
      if (!["clear-history", "clear-downloads", "remove-history", "cancel", "show-folder"].includes(args.action)) throw new TypeError("Invalid browser activity action");
      if (!["clear-history", "clear-downloads"].includes(args.action) && (typeof args.id !== "string" || !args.id || args.id.length > 128)) throw new TypeError("Invalid browser activity ID");
      break;
    case "document_browser_attach":
    case "document_browser_hub_close":
    case "document_browser_ready":
    case "document_browser_back":
    case "document_browser_forward":
    case "document_browser_reload":
    case "document_browser_close":
      if (
        typeof args.browserId !== "string" ||
        args.browserId.trim().length < 1 ||
        args.browserId.length > 128
      ) {
        throw new TypeError("Electron document browser id must be a non-empty string");
      }
      break;
    case "document_browser_visibility":
      if (
        typeof args.browserId !== "string" ||
        args.browserId.trim().length < 1 ||
        args.browserId.length > 128
      ) {
        throw new TypeError("Electron document browser id must be a non-empty string");
      }
      if (typeof args.visible !== "boolean") {
        throw new TypeError("Electron document browser visibility flag must be boolean");
      }
      break;
    case "open_server_chrome":
    case "open_external_url":
      assertHttpUrl(args.url, "external URL");
      break;
    case "document_browser_navigate":
      if (
        typeof args.browserId !== "string" ||
        args.browserId.trim().length < 1 ||
        args.browserId.length > 128
      ) {
        throw new TypeError("Electron document browser id must be a non-empty string");
      }
      if (args.addressBar === true) {
        if (typeof args.url !== "string" || !args.url.trim() || args.url.length > 8192) throw new TypeError("Invalid browser address.");
      } else assertHttpUrl(args.url);
      break;
    case "document_browser_open_external":
      if (
        typeof args.browserId !== "string" ||
        args.browserId.trim().length < 1 ||
        args.browserId.length > 128
      ) {
        throw new TypeError("Electron document browser id must be a non-empty string");
      }
      break;
    case "document_browser_inspect":
      if (
        typeof args.browserId !== "string" ||
        args.browserId.trim().length < 1 ||
        args.browserId.length > 128
      ) {
        throw new TypeError("Electron document browser id must be a non-empty string");
      }
      if (typeof args.enabled !== "boolean") {
        throw new TypeError("Electron document browser inspection flag must be boolean");
      }
      if (args.sendToSession !== undefined && typeof args.sendToSession !== "boolean") {
        throw new TypeError("Electron document browser inspection delivery flag must be boolean");
      }
      break;
    case "document_browser_attach_annotation":
      if (
        typeof args.browserId !== "string" ||
        args.browserId.trim().length < 1 ||
        args.browserId.length > 128
      ) {
        throw new TypeError("Electron document browser id must be a non-empty string");
      }
      if (args.sendToSession !== undefined && typeof args.sendToSession !== "boolean") {
        throw new TypeError("Electron document browser annotation delivery flag must be boolean");
      }
      break;
    case "terminal_session_action":
      assertId(args);
      if (!SESSION_ACTIONS.has(args.action)) {
        throw new TypeError("Electron terminal session action is invalid");
      }
      break;
    case "write_pty":
      assertId(args);
      if (typeof args.data !== "string" || args.data.length > 1024 * 1024) {
        throw new TypeError("Electron terminal data must be a string up to 1 MiB");
      }
      break;
    case "submit_chat_message":
      assertId(args);
      if (typeof args.message !== "string" || !args.message.trim() || args.message.length > 1024 * 1024) {
        throw new TypeError("Chat message must be a non-empty string up to 1 MiB");
      }
      if (args.sessionId !== undefined && (typeof args.sessionId !== "string" || !args.sessionId.trim() || args.sessionId.length > 256)) {
        throw new TypeError("Chat conversation id is invalid");
      }
      if (args.steering !== undefined && typeof args.steering !== "boolean") throw new TypeError("Chat steering must be boolean");
      if (args.replaceDraft !== undefined && typeof args.replaceDraft !== "boolean") throw new TypeError("Chat terminal draft replacement must be boolean");
      break;
    case "resize_pty":
      assertId(args);
      assertPositiveInteger(args.cols, "terminal cols");
      assertPositiveInteger(args.rows, "terminal rows");
      break;
    case "list_directory":
      assertPathString(args.folder, "folder");
      assertPathString(args.relative, "relative path", true);
      break;
    case "list_git_submodules":
      assertPathString(args.folder, "folder");
      break;
    case "search_files":
      assertPathString(args.folder, "folder");
      if (typeof args.query !== "string") {
        throw new TypeError("Electron search_files query must be a string");
      }
      break;
    case "qwen_region_set":
      if (typeof args.region !== "string" || !args.region.trim()) {
        throw new TypeError("Electron qwen_region_set region must be a string");
      }
      break;
    case "read_text_file":
    case "create_file":
    case "create_directory":
    case "duplicate_path":
    case "delete_path":
      assertPathString(args.folder, "folder");
      assertPathString(args.relativePath, "relative path");
      break;
    case "rename_path":
      assertPathString(args.folder, "folder");
      assertPathString(args.relativePath, "relative path");
      assertPathString(args.newName, "new name");
      break;
    case "read_chat_transcript":
      if (typeof args.tool !== "string" || !args.tool.trim()) {
        throw new TypeError("Electron chat transcript tool must be a string");
      }
      assertPathString(args.path, "transcript path");
      break;
    case "chat_blocks":
      if (typeof args.id !== "string" || !args.id.trim()) {
        throw new TypeError("Electron chat_blocks id must be a string");
      }
      if (args.beforeSequence !== undefined) {
        assertPositiveInteger(args.beforeSequence, "chat block cursor", Number.MAX_SAFE_INTEGER);
      }
      if (args.afterSequence !== undefined) assertPositiveInteger(args.afterSequence, "chat update cursor", Number.MAX_SAFE_INTEGER);
      if (args.turnLimit !== undefined) assertPositiveInteger(args.turnLimit, "chat turn limit", 20);
      if (args.conversationId !== undefined && (typeof args.conversationId !== 'string' || !args.conversationId || args.conversationId.length > 200)) throw new TypeError('Invalid conversation identity');
      if (args.beforeSequence !== undefined && args.afterSequence !== undefined) throw new TypeError('Conflicting chat cursors');
      if (args.limit !== undefined) {
        assertPositiveInteger(args.limit, "chat block limit", 1000);
      }
      break;
    case "read_chat_images":
      if (typeof args.id !== "string" || !args.id.trim() || args.id.length > 256) throw new TypeError("Electron image agent id must be a non-empty string");
      assertPositiveInteger(args.sequence, "chat image block", Number.MAX_SAFE_INTEGER);
      break;
    case 'chat_block_details':
      for (const key of ['id', 'sessionId', 'conversationId']) {
        if (typeof args[key] !== 'string' || !args[key] || args[key].length > 200) throw new TypeError('Invalid chat detail identity');
      }
      if (!Array.isArray(args.sequences) || args.sequences.length < 1 || args.sequences.length > 20
        || args.sequences.some(sequence => !Number.isSafeInteger(sequence) || sequence < 1)) throw new TypeError('Invalid chat detail sequences');
      break;
    case "conversation_record_user_message":
      if (typeof args.id !== "string" || !args.id.trim() || args.id.length > 256) {
        throw new TypeError("Electron conversation agent id must be a non-empty string");
      }
      if (
        args.sessionId !== undefined &&
        (typeof args.sessionId !== "string" || args.sessionId.length > 256)
      ) {
        throw new TypeError("Electron conversation session id is invalid");
      }
      if (typeof args.text !== "string" || !args.text.trim() || args.text.length > 1024 * 1024) {
        throw new TypeError("Electron conversation message must be a non-empty string up to 1 MiB");
      }
      break;
    case "conversation_storage_set":
      if (
        args.path !== undefined &&
        args.path !== null &&
        (typeof args.path !== "string" || args.path.length > 4096)
      ) {
        throw new TypeError("Electron conversation storage path is invalid");
      }
      break;
    case "session_storage_list":
      assertPathString(args.folder, "session storage folder");
      if (
        args.includeAllProjectSessions !== undefined &&
        typeof args.includeAllProjectSessions !== "boolean"
      ) {
        throw new TypeError("Electron session storage project scope is invalid");
      }
      if (
        !Array.isArray(args.sessions ?? []) ||
        (!args.includeAllProjectSessions && (args.sessions ?? []).length < 1) ||
        (args.sessions ?? []).length > 200 ||
        (args.sessions ?? []).some(
          (entry) =>
            !entry ||
            !SESSION_STORAGE_TOOLS.has(entry.aiToolId) ||
            typeof entry.sessionId !== "string" ||
            !SESSION_STORAGE_ID_RE.test(entry.sessionId.trim())
        )
      ) {
        throw new TypeError("Electron session storage queries are invalid");
      }
      break;
    case "session_storage_delete":
      assertPathString(args.folder, "session storage folder");
      if (!SESSION_STORAGE_TOOLS.has(args.aiToolId)) {
        throw new TypeError("Electron session storage tool is invalid");
      }
      if (
        typeof args.sessionId !== "string" ||
        !SESSION_STORAGE_ID_RE.test(args.sessionId.trim())
      ) {
        throw new TypeError("Electron session storage id is invalid");
      }
      if (
        args.agentId !== undefined &&
        (typeof args.agentId !== "string" || !args.agentId.trim() || args.agentId.length > 256)
      ) {
        throw new TypeError("Electron session storage agent id is invalid");
      }
      break;
    case "git_status":
    case "git_create_session_worktree":
      if (Object.keys(args).some(k => !['projectId', 'sessionId'].includes(k)) || typeof args.projectId !== 'string' || !args.projectId || args.projectId.length > 256 || typeof args.sessionId !== 'string' || !/^[a-f0-9-]{36}$/i.test(args.sessionId)) throw new TypeError('Invalid session worktree request');
      break;
    case "git_changes":
      assertPathString(args.folder, "folder");
      break;
    case "git_stage":
    case "git_unstage":
    case "git_discard":
      assertPathString(args.folder, "folder");
      if (
        !Array.isArray(args.paths) ||
        args.paths.length < 1 ||
        args.paths.length > 500 ||
        args.paths.some(
          (p) => typeof p !== "string" || !p.trim() || p.length > 4096
        )
      ) {
        throw new TypeError("Electron git paths must be 1-500 non-empty strings");
      }
      break;
    case "git_commit":
      assertPathString(args.folder, "folder");
      if (
        typeof args.message !== "string" ||
        !args.message.trim() ||
        args.message.length > 5000
      ) {
        throw new TypeError("Electron git commit message must be a non-empty string");
      }
      if (
        args.paths !== undefined &&
        (!Array.isArray(args.paths) ||
          args.paths.length > 500 ||
          args.paths.some((p) => typeof p !== "string" || !p.trim() || p.length > 4096))
      ) {
        throw new TypeError("Electron git commit paths must be strings");
      }
      break;
    case "git_branches":
      assertPathString(args.folder, "folder");
      break;
    case "git_checkout":
      assertPathString(args.folder, "folder");
      if (typeof args.branch !== "string" || !args.branch.trim() || args.branch.length > 255) {
        throw new TypeError("Electron git branch must be a non-empty string");
      }
      break;
    case "git_diff_tool":
      assertPathString(args.folder, "folder");
      assertPathString(args.relativePath, "relative path");
      if (typeof args.command !== "string" || args.command.length > 4096) {
        throw new TypeError("Electron diff tool command must be a string");
      }
      if (args.ref !== undefined && (typeof args.ref !== "string" || args.ref.length > 255)) {
        throw new TypeError("Electron diff tool ref must be a string");
      }
      break;
    case "git_file_history":
      assertPathString(args.folder, "folder");
      assertPathString(args.relativePath, "relative path");
      break;
    case "git_log":
      assertPathString(args.folder, "folder");
      if (args.path !== undefined && (typeof args.path !== "string" || args.path.length > 4096)) {
        throw new TypeError("Electron git log path must be a string");
      }
      if (args.search !== undefined && (typeof args.search !== "string" || args.search.length > 200)) {
        throw new TypeError("Electron git log search must be a string");
      }
      if (args.skip !== undefined && typeof args.skip !== "number") {
        throw new TypeError("Electron git log skip must be a number");
      }
      if (args.limit !== undefined && typeof args.limit !== "number") {
        throw new TypeError("Electron git log limit must be a number");
      }
      break;
    case "git_commit_files":
      assertPathString(args.folder, "folder");
      if (typeof args.hash !== "string" || args.hash.length > 64) {
        throw new TypeError("Electron git commit hash must be a string");
      }
      break;
    case "git_commit_diff":
      assertPathString(args.folder, "folder");
      if (typeof args.hash !== "string" || args.hash.length > 64) {
        throw new TypeError("Electron git commit hash must be a string");
      }
      assertPathString(args.relativePath, "relative path");
      break;
    case "session_web_servers":
      assertId(args);
      // falls through
    case "list_ports":
      if (args.projects !== undefined) {
        if (
          !Array.isArray(args.projects) ||
          args.projects.length > 200 ||
          args.projects.some(
            (p) =>
              !p ||
              typeof p.id !== "string" ||
              typeof p.folder !== "string" ||
              p.folder.length > 4096
          )
        ) {
          throw new TypeError("Electron ports projects list is invalid");
        }
      }
      break;
    case "resource_usage":
      if (args.summaryOnly !== undefined && typeof args.summaryOnly !== "boolean") {
        throw new TypeError("Electron resource_usage arguments are invalid");
      }
      break;
    case "kill_resource_process":
      if (typeof args.id !== "string" || !args.id || args.id.length > 256 ||
          !Number.isSafeInteger(args.pid) || args.pid <= 4 || typeof args.tree !== "boolean" ||
          ![args.born, args.rootBorn].every(value => typeof value === "string" && /^\d{16,19}$/.test(value))) {
        throw new TypeError("Electron kill_resource_process arguments are invalid");
      }
      break;
    case "kill_port_process":
      if (
        !Number.isInteger(args.pid) ||
        args.pid < 1 ||
        args.pid > 2 ** 31 ||
        !Number.isInteger(args.port) ||
        args.port < 1 ||
        args.port > 65535
      ) {
        throw new TypeError("Electron kill_port_process arguments are invalid");
      }
      break;
    case "set_titlebar_overlay":
      for (const key of ["color", "symbolColor"]) {
        const value = args[key];
        if (
          value !== undefined &&
          (typeof value !== "string" || !/^#[0-9a-fA-F]{3,8}$/.test(value))
        ) {
          throw new TypeError("Electron titlebar overlay colors must be hex strings");
        }
      }
      break;
    case "usage_profile_visibility_set":
      if (typeof args.profileKey !== "string" || !/^(codex|claude):(default|[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})$/.test(args.profileKey) || typeof args.hidden !== "boolean") throw new TypeError("Invalid usage profile visibility");
      break;
  }
  return args;
}

function assertPathString(value, name, allowEmpty = false) {
  if (typeof value !== "string" || value.length > 4096) {
    throw new TypeError(`Electron ${name} must be a string up to 4096 chars`);
  }
  if (!allowEmpty && value.trim().length < 1) {
    throw new TypeError(`Electron ${name} must be a non-empty string`);
  }
}

module.exports = {
  INVOKE_COMMANDS,
  DELIVERED_EVENTS,
  EMITTED_EVENTS,
  assertAllowed,
  assertInvokeRequest,
  invokeSet,
  deliveredSet,
  emittedSet,
};
