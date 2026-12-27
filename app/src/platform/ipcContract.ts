export type RuntimeCommand =
  | "open_project_board" | "project_board_snapshot" | "project_board_delegated_wait" | "project_board_transfer_detail" | "project_board_ack" | "project_board_ack_results" | "project_board_preferences" | "project_board_open_session" | "project_board_session_action" | "project_board_manage_session" | "project_board_manage_project"
  | "project_board_question" | "project_board_retry_transfer"
  | "app_startup_get" | "app_startup_set"
  | "collector_status" | "collector_enroll" | "collector_accounts" | "collector_configure" | "collector_flush" | "collector_sources" | "collector_pause"
  | "accounts_removed" | "codex_accounts_rename" | "claude_accounts_rename" | "codex_accounts_remove" | "claude_accounts_remove"
  | "idle_preferences_get" | "idle_preferences_set" | "idle_view_update" | "idle_session_suspend"
  | "notification_preferences_get" | "notification_preferences_set" | "power_policy_status" | "notification_policy_check"
  | "session_notifications_get" | "session_notifications_set" | "answer_question"
  | "session_favorites_init" | "session_favorite_set" | "session_notes_get" | "session_notes_save"
  | "capacity_retry_get" | "capacity_retry_cancel"
  | "external_mailbox" | "session_delivery_text" | "session_deliveries_get" | "session_queue_get" | "session_queue_clear" | "session_queue_resume"
  | "voice_sessions" | "voice_transcribe"
  | "task_orchestration"
  | "saved_commands_get" | "saved_commands_set" | "saved_command_resolve" | "project_startup_claim"
  | "browser_preferences_get" | "browser_preferences_set"
  | "browser_extensions_list" | "browser_extensions_change"
  | "codex_accounts_switch"
  | "claude_accounts_switch"
  | "claude_route_plan"
  | "codex_accounts_list"
  | "claude_accounts_list"
  | "account_session_status"
  | "account_pool_choices"
  | "account_pool_manage"
  | "claude_web_settings"
  | "codex_accounts_create"
  | "codex_accounts_add_api_key"
  | "claude_accounts_create"
  | "codex_accounts_login"
  | "claude_accounts_login"
  | "codex_accounts_cancel_login"
  | "claude_accounts_cancel_login"
  | "runtime_flags" | "session_recovery" | "renderer_ready" | "spawn_pty"
  | "attach_terminal" | "detach_terminal" | "terminal_session_action"
  | "write_pty" | "submit_chat_message" | "resize_pty" | "kill_pty" | "confirm_close"
  | "show_main_window" | "open_new_app_window" | "get_detached_agents"
  | "get_agent_window_usage" | "get_active_codex_context_usage" | "get_sidebar_session_models" | "claim_agent_for_window" | "set_desktop_pet_enabled"
  | "update_desktop_pet" | "desktop_pet_snapshot" | "reset_desktop_pet_position"
  | "show_open_dialog" | "open_external_url" | "open_store_product" | "open_local_path"
  | "open_folder_path" | "reveal_local_path" | "list_markdown_files"
  | "document_browser_activity_list" | "document_browser_activity_action"
  | "document_browser_open" | "document_browser_list" | "document_browser_attach"
  | "document_browser_hub_close" | "document_browser_ready" | "document_browser_bounds"
  | "document_browser_visibility"
  | "document_browser_back" | "document_browser_forward"
  | "document_browser_reload" | "document_browser_navigate" | "document_browser_open_external"
  | "document_browser_inspect" | "document_browser_attach_annotation" | "document_browser_close"
  | "read_markdown_file" | "resolve_markdown_path" | "list_directory"
  | "list_git_submodules"
  | "subagent_list" | "read_text_file" | "read_chat_transcript" | "chat_blocks" | "chat_block_details" | "read_chat_images" | "search_files"
  | "conversation_record_user_message" | "conversation_storage_get" | "conversation_storage_set"
  | "session_storage_list" | "session_storage_delete"
  | "git_status" | "git_changes" | "git_stage"
  | "git_unstage" | "git_discard" | "git_commit"
  | "git_branches" | "git_checkout" | "git_diff_tool" | "git_file_history"
  | "git_log" | "git_commit_files" | "git_commit_diff"
  | "git_create_session_worktree"
  | "kill_resource_process" | "resource_usage"
  | "set_titlebar_overlay"
  | "list_ports" | "kill_port_process"
  | "session_web_servers" | "open_server_chrome"
  | "create_file" | "create_directory"
  | "rename_path" | "duplicate_path" | "delete_path"
  | "resolve_terminal_path"
  | "read_image_data_url" | "play_system_sound" | "read_audio_file"
  | "clipboard_read_text" | "clipboard_write_text" | "clipboard_write_image" | "save_clipboard_image" | "save_pasted_text"
  | "check_tools" | "qwen_region_get" | "qwen_region_set"
  | "show_native_notification"
  | "resolve_cli_session" | "resolve_cline_session" | "relink_cli_session" | "sync_remote_agents"
  | "sync_remote_view" | "sync_usage_catalog" | "sync_monitor_state"
  | "complete_remote_session_create" | "complete_remote_session_activation" | "session_restart_request_pending"
  | "complete_remote_session_model" | "complete_session_launch_settings" | "validate_session_relocation" | "complete_session_relocation" | "restart_session_model" | "get_session_model" | "set_session_model"
  | "validate_session_registry_change" | "complete_session_registry_change"
  | "validate_session_routing" | "complete_session_routing"
  | "get_model_defaults" | "get_default_model_catalog" | "set_model_defaults"
  | "repair_active_hooks" | "export_diagnostics" | "usage_ingest_now"
  | "usage_rate_limits_get"
  | "usage_profile_visibility_set"
  | "usage_config_get" | "usage_config_set" | "usage_server_status"
  | "start_usage_server" | "stop_usage_server" | "remote_config_get"
  | "remote_config_set" | "remote_server_status" | "start_remote_server"
  | "stop_remote_server" | "tunnel_status" | "start_tunnel" | "stop_tunnel"
  | "remote_access_list" | "remote_access_approve" | "remote_access_revoke"
  | "monitor_config_get" | "monitor_config_set" | "monitor_server_status"
  | "monitor_lan_set" | "monitor_lan_reset_link"
  | "start_monitor_server" | "stop_monitor_server" | "ssh_password_set"
  | "ssh_password_clear" | "ssh_password_has" | "ssh_test"
  | "get_ssh_public_key" | "generate_ssh_key" | "check_for_update"
  | "startup_update_check" | "startup_update_dismiss"
  | "download_and_install_update" | "storage_snapshot_get"
  | "persist_storage_snapshot"
  | "reopen_state_get" | "reopen_state_clear" | "relaunch";

export type RuntimeEventName =
  | "project-board:open-session" | "project-board:manage-session" | "project-board:manage-project" | "project-board:completions-reviewed"
  | "accounts:changed"
  | "usage:changed"
  | "pty:data" | "agent:idle-suspended" | "agent:capacity-retry" | "session:favorites" | "agent:session-delivery" | "terminal:bell" | "pty:exit" | "desktop-pet:update"
  | "desktop-pet:position-reset" | "desktop-pet:activate"
  | "desktop-pet:close-requested" | "remote:access-request"
  | "remote:restart-session" | "remote:create-session" | "remote:rename-session" | "remote:deactivate-session"
  | "remote:session-model"
  | "remote:session-launch-settings"
  | "remote:session-routing"
  | "remote:relocate-sessions"
  | "remote:session-registry-change"
  | "chat:changed"
  | "app:close-requested" | "app:close-cancelled" | "agent:hook-event" | "session:notifications"
  | "session:notes"
  | "native-notification:clicked" | "update:progress"
  | "session-detached" | "sessions-reattached"
  | "workspace:coordinator-changed" | "document-browser:update"
  | "document-browser:catalog-updated"
  | "document-browser:show-tab";

export type RuntimeEmittedEventName =
  | "desktop-pet:activate"
  | "desktop-pet:close-requested";

export type TerminalSessionAction = "sleep" | "close" | "restart" | "quit";

export type TerminalDataPayload = {
  id: string;
  data: string;
  sequenceStart?: number;
  sequenceEnd?: number;
  resetRequired?: boolean;
  truncated?: boolean;
};

export type TerminalReplay = Required<
  Pick<TerminalDataPayload, "data" | "sequenceStart" | "sequenceEnd">
> & {
  resetRequired: boolean;
  truncated: boolean;
};

export type SpawnTerminalResult = { reattached: boolean; cancelled?: boolean };

export type SpawnTerminalArgs = {
  resumeContext?: import('../types').SessionResumeContext;
  sessionInstructions?: string;
  sessionReferenceFolders?: { path: string; access: "read" | "write" }[];
  poolResumeOwnerId?: string;
  modelSettings?: import("../../electron/shared/session-model.mjs").SessionModel;
  launchOptions?: import("../lib/launchOptions").LaunchOptions;
  initialPrompt?: string;
  codexAccountId?: string;
  codexPoolAccountId?: string;
  codexPoolDefaultAccountId?: string;
  claudeAccountId?: string;
  claudeAutoRoute?: boolean;
  id: string;
  shell: string | null;
  cwd: string;
  initCommand: string;
  aiToolId: string;
  ssh: unknown;
  cols: number;
  rows: number;
};

export type DirectoryEntry = {
  name: string;
  relative_path: string;
  is_dir: boolean;
};

export type GitSubmoduleEntry = {
  name: string;
  relative_path: string;
  url: string;
  initialized: boolean;
};

export type TextFileResult =
  | { kind: "text"; content: string }
  | { kind: "binary" }
  | { kind: "too_large"; size: number };

export type DocumentBrowserSnapshot = {
  browserId: string;
  tabId?: string;
  agentId?: string | null;
  profileId?: string;
  profileLabel?: string;
  title: string;
  relativePath: string;
  url: string;
  canGoBack: boolean;
  canGoForward: boolean;
  loading: boolean;
  hoveredElement?: unknown;
  selectedElement?: unknown;
  annotation?: unknown;
  annotationDelivery?: unknown;
  hasAnnotation?: boolean;
  inspectionMode?: boolean;
  inspectionSendToSession?: boolean;
  error?: string;
  background?: boolean;
};

export type DocumentBrowserCatalog = {
  tabs: DocumentBrowserSnapshot[];
  closedBrowserId?: string;
  closedSourceTabId?: string;
};

export type GitStatusLetter = "M" | "A" | "U" | "D" | "R";

export type GitStatusResult = {
  is_repo: boolean;
  entries: Array<{ relative_path: string; status: GitStatusLetter }>;
};

export type GitChangeEntry = {
  relative_path: string;
  status: GitStatusLetter;
  additions: number;
  deletions: number;
};

export type ResourceMetrics = {
  cpu_percent: number;
  memory_bytes: number; // Windows private commit, POSIX RSS
  private_working_set_bytes: number | null;
};

export type ResourceProcess = ResourceMetrics & {
  pid: number; depth: number; name: string; born: string;
};

export type ResourceSessionUsage = ResourceMetrics & {
  processes: ResourceProcess[];
  server_processes: ResourceProcess[];
  id: string;
  pid: number;
  process_count: number;
};

export type ResourceUsageResult = {
  updated_at: number;
  sampled: boolean;
  total_cpu_percent: number;
  total_memory_bytes: number;
  total_private_working_set_bytes: number | null;
  outside: ResourceMetrics & { process_count: number };
  memory_kind: "private-commit" | "resident";
  total_process_count: number;
  system_memory_bytes: number;
  sessions: ResourceSessionUsage[];
};

export type PortEntry = {
  port: number;
  pid: number;
  connect_host: string;
  process_name: string;
  kind: "workspace" | "external";
  terminal_id: string | null;
  project_id: string | null;
  own_app: boolean;
};

export type PortsResult = {
  updated_at: number;
  sampled: boolean;
  ports: PortEntry[];
};

export type ChatDiffLine = { type: "add" | "del" | "context" | "meta"; text: string };
export type ChatFileChange = { operation: "add" | "edit" | "delete" | "rename"; additions?: number; deletions?: number; diff: ChatDiffLine[]; truncated?: boolean };
export type ChatImageSource = { path?: string; dataUrl?: string; url?: string };
export type TerminalPathResolution = { kind: "image" | "html" | "markdown" | "folder" | "file"; path: string };

export type ChatSessionMessage = {
  transport?: 'native';
  readAt?: number | null;
  startedAt?: number | null;
  deliveryId: string;
  messageId?: string;
  sourceId: string;
  sourceName: string;
  targetId: string;
  targetName: string;
  message: string | null;
  createdAt: number;
};

export type ChatBlock = {
  role: "user" | "assistant" | "tool";
  kind: "text" | "reasoning" | "tool-call" | "tool-result" | "image";
  text?: string;
  sessionMessage?: ChatSessionMessage;
  name?: string;
  input?: unknown;
  summary?: string;
  diff?: ChatDiffLine[];
  output?: string;
  isError?: boolean;
  sequence?: number;
  deferred?: boolean;
  callId?: string;
  fileChanges?: (ChatFileChange & { path: string })[];
};

export type ChatBlocksResult = {
  blocks: ChatBlock[];
  truncated?: boolean;
  missing?: boolean;
  unsupported?: boolean;
  tool?: string;
  lifecycle?: "working" | "idle";
  lifecycleAt?: number;
  activeTool?: string;
  pendingQuestion?: { id: string; toolName: string; question: string; async?: boolean; answeredIndices?: number[] } | null;
  sessionId?: string;
  conversationId?: string | null;
  hasOlder?: boolean;
  firstSequence?: number | null;
  lastSequence?: number | null;
  pageMode?: 'initial' | 'older' | 'delta' | 'tail';
  hasNewer?: boolean;
  newerWindow?: boolean;
  total?: number;
  indexing?: boolean;
  artifacts?: ConversationArtifact[];
};

export type ConversationArtifact = {
  kind: string;
  path: string;
  size: number;
  modifiedAt: number | null;
  sourceSequence?: number;
  usage?: "output" | "reference";
  change?: ChatFileChange;
};

export type ConversationStorageStatus = {
  path: string;
  defaultPath: string;
  custom: boolean;
  databasePath: string;
  available: boolean;
  error: string | null;
  bytes: number;
  conversations: number;
  blocks: number;
  artifacts: number;
};

export type SessionStorageQuery = {
  aiToolId: "codex" | "claude";
  sessionId: string;
};

export type SessionStorageEntry = SessionStorageQuery & {
  bytes: number;
  fileCount: number;
  updatedAt: number;
  primaryPath: string | null;
  paths: string[];
};

export type GitFileCommit = {
  hash: string;
  subject: string;
  date: string;
  author: string;
};

export type GitLogCommit = {
  hash: string;
  shortHash: string;
  parents: string[];
  author: string;
  date: string;
  relDate: string;
  refs: string[];
  subject: string;
};

export type GitLogResult = { commits: GitLogCommit[]; hasMore: boolean };

export type GitCommitFile = {
  relative_path: string;
  status: GitStatusLetter;
  additions: number;
  deletions: number;
};

export type GitCommitDetail = {
  hash: string;
  shortHash: string;
  parents: string[];
  author: string;
  email: string;
  date: string;
  relDate: string;
  message: string;
  files: GitCommitFile[];
};

export type GitChangesResult = {
  is_repo: boolean;
  branch: string;
  upstream: string | null;
  ahead: number;
  behind: number;
  staged: GitChangeEntry[];
  unstaged: GitChangeEntry[];
  commits: Array<{ hash: string; subject: string }>;
};

export type RuntimeCommandContract = {
  save_pasted_text: { args: { text: string }; result: string };
  open_store_product: { args: Record<string, never>; result: null };
  claude_route_plan: {
    args: { id: string; accountId: string; continuing: boolean; model?: string };
    result: { accountId: string; reattached?: boolean };
  };
  spawn_pty: { args: SpawnTerminalArgs; result: SpawnTerminalResult };
  complete_remote_session_create: {
    args: {
      requestId: string;
      id: string;
      ok: boolean;
      error?: string;
      startError?: string;
      statusCode?: 400 | 404 | 409 | 500 | 503;
    };
    result: boolean;
  };
  session_restart_request_pending: {
    args: { requestId: string; id: string; kind: "activation" | "model" };
    result: boolean;
  };
  complete_remote_session_activation: {
    args: {
      requestId: string;
      id: string;
      ok: boolean;
      error?: string;
      statusCode?: 400 | 404 | 409 | 500 | 503;
    };
    result: boolean;
  };
  complete_remote_session_model: {
    args: { requestId: string; id: string; ok: boolean; restarted?: boolean; error?: string; statusCode?: 400 | 404 | 409 | 500 | 503 };
    result: boolean;
  };
  complete_session_launch_settings: {
    args: { requestId: string; id: string; ok: boolean; error?: string; statusCode?: 400 | 404 | 409 | 500 | 503 };
    result: boolean;
  };
  validate_session_routing: {
    args: { requestId: string; id: string };
    result: { ok: boolean; change?: { sessionId: string; accountId: string | null; expectedAccountId: string | null }; error?: string; statusCode?: 400 | 404 | 409 | 500 | 503 };
  };
  complete_session_routing: {
    args: { requestId: string; id: string; ok: boolean; error?: string; statusCode?: 400 | 404 | 409 | 500 | 503 };
    result: boolean;
  };
  validate_session_relocation: {
    args: { requestId: string; id: string };
    result: { ok: boolean; moves?: import('../lib/sessionRelocation').SessionMove[]; error?: string; statusCode?: 400 | 404 | 409 | 500 | 503 };
  };
  validate_session_registry_change: {
    args: { requestId: string; id: string };
    result: { ok: boolean; operation?: 'organize' | 'stop' | 'delete'; sessionId?: string; changes?: import('../lib/sessionOrganization').SessionOrganizationChange[];
      expectedProjectId?: string; expectedName?: string; childIds?: string[]; error?: string; statusCode?: 400 | 404 | 409 | 500 | 503 };
  };
  complete_session_registry_change: {
    args: { requestId: string; id: string; ok: boolean; error?: string; statusCode?: 400 | 404 | 409 | 500 | 503 };
    result: boolean;
  };
  complete_session_relocation: {
    args: { requestId: string; id: string; ok: boolean; error?: string; statusCode?: 400 | 404 | 409 | 500 | 503 };
    result: boolean;
  };
  restart_session_model: {
    args: { id: string; expectedSessionId?: string; interrupt?: boolean; codexPoolAccountId?: string | null; activationRequestId?: string };
    result: { sessionId: string | null; poolResumeOwnerId?: string; claudeHandoff?: { accountId: string; blocks: ChatBlock[] } };
  };
  get_session_model: {
    args: { id: string };
    result: import("../../electron/shared/session-model.mjs").SessionModelCatalog;
  };
  get_model_defaults: {
    args: { provider: "codex" | "claude" };
    result: import("../../electron/shared/session-model.mjs").SessionModelDefaultsSnapshot;
  };
  get_default_model_catalog: {
    args: { provider: "codex" | "claude"; accountId: string; codexPoolAccountId?: string | null };
    result: import("../../electron/shared/session-model.mjs").ProviderModelCatalog;
  };
  set_model_defaults: {
    args: { provider: "codex" | "claude"; accountId: string; codexPoolAccountId?: string | null; settings: import("../../electron/shared/session-model.mjs").SessionModel; revision: number };
    result: import("../../electron/shared/session-model.mjs").SessionModelDefaultsSnapshot;
  };
  set_session_model: {
    args: { id: string; settings: import("../../electron/shared/session-model.mjs").SessionModel } & ({ restart: true } | { live: true });
    result: { id: string; restarted: boolean; applied?: boolean; current?: import("../../electron/shared/session-model.mjs").SessionModel };
  };
  document_browser_open: {
    args: {
      folder: string;
      relativePath: string;
      sourceTabId?: string;
      agentId?: string;
      initialUrl?: string;
      useHome?: boolean;
      profileId?: string;
    };
    result: { browserId: string };
  };
  document_browser_activity_list: {
    args: Record<string, never>;
    result: BrowserActivitySnapshot;
  };
  document_browser_activity_action: {
    args: { action: "clear-history" | "clear-downloads" | "remove-history" | "cancel" | "show-folder"; id?: string };
    result: null;
  };
  document_browser_list: {
    args: Record<string, never>;
    result: DocumentBrowserCatalog;
  };
  document_browser_attach: {
    args: { browserId: string };
    result: DocumentBrowserSnapshot;
  };
  document_browser_hub_close: { args: { browserId: string }; result: null };
  document_browser_ready: {
    args: { browserId: string };
    result: DocumentBrowserSnapshot;
  };
  document_browser_bounds: {
    args: { browserId: string; x: number; y: number; width: number; height: number };
    result: null;
  };
  document_browser_visibility: {
    args: { browserId: string; visible: boolean };
    result: null;
  };
  document_browser_back: { args: { browserId: string }; result: null };
  document_browser_forward: { args: { browserId: string }; result: null };
  document_browser_reload: { args: { browserId: string }; result: null };
  document_browser_navigate: { args: { browserId: string; url: string; addressBar?: boolean }; result: null };
  document_browser_open_external: { args: { browserId: string }; result: null };
  document_browser_inspect: {
    args: { browserId: string; enabled: boolean; sendToSession?: boolean };
    result: DocumentBrowserSnapshot;
  };
  document_browser_attach_annotation: { args: { browserId: string; sendToSession?: boolean }; result: unknown };
  document_browser_close: { args: { browserId: string }; result: null };
  list_directory: {
    args: { folder: string; relative: string };
    result: DirectoryEntry[];
  };
  list_git_submodules: {
    args: { folder: string };
    result: GitSubmoduleEntry[];
  };
  read_text_file: {
    args: { folder: string; relativePath: string };
    result: TextFileResult;
  };
  read_chat_transcript: {
    args: { tool: string; path: string };
    result: { blocks: ChatBlock[]; truncated: boolean; missing: boolean };
  };
  subagent_list: {
    args: { id: string; sessionId?: string };
    result: { sessionId: string; parentSessionId: string; name: string; path: string; updatedAt: number; model?: string; effort?: string; activity?: string }[];
  };
  chat_blocks: {
    args: { id: string; sessionId?: string; beforeSequence?: number; afterSequence?: number; conversationId?: string; turnLimit?: number; limit?: number };
    result: ChatBlocksResult;
  };
  read_chat_images: {
    args: { id: string; sequence: number };
    result: ChatImageSource[];
  };
  chat_block_details: {
    args: { id: string; sessionId: string; conversationId: string; sequences: number[] };
    result: { blocks: ChatBlock[] };
  };
  conversation_record_user_message: {
    args: { id: string; sessionId?: string; text: string };
    result: { conversationId: string; sequence: number; block: ChatBlock } | null;
  };
  submit_chat_message: {
    args: { id: string; sessionId?: string; message: string; steering?: boolean; replaceDraft?: boolean };
    result: boolean;
  };
  conversation_storage_get: {
    args: Record<string, never>;
    result: ConversationStorageStatus;
  };
  session_notes_get: {
    args: { id: string };
    result: import('../../electron/shared/session-notes-client.mjs').SessionNote;
  };
  get_active_codex_context_usage: {
    args: Record<string, never>;
    result: Record<string, number>;
  };
  get_sidebar_session_models: {
    args: Record<string, never>;
    result: Record<string, import("../../electron/shared/session-model.mjs").SessionModel>;
  };
  session_notes_save: {
    args: { id: string; text: string; revision: number };
    result: { saved: boolean; note: import('../../electron/shared/session-notes-client.mjs').SessionNote };
  };
  conversation_storage_set: {
    args: { path: string | null };
    result: ConversationStorageStatus;
  };
  session_storage_list: {
    args: {
      folder: string;
      sessions?: SessionStorageQuery[];
      includeAllProjectSessions?: boolean;
    };
    result: { sessions: SessionStorageEntry[]; totalBytes: number };
  };
  session_storage_delete: {
    args: {
      folder: string;
      aiToolId: "codex" | "claude";
      sessionId: string;
      agentId?: string;
    };
    result: { trashedFiles: number; reclaimedBytes: number };
  };
  git_status: {
    args: { folder: string };
    result: GitStatusResult;
  };
  git_changes: {
    args: { folder: string };
    result: GitChangesResult;
  };
  git_stage: {
    args: { folder: string; paths: string[] };
    result: null;
  };
  git_unstage: {
    args: { folder: string; paths: string[] };
    result: null;
  };
  git_discard: {
    args: { folder: string; paths: string[] };
    result: null;
  };
  git_commit: {
    args: { folder: string; message: string; paths?: string[] };
    result: null;
  };
  git_branches: {
    args: { folder: string };
    result: { current: string; branches: string[] };
  };
  git_checkout: {
    args: { folder: string; branch: string };
    result: null;
  };
  git_diff_tool: {
    args: {
      folder: string;
      relativePath: string;
      staged: boolean;
      command: string;
      ref?: string;
    };
    result: null;
  };
  git_file_history: {
    args: { folder: string; relativePath: string };
    result: { commits: GitFileCommit[] };
  };
  git_log: {
    args: {
      folder: string;
      path?: string;
      skip?: number;
      limit?: number;
      search?: string;
    };
    result: GitLogResult;
  };
  git_commit_files: {
    args: { folder: string; hash: string };
    result: GitCommitDetail;
  };
  git_create_session_worktree: { args: { projectId: string; sessionId: string }; result: { folder: string; branch: string } };
  git_commit_diff: {
    args: { folder: string; hash: string; relativePath: string };
    result: { diff: ChatDiffLine[] };
  };
  kill_resource_process: {
    args: { id: string; pid: number; born: string; rootBorn: string; tree: boolean };
    result: boolean;
  };
  resource_usage: {
    args: { summaryOnly?: boolean };
    result: ResourceUsageResult;
  };
  set_titlebar_overlay: {
    args: { color: string; symbolColor: string };
    result: null;
  };
  list_ports: {
    args: { projects: Array<{ id: string; folder: string }> };
    result: PortsResult;
  };
  kill_port_process: {
    args: { pid: number; port: number };
    result: null;
  };
  create_file: {
    args: { folder: string; relativePath: string };
    result: null;
  };
  create_directory: {
    args: { folder: string; relativePath: string };
    result: null;
  };
  rename_path: {
    args: { folder: string; relativePath: string; newName: string };
    result: string; // new relative path
  };
  duplicate_path: {
    args: { folder: string; relativePath: string };
    result: string; // new relative path
  };
  delete_path: {
    args: { folder: string; relativePath: string };
    result: null;
  };
  attach_terminal: {
    args: { id: string; afterSequence: number };
    result: TerminalReplay;
  };
  detach_terminal: { args: { id: string }; result: null };
  terminal_session_action: {
    args: { id: string; action: TerminalSessionAction };
    result: boolean;
  };
  write_pty: { args: { id: string; data: string }; result: null };
  resize_pty: {
    args: { id: string; cols: number; rows: number };
    result: null;
  };
};

export type TypedRuntimeCommand = keyof RuntimeCommandContract;
export type RuntimeCommandArgs<C extends TypedRuntimeCommand> =
  RuntimeCommandContract[C]["args"];
export type RuntimeCommandResult<C extends TypedRuntimeCommand> =
  RuntimeCommandContract[C]["result"];

export type BrowserActivitySnapshot = {
  history: Array<{ id: string; title: string; url: string; visitedAt: number }>;
  downloads: Array<{ id: string; filename: string; url: string; path: string; state: string; active: boolean; receivedBytes: number; totalBytes: number; startedAt: number }>;
  error: string | null;
};
