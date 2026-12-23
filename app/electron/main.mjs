import { ExternalMailbox } from './services/external-mailbox.mjs';
import { processChildren, sessionProcesses, terminationTargets, terminateWindowsProcesses } from "./services/resource-processes.mjs";
import { gifClipboardHtml, readClipboardGif, terminalClipboardText } from './services/clipboard-gif.mjs';
import { listSubagents } from './services/subagent-monitor.mjs';
import { assertRemoteConfigured } from "./shared/tunnel-config.mjs";
import { sessionWebServers, openServerChrome } from './services/session-web-servers.mjs';
import { idlePreferences, IdleSessionPolicy } from './services/idle-session-policy.mjs';
import { Collector } from './usage-collector/collector.mjs';
import { notificationPreferences, allowNotification, WorkPowerPolicy } from './services/notification-policy.mjs';
import { NativeNotifications } from './services/native-notifications.mjs';
import { SessionNotifications } from './services/session-notifications.mjs';
import { ActiveQuestions, AsyncQuestionNotifier } from './services/active-questions.mjs';
import { QuestionResponder, hasQueuedCodexQuestion, codexQuestionFrame } from './services/question-responder.mjs';
import { isQuestionTool } from './shared/chat-prompt.mjs';
import { selectChatTurns, compactChatBlocks } from './shared/chat-pagination.mjs';
import { SavedCommands } from "./services/saved-commands.mjs";
import { removeProviderAccount } from "./services/account-removal.mjs";
import { browserProfile, BrowserTabStore, restorableBrowserUrl, restoreBrowserTabs } from "./services/browser-profiles.mjs";
import { browserPreferences, browserAddress } from "./services/browser-preferences.mjs";
import { applyBrowserCompatibility } from "./services/browser-compatibility.mjs";
import { BrowserExtensions } from "./services/browser-extensions.mjs";
import { captureBrowserPng } from "./services/browser-capture.mjs";
import { collectBrowserPage, captureBrowserAsset, readBrowserCollection } from './services/browser-page-collection.mjs';
import { BrowserActivity } from "./services/browser-activity.mjs";
import { ProjectBoard } from './services/project-board.mjs';
import { DelegatedWork, pendingTaskDelegations, delegatedCompletion } from './services/delegated-work.mjs';
import { ProjectBoardWindow, BoardSessionNavigation, BoardSessionActions, BOARD_COMMANDS, assertBoardAccess } from './services/project-board-window.mjs';
import {
  app,
  BrowserWindow,
  WebContentsView,
  clipboard,
  dialog,
  ipcMain,
  Menu,
  nativeImage,
  Notification,
  powerSaveBlocker,
  safeStorage,
  screen,
  session,
  shell,
  Tray,
} from "electron";
import fs from "node:fs";
import { createTerminalLauncher } from "./services/terminal-launcher.mjs";
import { BackgroundWorkMonitor } from './services/background-work.mjs';
import { extractStudioJobStatus, extractStudioReceipts } from './services/extract-studio-background.mjs';
import { selectedAccountId } from "./services/provider-accounts.mjs";
import { ChildLaunchPolicy, childLaunchPreferences } from './services/child-launch-policy.mjs';
import { SessionRuns } from './services/session-runs.mjs';
import { promises as fsPromises } from "node:fs";
import { randomUUID } from "node:crypto";
import os from "node:os";
import path from "node:path";
import { execFile, spawn, spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";
import * as nodePty from "node-pty";
import electronUpdater from "electron-updater";
import ipcContract from "./ipc-contract.cjs";
import runtimeVariantModule from "./runtime-variant.cjs";
import { sharedProfileRoot, discoverLegacyProfiles, initializeSharedProfile, acquireSharedProfileLease } from "./services/shared-profile.mjs";
import { createTerminalHandlers } from "./handlers/terminal-handlers.mjs";
import { CloseCoordinator } from "./services/close-coordinator.mjs";
import { HookService, hookContextOutput } from "./services/hook-service.mjs";
import {
  buildMiraControlSnapshot,
  deriveMiraControlState,
  mergeMiraControlAgents,
  prepareMiraControlInput,
} from "./services/miracontrol-integration.mjs";
import { ReopenJournal } from "./services/reopen-journal.mjs";
import { CodexAccounts } from "./services/codex-accounts.mjs";
import { RoutingOff } from "./services/routing-off.mjs";
import { AccountPool } from "./services/account-pool.mjs";
import { prepareLaunchCommand } from "./services/agent-launch.mjs";
import { findExecutableOnPath, refreshWindowsPath } from './services/executable-path.mjs';
import { CodexUsageAccounts } from "./services/codex-usage-accounts.mjs";
import { ClaudeAccounts } from "./services/claude-accounts.mjs";
import { RemoteClaudeAccounts } from "./services/remote-claude-accounts.mjs";
import { savePastedText } from "./services/pasted-text.mjs";
import { SessionService } from "./services/session-service.mjs";
import { ConversationStoreManager } from "./services/conversation-store.mjs";
import { SessionFavorites } from './services/session-favorites.mjs';
import { SessionNotes } from './services/session-notes.mjs';
import { submitPtyMessage } from "./services/pty-submit.mjs";
import { createChatMessageSubmitter } from './services/chat-message-submission.mjs';
import { SessionDeliveries, codexDeliveryDraftReady, deliveryComposerHasDraft, deliveryComposerReady } from './services/session-delivery.mjs';
import { firstMessageSession, noteFirstMessageInput } from './services/session-first-message.mjs';
import { SessionReadiness, startupBlocker } from './services/session-readiness.mjs';
import { StartupAutomation, startupPrompt, registeredClaudeTrustRoot } from './services/startup-automation.mjs';
import { SessionRecovery, recoveryConfiguration, recoveryWorkMode } from './services/session-recovery.mjs';
import { confirmCodexConversationReset } from './services/codex-conversation-reset.mjs';
import { CodexCapacityRetry, codexRetryPromptReady } from "./services/codex-capacity-retry.mjs";
import { RemoteSessionCreateBroker } from "./services/remote-session-create-broker.mjs";
import { WorkspaceManagement } from "./services/workspace-management.mjs";
import { SessionLaunchSettings } from "./services/session-launch-settings.mjs";
import { normalizeQwenLocalModel, sameQwenLocalModel } from "./shared/qwen-local-model.mjs";
import { createQwenLocalModelStartup, QWEN_AUTO_START_ACTIVATION_TIMEOUT_MS } from "./services/qwen-local-model.mjs";
import { SessionRouting } from "./services/session-routing.mjs";
import { SessionRelocation } from "./services/session-relocation.mjs";
import { SessionStart } from "./services/session-start.mjs";
import { SessionRegistry } from "./services/session-registry.mjs";
import { SessionMessages, attachedMessageContext } from './services/session-messages.mjs';
import { presentChatSessionMessages } from './services/chat-session-messages.mjs';
import { TaskOrchestration } from "./services/task-orchestration.mjs";
import { taskFileSnapshot } from './services/task-file-audit.mjs';
import { RemoteSessionActivationBroker } from "./services/remote-session-activation-broker.mjs";
import { RemoteSessionModelBroker } from "./services/remote-session-model-broker.mjs";
import { SessionModelService, lastTurnModel, lastCodexThreadModel, codexModelInputReady, verifyModelSessionStart } from "./services/session-model-service.mjs";
import { applyCodexLiveModel } from "./services/codex-live-model.mjs";
import { applyClaudeLiveModel, claudeCommandConfirmed } from "./services/claude-live-model.mjs";
import { SessionModelMemory, nativeCodexModel, updateNativeSessionModel } from "./services/session-model-memory.mjs";
import { CommandApprovalResponder } from "./services/command-approval.mjs";
import { SessionModelDefaults } from "./services/session-model-defaults.mjs";
import { guardConsoleOutput } from "./services/stdio-logging.mjs";
import { AccountPoolRpc } from "./services/account-pool-rpc.mjs";
import { readCodexModels, normalizeSessionModel, claudeModelCatalog } from "./shared/session-model.mjs";
import { projectSessionRuntime, resolveSessionWorkStatus } from "./shared/session-state.mjs";
import { TerminalSessionService } from "./services/terminal-session-service.mjs";
import {
  findWindowsExecutable,
  generateSshKey,
  readPublicKey,
  sshConnectionArgs,
  testSshConnection,
} from "./services/ssh-service.mjs";
import { resolveTerminalPath } from "./services/terminal-path-service.mjs";
import { sanitizeTerminalOutput } from "./services/terminal-sanitize.mjs";
import { parseChatTranscript, deriveTurnLifecycleDetails, derivePendingQuestion } from "./services/chat-transcript.mjs";
import { normalizeTranscriptPath, isTranscriptInsideRoot } from "./services/transcript-path.mjs";
import { qwenComposer, submitQwen } from './services/qwen-handoff.mjs';
import { ownedQwenTranscript } from './services/qwen-chat.mjs';
import { CodexTurnCompletion } from "./services/codex-turn-completion.mjs";
import { CodexContextUsage } from "./services/codex-context-usage.mjs";
import {
  LocalDashboardService,
  RemoteDashboardService,
  TunnelService,
} from "./services/web-services.mjs";
import { installAntigravityStatusline, antigravityQuotaPath } from "./services/antigravity-usage.mjs";
import { UsageService } from "./services/usage-service.mjs";
import { fetchCodexUsage } from "./services/codex-usage.mjs";
import { DiagnosticsService } from "./services/diagnostics-service.mjs";
import { UpdaterLifecycle } from "./services/updater-lifecycle.mjs";
import { GithubExeUpdateService } from "./services/github-exe-update.mjs";
import { StartupUpdateService } from "./services/startup-update.mjs";
import { BACKGROUND_HOST_ARGUMENT, WindowsLoginStartup, RemoteAppStartup } from './services/app-startup.mjs';
import { cleanupLegacyElectronShortcuts } from "./services/windows-shortcut-cleanup.mjs";
import { discoverGitSubmodules } from "./services/git-submodules.mjs";
import { DocumentPreviewService } from "./services/document-preview-service.mjs";
import { refreshDocumentPreview } from "./services/document-preview-refresh.mjs";
import {
  buildBrowserAnnotation,
  normalizeBrowserCaptureRect,
  sanitizeBrowserActionResult,
  sanitizeBrowserUrl,
  sanitizeBrowserSnapshot,
  sanitizeElementDescriptor,
} from "./services/browser-context.mjs";
import { browserFormRuntimeExpression } from "./services/browser-form-automation.mjs";
import { uploadBrowserFiles } from "./services/browser-file-upload.mjs";
import { isGitRepository, runGit } from "./services/git-command.mjs";
import { createSessionWorktree } from './services/session-worktree.mjs';
import { gitChanges, gitLetterFromCode, gitWorkingStatus } from "./services/git-changes.mjs";
import {
  buildWindowSessionUsage,
  claimWindowSession,
} from "./services/window-session-ownership.mjs";

guardConsoleOutput();
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const appRoot = path.resolve(__dirname, "..");
const preloadPath = path.join(__dirname, "preload.cjs");
const browserAnnotationPreloadPath = path.join(__dirname, "browser-annotation-preload.cjs");
const packageMetadata = (() => {
  try {
    return JSON.parse(fs.readFileSync(path.join(appRoot, "package.json"), "utf8"));
  } catch {
    return {};
  }
})();
const packageVariant = packageMetadata.multiAgentVariant ?? null;
const productVersion = packageMetadata.multiAgentReleaseVersion || app.getVersion();
const runtimeVariant = runtimeVariantModule.resolveRuntimeVariant({
  environmentVariant: process.env.MULTIAGENT_BUILD_VARIANT,
  packageVariant,
});
const productName = runtimeVariant.displayName || "Acedia";
const isCompanyBuild = runtimeVariant.id === "company";
const isStoreBuild = runtimeVariant.id === "store";
const devUrl = process.env.MULTIAGENT_DEV_URL?.trim() || null;
const bridgeSmoke = process.env.MULTIAGENT_ELECTRON_BRIDGE_SMOKE === "1" ||
  process.argv.includes("--multiagent-bridge-smoke");
const closeSmoke = process.env.MULTIAGENT_ELECTRON_CLOSE_SMOKE === "1" ||
  process.argv.includes("--multiagent-close-smoke");
const workspaceSmoke =
  process.env.MULTIAGENT_ELECTRON_WORKSPACE_SMOKE === "1" ||
  process.argv.includes("--multiagent-workspace-smoke");
const securitySmoke = process.env.MULTIAGENT_ELECTRON_SECURITY_SMOKE === "1" ||
  process.argv.includes("--multiagent-security-smoke");
const singleInstanceSmoke =
  process.env.MULTIAGENT_ELECTRON_SINGLE_INSTANCE_SMOKE === "1" ||
  process.argv.includes("--multiagent-single-instance-smoke");
const iconPath = path.join(appRoot, "assets", "icon.ico");
const nativeNotifications = new NativeNotifications({ Notification,
  icon: path.join(appRoot, app.isPackaged ? 'dist' : 'public', 'app-icon.png'),
});
const packagedRendererUrl = pathToFileURL(path.join(appRoot, "dist", "index.html")).href;
const MAX_DOC_FILES = 500;
const MAX_DOC_BYTES = 2 * 1024 * 1024;
const MAX_IMAGE_BYTES = 25 * 1024 * 1024;
const MAX_FOREGROUND_CONVERSATION_INGEST_BYTES = 16 * 1024 * 1024;
const DOC_EXTENSIONS = new Set([".md", ".markdown", ".html", ".htm"]);
const IMAGE_MIME = new Map([
  [".png", "image/png"],
  [".jpg", "image/jpeg"],
  [".jpeg", "image/jpeg"],
  [".gif", "image/gif"],
  [".webp", "image/webp"],
  [".bmp", "image/bmp"],
  [".svg", "image/svg+xml"],
  [".ico", "image/x-icon"],
]);
// Text assets an HTML doc tab may inline (currently just stylesheets).
const SHARED_WORKSPACE_KEYS = new Set([
  "multiagent.projects.v1",
  "multiagent.projectFolders.v1",
  "multiagent.agents.v1",
  "multiagent.groups.v1",
  "multiagent.sshHosts.v1",
]);
const SKIPPED_DOC_DIRS = new Set([
  ".build-tools",
  ".claude",
  ".codex",
  ".git",
  ".qwen",
  ".gemini",
  ".tmp",
  "node_modules",
  "target",
  "dist",
  "build",
  ".next",
  ".cache",
]);
const SKIPPED_TREE_DIRS = new Set([
  ...SKIPPED_DOC_DIRS,
  ".venv",
  "__pycache__",
  "out",
]);
const MAX_TREE_ENTRIES_PER_DIR = 2000;
const { assertAllowed, assertInvokeRequest, emittedSet } = ipcContract;
const COMPANY_DISABLED_COMMANDS = new Set([
  "sync_remote_agents",
  "sync_remote_view",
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
  "complete_remote_session_create",
  "complete_remote_session_activation",
]);
const preloadContractArguments = [
  `--multiagent-invoke-commands=${ipcContract.INVOKE_COMMANDS.join(",")}`,
  `--multiagent-delivered-events=${ipcContract.DELIVERED_EVENTS.join(",")}`,
  `--multiagent-emitted-events=${ipcContract.EMITTED_EVENTS.join(",")}`,
];

/** @type {BrowserWindow | null} Initial window reference used only by smoke tests. */
let initialWindow = null;
/** @type {BrowserWindow | null} */
let petWindow = null;
/** @type {BrowserWindow | null} Invisible owner for the always-on browser profile. */
let browserHostWindow = null;
let backgroundBrowserTabId = null;
/** @type {import('electron').Tray | null} */
let tray = null;
let forceClosing = false;
let closeCoordinator = null;
let closeSmokeStartedAt = null;
let workspaceSmokeStarted = false;
/** @type {Map<number, BrowserWindow>} webContents.id → equal workspace window */
const workspaceWindows = new Map();
/** @type {Map<string, {id: string, win: BrowserWindow, view: import('electron').WebContentsView, token: string, previewUrl: string, folder: string, relativePath: string, sourceTabId: string | null, reuseKey: string, shellWebContentsId: number, bounds: {x: number, y: number, width: number, height: number} | null, agentId: string | null, hoveredElement: object | null, selectedElement: object | null, lastAnnotation: object | null, lastAnnotationDelivery: object | null, inspectionMode: boolean, inspectionSendToSession: boolean, persistent: boolean, background: boolean, integrationBootstrap: boolean, rendererHidden: boolean}>} */
const documentBrowserWindows = new Map();
const documentBrowserByShellWebContents = new Map();
/** @type {Map<string, string>} agentId → browser/tab id */
const documentBrowserByAgent = new Map();
/** @type {Map<number, Promise<unknown>>} serialize native document view opens per workspace */
const documentBrowserOpenPromises = new Map();
let backgroundBrowserPromise = null;
/** @type {number | null} Renderer elected for singleton background UI sync. */
let coordinatorWebContentsId = null;
let lastWorkspaceWindowId = "primary";
/** @type {Map<number, {workspace_window: boolean, workspace_window_id: string | null, coordinator: boolean, open_agent_id: string | null, ready: boolean}>} */
const runtimeByWebContents = new Map();
/** @type {Map<string, number>} agentId → webContents.id of the workspace window that owns it */
const detachedAgents = new Map();
/** @type {Map<string, {id: string, name: string, process: import('node-pty').IPty, initTimer: NodeJS.Timeout | null, aiToolId: string, cwd: string | null, ssh: unknown, filter: import("./services/terminal-stream.mjs").CodexScrollbackFilter | import("./services/terminal-stream.mjs").PassThroughTerminalFilter, buffer: import('./services/terminal-stream.mjs').SequencedTerminalBuffer, subscribers: Set<number>}>} */
const ptys = new Map();
let sessionModelMemory;
let backgroundWorkMonitor;
const terminalSessions = new TerminalSessionService({
  sessions: ptys,
  onBeforeClose: entry => { commandApprovals.forget(entry.id); sessionModelMemory.remember(entry); },
  onInput: (id, data) => { capacityRetry.cancel(id); noteFirstMessageInput(ptys.get(id), data); },
  onOutput: entry => backgroundWorkMonitor?.output(entry),
  onBell(id) {
    const now = Date.now();
    if (now - (bellTimes.get(id) ?? 0) < 3000) return;
    bellTimes.set(id, now);
    sendEventToAll('terminal:bell', { id });
  },
  sendDataToView(viewId, payload) {
    sendEventToWebContentsId(viewId, "pty:data", payload);
  },
  broadcastExit(payload) {
    sendEventToAll("pty:exit", payload);
    const ownerId = detachedAgents.get(payload.id);
    if (ownerId !== undefined) {
      releaseAgentFromWindow(payload.id, ownerId);
    }
  },
  onSessionsChanged({ reason, ids }) {
    backgroundWorkMonitor?.prune(ids);
    powerPolicy.sessions(ids);
    capacityRetry.prune(ids);
    // Preserve the last live set across app shutdown. Normal per-session exits
    // keep the journal current; app-quit closes must not erase the reopen set.
    // Provider `/quit` may also produce a fast natural exit while the renderer
    // is saving; keep the pre-close journal in that case.
    if (reason !== "app-quit" && !closeCoordinator?.isPending()) {
      try {
        reopenJournal.write(ids);
      } catch (error) {
        console.warn("[electron] reopen journal write failed", error);
      }
    }
  },
});
/** @type {Map<string, string>} */
const sshPasswords = new Map();
const remotePorts = new Set();
let desktopPetUpdate = {
  status: "idle",
  workingCount: 0,
  workingItems: [],
  completedCount: 0,
  title: null,
  body: null,
  agentId: null,
  notificationKey: null,
  question: null,
};
const monitorHooks = new Map();
/** agentId -> latest hook-reported transcript path / session id (for the chat view). */
const agentTranscripts = new Map();
const agentTranscriptTool = new Map(); // agentId -> tool the resolved transcript belongs to
const agentSessionIds = new Map();
/** agentId -> epoch ms until which transcript resolution is known to fail
 *  (avoids rescanning the session dir every poll for sessions with no file). */
const transcriptMissUntil = new Map();
const codexTurnCompletion = new CodexTurnCompletion();

app.setName(runtimeVariant.displayName);
const userDataOverride = process.env.MULTIAGENT_ELECTRON_USER_DATA?.trim();
const sharedRoot = sharedProfileRoot({ home: os.homedir(), variant: runtimeVariant.id,
  userDataOverride, localDataOverride: process.env.MULTIAGENT_LOCAL_DATA?.trim() });
let sharedProfileLease = null;
let profileMigration = null;
if (sharedRoot) {
  try {
    sharedProfileLease = await acquireSharedProfileLease(sharedRoot, () => {
      void app.whenReady().then(() => showWorkspaceWindow());
    });
    if (!sharedProfileLease) { app.exit(0); process.exit(0); }
    profileMigration = initializeSharedProfile(sharedRoot, discoverLegacyProfiles({
      roaming: app.getPath("appData"),
      local: process.env.LOCALAPPDATA || path.join(os.homedir(), "AppData", "Local"),
    }));
    app.setPath("userData", path.join(sharedRoot, "profile"));
    // The OS releases the lease on crash too. Keep it until process exit so no
    // second channel opens databases while asynchronous shutdown is running.
    app.once("quit", () => sharedProfileLease?.close());
  } catch (error) {
    dialog.showErrorBox("Acedia 공유 데이터", error.message);
    app.exit(1);
    process.exit(1);
  }
} else if (userDataOverride) app.setPath("userData", userDataOverride);
else if (runtimeVariant.userDataDirectory) {
  app.setPath(
    "userData",
    path.join(app.getPath("appData"), runtimeVariant.userDataDirectory)
  );
}
// Electron may already have resolved the default sessionData path while loading
// its bootstrap. Pin Chromium storage explicitly before creating any session.
app.setPath("sessionData", app.getPath("userData"));
const workspaceRegistryPath = path.join(
  app.getPath("userData"),
  "workspace-window.json"
);
try {
  const savedWorkspace = JSON.parse(
    fs.readFileSync(workspaceRegistryPath, "utf8")
  );
  if (
    typeof savedWorkspace?.lastWorkspaceWindowId === "string" &&
    /^[A-Za-z0-9._-]{1,128}$/.test(savedWorkspace.lastWorkspaceWindowId)
  ) {
    lastWorkspaceWindowId = savedWorkspace.lastWorkspaceWindowId;
  }
} catch {}

function rememberWorkspaceWindowId(workspaceWindowId) {
  if (!/^[A-Za-z0-9._-]{1,128}$/.test(workspaceWindowId)) return;
  lastWorkspaceWindowId = workspaceWindowId;
  try {
    fs.mkdirSync(path.dirname(workspaceRegistryPath), { recursive: true });
    fs.writeFileSync(
      workspaceRegistryPath,
      JSON.stringify({ version: 1, lastWorkspaceWindowId }),
      "utf8"
    );
  } catch (error) {
    console.warn("[electron] workspace window registry write failed", error);
  }
}
// Production instances share localStorage, hook files, and session ownership.
// A second process would race those stores and can make resume appear broken.
// electron:dev uses a separate userData profile, so it can run beside the
// installed app while still enforcing one process per profile.
const singleInstanceLockAcquired = app.requestSingleInstanceLock({
  variant: runtimeVariant.id,
});
if (!singleInstanceLockAcquired) {
  forceClosing = true;
  // Exit immediately before this losing instance opens SQLite or hook files.
  app.exit(0);
} else {
  app.on("second-instance", (_event, argv) => {
    if (singleInstanceSmoke) {
      console.log("[electron-smoke] MULTIAGENT_ELECTRON_SINGLE_INSTANCE_OK");
    } else if (!argv?.includes(BACKGROUND_HOST_ARGUMENT)) {
      showWorkspaceWindow();
    }
  });
}
const reopenJournal = new ReopenJournal(
  path.join(app.getPath("userData"), "electron-reopen-state.json")
);
if (process.platform === "win32" && runtimeVariant.appUserModelId) {
  app.setAppUserModelId(runtimeVariant.appUserModelId);
}
const codexAccounts = new CodexAccounts(app.getPath("userData"), {
  startLogin: (env) => {
    const native = process.platform === "win32" ? findExecutableOnPath("codex.exe") : null;
    if (native) return nodePty.spawn(native, ["login", "-c", "cli_auth_credentials_store=file"],
      { name: "xterm-256color", cols: 120, rows: 30, cwd: os.homedir(), env });
    const executable = defaultShell(null);
    const command = process.platform === "win32"
      ? "codex.cmd login -c cli_auth_credentials_store=file"
      : "codex login -c cli_auth_credentials_store=file";
    return nodePty.spawn(executable, process.platform === "win32"
      ? ["-NoLogo", "-NoProfile", "-Command", command] : ["-lc", command],
      { name: "xterm-256color", cols: 120, rows: 30, cwd: os.homedir(), env });
  },
});
const claudeAccounts = new ClaudeAccounts(app.getPath("userData"), {
  startLogin: (base) => {
    const env = refreshWindowsPath(base);
    const native = process.platform === "win32" ? findExecutableOnPath("claude.exe", { env }) : null;
    const options = { name: "xterm-256color", cols: 120, rows: 30, cwd: os.homedir(), env };
    if (native) return nodePty.spawn(native, ["auth", "login"], options);
    const command = process.platform === "win32" ? "claude.cmd auth login" : "claude auth login";
    return nodePty.spawn(defaultShell(null), process.platform === "win32"
      ? ["-NoLogo", "-NoProfile", "-Command", command] : ["-lc", command], options);
  },
});
function accountsForTool(tool) {
  return tool === "codex" ? codexAccounts : tool === "claude" ? claudeAccounts : null;
}
function beginClaudeAccountLogin(accountId) {
  if ([...ptys.values()].some(entry => entry.claudeAccountId === accountId)) {
    throw Object.assign(new Error("이 계정의 세션을 비활성화한 뒤 로그인하세요."), { statusCode: 409 });
  }
  return claudeAccounts.beginLogin(accountId);
}
const remoteClaudeAccounts = new RemoteClaudeAccounts({
  directory: app.getPath("userData"), accounts: claudeAccounts, beginLogin: beginClaudeAccountLogin,
});
function removedAccountIds() {
  // A damaged optional registry still reports its error in account settings;
  // it must not prevent the rest of the workspace from opening.
  return { codex: codexAccounts.removedAccounts.map(account => account.id), claude: claudeAccounts.removedAccounts.map(account => account.id) };
}
function accountTranscriptRoot(tool, accountId) {
  const accounts = accountsForTool(tool);
  return accounts ? path.join(accounts.home(accountId), accounts.transcriptDirectory) : null;
}
const accountSwitches = new Set();
const accountBindings = new Map();
const sessionService = new SessionService(app.getPath("userData"));
const sessionFavorites = new SessionFavorites(app.getPath('userData'), value => sendEventToAll('session:favorites', value));
const sessionNotes = new SessionNotes(app.getPath('userData'));
const sessionNoteProvider = {
  async read(id) { await requireNoteSession(id); return sessionNotes.read(id); },
  async save(args) {
    await requireNoteSession(args.id);
    const result = sessionNotes.save(args);
    if (result.saved) sendEventToAll('session:notes', { id: args.id, revision: result.note.revision, hasNote: !!result.note.text.trim() });
    return result;
  },
};
async function requireNoteSession(id) {
  if (monitorService?.state?.agents?.some(agent => agent.id === id)) return;
  const snapshot = await readStorageSnapshot();
  const agents = JSON.parse(snapshot?.values?.['multiagent.agents.v1'] || '[]');
  if (!agents.some(agent => agent.id === id)) {
    throw Object.assign(new Error('Session not found'), { statusCode: 404 });
  }
}
const sessionModelDefaults = new SessionModelDefaults(path.join(app.getPath("userData"), "session-model-defaults.json"));
sessionModelMemory = new SessionModelMemory(path.join(app.getPath("userData"), "session-model-memory.json"), {
  defaultSettings: args => sessionModelDefaults.get(args.aiToolId).settings,
});
const idleSettings = idlePreferences(app.getPath('userData'));
const idleViews = new Map();
const idlePolicy = new IdleSessionPolicy({
  settings: idleSettings, sessions: ptys, hooks: monitorHooks,
  isOwner: (id, owner) => detachedAgents.get(id) === owner,
  isVisible: (id, owner) => {
    const view = idleViews.get(owner);
    return !view || Date.now() - view.updatedAt > 30000 || view.ids.has(id)
      || ![...workspaceWindows.values()].some(window => !window.isDestroyed() && window.webContents.id === owner);
  },
  resolve: async (entry, sessionId) => {
    const root = accountTranscriptRoot(entry.aiToolId, entry.aiToolId === 'codex' ? entry.codexAccountId : entry.claudeAccountId);
    const transcript = agentTranscripts.get(entry.id);
    if (!root || !transcript) return null;
    try { if (!isTranscriptInsideRoot(root, transcript) || !fs.statSync(transcript).isFile() || fs.statSync(transcript).size === 0) return null; } catch { return null; }
    return sessionService.resolveExact({aiToolId:entry.aiToolId, folder:entry.cwd, preferredSessionId:sessionId, transcriptRoot:root, allowFolderFallback:false});
  },
  suspend: id => terminalSessions.action(id, 'sleep'),
});
const notificationSettings = notificationPreferences(app.getPath('userData'));
const sessionNotifications = new SessionNotifications(app.getPath('userData'));
const activeQuestions = new ActiveQuestions({
  resolveTranscript: ({ id, tool, root, sessionId }) => {
    const entry = ptys.get(id);
    if (!entry || entry.ssh || entry.aiToolId !== tool || !['codex', 'claude'].includes(tool)
      || (agentSessionIds.get(id) || accountBindings.get(id)?.sessionId || entry.resumeContext?.sessionId) !== sessionId
      || (transcriptMissUntil.get(id) || 0) > Date.now()) return null;
    // A resumed CLI can be ready before its first hook supplies a transcript
    // path. Resolve only the exact conversation in the selected account, just
    // as Chat does; never substitute the newest session or another account.
    const resolved = resolveChatTranscriptBySession(tool, sessionId, { toolId: tool, accountId: selectedAccountId(entry) });
    const candidate = normalizeTranscriptPath(resolved?.path);
    if (!candidate || !candidate.toLowerCase().includes(sessionId.toLowerCase()) || !isTranscriptInsideRoot(root, candidate)) {
      transcriptMissUntil.set(id, Date.now() + 15000); return null;
    }
    agentTranscripts.set(id, candidate); agentTranscriptTool.set(id, tool); transcriptMissUntil.delete(id);
    return candidate;
  },
});
const asyncQuestionNotifier = new AsyncQuestionNotifier(payload => remoteService.notifyAgentQuestion(payload));
const commandApprovals = new CommandApprovalResponder({ entry: id => ptys.get(id),
  snapshot: id => ptys.get(id)?.filter.viewportText?.() || '',
  sessionId: id => agentSessionIds.get(id) || accountBindings.get(id)?.sessionId });
const questionResponder = new QuestionResponder({ entry: id => ptys.get(id), current: currentQuestion,
  snapshot: id => ptys.get(id)?.filter.viewportText?.() || '', approvals: commandApprovals });
const announcedQuestions = new Map();
const announcedAsyncQuestions = new Map();

function sessionNotificationPreference(id, change) {
  if (change && !ptys.has(id) && !(monitorService?.state?.agents || []).some(a => a.id === id)
    && !(usageIndex?.catalog?.agents || []).some(a => a.id === id)) throw new Error('Session unavailable');
  if (!change) return sessionNotifications.get(id);
  const next = sessionNotifications.set(id, change.enabled, change.revision);
  sendEventToAll('session:notifications', { id, ...next });
  return next;
}

function claudeDeliveryStopAt(entry, sessionId, hook) {
  if (entry.aiToolId !== 'claude' || !sessionId || hook?.session_id !== sessionId || hook.event !== 'done'
    || !['Stop', 'BackgroundWorkResume'].includes(hook.hook_event_name)) return null;
  const at = hook.received_at || hook.lastTs;
  return at > Math.max(entry.startedAt || 0, entry.lastInputAt || 0) ? at : null;
}

async function currentQuestion(id) {
  const entry = ptys.get(id);
  if (!entry || entry.ssh) return null;
  const sessionId = agentSessionIds.get(id) || accountBindings.get(id)?.sessionId || entry.resumeContext?.sessionId;
  const approval = commandApprovals.read(id, sessionId);
  if (approval) return approval;
  const root = entry.aiToolId === 'qwen' ? sessionService.transcriptRoots('qwen')[0]
    : accountTranscriptRoot(entry.aiToolId, selectedAccountId(entry));
  const result = await activeQuestions.read({ id, tool: entry.aiToolId, root, sessionId,
    transcriptPath: agentTranscripts.get(id), startedAt: entry.startedAt, resumeSessionId: entry.resumeContext?.sessionId });
  if (ptys.get(id) !== entry) return null;
  const resolvedApproval = commandApprovals.read(id, result?.sessionId);
  if (resolvedApproval) return resolvedApproval;
  if (entry.aiToolId === 'claude' && result && !result.question) {
    const hook = monitorHooks.get(id);
    const hookAt = hook?.received_at || hook?.lastTs;
    if (hook?.session_id === result.sessionId && hookAt >= entry.startedAt
      && (hook.event === 'background-wait' || result.resumedHistory && ['working', 'tool-start', 'tool-end'].includes(hook.event))) {
      return { ...result, lifecycle: 'working' };
    }
    // A current Stop can arrive before its final transcript record is flushed.
    const stoppedAt = claudeDeliveryStopAt(entry, result.sessionId, hook);
    if (result.lifecycle === 'working' && stoppedAt > (result.lifecycleAt || 0) && deliveryComposerReady(entry)) {
      return { ...result, lifecycle: 'idle' };
    }
  }
  // A resumed log can contain accepted calls whose queue no longer exists.
  if (result?.question?.async) {
    const screen = entry.filter.viewportText?.() || '';
    if (!hasQueuedCodexQuestion(screen) && !codexQuestionFrame(screen)) return { ...result, question: null };
  }
  return result;
}

const capacityRetry = new CodexCapacityRetry({
  entryFor: id => ptys.get(id),
  read: currentQuestion,
  ready: entry => !forceClosing && !questionResponder.isBusy(entry.id)
    && codexRetryPromptReady(entry.filter.viewportText?.()),
  submit: (_id, entry, message, isCurrent) => submitPtyMessage({ ptyProcess: entry.process, message, isCurrent }),
  publish: payload => {
    sendEventToAll('agent:capacity-retry', payload);
    if ((payload.status === 'resolved' && payload.reason === 'completed' && monitorHooks.get(payload.id)?.event !== 'done')
      || payload.status === 'cancelled') publishAgentHookEvent('agent:hook-event', {
      id: payload.id, event: payload.status === 'cancelled' ? 'cancelled' : 'done',
      hook_event_name: payload.status === 'cancelled' ? 'CapacityRetryCancelled' : 'CapacityRetryCompleted',
      session_id: payload.sessionId, received_at: payload.at,
    });
    if (payload.status === 'failed') publishAgentHookEvent('agent:hook-event', {
      id: payload.id, event: 'blocked', hook_event_name: 'CapacityRetryFailed',
      session_id: payload.sessionId, received_at: payload.at,
      prompt: payload.reason === 'exhausted'
        ? `모델 용량 부족으로 같은 모델에 ${payload.attempt}회 재시도했지만 계속 실패했습니다. 세션을 확인해 주세요.`
        : '모델 용량 부족 후 자동 재시도를 안전하게 완료하지 못했습니다. 세션을 확인해 주세요.',
    });
  },
});

let questionPollRunning = false;
async function pollActiveQuestions() {
  if (questionPollRunning || forceClosing) return;
  questionPollRunning = true;
  try {
    activeQuestions.prune(ptys.keys());
    capacityRetry.prune(ptys.keys());
    sessionDeliveries.poll();
    void routingOff.tick().catch(error => console.warn("[electron] routing transition", error.message));
    if (!sessionRecovery.waitingDecision()) void sessionMessages.poll().catch(error => console.warn('[electron] message queue unavailable', error.message));
    // Give input IPC a turn between expensive terminal screen scans, even
    // when question reads resolve synchronously from cache.
    let sliceStart = performance.now();
    const yieldForInput = async () => {
      await new Promise(resolve => setImmediate(resolve));
      sliceStart = performance.now();
    };
    for (const id of ptys.keys()) {
      if (performance.now() - sliceStart >= 4) await yieldForInput();
      if (forceClosing) return;
      startupAutomation.check(id);
    }
    if (!sessionRecovery.waitingDecision()) { await taskOrchestration.tick(); await sessionRuns.tick(); }
    void sessionRecovery.tick().catch(error => console.warn('[electron] session recovery unavailable', error.message));
    asyncQuestionNotifier.prune(ptys.keys());
    for (const id of announcedAsyncQuestions.keys()) if (!ptys.has(id)) announcedAsyncQuestions.delete(id);
    for (const [id, entry] of ptys) {
      if (performance.now() - sliceStart >= 4) await yieldForInput();
      if (forceClosing) return;
      if (ptys.get(id) !== entry) continue;
      const result = await currentQuestion(id);
      if (ptys.get(id) !== entry || !result) continue;
      capacityRetry.observe(id, entry, result);
      sessionDeliveries.observe(id, entry, result);
      const hook = monitorHooks.get(id);
      if (result.question?.async) {
        const identity = JSON.stringify([result.sessionId, result.question.id, result.question.answeredIndices]);
        if (announcedAsyncQuestions.get(id) !== identity) {
          announcedAsyncQuestions.set(id, identity);
          sendEventToAll('chat:changed', { agentId: id });
        }
        void asyncQuestionNotifier.publish(id, result).catch(error => {
          console.warn('[electron] remote async question push failed', error?.message || error);
        });
        continue; // Async questions leave the actual work status unchanged.
      }
      if (announcedAsyncQuestions.delete(id)) sendEventToAll('chat:changed', { agentId: id });
      if (result.question) {
        const q = result.question;
        if (hook?.question_id === q.id && hook.event === 'waiting') continue;
        publishAgentHookEvent('agent:hook-event', { id, event: 'waiting', hook_event_name: 'TranscriptQuestion',
          session_id: result.sessionId, tool_name: q.toolName, interactive_question: q.question, question_id: q.id, received_at: Date.now() });
      } else if (hook?.question_id) {
        publishAgentHookEvent('agent:hook-event', { id, event: result.lifecycle === 'idle' ? 'done' : 'working',
          hook_event_name: 'QuestionResolved', session_id: result.sessionId, received_at: Date.now() });
      }
    }
  } finally { questionPollRunning = false; }
}
const powerPolicy = new WorkPowerPolicy(powerSaveBlocker);
const bellTimes = new Map();
const savedCommands = new SavedCommands(app.getPath("userData"));
const browserSettings = browserPreferences(app.getPath("userData"));
const browserExtensions = new BrowserExtensions(app.getPath("userData"), profile => session.fromPartition(profile.partition));
const browserTabs = new BrowserTabStore(app.getPath("userData"));
let restoringBrowserTabs = true;
const browserActivity = new BrowserActivity({
  directory: app.getPath("userData"), downloadsDirectory: app.getPath("downloads"), shell,
  ownerOf: id => [...documentBrowserWindows.values()].find(record => record.view.webContents.id === id),
});
sessionService.codexRoots = () => codexAccounts.roots();
sessionService.claudeRoots = () => claudeAccounts.roots();
const hookBaseDir = process.env.MULTIAGENT_LOCAL_DATA?.trim() || (sharedRoot ? path.join(sharedRoot, "local") : userDataOverride ? path.join(userDataOverride, "local-data") : path.join(
  process.env.LOCALAPPDATA || path.join(os.homedir(), "AppData", "Local"),
  runtimeVariant.localDataDirectory
));
const qwenLocalModelStartup = createQwenLocalModelStartup({ file: path.join(hookBaseDir, "qwen-local-model-startup.json") });
const documentPreviewService = new DocumentPreviewService({ mediaRegistrationFile: path.join(hookBaseDir, "document-preview-media.json") });
const conversationStoreManager = new ConversationStoreManager({
  configDir: app.getPath("userData"),
  defaultRoot: path.join(hookBaseDir, "conversation-store"),
});
const browserMcpScriptPath = app.isPackaged
  ? path.join(process.resourcesPath, "app.asar.unpacked", "electron", "services", "browser-mcp-server.mjs")
  : path.join(appRoot, "electron", "services", "browser-mcp-server.mjs");

let savedBoardCatalog = { projects: [], agents: [] };
const delegatedWork = new DelegatedWork({ file: path.join(hookBaseDir, 'delegated-work.json'),
  parentOf: id => (monitorService.state?.agents || savedBoardCatalog.agents).find(a => a.id === id)?.sessionHierarchy?.parentId });
let taskDelegationRuns = () => [];
const pendingDelegations = () => [...delegatedWork.edges(), ...pendingTaskDelegations(taskDelegationRuns())];
const completionBlocked = id => delegatedWork.blocks(id) || pendingTaskDelegations(taskDelegationRuns()).some(d => d.from === id);
const projectBoard = new ProjectBoard({ file: path.join(hookBaseDir, 'project-board.json'),
  catalog: () => Array.isArray(monitorService.state?.agents) ? miraControlCatalog() : savedBoardCatalog,
  live: id => ptys.has(id), hook: id => monitorHooks.get(id), runs: () => taskOrchestration.data.runs,
  waitingSince: id => taskOrchestration.waitingSince(id),
  onCompletionsReviewed: completions => {
    for (const win of workspaceWindows.values()) sendEvent(win, 'project-board:completions-reviewed', completions);
  },
  delegations: pendingDelegations,
  delegationError: () => delegatedWork.error ? '하달 상태 기록을 확인할 수 없어 완료 알림을 보류합니다. delegated-work.json을 확인하세요.' : null,
  queues: () => sessionMessages.boardQueues(),
  transfers: () => [
    ...[...sessionDeliveries.records.values()].filter(r => !r.requestKey.startsWith('text_')).slice(-50).map(r => ({ id: r.deliveryId, from: r.sourceId, to: r.targetId, summary: r.summary, status: r.status, reason: r.reason, savedAt: r.createdAt, sentAt: r.sentAt, receivedAt: r.receivedAt, startedAt: r.startedAt })),
    ...sessionMessages.recentRecords(50).map(r => ({ id: r.messageId, from: r.sourceId, to: r.targetId, status: r.delivery?.status, reason: r.delivery?.reason,
      summary: r.message?.split(/\r?\n/).find(line => line.trim())?.trim().slice(0, 200), savedAt: r.createdAt, sentAt: r.delivery?.sentAt, receivedAt: r.delivery?.receivedAt, readAt: r.readAt, startedAt: r.delivery?.startedAt, isMessage: true })),
  ], transferContent: id => sessionMessages.findRecord(id)?.message ?? null,
  runtimeInfo: id => {
    const entry = ptys.get(id); if (!entry) return {};
    const provider = entry.aiToolId;
    const accountId = provider === 'codex' ? entry.codexAccountId : entry.claudeAccountId;
    const routed = entry.poolRouted ? accountPool.state.accounts.find(a => a.id === accountPool.state.sessions[id]?.accountId) : null;
    const label = routed?.label || (entry.poolRouted ? 'Codex Routing' : ['codex', 'claude'].includes(provider)
      ? accountsForTool(provider).accounts.find(a => a.id === accountId)?.label || (accountId && accountId !== 'default' ? '' : '기존 로그인') : '');
    return { model: entry.runtimeModelSettings || nativeCodexModel(entry) || entry.modelSettings, accountLabel: label };
  } });

function publishAgentHookEvent(eventName, payload) {
  if (eventName === "agent:hook-event" && payload?.id) {
    if (payload.event === 'done' && capacityRetry.isActive(payload.id)) {
      payload = { ...payload, event: 'working', hook_event_name: 'CapacityRetry' };
    }
    const binding = accountBindings.get(payload.id);
    const hookTranscript = normalizeTranscriptPath(payload.transcript_path);
    if (binding && hookTranscript && !isTranscriptInsideRoot(
      accountTranscriptRoot(binding.toolId, binding.accountId),
      hookTranscript,
    )) return;
    if (isQuestionTool(payload.tool_name) && ['tool-start', 'waiting'].includes(payload.event)) {
      payload = { ...payload, event: 'waiting', interactive_question: payload.interactive_question || payload.tool_input };
    }
    if (payload.event === 'waiting' && payload.interactive_question) {
      const previous = announcedQuestions.get(payload.id);
      const sameQuestion = previous?.sessionId === payload.session_id && previous?.raw === payload.interactive_question
        && monitorHooks.get(payload.id)?.event === 'waiting' && (!previous?.id || !payload.question_id || previous.id === payload.question_id);
      const questionId = payload.question_id || (sameQuestion ? previous?.id : undefined);
      const knownCall = questionId && previous?.id === questionId && previous?.sessionId === payload.session_id;
      payload = { ...payload, question_id: questionId, question_notification: !sameQuestion && !knownCall };
      announcedQuestions.set(payload.id, { sessionId: payload.session_id, raw: payload.interactive_question, id: questionId });
      if (announcedQuestions.size > 256) announcedQuestions.delete(announcedQuestions.keys().next().value);
    } else if (['done', 'cancelled', 'session-start'].includes(payload.event)) announcedQuestions.delete(payload.id);
    payload = backgroundWorkMonitor?.hook(payload) || payload;
    payload = delegatedCompletion(payload, delegatedWork, taskDelegationRuns());
    projectBoard.observe(payload);
    powerPolicy.hook(payload);
    // Remote/monitor views only need concise state. Keep tool input and the
    // full assistant response inside the local renderer/pet contract.
    monitorHooks.set(payload.id, {
      id: payload.id,
      event: payload.event,
      session_id: payload.session_id,
      hook_event_name: payload.hook_event_name,
      prompt: payload.prompt,
      tool_name: payload.tool_name,
      interactive_question: payload.interactive_question,
      question_id: payload.question_id,
      received_at: payload.received_at,
      background_count: payload.background_count,
      lastTs: Date.now(),
    });
    // A session that just finished a turn or started can take its waiting
    // inbox messages now; the periodic poll remains only as a safety net.
    if (['done', 'session-start'].includes(payload.event)) wakeSessionMessages(payload.id);
    // Track the live transcript path / session id per agent so the chat view
    // can read the conversation for any session.
    const transcriptPath = normalizeTranscriptPath(payload.transcript_path);
    if (transcriptPath) agentTranscripts.set(payload.id, transcriptPath);
    if (payload.session_id) agentSessionIds.set(payload.id, payload.session_id);
    if (["session-start", "done", "cancelled"].includes(payload.event)) void rememberSessionModel(payload.id);
    if (transcriptPath && payload.session_id) {
      const catalogAgent = usageIndex?.catalog?.agents?.find(
        (agent) => agent.id === payload.id
      );
      const provider =
        ptys.get(payload.id)?.aiToolId ||
        catalogAgent?.aiToolId ||
        (transcriptPath.replace(/\\/g, "/").toLowerCase().includes("/.claude/projects/")
          ? "claude"
          : transcriptPath.replace(/\\/g, "/").toLowerCase().includes("/.codex/sessions/")
            ? "codex"
            : null);
      if (['codex','claude','qwen'].includes(provider)) {
        agentTranscriptTool.set(payload.id, provider);
        void conversationStoreManager.ingestTranscript({
          agentId: payload.id,
          sessionId: payload.session_id,
          provider,
          transcriptPath,
          projectPath: payload.cwd || catalogAgent?.folder || ptys.get(payload.id)?.cwd || null,
          title: catalogAgent?.name || ptys.get(payload.id)?.name || null,
        }).then(() => {
          sendEventToAll("chat:changed", { path: transcriptPath, agentId: payload.id });
        }).catch((error) => {
          console.warn("[electron] conversation ingest failed", error?.message || error);
        });
      }
    }
    if (payload.event === "done" && transcriptPath) {
      void usageIndex.ingestHook(
        payload.id,
        transcriptPath,
        payload.session_id,
        payload.cwd
      ).catch((error) => {
        console.warn("[electron] usage hook ingest failed", error);
      });
    }
    if (payload.event === "done") {
      // Claude limits live behind the OAuth usage endpoint (not the transcript),
      // so refresh them after a Claude turn completes. Throttled inside the service.
      const tool = usageIndex.catalog.agents
        .find((agent) => agent.id === payload.id)?.aiToolId;
      if (tool === "claude") {
        usageIndex.refreshClaudeRateLimits(false).catch(() => {});
      }
      remoteService.notifyAgentDone(payload).catch((error) => {
        console.warn("[electron] remote completion push failed", error?.message || error);
      });
    } else if (
      payload.event === "waiting" &&
      payload.question_notification &&
      (payload.interactive_question || isQuestionTool(payload.tool_name))
    ) {
      remoteService.notifyAgentQuestion(payload).catch((error) => {
        console.warn("[electron] remote question push failed", error?.message || error);
      });
    }
  }
  sendEventToAll(eventName, payload);
}

const hookService = new HookService({
  baseDir: hookBaseDir,
  validateAntigravitySession: payload => {
    const entry = ptys.get(payload.id);
    return entry?.aiToolId === "agy" && !entry.ssh && !!entry.agyLaunchId && entry.agyLaunchId === payload.launch_id;
  },
  integrationProvider: () => miraControlSnapshot(),
  activateAgent: (agentId) => activateMiraControlAgent(agentId),
  writeAgentInput: (request) => writeMiraControlAgentInput(request),
  browserProvider: (request) => handleBrowserIntegration(request),
  workspaceProvider: (request) => workspaceManagement.handle(request),
  mcpScriptPath: browserMcpScriptPath,
  hookOutput: event => sessionMessageHookOutput(event),
  onHook: payload => backgroundWorkMonitor?.prepare(payload),
  sendEvent: (event, payload) => {
    // A native output check may finish while the preceding Stop is reading an
    // attached job. Ignore the Stop if a newer real hook already took over.
    if (payload.event === 'done' && ptys.get(payload.id)?.aiToolId === 'claude') {
      const latest = monitorHooks.get(payload.id);
      if (latest?.received_at > payload.received_at && !/^BackgroundWork/.test(latest.hook_event_name || '')) return;
    }
    publishAgentHookEvent(event, payload);
  },
  sessionService,
});
backgroundWorkMonitor = new BackgroundWorkMonitor({ entry: id => ptys.get(id),
  publish: payload => publishAgentHookEvent('agent:hook-event', payload),
  readExternalJobs: extractStudioReceipts, readExternalStatus: extractStudioJobStatus });

let browserReady = null;
let hookMaintenanceTimer = null;
let hookMaintenancePromise = null;
let sessionCatalogTimer = null;
let questionPollTimer = null;

async function ensureBrowserIntegrationReady() {
  const backgroundRecord = backgroundBrowserTabId
    ? documentBrowserWindows.get(backgroundBrowserTabId)
    : null;
  if (!backgroundRecord || backgroundRecord.view.webContents.isDestroyed()) {
    browserReady = null;
  }
  if (!browserReady) {
    const pendingBrowser = ensureBackgroundBrowser();
    browserReady = pendingBrowser;
    pendingBrowser.catch(() => {
      if (browserReady === pendingBrowser) browserReady = null;
    });
  }
  await browserReady;

  await hookService.start();
  if (!hookService.port || !hookService.token) {
    throw new Error("브라우저 MCP 연동 서버가 준비되지 않았습니다.");
  }
  return {
    browserTabId: backgroundBrowserTabId,
    port: hookService.port,
  };
}

function maintainActiveHooks() {
  if (hookMaintenancePromise) return hookMaintenancePromise;
  hookMaintenancePromise = hookService
    .maintain([...ptys.values()])
    .finally(() => { hookMaintenancePromise = null; });
  return hookMaintenancePromise;
}

async function repairActiveHooks() {
  if (hookMaintenancePromise) await hookMaintenancePromise;
  hookMaintenancePromise = hookService
    .repair([...ptys.values()])
    .finally(() => { hookMaintenancePromise = null; });
  return hookMaintenancePromise;
}

function liveOutputForAgents(agents, maxOutput = 80_000) {
  const policy = notificationSettings.get();
  return (Array.isArray(agents) ? agents : []).map((agent) => {
    // A session with no live PTY (restored on launch, or its process exited) is
    // inactive — surface it as "offline" (비활성) rather than idle (대기), which
    // is reserved for a running-but-waiting terminal.
    const live = ptys.has(agent.id);
    const hook = live ? monitorHooks.get(agent.id) ?? null : null;
    const hookEvent = hook?.event;
    const workingHook = ["working", "tool-start", "tool-end"].includes(hookEvent);
    const sessionId = agentSessionIds.get(agent.id) || hook?.session_id;
    const accountId = ptys.get(agent.id)?.codexAccountId || selectedAccountId(agent);
    const completedWithoutHook = live && agent.aiToolId === "codex" && workingHook &&
      codexTurnCompletion.isComplete({
        root: accountTranscriptRoot("codex", accountId),
        transcriptPath: agentTranscripts.get(agent.id),
        sessionId,
        lastHookAt: hook.lastTs,
      });
    return {
      ...agent,
      ...projectSessionRuntime(agent, live),
      notifications: sessionNotifications.get(agent.id),
      notificationPolicy: { completion: policy.completion, question: policy.question },
      capacityRetry: live ? capacityRetry.get(agent.id) : null,
      status: live ? capacityRetry.isActive(agent.id) ? 'working' : completedWithoutHook ? "done" : resolveSessionWorkStatus({ ...agent, hook }) : "offline",
      output: sanitizeTerminalOutput(
        maxOutput > 0 ? ptys.get(agent.id)?.buffer.snapshot().slice(-maxOutput) ?? "" : ""
      ),
      hook: capacityRetry.isActive(agent.id) ? { ...hook, event: 'working', hook_event_name: 'CapacityRetry' }
        : completedWithoutHook ? { ...hook, event: "done", hook_event_name: "TranscriptComplete" } : hook,
    };
  });
}

function miraControlRuntimeAgent(entry) {
  return {
    id: entry.id,
    name: entry.name,
    aiToolId: entry.aiToolId,
    folder: entry.cwd,
    lastSessionId:
      agentSessionIds.get(entry.id) || monitorHooks.get(entry.id)?.session_id || null,
  };
}

function miraControlCatalog() {
  const state = monitorService?.state || {};
  const runtimeAgents = [...ptys.values()].map(miraControlRuntimeAgent);
  return {
    projects: Array.isArray(state.projects) ? state.projects : [],
    // PTY startup and renderer state persistence are asynchronous. A live
    // terminal must remain addressable during that short catalog-sync window.
    agents: mergeMiraControlAgents(state.agents, runtimeAgents),
  };
}

function miraControlProviderSessionId(agent) {
  return (
    agentSessionIds.get(agent.id) ||
    monitorHooks.get(agent.id)?.session_id ||
    agent.lastSessionId ||
    null
  );
}

function miraControlStartupState(entry) {
  const prompt = startupPrompt(entry);
  return prompt ? { state: 'WAIT', reason: prompt.startupKind } : null;
}

function miraControlSnapshot() {
  const catalog = miraControlCatalog();
  const snapshot = buildMiraControlSnapshot({
    ...catalog,
    isActive: (agentId) => ptys.has(agentId),
    hookFor: (agentId) => monitorHooks.get(agentId) ?? null,
    sessionIdFor: (_agentId, agent) => miraControlProviderSessionId(agent),
    appVersion: productVersion,
    variant: runtimeVariant.id,
  });
  for (const item of snapshot.sessions) {
    const startup = miraControlStartupState(ptys.get(item.agentId));
    if (startup) Object.assign(item, startup);
  }
  return snapshot;
}

function miraControlAgent(agentId) {
  const id = asString(agentId).trim();
  if (!id) return null;
  const candidates = monitorService?.state?.agents;
  const saved = Array.isArray(candidates) ? candidates.find(candidate => asString(candidate?.id).trim() === id) : null;
  const entry = ptys.get(id);
  const [agent] = mergeMiraControlAgents(saved ? [saved] : [], entry ? [miraControlRuntimeAgent(entry)] : []);
  if (!agent || !["codex", "claude"].includes(agent.aiToolId)) return null;
  return agent;
}

async function activateMiraControlAgent(agentId) {
  const agent = miraControlAgent(agentId);
  if (!agent) {
    return { ok: false, httpStatus: 404, error: "session not found" };
  }
  try {
    // API activation means starting the CLI, not displaying its window. Keep
    // explicit desktop-pet/user navigation on its separate visible-open path.
    const result = await sessionStart.handle({ sessionId: agent.id });
    return { ok: true, httpStatus: 202, agentId: agent.id, ...result };
  } catch (error) {
    return { ok: false, httpStatus: error.statusCode || 500, error: error.message };
  }
}

function writeMiraControlAgentInput({
  agentId,
  text,
  submit,
  expectedSessionId,
}) {
  const agent = miraControlAgent(agentId);
  if (!agent) {
    return { ok: false, httpStatus: 404, error: "session not found" };
  }
  const entry = ptys.get(agent.id);
  const providerSessionId = asString(miraControlProviderSessionId(agent)).trim();
  if (questionResponder.isBusy(agent.id)) return { ok: false, httpStatus: 409, error: 'An answer is being submitted' };
  const session = miraControlSnapshot().sessions.find(
    (candidate) => candidate.agentId === agent.id
  );
  const prepared = prepareMiraControlInput({
    active: Boolean(entry),
    state: session?.state,
    reason: session?.reason,
    providerSessionId,
    expectedSessionId,
    text,
    submit,
  });
  if (!prepared.ok) return prepared;
  try {
    terminalSessions.write(agent.id, prepared.data);
  } catch {
    return { ok: false, httpStatus: 409, error: "session exited before input" };
  }
  return {
    ok: true,
    agentId: agent.id,
    providerSessionId: prepared.providerSessionId,
  };
}

const usageIndex = new UsageService(path.join(hookBaseDir, "usage.db"), sessionService, {
  antigravityQuotaFile: antigravityQuotaPath(),
  activeSessions: () => [...ptys.entries()].map(([id, session]) => ({
    id,
    aiToolId: session.aiToolId,
    sessionId: agentSessionIds.get(id) || usageIndex.catalog.agents.find(agent => agent.id === id)?.lastSessionId,
  })),
});
let centralCollector = null;
function getCentralCollector() {
  const isolated = !app.isPackaged || userDataOverride || bridgeSmoke || closeSmoke || workspaceSmoke || securitySmoke || singleInstanceSmoke;
  centralCollector ??= new Collector(isolated ? path.join(hookBaseDir, 'central-collector') : undefined);
  return centralCollector;
}
usageIndex.codexAccountForPath = (sourcePath) => codexAccounts.accountForPath(sourcePath);
usageIndex.codexAccounts = () => [{ id: "default", label: "Codex" }, ...codexAccounts.accounts];
usageIndex.codexUsageFetcher = async account => {
  if (codexAccounts.login?.id === account.id || (account.id !== "default" &&
    !fs.existsSync(path.join(codexAccounts.home(account.id), "auth.json")))) return { status: "login_required" };
  const args = ["app-server", ...(account.id === "default" ? [] : ["-c", "cli_auth_credentials_store=file"])];
  const native = process.platform === "win32" ? findExecutableOnPath("codex.exe") : "codex";
  const command = native ? { file: native, args } : {
    file: defaultShell(null), args: ["-NoLogo", "-NoProfile", "-Command", `codex.cmd ${args.join(" ")}`],
  };
  return fetchCodexUsage({ command, env: codexAccounts.environment(account.id) });
};
usageIndex.accountProfiles = provider => (provider === "codex" ? codexAccounts : claudeAccounts).accounts;
usageIndex.claudeAccounts = () => [
  { id: "default", label: "Claude", credentialsPath: path.join(claudeAccounts.home(), ".credentials.json") },
  ...claudeAccounts.accounts.map(account => ({ ...account, credentialsPath: path.join(claudeAccounts.home(account.id), ".credentials.json") })),
];

async function browserUsageSummary(refresh = false, historySelection = null, access = {}) {
  return usageIndex.browserSummary(refresh, historySelection, access);
}

function dispatchRemoteSessionCreate(payload) {
  if (coordinatorWebContentsId === null) return false;
  const runtime = runtimeByWebContents.get(coordinatorWebContentsId);
  const coordinator = workspaceWindows.get(coordinatorWebContentsId);
  if (!runtime?.workspace_window || !runtime.coordinator || !runtime.ready || !coordinator) {
    return false;
  }
  sendEvent(coordinator, "remote:create-session", payload);
  return true;
}

const remoteSessionCreateBroker = new RemoteSessionCreateBroker({
  dispatch: dispatchRemoteSessionCreate,
  timeoutMs: 45_000,
});
const externalMail = new ExternalMailbox({
  file: path.join(app.getPath('userData'), 'external-mailboxes.json'),
  script: path.join(path.dirname(browserMcpScriptPath), 'desktop-mail-mcp.mjs'),
  catalog: () => monitorService?.state || {},
  active: id => !!ptys.get(id)?.process && !ptys.get(id)?.ssh,
  messages: () => sessionMessages,
});
function deliveryContext(id) {
  const peer = externalMail.lookup(id);
  if (peer) return { name: peer.name, projectName: 'External MCP', entry: null, conversationId: null };
  // Mira's direct input API remains Codex/Claude only.
  const saved = monitorService?.state?.agents?.find(item => item.id === id);
  const agent = saved?.aiToolId === 'qwen' ? saved : miraControlAgent(id);
  if (!agent) return null;
  const entry = ptys.get(id);
  const state = miraControlStartupState(entry) ?? deriveMiraControlState({ active: !!entry, status: agent.status, hook: monitorHooks.get(id) });
  return { entry, conversationId: miraControlProviderSessionId(agent), name: agent.name,
    projectName: monitorService?.state?.projects?.find(p => p.id === agent.projectId)?.name,
    ...state };
}
function deliveryAccountBlock(entry) {
  return entry.poolRouted && entry.aiToolId === 'codex' ? accountPool.deliveryBlock(entry.id) : null;
}
function nativeDeliveryChannel(target) {
  const entry = target?.entry;
  if (!entry?.poolRouted || forceClosing || sessionModels.liveChanging.has(entry.id) || !target.conversationId || questionResponder.isBusy(entry.id)
    || capacityRetry.isActive(entry.id) || miraControlStartupState(entry)) return null;
  return accountPool.nativeHandoffFor(entry.id, target.conversationId);
}
const sessionDeliveries = new SessionDeliveries({
  freshRead: freshDeliverySession,
  file: path.join(app.getPath('userData'), 'session-deliveries.json'), context: deliveryContext, read: currentQuestion,
  nativeReady: target => !!nativeDeliveryChannel(target),
  nativeSubmit: (target, message, deliveryId) => nativeDeliveryChannel(target)?.start(target.conversationId, message, deliveryId) ?? null,
  ready: (target, { freshSession = false, resumedSession = false, cancelledAt, allowDraft = false } = {}) => {
    const { entry } = target;
    if (sessionModels.liveChanging.has(entry.id)) return false;
    const hook = monitorHooks.get(entry.id);
    const cancelled = entry.aiToolId === 'codex' && Number.isFinite(cancelledAt)
      && cancelledAt >= Math.max(entry.startedAt || 0, entry.lastInputAt || 0, hook?.received_at || hook?.lastTs || 0);
    const ready = ['DONE', 'WAIT'].includes(target.state) && ['completed', 'ready'].includes(target.reason);
    const claudeStopped = claudeDeliveryStopAt(entry, target.conversationId, hook) !== null;
    if (forceClosing || questionResponder.isBusy(entry.id) || capacityRetry.isActive(entry.id) || deliveryAccountBlock(entry)) return false;
    if (entry.aiToolId === 'qwen') return qwenCanSubmit(entry) && qwenComposer(entry) === 'ready';
    const idle = cancelled || ready || claudeStopped;
    return (idle || freshSession || resumedSession) && deliveryComposerReady(entry)
      || idle && allowDraft && deliveryComposerHasDraft(entry);
  },
  submit: async (id, entry, message, isCurrent, draftReady, prepareInput) => {
    capacityRetry.cancel(id);
    const previous = entry.firstMessageSubmitted;
    entry.firstMessageSubmitted = true;
    const submitted = await submitPtyMessage({ ptyProcess: entry.process, message, isCurrent, draftReady, prepareInput, forceBracketedPaste: !!draftReady });
    if (!submitted && ptys.get(id) === entry) entry.firstMessageSubmitted = previous;
    return submitted;
  },
  publish: payload => {
    delegatedWork.transfer(payload);
    // The mailbox publishes the same delivery with the durable body read
    // receipt. Keep the terminal-only envelope from raising its own alert, and
    // hand the receipt to the message record instead of having it polled.
    const mailbox = /^text_[0-9a-f]{32}$/i.test(payload.requestKey) && sessionMessages.records.some(record => record.notificationKey === payload.requestKey
      && record.sourceId === payload.sourceId && record.targetId === payload.targetId);
    if (mailbox) sessionMessages.applyReceipt(payload);
    else sendEventToAll('agent:session-delivery', payload);
  },
});
const sessionReadiness = new SessionReadiness({
  context: deliveryContext, read: currentQuestion, freshRead: freshDeliverySession,
  ready: (target, options) => sessionDeliveries.ready(target, options),
  nativeReady: target => !!nativeDeliveryChannel(target),
  deliveryBlock: deliveryAccountBlock,
});
function qwenCanSubmit(entry) {
  const hook = monitorHooks.get(entry.id);
  return !forceClosing && !entry.ssh && !questionResponder.isBusy(entry.id)
    && hook?.lastTs >= entry.startedAt && ['done', 'session-start'].includes(hook.event)
    && hook.session_id === agentSessionIds.get(entry.id);
}
const sessionMessages = new SessionMessages({
  hasNativeChannel: (id, conversationId) => !!accountPool.nativeChannelFor(id, conversationId),
  qwen: { submit: record => submitQwen(record, deliveryContext, qwenCanSubmit), read: currentQuestion },
  observe: record => delegatedWork.transfer(record, true),
  readActivity: (id, targets, task) => projectBoard.referenceRead(id, targets, task),
  file: path.join(app.getPath('userData'), 'session-messages-v1.json'),
  start: (sessionId, waitMs) => sessionStart.handle({ sessionId, waitMs }),
  startBlocker: target => {
    if (target?.aiToolId !== 'codex') return null;
    try { accountPool.launchAccount(target.id, target.codexPoolAccountId ?? null); }
    catch (error) { if (error.code) return { reason: error.code, retryAt: error.retryAt }; }
    return null;
  },
  sessionFor: id => externalMail.lookup(id) || (monitorService?.state?.agents || []).find(agent => agent.id === id),
  context: deliveryContext,
  prepare: async (id, { waitMs, context, transport }) => {
    if (transport !== 'native') return sessionReadiness.waitForReady(id, waitMs, context);
    const status = await sessionReadiness.inspect(id);
    return { ...status, ready: status.nativeReady === true,
      reason: ['ready', 'composer-draft', 'composer-or-runtime-not-ready'].includes(status.reason) ? 'native-turn-not-ready' : status.reason };
  },
  notify: (agentId, body) => sessionDeliveries.handle({ action: 'send', agentId, body, mailboxNotification: true, freshSession: true, retryNotSent: true, until: 'received' }),
  receipt: async (agentId, requestKey) => { await sessionDeliveries.reconcile(agentId, requestKey); return sessionDeliveries.handle({ action: 'delivery', agentId, body: { requestKey, waitMs: 0 } }); },
  publish: value => sendEventToAll('agent:session-delivery', sessionMessages.notice(value)),
});
function wakeSessionMessages(id) {
  try {
    if (forceClosing || sessionRecovery.waitingDecision()) return;
    void sessionMessages.wake(id).catch(error => console.warn('[electron] message wake unavailable', error.message));
  } catch (error) { console.warn('[electron] message wake unavailable', error.message); }
}
// Read the transcript shortly after the CLI accepted a notification instead of
// waiting for the next poll to confirm that its turn started.
function observeDeliverySoon(id) {
  for (const delay of [400, 1200]) setTimeout(async () => {
    const entry = ptys.get(id);
    if (!entry || !sessionDeliveries.watches(id)) return;
    const result = await currentQuestion(id).catch(() => null);
    if (result && ptys.get(id) === entry) sessionDeliveries.observe(id, entry, result);
  }, delay).unref?.();
}
// The receiver's prompt-submit hook both confirms that the CLI accepted a
// notification and carries the short message body into that same prompt.
function sessionMessageHookOutput(event) {
  if (event.hook_event_name !== 'UserPromptSubmit' || !event.id || !event.prompt || forceClosing) return null;
  const receipt = sessionDeliveries.hookReceipt(event.id, event.prompt, { at: event.received_at, conversationId: event.session_id });
  if (!receipt) return null;
  observeDeliverySoon(event.id);
  if (!/^text_[0-9a-f]{32}$/i.test(receipt.requestKey)) return null;
  const attached = sessionMessages.attachment(event.id, receipt.requestKey, event.session_id);
  return attached ? hookContextOutput('UserPromptSubmit', attachedMessageContext(attached)) : null;
}
const sessionLaunchSettings = new SessionLaunchSettings({
  qwenAutoStartConfigured: qwenLocalModelStartup.configured,
  agentFor: id => {
    const agent = sessionModelAgent(id);
    const project = monitorService?.state?.projects?.find(item => item.id === agent?.projectId);
    const owner = detachedAgents.get(id);
    return agent ? { ...agent, sshHostId: agent.sshHostId || project?.sshHostId, detached: owner !== undefined && owner !== coordinatorWebContentsId } : null;
  },
  active: id => ptys.has(id),
  dispatch: payload => {
    const runtime = runtimeByWebContents.get(coordinatorWebContentsId);
    const coordinator = workspaceWindows.get(coordinatorWebContentsId);
    if (!runtime?.workspace_window || !runtime.coordinator || !runtime.ready || !coordinator) return false;
    sendEvent(coordinator, 'remote:session-launch-settings', payload);
    return true;
  },
  verifySaved: async payload => {
    const snapshot = await readStorageSnapshot();
    const agents = JSON.parse(snapshot?.values?.['multiagent.agents.v1'] || '[]');
    const saved = agents.find(item => item.id === payload.id);
    const localModelChange = Object.hasOwn(payload, 'qwenLocalModel');
    const matches = localModelChange ? sameQwenLocalModel(saved?.launchOptions?.qwenLocalModel, payload.qwenLocalModel)
      : saved?.dangerous === payload.dangerous;
    if (!saved || saved.aiToolId !== payload.aiToolId || !matches) {
      throw Object.assign(new Error('저장된 세션 실행 옵션을 확인하지 못했습니다. 다시 조회하세요.'), { statusCode: 409 });
    }
    // Make an immediate API read agree with the acknowledged disk snapshot,
    // without waiting for React's next monitor-sync effect.
    const state = monitorService.state;
    const patch = localModelChange ? { qwenLocalModel: normalizeQwenLocalModel(saved.launchOptions?.qwenLocalModel) }
      : { dangerous: saved.dangerous };
    state.agents = (state.agents || []).map(item => item.id === payload.id ? { ...item, ...patch } : item);
  },
});
const sessionRouting = new SessionRouting({
  agentFor: id => sessionLaunchSettings.agentFor(id),
  active: id => ptys.has(id),
  pool: id => ({ ...accountPool.routingStatus(id), routed: ptys.get(id)?.poolRouted === true }),
  writable: id => !forceClosing && (!accountSwitches.has(id) || sessionRouting.pending.has(id)),
  lock: id => accountSwitches.add(id),
  unlock: id => accountSwitches.delete(id),
  dispatch: payload => {
    const runtime = runtimeByWebContents.get(coordinatorWebContentsId), coordinator = workspaceWindows.get(coordinatorWebContentsId);
    if (!runtime?.workspace_window || !runtime.coordinator || !runtime.ready || !coordinator) return false;
    sendEvent(coordinator, 'remote:session-routing', payload); return true;
  },
  verifySaved: async change => {
    const snapshot = await readStorageSnapshot();
    const saved = JSON.parse(snapshot?.values?.['multiagent.agents.v1'] || '[]').find(a => a.id === change.sessionId);
    if (!saved || saved.aiToolId !== 'codex' || (saved.codexPoolAccountId || null) !== change.accountId) {
      throw Object.assign(new Error('저장된 세션 라우팅 설정을 확인하지 못했습니다. 다시 조회하세요.'), { statusCode: 409 });
    }
    monitorService.state.agents = (monitorService.state.agents || []).map(agent => agent.id === saved.id
      ? { ...agent, codexPoolAccountId: saved.codexPoolAccountId } : agent);
  },
});
const sessionRelocation = new SessionRelocation({
  catalog: () => monitorService?.state || {},
  active: id => ptys.has(id),
  writable: id => {
    const owner = detachedAgents.get(id);
    if (owner !== undefined && owner !== coordinatorWebContentsId) return false;
    if (accountSwitches.has(id) && !sessionRelocation.pending?.moves.some(m => m.sessionId === id)) return false;
    return !taskOrchestration.unavailable && !taskOrchestration.data.runs.some(run =>
      !['completed', 'failed', 'cancelled'].includes(run.state)
      && (run.ownerId === id || run.tasks.some(task => task.attempts.some(attempt => attempt.sessionId === id))));
  },
  lock: moves => { for (const move of moves) { accountSwitches.add(move.sessionId); terminalSessions.beginSpawn(move.sessionId); } },
  unlock: moves => { for (const move of moves) accountSwitches.delete(move.sessionId); },
  dispatch: payload => {
    const runtime = runtimeByWebContents.get(coordinatorWebContentsId), coordinator = workspaceWindows.get(coordinatorWebContentsId);
    if (!runtime?.workspace_window || !runtime.coordinator || !runtime.ready || !coordinator) return false;
    sendEvent(coordinator, 'remote:relocate-sessions', payload); return true;
  },
  verifySaved: async moves => {
    const snapshot = await readStorageSnapshot();
    const saved = JSON.parse(snapshot?.values?.['multiagent.agents.v1'] || '[]');
    for (const move of moves) {
      const agent = saved.find(a => a.id === move.sessionId);
      if (!agent || agent.projectId !== move.projectId || agent.folder !== move.folder
        || agent.sessionHierarchy?.folderOverride !== move.folder || agent.sessionHierarchy?.inheritFolder !== false) {
        throw Object.assign(new Error('저장된 세션 이동 결과를 확인하지 못했습니다. 등록 상태를 다시 조회하세요.'), { statusCode: 409 });
      }
    }
    sessionModelMemory.relocate(moves.map(move => ({ agent: saved.find(a => a.id === move.sessionId), folder: move.folder, preserveSettings: move.projectId !== move.expectedProjectId })));
    const ids = new Set(moves.map(m => m.sessionId));
    monitorService.state.agents = (monitorService.state.agents || []).map(agent => {
      const record = ids.has(agent.id) && saved.find(a => a.id === agent.id);
      return record ? { ...agent, projectId: record.projectId, folder: record.folder,
        sessionHierarchy: record.sessionHierarchy ? { parentId: record.sessionHierarchy.parentId, createdById: record.sessionHierarchy.createdById } : undefined } : agent;
    });
  },
});
const sessionStart = new SessionStart({
  readiness: body => sessionReadiness.handle(body),
  agentFor: id => {
    const agent = sessionModelAgent(id);
    const project = monitorService?.state?.projects?.find(item => item.id === agent?.projectId);
    const owner = detachedAgents.get(id);
    return agent ? { ...agent, sshHostId: agent.sshHostId || project?.sshHostId,
      detached: owner !== undefined && owner !== coordinatorWebContentsId } : null;
  },
  writable: id => !forceClosing && !accountSwitches.has(id),
  activate: id => remoteSessionActivationBroker.activate(id),
});
const sessionRecovery = new SessionRecovery({ file: path.join(app.getPath('userData'), 'session-recovery.json'),
  catalog: () => Array.isArray(monitorService.state?.agents) ? monitorService.state : savedBoardCatalog,
  context: deliveryContext, readiness: id => sessionReadiness.inspect(id),
  closing: () => forceClosing || closeCoordinator?.isPending() === true,
  submit: (_id, entry, message, isCurrent) => submitPtyMessage({ ptyProcess: entry.process, message, isCurrent,
    draftReady: entry.aiToolId === 'codex' ? () => codexDeliveryDraftReady(entry, message) : null }),
});
function captureSessionRecovery() {
  const catalog = Array.isArray(monitorService.state?.agents) ? monitorService.state : savedBoardCatalog;
  return sessionRecovery.capture([...ptys].map(([id, entry]) => {
    const agent = catalog.agents?.find(a => a.id === id) || usageIndex.catalog.agents.find(a => a.id === id) || {};
    const project = catalog.projects?.find(p => p.id === agent.projectId);
    const sessionId = agentSessionIds.get(id) || entry.resumeContext?.sessionId || accountBindings.get(id)?.sessionId || null;
    const mode = recoveryWorkMode(agent, monitorHooks.get(id), pendingDelegations().some(t => t.from === id));
    return { id, name: agent.name || id, provider: entry.aiToolId, cwd: entry.cwd, ssh: entry.ssh || agent.sshHostId || project?.sshHostId,
      sessionId, fresh: !sessionId && mode !== 'working' && !entry.resumeContext && !agent.lastSessionId
        && !entry.firstMessageInput && !entry.firstMessageSubmitted && !entry.initialPromptSubmitted && !sessionService.notes.get(id)?.sessionId,
      configuration: recoveryConfiguration(agent, project), parentId: agent.sessionHierarchy?.parentId,
      mode,
      poolResumeOwnerId: entry.poolRouted ? accountPool.state.sessions[id]?.accountId : null };
  }));
}
const sessionRegistry = new SessionRegistry({
  catalog: () => monitorService?.state || {},
  active: id => ptys.has(id),
  writable: id => {
    const owner = detachedAgents.get(id);
    return !forceClosing && (owner === undefined || owner === coordinatorWebContentsId)
      && (!accountSwitches.has(id) || sessionRegistry.pending?.ids.includes(id))
      && !taskOrchestration.unavailable && !taskOrchestration.data.runs.some(run =>
        !['completed', 'failed', 'cancelled'].includes(run.state)
        && (run.ownerId === id || run.tasks.some(task => task.attempts.some(attempt => attempt.sessionId === id))));
  },
  lock: ids => {
    for (const id of ids) accountSwitches.add(id);
    if (sessionRegistry.pending?.operation === 'delete') terminalSessions.beginSpawn(sessionRegistry.pending.id);
  },
  unlock: ids => { for (const id of ids) accountSwitches.delete(id); },
  dispatch: payload => {
    const runtime = runtimeByWebContents.get(coordinatorWebContentsId), coordinator = workspaceWindows.get(coordinatorWebContentsId);
    if (!runtime?.workspace_window || !runtime.coordinator || !runtime.ready || !coordinator) return false;
    sendEvent(coordinator, 'remote:session-registry-change', payload); return true;
  },
  verifySaved: async (operation, body) => {
    const request = sessionRegistry.pending;
    const snapshot = await readStorageSnapshot();
    const storedAgents = snapshot?.values?.['multiagent.agents.v1'];
    const agents = JSON.parse(storedAgents || '[]');
    if (operation === 'delete') {
      const children = request.ids.slice(1);
      if (sessionRegistry.pending !== request || typeof storedAgents !== 'string' || ptys.has(body.sessionId)
        || agents.some(agent => agent.id === body.sessionId || agent.sessionHierarchy?.parentId === body.sessionId)
        || children.some(id => !agents.some(agent => agent.id === id))) {
        throw Object.assign(new Error('저장된 세션 삭제 결과를 확인하지 못했습니다. 목록을 다시 조회하세요.'), { statusCode: 409 });
      }
      monitorService.state.agents = (monitorService.state.agents || []).filter(agent => agent.id !== body.sessionId).map(agent => {
        if (!children.includes(agent.id)) return agent;
        const saved = agents.find(item => item.id === agent.id);
        return { ...agent, sessionHierarchy: saved.sessionHierarchy ? {
          parentId: saved.sessionHierarchy.parentId, createdById: saved.sessionHierarchy.createdById,
        } : undefined };
      });
      releaseAgentFromWindow(body.sessionId, coordinatorWebContentsId);
      return { sessionId: body.sessionId, deleted: true, active: false };
    }
    const changes = operation === 'stop' ? [{ sessionId: body.sessionId }] : body.changes;
    const sessions = changes.map(change => {
      const saved = agents.find(a => a.id === change.sessionId);
      if (!saved || (Object.hasOwn(change, 'name') && saved.name !== change.name)
        || (Object.hasOwn(change, 'parentSessionId') && (saved.sessionHierarchy?.parentId || null) !== change.parentSessionId)
        || (operation === 'stop' && saved.resumeEligible !== false)) {
        throw Object.assign(new Error('저장된 세션 변경 결과를 확인하지 못했습니다. 목록을 다시 조회하세요.'), { statusCode: 409 });
      }
      return { sessionId: saved.id, name: saved.name, parentSessionId: saved.sessionHierarchy?.parentId || null, active: ptys.has(saved.id) };
    });
    const ids = new Set(sessions.map(s => s.sessionId));
    monitorService.state.agents = (monitorService.state.agents || []).map(agent => {
      const saved = ids.has(agent.id) && agents.find(a => a.id === agent.id);
      return saved ? { ...agent, name: saved.name, ...(operation === 'stop' ? { status: 'idle', runtimeStatus: 'idle' } : {}),
        sessionHierarchy: saved.sessionHierarchy ? { parentId: saved.sessionHierarchy.parentId, createdById: saved.sessionHierarchy.createdById } : undefined } : agent;
    });
    return operation === 'stop' ? { sessionId: body.sessionId, active: false } : { sessions };
  },
});
const workspaceManagement = new WorkspaceManagement({
  dashboard: action => monitorService.controlLocal(action),
  board: { snapshot: async revision => { await warmProjectBoard(); return projectBoard.snapshot(revision); },
    transferDetail: async id => { await warmProjectBoard(); return projectBoard.transferDetail(id); } },
  hostInfo: () => ({ version: productVersion }),
  browserAvailable: () => true,
  skillStatus: id => {
    const agent = sessionModelAgent(id), entry = ptys.get(id);
    const provider = entry?.aiToolId || agent?.aiToolId;
    if (!['codex', 'claude'].includes(provider) || agent?.sshHostId || entry?.ssh) return null;
    try {
      const accountId = (provider === 'codex' ? entry?.codexAccountId : entry?.claudeAccountId) || selectedAccountId(agent);
      return hookService.skills.status(accountsForTool(provider).home(accountId));
    } catch { return { ready: false, state: 'error', reason: 'provider-home-unavailable', skills: [] }; }
  },
  catalog: () => monitorService?.state || {},
  create: payload => remoteSessionCreateBroker.create(payload),
  isActive: id => ptys.has(id),
  deliveries: sessionDeliveries,
  messages: sessionMessages,
  sessionSettings: sessionLaunchSettings,
  sessionRouting,
  sessionStart,
  sessionRestart: async ({ sessionId, expectedConversationId }) => {
    assertWorkspaceRestart(sessionId, expectedConversationId, ptys.get(sessionId));
    await remoteSessionActivationBroker.activate(sessionId, { restart: true, expectedConversationId });
    if (ptys.get(sessionId)?.resumeContext?.sessionId !== expectedConversationId) {
      throw Object.assign(new Error('같은 대화로 재시작했는지 확인하지 못했습니다. 세션 상태를 다시 조회하세요.'), { statusCode: 409 });
    }
    return { sessionId, conversationId: expectedConversationId, active: true, restarted: true, background: true };
  },
  readiness: body => sessionReadiness.handle(body),
  relocation: sessionRelocation,
  registry: sessionRegistry,
  resolveLaunch: options => childLaunchPolicy.resolve(options),
  sessionState: id => {
    const target = deliveryContext(id);
    return { conversationId: target?.conversationId || null, state: target?.state || 'OFFLINE', reason: target?.reason || 'inactive' };
  },
});
const childLaunchPolicy = new ChildLaunchPolicy({
  parent: id => {
    const agent = sessionModelAgent(id), entry = ptys.get(id);
    return agent ? { ...agent, ...(entry ? { generation: entry.startedAt, codexAccountId: entry.codexAccountId, claudeAccountId: entry.claudeAccountId,
      codexPoolAccountId: entry.poolRouted ? accountPool.state.sessions[id]?.accountId || agent.codexPoolAccountId : agent.codexPoolAccountId,
      modelSettings: sessionModelMemory.remember(entry) || entry.runtimeModelSettings || entry.modelSettings || agent.modelSettings }
      : { modelSettings: sessionModelMemory.lastSettings(agent) || agent.modelSettings }) } : null;
  },
  refreshParent: async id => {
    const agent = sessionModelAgent(id), live = ptys.get(id);
    if (agent && live && !live.ssh) await observeSessionModel(agent, live, selectedAccountId(live));
  },
  preferences: async provider => {
    const snapshot = await readStorageSnapshot();
    return childLaunchPreferences(snapshot?.values, provider);
  },
  defaults: provider => sessionModelDefaults.get(provider).settings,
  accounts: provider => accountsForTool(provider).list(),
  models: ({ ownerId, ...args }) => providerModelCatalog({ ...args, id: ownerId, routed: args.provider === 'codex' && accountPool.state.enabled }),
});
const sessionRuns = new SessionRuns({
  file: path.join(app.getPath('userData'), 'session-runs-v1.json'),
  create: (ownerId, body, id) => workspaceManagement.createItem('create-session', body, ownerId, id),
  readiness: body => sessionReadiness.handle(body), messages: sessionMessages, context: deliveryContext, active: id => ptys.has(id),
});
workspaceManagement.runs = sessionRuns;

function dispatchRemoteSessionActivation(payload) {
  if (coordinatorWebContentsId === null) return false;
  const runtime = runtimeByWebContents.get(coordinatorWebContentsId);
  const coordinator = workspaceWindows.get(coordinatorWebContentsId);
  if (!runtime?.workspace_window || !runtime.coordinator || !runtime.ready || !coordinator) {
    return false;
  }
  sendEvent(coordinator, "remote:restart-session", payload);
  return true;
}

function assertWorkspaceRestart(id, expectedConversationId, previousRuntime, directGuard) {
  const conflict = message => Object.assign(new Error(message), { statusCode: 409 });
  if (!previousRuntime || ptys.get(id) !== previousRuntime || previousRuntime.ssh || accountSwitches.has(id)
    || !sessionRegistry.writable(id) || !['codex', 'claude'].includes(previousRuntime.aiToolId)) {
    throw conflict('기본 작업창의 실행 중인 로컬 Codex 또는 Claude 세션을 다시 확인하세요.');
  }
  if (directGuard) {
    if (previousRuntime.aiToolId !== 'codex' || !previousRuntime.poolRouted || accountPool.state.enabled || directGuard()) {
      throw conflict('계정 전환 중 세션 상태가 변경되었습니다.');
    }
  } else if (previousRuntime.aiToolId === 'codex' && Boolean(previousRuntime.poolRouted) !== accountPool.state.enabled) {
    throw conflict('현재 실행과 계정 분산 설정이 다릅니다. 계정 상태를 확인하세요.');
  }
  const agent = sessionModels.agent(id);
  if ((agentSessionIds.get(id) || agent.lastSessionId || null) !== expectedConversationId) {
    throw conflict('현재 대화가 바뀌었습니다. 세션 목록을 다시 조회하세요.');
  }
  if (!sessionModels.canRestart(id)) throw conflict('현재 입력 준비 상태에서 재시작할 수 없습니다. 세션 상태를 확인하세요.');
}

const remoteSessionActivationBroker = new RemoteSessionActivationBroker({
  dispatch: dispatchRemoteSessionActivation,
  isActive: (id) => ptys.has(id),
  runtimeIdentity: id => ptys.get(id) || null,
  timeoutMs: id => {
    const agent = sessionLaunchSettings.agentFor(id);
    return agent?.aiToolId === 'qwen' && !agent.sshHostId && qwenLocalModelStartup.configured(agent.qwenLocalModel)
      ? QWEN_AUTO_START_ACTIVATION_TIMEOUT_MS : 30_000;
  },
});

const remoteSessionModelBroker = new RemoteSessionModelBroker({
  dispatch: payload => {
    if (coordinatorWebContentsId === null) return false;
    const runtime = runtimeByWebContents.get(coordinatorWebContentsId);
    const coordinator = workspaceWindows.get(coordinatorWebContentsId);
    if (!runtime?.workspace_window || !runtime.coordinator || !runtime.ready || !coordinator) return false;
    sendEvent(coordinator, "remote:session-model", payload);
    return true;
  },
});
const sessionModelCatalogCache = new Map();
function sessionModelAgent(id) {
  const agent = monitorService?.state?.agents?.find(item => item.id === id);
  return agent ? liveOutputForAgents([agent], 0)[0] : null;
}
async function providerModelCatalog({ provider, accountId = "default", routed = false, id = "", codexPoolAccountId }) {
  const owner = accountPool.state.sessions[id]?.accountId || codexPoolAccountId || "auto";
  const key = routed ? `pool:${id}:${owner}` : `${provider}:${accountId}`;
  let cached = sessionModelCatalogCache.get(key);
  if (!cached || cached.until < Date.now()) {
    const promise = (async () => {
      if (provider === "claude") {
        const env = refreshWindowsPath(claudeAccounts.environment(accountId));
        const native = process.platform === "win32" ? findExecutableOnPath("claude.exe", { env }) : "claude";
        const command = native ? { file: native, args: ["--help"] } : {
          file: defaultShell(null), args: ["-NoLogo", "-NoProfile", "-Command", "claude.cmd --help"],
        };
        const help = await new Promise((resolve, reject) => execFile(command.file, command.args,
          { env, windowsHide: true, encoding: "utf8", timeout: 15000, maxBuffer: 512 * 1024 },
          (error, stdout) => error ? reject(new Error("Claude CLI 옵션을 확인하지 못했습니다. CLI 설치를 확인하세요.")) : resolve(stdout)));
        return { models: claudeModelCatalog(help), accountLabel: claudeAccounts.list().find(a => a.id === accountId)?.label || "Claude", capabilitiesSource: "cli-help" };
      }
      if (routed) return accountPool.sessionModels(id, codexPoolAccountId);
      const args = ["app-server", ...(accountId === "default" ? [] : ["-c", "cli_auth_credentials_store=file"])];
      const native = process.platform === "win32" ? findExecutableOnPath("codex.exe") : "codex";
      const command = native ? { file: native, args } : {
        file: defaultShell(null), args: ["-NoLogo", "-NoProfile", "-Command", `codex.cmd ${args.join(" ")}`],
      };
      const rpc = new AccountPoolRpc(command, codexAccounts.environment(accountId), codexAccounts.home(accountId));
      try {
        await rpc.initialize();
        return { models: await readCodexModels(rpc), accountLabel: codexAccounts.list().find(a => a.id === accountId)?.label || "Codex" };
      } finally { rpc.close(); }
    })();
    cached = { promise, until: Date.now() + 30000 };
    sessionModelCatalogCache.set(key, cached);
    promise.catch(() => { if (sessionModelCatalogCache.get(key) === cached) sessionModelCatalogCache.delete(key); });
    if (sessionModelCatalogCache.size > 100) sessionModelCatalogCache.delete(sessionModelCatalogCache.keys().next().value);
  }
  const result = await cached.promise;
  return { ...result, capabilitiesSource: result.capabilitiesSource || "account" };
}
function defaultModelCatalog(args) {
  return providerModelCatalog({ provider: args.provider, accountId: args.accountId, codexPoolAccountId: args.codexPoolAccountId,
    routed: args.provider === "codex" && accountPool.state.enabled });
}
function sessionModelTranscript(id, provider, accountId, sessionId) {
  const root = accountTranscriptRoot(provider, accountId);
  const matches = candidate => candidate && root && isTranscriptInsideRoot(root, candidate)
    && (!sessionId || candidate.toLowerCase().includes(sessionId.toLowerCase()));
  const cached = agentTranscripts.get(id);
  if (matches(cached)) return cached;
  const resolved = resolveChatTranscriptBySession(provider, sessionId, { toolId: provider, accountId })?.path;
  return matches(resolved) ? resolved : null;
}
async function observeSessionModel(agent, live, accountId) {
  const provider = agent.aiToolId;
  const currentSessionId = () => agentSessionIds.get(agent.id) || live?.resumeContext?.sessionId || agent.lastSessionId;
  const sessionId = currentSessionId();
  const transcript = sessionModelTranscript(agent.id, provider, accountId, sessionId);
  // Read current-process settings even if no new turn has followed /fast.
  // Older turns must not override the settings applied by the replacement CLI.
  const checkpoint = provider === "codex" && live && sessionId ? await lastCodexThreadModel(transcript, live.startedAt) : null;
  const turnModel = checkpoint ? null : await lastTurnModel(transcript, provider,
    live?.claudeLiveModelAt ?? (normalizeSessionModel(live?.modelSettings) ? live.startedAt : undefined));
  if (ptys.get(agent.id) !== live || currentSessionId() !== sessionId) {
    throw Object.assign(new Error("모델 확인 중 세션 상태가 바뀌었습니다. 다시 확인하세요."), { statusCode: 409 });
  }
  if (live?.claudeLiveModelAt && turnModel) {
    live.runtimeModelSettings = { ...live.runtimeModelSettings, ...turnModel };
  }
  const current = live ? sessionModelMemory.remember(live, turnModel, checkpoint)
    : sessionModelMemory.lastSettings(agent) || turnModel;
  return { current: current || normalizeSessionModel(live?.modelSettings) || null,
    currentSource: live?.runtimeModelSettings || nativeCodexModel(live) ? "native" : turnModel ? "last-turn"
      : live?.modelSettings ? "launch" : current ? "remembered" : "unknown" };
}
async function sessionModelCatalog(agent) {
  const live = ptys.get(agent.id);
  const provider = agent.aiToolId;
  const accountId = (provider === "claude" ? live?.claudeAccountId : live?.codexAccountId) || selectedAccountId(agent);
  const routed = provider === "codex" && (live ? live.poolRouted : accountPool.state.enabled);
  const result = await providerModelCatalog({ provider, accountId, routed, id: agent.id, codexPoolAccountId: agent.codexPoolAccountId });
  const currentAgent = sessionModelAgent(agent.id);
  if (ptys.get(agent.id) !== live || currentAgent?.aiToolId !== provider || selectedAccountId(currentAgent) !== selectedAccountId(agent)) {
    throw new Error("세션 또는 계정이 바뀌었습니다. 모델 목록을 다시 확인하세요.");
  }
  const observed = await observeSessionModel(agent, live, accountId);
  // Include a model actually used by this Claude session (full IDs, 3P models)
  // in addition to the installed CLI's documented aliases.
  const models = provider === "claude" ? [...result.models] : result.models;
  if (provider === "claude") for (const setting of [observed.current, agent.modelSettings]) {
    const known = normalizeSessionModel(setting);
    if (known && !models.some(item => item.model === known.model)) models.push({ ...result.models[0], model: known.model, label: known.model });
  }
  return { models, accountLabel: result.accountLabel, capabilitiesSource: result.capabilitiesSource || "account", ...observed };
}
async function rememberSessionModel(id) {
  const entry = ptys.get(id);
  if (!entry || entry.ssh || !["codex", "claude"].includes(entry.aiToolId)) return;
  try {
    const accountId = selectedAccountId(entry);
    const sessionId = agentSessionIds.get(id) || entry.resumeContext?.sessionId;
    const transcript = sessionModelTranscript(id, entry.aiToolId, accountId, sessionId);
    const checkpoint = entry.aiToolId === "codex" && sessionId ? await lastCodexThreadModel(transcript, entry.startedAt) : null;
    const observed = checkpoint || entry.runtimeModelSettings || nativeCodexModel(entry) ? null
      : await lastTurnModel(transcript, entry.aiToolId, entry.modelSettings ? entry.startedAt : undefined);
    if (ptys.get(id) === entry && (agentSessionIds.get(id) || entry.resumeContext?.sessionId) === sessionId) {
      sessionModelMemory.remember(entry, observed, checkpoint);
    }
  } catch (error) { console.warn("[electron] session model capture failed", error.message); }
}

function sessionLiveModelReady(id) {
  const target = deliveryContext(id), entry = target?.entry;
  if (!["claude", "codex"].includes(entry?.aiToolId) || entry.ssh || !target.conversationId || !sessionRegistry.writable(id)
    || accountSwitches.has(id) || questionResponder.isBusy(id) || capacityRetry.isActive(id)
    || [...remoteSessionModelBroker.pending.values()].some(request => request.id === id)) return false;
  if (entry.aiToolId === "codex") return target.state !== "WORK" && sessionModels.canRestart(id)
    && modelInputReady(entry) && !!nativeCodexModel(entry);
  const ready = ["DONE", "WAIT"].includes(target.state) && ["completed", "ready"].includes(target.reason);
  return ready && deliveryComposerReady(entry);
}

const sessionModels = new SessionModelService({
  agentFor: sessionModelAgent, active: id => ptys.has(id), catalog: sessionModelCatalog,
  defaultSettings: agent => sessionModelDefaults.get(agent.aiToolId).settings,
  inputReady: id => modelInputReady(ptys.get(id)),
  liveReady: sessionLiveModelReady,
  applyLive: async (id, current, settings) => {
    const entry = ptys.get(id), conversationId = deliveryContext(id)?.conversationId;
    const isCurrent = () => ptys.get(id) === entry && !forceClosing && !accountSwitches.has(id)
      && deliveryContext(id)?.conversationId === conversationId;
    const activeQuestion = await currentQuestion(id);
    if (activeQuestion?.question || activeQuestion?.lifecycle === "working") {
      throw Object.assign(new Error("작업 또는 질문이 끝난 뒤 모델 설정을 변경하세요."), { statusCode: 409 });
    }
    if (entry?.aiToolId === "codex") return applyCodexLiveModel({
      entry, current, settings, isCurrent, ready: () => sessionLiveModelReady(id),
      remember: value => {
        updateNativeSessionModel(entry, value);
        sessionModelMemory.remember(entry);
      },
    });
    return applyClaudeLiveModel({ entry, current, settings, isCurrent, ready: () => sessionLiveModelReady(id),
      resize: (cols, rows) => terminalSessions.resize(id, cols, rows),
      confirmed: (command, since, matches) => claudeCommandConfirmed(
        sessionModelTranscript(id, "claude", selectedAccountId(entry), conversationId), conversationId, command, since, matches),
      remember: confirmed => {
        entry.claudeLiveModelAt = Date.now();
        entry.runtimeModelSettings = confirmed;
        sessionModelMemory.remember(entry);
      },
    });
  },
  update: async payload => {
    if ([...remoteSessionModelBroker.pending.values()].some(item => item.id === payload.id)) return remoteSessionModelBroker.update(payload);
    const agent = sessionModelAgent(payload.id);
    const ticket = sessionModelMemory.stage({ ...agent, cwd: ptys.get(payload.id)?.cwd || agent.folder }, payload.settings);
    try { return await remoteSessionModelBroker.update(payload); }
    catch (error) {
      if (error.statusCode !== 504 && !/설정은 저장/.test(error.message)) sessionModelMemory.rollback(ticket);
      throw error;
    }
  },
});
const taskOrchestration = new TaskOrchestration({
  audit: taskFileSnapshot,
  file: path.join(app.getPath('userData'), 'task-orchestration.json'),
  catalog: () => monitorService?.state || {},
  runtime: id => ptys.get(id),
  createSession: payload => workspaceManagement.createTaskSession(payload),
  delivery: sessionDeliveries, read: readTaskSession,
  models: async (id, provider) => {
    if (!provider || provider === sessionModelAgent(id)?.aiToolId) return sessionModels.read(id);
    const launch = await childLaunchPolicy.resolve({ ownerId: id, aiToolId: provider });
    return providerModelCatalog({ provider, accountId: selectedAccountId({ aiToolId: provider, ...launch }),
      codexPoolAccountId: launch.codexPoolAccountId, id, routed: provider === 'codex' && accountPool.state.enabled });
  },
  launchedModel: id => {
    const entry = ptys.get(id), native = entry?.runtimeModelSettings || nativeCodexModel(entry) || (entry?.aiToolId === 'claude' ? entry.modelSettings : null);
    // The native footer can omit Standard. In that case confirm the explicit
    // launch configuration now; the result still requires actual turn evidence.
    return native && !Object.hasOwn(native, 'serviceTier') && entry.modelSettings?.serviceTier === 'default'
      ? { ...native, serviceTier: 'default' } : native;
  },
  actualModel: async (id, since) => {
    const entry = ptys.get(id);
    if (!entry || !['codex', 'claude'].includes(entry.aiToolId) || entry.ssh) return null;
    const provider = entry.aiToolId;
    const sessionId = agentSessionIds.get(id) || accountBindings.get(id)?.sessionId;
    const candidate = agentTranscripts.get(id) || resolveChatTranscriptBySession(provider, sessionId, { toolId: provider, accountId: selectedAccountId(entry) })?.path;
    const root = accountTranscriptRoot(provider, selectedAccountId(entry));
    if (!candidate || !root || !sessionId || !isTranscriptInsideRoot(root, candidate) || !candidate.toLowerCase().includes(sessionId.toLowerCase())) return null;
    const observed = await lastTurnModel(candidate, provider, since);
    if (!observed || ptys.get(id) !== entry) return null;
    const native = normalizeSessionModel(entry.runtimeModelSettings);
    return !Object.hasOwn(observed, 'serviceTier') && native && Object.hasOwn(native, 'serviceTier') && native.model === observed.model && native.effort === observed.effort
      ? { ...observed, serviceTier: native.serviceTier } : observed;
  },
  answer: (id, request) => questionResponder.answer(id, request),
  stop: id => sessionProviders.closeSession(id),
  defaults: (provider = 'codex') => sessionModelDefaults.get(provider).settings,
});
workspaceManagement.tasks = taskOrchestration;
taskDelegationRuns = () => taskOrchestration.data.runs;
const startupAutomation = new StartupAutomation({
  entry: id => ptys.get(id), allowedRoot: id => taskOrchestration.startupTrustRoot(id)
    || registeredClaudeTrustRoot(Array.isArray(monitorService.state?.agents) ? monitorService.state : savedBoardCatalog, id),
  verifyHooks: entry => hookService.verifyStartupHooks(entry),
  blocked: id => forceClosing || questionResponder.isBusy(id) || capacityRetry.isActive(id),
  write: (id, key) => terminalSessions.write(id, key),
  publish: payload => { console.info('[electron] startup automation', payload.id, payload.kind || 'folder-trust'); sendEventToAll('chat:changed', { agentId: payload.id }); },
});
async function readTaskSession(id) {
  const entry = ptys.get(id), startup = startupPrompt(entry);
  if (startup) return { sessionId: agentSessionIds.get(id) || accountBindings.get(id)?.sessionId || null, turn: null, question: null, startup };
  const blocker = startupBlocker(entry);
  if (blocker) return { sessionId: agentSessionIds.get(id) || accountBindings.get(id)?.sessionId || null, turn: null, question: blocker };
  const current = await currentQuestion(id);
  const result = current && entry?.startupTrustConfirmation ? { ...current, startupTrust: entry.startupTrustConfirmation } : current;
  if (!result) return freshTaskSession(id);
  if (result.turn || !result.question) return result;
  // The native command approval reader owns the live question but omits the
  // transcript turn. Bind both before exposing it in the task inspector.
  if (!entry || !['codex', 'claude'].includes(entry.aiToolId)) return result;
  const transcript = await activeQuestions.read({ id, tool: entry.aiToolId, root: accountTranscriptRoot(entry.aiToolId, selectedAccountId(entry)),
    transcriptPath: agentTranscripts.get(id), sessionId: result.sessionId, startedAt: entry.startedAt });
  return ptys.get(id) === entry && transcript?.sessionId === result.sessionId ? { ...transcript, ...result } : result;
}
function freshDeliverySession(id) {
  // Task workers retain their creation acknowledgement and model policy gates.
  if (taskOrchestration.worker(id)) return freshTaskSession(id);
  const entry = ptys.get(id), agent = entry && sessionModelAgent(id);
  return firstMessageSession({ entry, agent, conversationId: agent && miraControlProviderSessionId(agent), hook: monitorHooks.get(id) });
}
function freshTaskSession(id) {
  const worker = taskOrchestration.worker(id), attempt = worker?.task.attempts.at(-1);
  const entry = ptys.get(id), hook = monitorHooks.get(id);
  const agent = entry && sessionModelAgent(id), conversationId = agent && miraControlProviderSessionId(agent);
  const freshIdentity = !conversationId && !entry?.resumeContext && !agent?.lastSessionId;
  const startedIdentity = conversationId && hook?.event === 'session-start' && hook.session_id === conversationId && Number.isFinite(hook.lastTs) && hook.lastTs >= entry?.startedAt;
  if (attempt?.sessionId !== id || !attempt.creationAcknowledged || attempt.turnId || worker.task.state !== 'dispatching'
    || !entry || entry.firstMessageInput || entry.firstMessageSubmitted || !(freshIdentity || startedIdentity)
    || !deliveryComposerReady(entry) || !(entry.runtimeModelSettings || nativeCodexModel(entry) || entry.aiToolId === 'claude' && entry.modelSettings)) return null;
  return { sessionId: conversationId || null, turn: null, question: null, lifecycle: 'idle', startupTrust: entry.startupTrustConfirmation };
}
function modelInputReady(entry) {
  return codexModelInputReady(entry, { blocked: forceClosing || questionResponder.isBusy(entry?.id) || capacityRetry.isActive(entry?.id) });
}

// Session capabilities shared by every web surface (Remote + local Dashboard):
// send input, stream the live terminal, read the chat transcript, restart.
const sessionProviders = {
  inputStatus: request => submitChatMessage.readiness(request),
  sessionFavorites,
  sessionNotes: sessionNoteProvider,
  tasks: request => taskOrchestration.handle({ ...request, operator: true }),
  answerQuestion: (id, request) => questionResponder.answer(id, request),
  sessionNotifications: sessionNotificationPreference,
  notificationAllowed: (id, kind) => allowNotification(notificationSettings.get(), kind === 'done' ? 'completion' : kind, false, sessionNotifications.get(id).enabled),
  sessionModels,
  accountPoolApi: (...args) => accountPool.api(...args),
  remoteClaudeAccounts,
  usageProvider: browserUsageSummary,
  usageSessionProvider: (refresh, selection) => usageIndex.browserSessionUsage(refresh, selection),
  usageProfileVisibility: (key, hidden, access) => usageIndex.setProfileVisibility(key, hidden, access),
  browserProvider: (request) => handleRemoteBrowser(request),
  writePty(id, data) {
    const agentId = asString(id).trim();
    if (questionResponder.isBusy(agentId)) return false;
    const syncedAgent = (monitorService?.state?.agents || [])
      .find((agent) => agent.id === agentId);
    if (["starting", "recovering"].includes(asString(syncedAgent?.status).toLowerCase())) {
      return false;
    }
    const entry = ptys.get(agentId);
    if (!entry || data.length > 8 * 1024) return false;
    terminalSessions.write(agentId, data);
    return true;
  },
  async submitPty(id, message, options = {}) {
    const agentId = asString(id).trim();
    const value = asString(message);
    const syncedAgent = (monitorService?.state?.agents || []).find(agent => agent.id === agentId);
    if (["starting", "recovering"].includes(asString(syncedAgent?.status).toLowerCase())) return false;
    const entry = ptys.get(agentId);
    if (!entry?.process || !value.trim() || value.length > 8 * 1024) return false;
    if (options.steering && (entry.ssh || !['codex', 'claude'].includes(entry.aiToolId))) return false;
    return submitChatMessage({ id: agentId, message: value, sessionId: options.sessionId, steering: options.steering, replaceDraft: options.replaceDraft });
  },
  terminalSnapshot: (id, afterSequence) => terminalSessions.snapshotSince(id, afterSequence),
  subscribeTerminal: (id, listener) => terminalSessions.subscribeData(id, listener),
  terminalSize: (id) => {
    const entry = ptys.get(id);
    return entry?.process ? { cols: entry.process.cols, rows: entry.process.rows } : null;
  },
  chatProvider: (id, options) => chatBlocksForAgent(id, null, options),
  chatDetails: (id, options) => conversationStoreManager.readBlockDetails({ agentId: id, ...options }),
  chatImages: (id, sequence) => conversationStoreManager.readImages({ agentId: id, sequence }),
  modelDefaults: {
    async read(provider) { return { ...sessionModelDefaults.get(provider), ...await defaultModelCatalog({ provider, accountId: 'default' }) }; },
    async save(body) {
      if (body.revision !== sessionModelDefaults.get(body.provider).revision) {
        throw Object.assign(new Error('기본 설정이 다른 창에서 변경되었습니다. 다시 불러오세요.'), { statusCode: 409 });
      }
      const catalog = await defaultModelCatalog({ provider: body.provider, accountId: 'default' });
      try { return sessionModelDefaults.save(body.provider, body.settings, body.revision, catalog.models); }
      catch (error) { if (!error.code) error.statusCode = 400; throw error; }
    },
  },
  async closeSession(id) {
    const agent = sessionModelAgent(id);
    if (!agent) return false;
    const target = workspaceWindows.get(detachedAgents.get(id) || coordinatorWebContentsId);
    if (!target) throw new Error('작업창 연결을 확인하세요.');
    sendEvent(target, 'remote:deactivate-session', { id });
    const deadline = Date.now() + 8000;
    while (ptys.has(id) && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 50));
    if (ptys.has(id)) throw new Error('세션 종료를 확인하지 못했습니다. 작업창을 확인하세요.');
    return true;
  },
  restartSession: (id, options) => remoteSessionActivationBroker.activate(asString(id), options),
  createSession: (payload) => remoteSessionCreateBroker.create(payload),
  renameSession: (payload) => {
    sendEventToAll("remote:rename-session", payload);
    return true;
  },
  cancelSession: async (id) => {
    const agentId = asString(id).trim();
    capacityRetry.cancel(agentId);
    if (questionResponder.isBusy(agentId)) return false;
    const entry = ptys.get(agentId);
    if (!entry) return false;
    const threadId = agentSessionIds.get(agentId) || accountBindings.get(agentId)?.sessionId || entry.resumeContext?.sessionId;
    const nativeInterrupt = entry.poolRouted ? accountPool.nativeChannelFor(agentId, threadId)?.interrupt(threadId) : null;
    if (nativeInterrupt) {
      try { await nativeInterrupt; return 'requested'; }
      catch { return false; }
    }
    try {
      terminalSessions.write(agentId, "\x1b");
    } catch {
      return false;
    }
    const previousHook = monitorHooks.get(agentId);
    submitChatMessage.reset(agentId);
    publishAgentHookEvent("agent:hook-event", {
      id: agentId,
      event: "cancelled",
      hook_event_name: "RemoteCancel",
      session_id:
        previousHook?.session_id ||
        agentSessionIds.get(agentId) ||
        null,
      received_at: Date.now(),
    });
    return true;
  },
};

// Build the Remote-PWA-shaped state from the monitor's synced snapshot so the
// Dashboard can serve the same UI (chat/terminal) as the Remote client.
function dashboardPwaState() {
  const s = monitorService.state || {};
  const agents = Array.isArray(s.agents) ? s.agents : [];
  return {
    pwa: true,
    remote: true,
    language: s.language,
    favorites: sessionFavorites.forAgents(agents),
    agents: liveOutputForAgents(agents),
    view: {
      projects: s.projects ?? [],
      agents: agents.map((a) => ({ id: a.id, projectId: a.projectId })),
      availableTools: s.availableTools ?? [],
      groups: s.groups ?? [],
      activeGroupId: s.view?.activeGroupId ?? null,
      activeProjectId: s.view?.activeProjectId ?? null,
    },
    usage: usageIndex.dashboardSummary(),
  };
}

let monitorService;
monitorService = new LocalDashboardService({
  title: `${productName} Monitor`,
  defaultPort: 4421,
  baseDir: hookBaseDir,
  configName: "monitor-config.json",
  allowLan: !isCompanyBuild,
  stateProvider: dashboardPwaState,
  providers: sessionProviders,
  trashDocument: (file) => shell.trashItem(file),
});
let usageDashboard;
usageDashboard = new LocalDashboardService({
  title: `${productName} Usage`,
  defaultPort: 3141,
  baseDir: hookBaseDir,
  configName: "usage-config.json",
  stateProvider: () => ({
    agents: liveOutputForAgents(usageDashboard.state.agents),
    usage: usageIndex.dashboardSummary(),
  }),
});
const configuredMobileApkPath = asString(process.env.MULTIAGENT_MOBILE_APK_PATH).trim();
const remoteMobileApkPath = app.isPackaged
  ? path.join(process.resourcesPath, "mobile", "Acedia-Mobile.apk")
  : configuredMobileApkPath || undefined;
let remoteService;
remoteService = new RemoteDashboardService({
  baseDir: hookBaseDir,
  // Remote terminal detail is delivered by snapshot/SSE. Keep the frequently
  // polled workspace state bounded to a short fallback/preview per session.
  stateProvider: () => ({ agents: liveOutputForAgents(remoteService.agents, 4_000), favorites: sessionFavorites.forAgents([...(remoteService.view?.agents || []), ...remoteService.agents]) }),
  ...sessionProviders,
  mobileApkPath: remoteMobileApkPath,
  mobileApkVersion: app.isPackaged ? packageMetadata.multiAgentMobileVersion : undefined,
  trashDocument: (file) => shell.trashItem(file),
  requestAccess(login) {
    sendEventToAll("remote:access-request", { login });
  },
});
// Dev/multi-instance port overrides: let a dev build bind different ports than
// an installed (tray-resident) instance holding the defaults. In-memory only —
// not persisted to the shared config files.
const portOverride = (value) => {
  const port = Number(value);
  return Number.isInteger(port) && port > 0 ? port : null;
};
const remotePortOverride = portOverride(process.env.MULTIAGENT_REMOTE_PORT);
if (remotePortOverride) remoteService.config.server_port = remotePortOverride;
const monitorPortOverride = portOverride(process.env.MULTIAGENT_MONITOR_PORT);
if (monitorPortOverride) monitorService.config.serverPort = monitorPortOverride;
const usagePortOverride = portOverride(process.env.MULTIAGENT_USAGE_PORT);
if (usagePortOverride) usageDashboard.config.serverPort = usagePortOverride;

const tunnelService = new TunnelService({
  baseDir: hookBaseDir,
  getConfig: () => remoteService.config,
  getLocalUrl: () => remoteService.status().url,
  allowDownload: !isStoreBuild,
});
const loginStartup = new WindowsLoginStartup({ app, variant: runtimeVariant, windowsStore: process.windowsStore === true,
  isolated: !!userDataOverride || !!process.env.MULTIAGENT_LOCAL_DATA || !!devUrl || bridgeSmoke || closeSmoke || workspaceSmoke || securitySmoke || singleInstanceSmoke });
const remoteStartup = new RemoteAppStartup({
  enabled: runtimeVariant.remoteEnabled && !(bridgeSmoke || closeSmoke || workspaceSmoke || securitySmoke || singleInstanceSmoke),
  config: () => remoteService.config,
  validate: assertRemoteConfigured,
  startServer: () => remoteService.start(),
  startTunnel: () => tunnelService.start(),
});
const { autoUpdater } = electronUpdater;
autoUpdater.autoDownload = false;
autoUpdater.autoInstallOnAppQuit = true;
if (runtimeVariant.updateProvider === "github") {
  autoUpdater.channel = runtimeVariant.updaterChannel;
}
const electronTestUpdateFeed =
  "https://github.com/OneThingChanged/Multiagent/releases/download/electron-test/";
const githubExeUpdater = new GithubExeUpdateService({ currentVersion: productVersion, cacheDir: path.join(app.getPath("userData"), "exe-updates") });
let updateDownloaded = false;
const updaterLifecycle = new UpdaterLifecycle({
  baseDir: hookBaseDir,
  onInstallTimeout() {
    console.error("[electron] updater did not terminate the app; forcing exit");
    app.exit(0);
  },
});
const startupUpdates = new StartupUpdateService({
  enabled: app.isPackaged && runtimeVariant.id === "standard" && runtimeVariant.updateProvider === "github"
    && !(bridgeSmoke || closeSmoke || workspaceSmoke || securitySmoke || singleInstanceSmoke),
  check: checkForElectronUpdate,
  record: (event, detail) => updaterLifecycle.record(event, detail),
});
if (runtimeVariant.updateProvider === "github") {
  autoUpdater.on("error", (error) => {
    updaterLifecycle.record("updater-error", error);
  });
  autoUpdater.on("update-downloaded", (info) => {
    updaterLifecycle.record("update-downloaded", info?.version ?? null);
  });
}
closeCoordinator = new CloseCoordinator({
  onRequest() {
    captureSessionRecovery();
    sendEventToAll("app:close-requested", null);
    return [...workspaceWindows.keys()];
  },
  onComplete(action, trigger) {
    completeCloseAction(action, trigger);
  },
  onFailure(error, action) {
    console.error(`[electron] ${action} close action failed`, error);
    sendEventToAll("app:close-cancelled", {
      action,
      message: error instanceof Error ? error.message : String(error),
    });
    showWorkspaceWindow();
  },
});

const diagnosticsService = new DiagnosticsService({
  baseDir: hookBaseDir,
  appInfoProvider: () => ({
    name: app.getName(),
    version: productVersion,
    variant: runtimeVariant.id,
    packaged: app.isPackaged,
    renderer: devUrl ? "development" : "production",
  }),
  terminalProvider: () =>
    [...ptys.values()].map((entry) => ({
      id: entry.id,
      name: entry.name,
      aiToolId: entry.aiToolId,
      cwd: entry.cwd,
      processId: entry.process?.pid ?? null,
      remote: Boolean(entry.ssh),
      bufferedCharacters: entry.buffer.snapshot().length,
    })),
  hookProvider: () => hookService.diagnostics(),
  updaterProvider: () => updaterLifecycle.snapshot(),
});

async function checkForElectronUpdate() {
  if (runtimeVariant.updateProvider !== "github") {
    throw new Error("Microsoft Store 빌드는 Windows Store에서 업데이트를 관리합니다.");
  }
  if (runtimeVariant.id === "standard") return app.isPackaged ? githubExeUpdater.check() : null;
  if (!app.isPackaged && !process.env.MULTIAGENT_UPDATE_FEED_URL) return null;
  updaterLifecycle.record("check-started");
  const result = await updaterLifecycle.withTimeout(
    "check",
    () => {
      const updateFeedOverride = process.env.MULTIAGENT_UPDATE_FEED_URL?.trim();
      if (updateFeedOverride) {
        autoUpdater.setFeedURL({
          provider: "generic",
          url: updateFeedOverride,
        });
      } else if (app.getVersion().includes("-electron.")) {
        // A fixed prerelease asset URL keeps experimental builds off the stable
        // GitHub Latest channel.
        autoUpdater.setFeedURL({ provider: "generic", url: electronTestUpdateFeed });
      }
      return autoUpdater.checkForUpdates();
    },
    30_000
  );
  if (!result?.updateInfo || result.updateInfo.version === app.getVersion()) {
    updaterLifecycle.record("check-current", app.getVersion());
    return null;
  }
  const update = {
    version: result.updateInfo.version,
    releaseDate: result.updateInfo.releaseDate,
    releaseName: result.updateInfo.releaseName ?? null,
  };
  updaterLifecycle.record("check-available", update.version);
  return update;
}

async function downloadElectronUpdate() {
  if (runtimeVariant.updateProvider !== "github") {
    throw new Error("Microsoft Store 빌드는 앱 내부에서 업데이트를 설치할 수 없습니다.");
  }
  if (runtimeVariant.id === "standard") {
    await githubExeUpdater.download((progress) => sendEventToAll("update:progress", progress));
    updateDownloaded = true;
    return;
  }
  updaterLifecycle.record("download-started");
  let lastTransferred = 0;
  const onProgress = (progress) => {
    const transferred = Number(progress.transferred) || 0;
    if (lastTransferred === 0) {
      sendEventToAll("update:progress", {
        event: "Started",
        data: { contentLength: Number(progress.total) || undefined },
      });
    }
    sendEventToAll("update:progress", {
      event: "Progress",
      data: { chunkLength: Math.max(0, transferred - lastTransferred) },
    });
    lastTransferred = transferred;
  };
  autoUpdater.on("download-progress", onProgress);
  try {
    await updaterLifecycle.withTimeout(
      "download",
      () => autoUpdater.downloadUpdate(),
      15 * 60_000
    );
    updateDownloaded = true;
    updaterLifecycle.record("download-completed");
    sendEventToAll("update:progress", { event: "Finished", data: {} });
  } finally {
    autoUpdater.off("download-progress", onProgress);
  }
}

function asObject(value) {
  return value && typeof value === "object" ? value : {};
}

function asString(value, fallback = "") {
  return typeof value === "string" ? value : fallback;
}

function asPositiveInt(value, fallback) {
  return typeof value === "number" && Number.isFinite(value) && value > 0
    ? Math.floor(value)
    : fallback;
}

function eventSenderWindow(event) {
  return BrowserWindow.fromWebContents(event.sender);
}

function isTrustedRendererUrl(rawUrl) {
  try {
    const candidate = new URL(rawUrl);
    if (devUrl) {
      return candidate.origin === new URL(devUrl).origin;
    }
    candidate.search = "";
    candidate.hash = "";
    return candidate.href.toLowerCase() === packagedRendererUrl.toLowerCase();
  } catch {
    return false;
  }
}

function assertTrustedSender(event) {
  const senderId = event.sender.id;
  if (!runtimeByWebContents.has(senderId)) {
    throw new Error("등록되지 않은 Electron renderer의 IPC 요청을 차단했습니다.");
  }
  if (event.senderFrame !== event.sender.mainFrame) {
    throw new Error("하위 frame의 Electron IPC 요청을 차단했습니다.");
  }
  if (!isTrustedRendererUrl(event.senderFrame.url)) {
    throw new Error("신뢰하지 않는 페이지의 Electron IPC 요청을 차단했습니다.");
  }
}

function openExternalIfAllowed(rawUrl) {
  try {
    const url = new URL(rawUrl);
    if (url.protocol === "http:" || url.protocol === "https:") {
      void shell.openExternal(url.href);
    }
  } catch {
    // Invalid navigation targets are denied without side effects.
  }
}

function isHttpUrl(rawUrl) {
  try {
    const url = new URL(rawUrl);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}

function installNavigationPolicy(win) {
  win.webContents.setWindowOpenHandler(({ url }) => {
    openExternalIfAllowed(url);
    return { action: "deny" };
  });
  const guardNavigation = (event, url) => {
    if (isTrustedRendererUrl(url)) return;
    event.preventDefault();
    openExternalIfAllowed(url);
  };
  win.webContents.on("will-navigate", guardNavigation);
  win.webContents.on("will-redirect", guardNavigation);
  win.webContents.session.setPermissionRequestHandler((contents, permission, callback, details) => {
    callback(permission === "media" && details.isMainFrame && details.mediaTypes?.length === 1 &&
      details.mediaTypes[0] === "audio" && !!contents && runtimeByWebContents.has(contents.id) &&
      isTrustedRendererUrl(contents.getURL()) && isTrustedRendererUrl(details.requestingUrl));
  });
}

function sendEventToAll(eventName, payload) {
  for (const win of BrowserWindow.getAllWindows()) {
    if (runtimeByWebContents.get(win.webContents.id)?.project_board_window) continue;
    if (!win.isDestroyed() && !win.webContents.isDestroyed()) {
      win.webContents.send("multiagent:event", eventName, payload);
    }
  }
}

function sendEventToOtherWindows(excludedWebContentsId, eventName, payload) {
  for (const win of BrowserWindow.getAllWindows()) {
    if (runtimeByWebContents.get(win.webContents.id)?.project_board_window) continue;
    if (
      !win.isDestroyed() &&
      !win.webContents.isDestroyed() &&
      win.webContents.id !== excludedWebContentsId
    ) {
      win.webContents.send("multiagent:event", eventName, payload);
    }
  }
}

function claimAgentForWindow(agentId, webContentsId) {
  const previousOwner = detachedAgents.get(agentId);
  const claimed = claimWindowSession({
    agentId,
    callerViewId: webContentsId,
    detachedAgents,
  });
  if (claimed && previousOwner !== webContentsId) {
    sendEventToOtherWindows(webContentsId, "session-detached", { agentId });
  }
  return claimed;
}

function releaseAgentFromWindow(agentId, webContentsId) {
  if (detachedAgents.get(agentId) !== webContentsId) return false;
  detachedAgents.delete(agentId);
  sendEventToAll("sessions-reattached", { agentIds: [agentId] });
  return true;
}

function sendEvent(win, eventName, payload) {
  if (win && !win.isDestroyed() && !win.webContents.isDestroyed()) {
    win.webContents.send("multiagent:event", eventName, payload);
  }
}

function sendEventToWebContentsId(webContentsId, eventName, payload) {
  const target = BrowserWindow.getAllWindows().find(
    (win) => !win.isDestroyed() && !win.webContents.isDestroyed() && win.webContents.id === webContentsId
  );
  if (target) sendEvent(target, eventName, payload);
}

function withQuery(url, query) {
  const next = new URL(url);
  for (const [key, value] of Object.entries(query)) {
    if (value !== null && value !== undefined && value !== "") {
      next.searchParams.set(key, String(value));
    }
  }
  return next.toString();
}

async function loadRenderer(win, query = {}) {
  if (devUrl) {
    // A graceful Electron relaunch can outlive its original Vite launcher.
    // Wait for the replacement server instead of leaving a blank dev window.
    const deadline = Date.now() + 30_000;
    while (!win.isDestroyed()) {
      try {
        await win.loadURL(withQuery(devUrl, query));
        break;
      } catch (error) {
        if (Date.now() >= deadline || win.isDestroyed()) throw error;
        await new Promise(resolve => setTimeout(resolve, 400));
      }
    }
    return;
  }
  await win.loadFile(path.join(appRoot, "dist", "index.html"), { query });
}

function ensureBrowserHostWindow() {
  if (browserHostWindow && !browserHostWindow.isDestroyed()) return browserHostWindow;
  const host = new BrowserWindow({
    title: `${productName} Browser Host`,
    x: -32_000,
    y: -32_000,
    // Hidden does not mean zero-sized: Remote capture and background MCP tabs
    // need a real layout viewport even while no workspace is showing them.
    width: 1280,
    height: 800,
    show: false,
    focusable: false,
    skipTaskbar: true,
    frame: false,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
      backgroundThrottling: false,
    },
  });
  browserHostWindow = host;
  host.on("closed", () => {
    for (const record of [...documentBrowserWindows.values()]) {
      if (record.win === host) cleanupDocumentBrowser(record);
    }
    if (browserHostWindow === host) browserHostWindow = null;
    backgroundBrowserTabId = null;
    backgroundBrowserPromise = null;
    browserReady = null;
  });
  return host;
}

async function ensureBackgroundBrowser() {
  const existing = backgroundBrowserTabId
    ? documentBrowserWindows.get(backgroundBrowserTabId)
    : null;
  if (existing && !existing.view.webContents.isDestroyed()) return existing;
  if (backgroundBrowserPromise) return backgroundBrowserPromise;
  const operation = (async () => {
    const host = ensureBrowserHostWindow();
    const created = await createDocumentBrowserWindow({
      parentWindow: host,
      initialUrl: "about:blank",
      background: true,
    });
    const record = documentBrowserWindows.get(created.browserId);
    if (!record) throw new Error("백그라운드 브라우저를 초기화하지 못했습니다.");
    backgroundBrowserTabId = record.id;
    return record;
  })();
  backgroundBrowserPromise = operation;
  try {
    return await operation;
  } catch (error) {
    if (backgroundBrowserPromise === operation) backgroundBrowserPromise = null;
    throw error;
  }
}

function documentBrowserRecordForSender(senderId, browserId = null) {
  if (browserId) {
    const record = documentBrowserWindows.get(browserId);
    return record && record.shellWebContentsId === senderId ? record : null;
  }
  const mappedId = documentBrowserByShellWebContents.get(senderId);
  return mappedId ? documentBrowserWindows.get(mappedId) ?? null : null;
}

function positionDocumentBrowserView(record, bounds = record?.bounds) {
  if (!record || record.win.isDestroyed() || record.view.webContents.isDestroyed()) return;
  if (!bounds) return;
  record.bounds = bounds;
  record.view.setBounds(bounds);
  if (typeof record.view.setVisible === "function") {
    record.view.setVisible(record.rendererHidden !== true);
  }
}

function documentBrowserSnapshot(record, extra = {}) {
  if (!record || record.view.webContents.isDestroyed()) return null;
  const url = record.view.webContents.getURL() || record.previewUrl;
  const preview = documentPreviewService.isPreviewUrl(url, record.token);
  return {
    browserId: record.id,
    tabId: record.id,
    agentId: record.agentId,
    profileId: record.profileId || "multiagent-browser",
    profileLabel: browserSettings.get().profiles.find(p => p.id === record.profileId)?.label || "Default",
    title:
      record.view.webContents.getTitle() ||
      (preview ? record.relativePath.split("/").pop() || record.relativePath : url),
    relativePath: preview ? record.relativePath : url,
    url,
    canGoBack: record.view.webContents.canGoBack(),
    canGoForward: record.view.webContents.canGoForward(),
    loading: record.view.webContents.isLoading(),
    hoveredElement: record.hoveredElement,
    selectedElement: record.selectedElement,
    annotation: record.lastAnnotation,
    annotationDelivery: record.lastAnnotationDelivery,
    hasAnnotation: Boolean(record.lastAnnotation),
    inspectionMode: record.inspectionMode,
    inspectionSendToSession: record.inspectionSendToSession,
    ...extra,
  };
}

function publishDocumentBrowser(record, extra = {}) {
  const snapshot = documentBrowserSnapshot(record, extra);
  if (snapshot) sendEvent(record.win, "document-browser:update", snapshot);
}

function isDocumentBrowserCatalogRecord(record) {
  if (!record || record.view.webContents.isDestroyed()) return false;
  if (!record.integrationBootstrap) return true;
  const url = record.view.webContents.getURL() || record.previewUrl;
  return Boolean(record.agentId) || Boolean(url && url !== "about:blank");
}

function documentBrowserCatalogSnapshots() {
  return [...documentBrowserWindows.values()]
    .filter(isDocumentBrowserCatalogRecord)
    .map((record) => {
      const snapshot = documentBrowserSnapshot(record);
      if (!snapshot) return null;
      return {
        browserId: snapshot.browserId,
        tabId: snapshot.tabId,
        agentId: snapshot.agentId,
        profileId: snapshot.profileId,
        title: snapshot.title,
        relativePath: isHttpUrl(snapshot.relativePath)
          ? sanitizeBrowserUrl(snapshot.relativePath)
          : snapshot.relativePath,
        url: sanitizeBrowserUrl(snapshot.url),
        canGoBack: snapshot.canGoBack,
        canGoForward: snapshot.canGoForward,
        loading: snapshot.loading,
        background: record.background === true,
      };
    })
    .filter(Boolean);
}

function persistBrowserTabs() {
  if (restoringBrowserTabs || forceClosing) return;
  try {
    if (!browserSettings.get().restoreTabs) { browserTabs.save([]); return; }
    browserTabs.save([...documentBrowserWindows.values()].filter(r => !r.token && !r.view.webContents.isDestroyed())
      .map(r => ({ id: r.id, profileId: r.profileId, url: restorableBrowserUrl(r.restoreUrl || r.view.webContents.getURL()) })).filter(r => r.url));
  } catch (error) { console.warn("[browser] could not save tabs:", error.message); }
}
function publishDocumentBrowserCatalog(extra = {}) {
  persistBrowserTabs();
  const payload = { tabs: documentBrowserCatalogSnapshots(), ...extra };
  for (const win of workspaceWindows.values()) {
    if (!win.isDestroyed()) {
      sendEvent(win, "document-browser:catalog-updated", payload);
    }
  }
}

function publishDocumentBrowserNavigation(record, extra = {}) {
  publishDocumentBrowser(record, extra);
  publishDocumentBrowserCatalog();
}

function browserRecordForAgent(agentId, browserId = "") {
  const id = String(browserId || "").trim();
  if (id) {
    const record = documentBrowserWindows.get(id);
    return record && !record.view.webContents.isDestroyed() ? record : null;
  }
  const mappedId = documentBrowserByAgent.get(String(agentId || "").trim());
  return mappedId ? documentBrowserWindows.get(mappedId) ?? null : null;
}

function browserParentWindowForAgent(agentId) {
  const ownerId = detachedAgents.get(String(agentId || ""));
  if (typeof ownerId === "number") {
    const owned = BrowserWindow.getAllWindows().find(
      (win) => !win.isDestroyed() && win.webContents.id === ownerId
    );
    if (owned) return owned;
  }
  const remembered = [...workspaceWindows.values()].find((win) => {
    const runtime = runtimeByWebContents.get(win.webContents.id);
    return runtime?.workspace_window_id === lastWorkspaceWindowId && !win.isDestroyed();
  });
  return remembered ?? [...workspaceWindows.values()].find((win) => !win.isDestroyed()) ??
    (browserHostWindow && !browserHostWindow.isDestroyed() ? browserHostWindow : null);
}

function activateDocumentBrowser(record, agentId = "") {
  if (!record || record.win.isDestroyed()) return;
  // Each mounted browser pane reports its own visibility and bounds. Do not
  // hide sibling views here: two active panes in the same split must remain
  // visible at the same time.
  if (typeof record.view.setVisible === "function") {
    record.view.setVisible(record.rendererHidden !== true);
  }
  documentBrowserByShellWebContents.set(record.shellWebContentsId, record.id);
  const normalizedAgentId = String(agentId || "").trim();
  if (normalizedAgentId) {
    record.agentId = normalizedAgentId;
    documentBrowserByAgent.set(normalizedAgentId, record.id);
  }
}

async function executeBrowserSnapshot(record) {
  if (!record || record.view.webContents.isDestroyed()) throw new Error("브라우저 탭을 찾을 수 없습니다.");
  const [page, form] = await Promise.all([
    record.view.webContents.executeJavaScript(`(() => {
    const text = (document.body?.innerText || document.documentElement?.innerText || "").slice(0, 24000);
    const links = [...document.querySelectorAll("a[href]")].slice(0, 100).map((node) => ({
      text: (node.innerText || node.textContent || "").trim().slice(0, 300),
      href: node.href || "",
    }));
    return { url: location.href, title: document.title, text, links };
  })()`, true),
    record.view.webContents.executeJavaScript(browserFormRuntimeExpression("snapshot"), true),
  ]);
  return sanitizeBrowserSnapshot({ ...page, ...form });
}

async function saveBrowserScreenshot(record, rect = null, viewport = null) {
  const options = rect
    ? normalizeBrowserCaptureRect(rect, viewport || record.bounds || {}) || undefined
    : undefined;
  const data = await captureBrowserPng(record.view.webContents, options);
  if (!data?.length) return null;
  const directory = path.join(app.getPath("userData"), "browser-annotations");
  await fsPromises.mkdir(directory, { recursive: true });
  const filePath = path.join(directory, `${Date.now()}-${record.id}.png`);
  await fsPromises.writeFile(filePath, data);
  return filePath;
}

async function captureBrowserAnnotation(record) {
  if (!record || record.view.webContents.isDestroyed()) throw new Error("브라우저 탭을 찾을 수 없습니다.");
  const element = sanitizeElementDescriptor(record.selectedElement || record.hoveredElement);
  if (!element) throw new Error("먼저 브라우저에서 주석을 달 영역을 선택해 주세요.");
  const selector = JSON.stringify(element.selector || "");
  const rect = JSON.stringify(element.rect || {});
  const raw = await record.view.webContents.executeJavaScript(`(() => {
    const selector = ${selector};
    const rect = ${rect};
    let node = null;
    try { if (selector) node = document.querySelector(selector); } catch {}
    if (!node && Number.isFinite(rect.x) && Number.isFinite(rect.y)) {
      const pointX = rect.x + Math.max(1, rect.width || 0) / 2;
      const pointY = rect.y + Math.max(1, rect.height || 0) / 2;
      node = document.elementFromPoint(pointX, pointY);
    }
    if (!node) return null;
    return { html: node.outerHTML || "", text: (node.innerText || node.textContent || "").slice(0, 2000) };
  })()`, true);
  const screenshotPath = await saveBrowserScreenshot(record, element.rect, element.viewport).catch(() => null);
  const annotation = buildBrowserAnnotation({
    browserId: record.id,
    agentId: record.agentId,
    url: record.view.webContents.getURL(),
    title: record.view.webContents.getTitle(),
    element: { ...element, text: raw?.text || element.text },
    html: raw?.html || "",
    screenshotPath,
  });
  record.lastAnnotation = annotation;
  publishDocumentBrowser(record, { annotation });
  return annotation;
}

function deliverBrowserAnnotation(record, annotation) {
  if (!record.agentId) {
    return {
      ok: false,
      target: "session",
      httpStatus: 409,
      error: "이 브라우저 탭에 연결된 세션이 없습니다.",
    };
  }
  const agent = miraControlAgent(record.agentId);
  return {
    target: "session",
    ...writeMiraControlAgentInput({
      agentId: record.agentId,
      text: browserAnnotationPrompt(annotation),
      submit: true,
      expectedSessionId: agent ? miraControlProviderSessionId(agent) || "" : "",
    }),
  };
}

function copyBrowserAnnotation(annotation) {
  try {
    clipboard.writeText(browserAnnotationPrompt(annotation));
    return { ok: true, target: "clipboard" };
  } catch (error) {
    return {
      ok: false,
      target: "clipboard",
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

function setDocumentBrowserInspection(record, enabled, sendToSession = false) {
  if (!record || record.view.webContents.isDestroyed()) return null;
  record.inspectionMode = Boolean(enabled);
  record.inspectionSendToSession = record.inspectionMode && Boolean(sendToSession);
  if (record.inspectionMode) {
    record.hoveredElement = null;
    record.selectedElement = null;
    record.lastAnnotationDelivery = null;
  }
  record.view.webContents.send("multiagent:browser-inspect-mode", {
    enabled: record.inspectionMode,
  });
  publishDocumentBrowser(record);
  return documentBrowserSnapshot(record);
}

async function completeDocumentBrowserInspection(record, sendToSession) {
  try {
    const annotation = await captureBrowserAnnotation(record);
    const delivery = sendToSession
      ? deliverBrowserAnnotation(record, annotation)
      : copyBrowserAnnotation(annotation);
    record.lastAnnotationDelivery = delivery;
    publishDocumentBrowser(record, { annotation, annotationDelivery: delivery });
  } catch (error) {
    publishDocumentBrowser(record, {
      error: error instanceof Error ? error.message : String(error),
    });
  }
}

function browserAnnotationPrompt(annotation) {
  const element = JSON.stringify(annotation?.element || {}, null, 2);
  const html = String(annotation?.html || "").slice(0, 4_000);
  const screenshot = annotation?.screenshotPath ? `\nScreenshot: ${annotation.screenshotPath}` : "";
  const prompt = [
    "[Browser annotation]",
    `URL: ${annotation?.url || ""}`,
    `Title: ${annotation?.title || ""}`,
    `Element JSON:\n${element}`,
    `HTML:\n${html}`,
    screenshot,
    "이 영역을 현재 작업 맥락으로 사용해 주세요.",
  ].join("\n");
  // MiraControl input is capped at 8 KiB. Trim by UTF-8 bytes (not JS code
  // units) so Korean labels and HTML cannot make an otherwise valid capture
  // fail at the final terminal-write step.
  const maxBytes = 7_500;
  if (Buffer.byteLength(prompt, "utf8") <= maxBytes) return prompt;
  let end = Math.min(prompt.length, maxBytes);
  while (end > 0 && Buffer.byteLength(prompt.slice(0, end), "utf8") > maxBytes) {
    end -= Math.max(1, Math.ceil((Buffer.byteLength(prompt.slice(0, end), "utf8") - maxBytes) / 3));
  }
  return `${prompt.slice(0, end)}\n[truncated]`;
}

function installDocumentBrowserViewPolicy(record) {
  const contents = record.view.webContents;
  browserActivity.attach(contents);
  contents.on("did-finish-load", () => contents.setZoomFactor(browserSettings.get().zoom / 100));
  contents.on("did-navigate", (_event, url) => {
    record.restoreUrl = null;
    if (!documentPreviewService.isPreviewUrl(url, record.token)) browserActivity.visit(contents, url, contents.getTitle());
  });
  contents.on("did-navigate-in-page", (_event, url, isMainFrame) => {
    if (isMainFrame && !documentPreviewService.isPreviewUrl(url, record.token)) browserActivity.visit(contents, url, contents.getTitle());
  });
  contents.on("page-title-updated", (_event, title) => browserActivity.visit(contents, contents.getURL(), title, { replace: true }));
  contents.setWindowOpenHandler(({ url }) => {
    // Keep preview links and normal web links in this same isolated view. A
    // popup never creates a second native window; it is promoted to a normal
    // navigation so the document pane behaves like a small browser tab.
    if (
      documentPreviewService.isPreviewUrl(url, record.token) ||
      isHttpUrl(url)
    ) {
      void contents.loadURL(url).catch(() => {});
    }
    return { action: "deny" };
  });
  const guardNavigation = (event, url) => {
    // Project-local capability URLs and external HTTP(S) pages are the only
    // navigations allowed. file://, javascript:, devtools and custom schemes
    // remain blocked because the view has no reason to access them.
    if (documentPreviewService.isPreviewUrl(url, record.token) || isHttpUrl(url)) {
      return;
    }
    event.preventDefault();
  };
  contents.on("will-navigate", guardNavigation);
  contents.on("will-redirect", guardNavigation);
  contents.session.setPermissionRequestHandler((_webContents, _permission, callback) => {
    callback(false);
  });
  contents.on("did-start-navigation", (_event, _url, _isInPlace, isMainFrame) => {
    if (!isMainFrame || !record.inspectionMode) return;
    record.inspectionMode = false;
    record.inspectionSendToSession = false;
    record.hoveredElement = null;
    record.selectedElement = null;
    publishDocumentBrowser(record);
  });
  contents.on("did-start-loading", () => publishDocumentBrowserNavigation(record, { loading: true }));
  contents.on("did-stop-loading", () => publishDocumentBrowserNavigation(record, { loading: false }));
  contents.on("did-navigate", () => publishDocumentBrowserNavigation(record));
  contents.on("did-navigate-in-page", () => publishDocumentBrowserNavigation(record));
  contents.on("page-title-updated", () => publishDocumentBrowserNavigation(record));
  contents.on("ipc-message", (_event, channel, payload) => {
    if (channel === "multiagent:browser-hover") {
      if (!record.inspectionMode) return;
      record.hoveredElement = sanitizeElementDescriptor(payload);
      publishDocumentBrowser(record, { hoveredElement: record.hoveredElement });
    } else if (channel === "multiagent:browser-select") {
      if (!record.inspectionMode) return;
      record.selectedElement = sanitizeElementDescriptor(payload);
      const sendToSession = record.inspectionSendToSession;
      record.inspectionMode = false;
      record.inspectionSendToSession = false;
      publishDocumentBrowser(record, {
        hoveredElement: record.hoveredElement,
        selectedElement: record.selectedElement,
      });
      void completeDocumentBrowserInspection(record, sendToSession);
    } else if (channel === "multiagent:browser-inspect-cancelled") {
      record.inspectionMode = false;
      record.inspectionSendToSession = false;
      publishDocumentBrowser(record);
    }
  });
  contents.on("did-fail-load", (_event, errorCode, errorDescription, validatedURL, isMainFrame) => {
    if (!isMainFrame || errorCode === -3) return; // aborted by a later navigation
    publishDocumentBrowserNavigation(record, {
      loading: false,
      error: `${errorDescription || "HTML을 불러오지 못했습니다."} (${errorCode})`,
      url: validatedURL || record.previewUrl,
    });
  });
  contents.on("before-input-event", (event, input) => {
    if (input.type !== "keyDown") return;
    const key = String(input.key || "").toLowerCase();
    if (input.alt && key === "arrowleft" && contents.canGoBack()) {
      event.preventDefault();
      contents.goBack();
    } else if (input.alt && key === "arrowright" && contents.canGoForward()) {
      event.preventDefault();
      contents.goForward();
    } else if (input.control && key === "r") {
      event.preventDefault();
      contents.reload();
    }
  });
}

function cleanupDocumentBrowser(record, { closeSourceTab = false } = {}) {
  if (!record) return;
  documentBrowserWindows.delete(record.id);
  for (const [agentId, browserId] of documentBrowserByAgent) {
    if (browserId === record.id) documentBrowserByAgent.delete(agentId);
  }
  if (documentBrowserByShellWebContents.get(record.shellWebContentsId) === record.id) {
    documentBrowserByShellWebContents.delete(record.shellWebContentsId);
  }
  documentPreviewService.release(record.token);
  try {
    if (!record.win.isDestroyed()) record.win.contentView.removeChildView(record.view);
  } catch {}
  try {
    if (!record.view.webContents.isDestroyed()) record.view.webContents.destroy();
  } catch {}
  if (backgroundBrowserTabId === record.id) {
    backgroundBrowserTabId = null;
    backgroundBrowserPromise = null;
    browserReady = null;
  }
  publishDocumentBrowserCatalog({
    closedBrowserId: record.id,
    ...(closeSourceTab && record.sourceTabId
      ? { closedSourceTabId: record.sourceTabId }
      : {}),
  });
}

function parkDocumentBrowser(record) {
  if (!record || forceClosing || record.view.webContents.isDestroyed()) return false;
  const host = ensureBrowserHostWindow();
  if (record.win === host) {
    if (typeof record.view.setVisible === "function") record.view.setVisible(false);
    return true;
  }
  const previousShellId = record.shellWebContentsId;
  try {
    if (!record.win.isDestroyed()) record.win.contentView.removeChildView(record.view);
  } catch {}
  try {
    host.contentView.addChildView(record.view);
  } catch {
    return false;
  }
  if (documentBrowserByShellWebContents.get(previousShellId) === record.id) {
    documentBrowserByShellWebContents.delete(previousShellId);
  }
  record.win = host;
  record.shellWebContentsId = host.webContents.id;
  record.bounds = null;
  record.background = true;
  if (typeof record.view.setVisible === "function") record.view.setVisible(false);
  publishDocumentBrowserCatalog();
  return true;
}

function attachDocumentBrowserToWindow(record, targetWindow) {
  if (!record || !targetWindow || targetWindow.isDestroyed()) return false;
  if (record.win === targetWindow) {
    if (record.background) {
      record.bounds = null;
      record.view.setBounds({ x: 0, y: 0, width: 1, height: 1 });
      if (typeof record.view.setVisible === "function") record.view.setVisible(false);
    }
    record.background = false;
    publishDocumentBrowserCatalog();
    return true;
  }
  const previousWindow = record.win;
  const previousShellId = record.shellWebContentsId;
  try {
    if (!previousWindow.isDestroyed()) previousWindow.contentView.removeChildView(record.view);
    targetWindow.contentView.addChildView(record.view);
  } catch {
    try {
      if (!previousWindow.isDestroyed()) previousWindow.contentView.addChildView(record.view);
    } catch {}
    return false;
  }
  if (documentBrowserByShellWebContents.get(previousShellId) === record.id) {
    documentBrowserByShellWebContents.delete(previousShellId);
  }
  record.win = targetWindow;
  record.shellWebContentsId = targetWindow.webContents.id;
  record.bounds = null;
  record.background = false;
  record.view.setBounds({ x: 0, y: 0, width: 1, height: 1 });
  if (typeof record.view.setVisible === "function") record.view.setVisible(false);
  publishDocumentBrowserCatalog();
  return true;
}

function showBrowserIntegrationTab(record, agentId, placement = "tab") {
  if (!record || record.view.webContents.isDestroyed()) return false;
  // A repeated agent connection must not move a tab out of a user's window.
  const attachedWindow = !record.background && !record.win.isDestroyed() &&
    runtimeByWebContents.get(record.win.webContents.id)?.workspace_window ? record.win : null;
  const targetWindow = attachedWindow || browserParentWindowForAgent(agentId);
  const runtime = targetWindow && runtimeByWebContents.get(targetWindow.webContents.id);
  const viewport = record.bounds || record.view.getBounds();
  if (!runtime?.workspace_window || !attachDocumentBrowserToWindow(record, targetWindow)) return false;
  // An inactive Screen has no mounted renderer to restore the 1px attachment
  // bounds. Keep a usable hidden viewport for agent input and screenshots.
  if (!record.bounds) {
    record.bounds = { x: 0, y: 0, width: viewport.width > 1 ? viewport.width : 1280, height: viewport.height > 1 ? viewport.height : 800 };
    record.view.setBounds(record.bounds);
  }
  const normalizedAgentId = String(agentId || "").trim();
  if (normalizedAgentId) {
    record.agentId = normalizedAgentId;
    documentBrowserByAgent.set(normalizedAgentId, record.id);
  }
  sendEvent(targetWindow, "document-browser:show-tab", {
    browserId: record.id,
    agentId: String(agentId || "").trim() || null,
    placement,
    activate: false,
    url: sanitizeBrowserUrl(record.view.webContents.getURL() || record.previewUrl),
  });
  publishDocumentBrowserCatalog();
  return true;
}

async function refreshDocumentBrowserPreview(record, force = false) {
  if (await refreshDocumentPreview(record, documentPreviewService, force)) publishDocumentBrowser(record);
}

function documentBrowserSourceKey(folder, relativePath) {
  return `${String(folder).trim().toLowerCase()}\0${String(relativePath).trim().replace(/\\/g, "/").toLowerCase()}`;
}

function documentBrowserReuseKey(workspaceId, folder, relativePath) {
  if (!folder || !relativePath) return "";
  return `${String(workspaceId)}\0${documentBrowserSourceKey(folder, relativePath)}`;
}

async function createDocumentBrowserWindowNow({
  folder = "",
  relativePath = "",
  sourceTabId = "",
  reuseKey = "",
  parentWindow,
  agentId = null,
  initialUrl = "",
  background = false,
  profileId,
  restoreId,
}) {
  if (!parentWindow || parentWindow.isDestroyed()) {
    throw new Error("브라우저를 연결할 작업창을 찾을 수 없습니다.");
  }
  if (reuseKey) {
    const legacySourceKey = documentBrowserSourceKey(folder, relativePath);
    const candidates = [...documentBrowserWindows.values()].filter((candidate) => {
      if (candidate.view.webContents.isDestroyed() || candidate.integrationBootstrap) return false;
      if (candidate.reuseKey === reuseKey) return true;
      if (candidate.reuseKey || candidate.shellWebContentsId !== parentWindow.webContents.id) {
        return false;
      }
      const candidateSourceKey = documentBrowserSourceKey(
        candidate.folder,
        candidate.relativePath,
      );
      return candidateSourceKey === legacySourceKey;
    });
    if (candidates.length > 0) {
      const mappedId = documentBrowserByShellWebContents.get(parentWindow.webContents.id);
      const record = candidates.find((candidate) => candidate.id === mappedId) ?? candidates.at(-1);
      for (const duplicate of candidates) {
        if (duplicate !== record) cleanupDocumentBrowser(duplicate);
      }
      record.reuseKey = reuseKey;
      if (sourceTabId) record.sourceTabId = sourceTabId;
      record.rendererHidden = true;
      if (!attachDocumentBrowserToWindow(record, parentWindow)) {
        throw new Error("기존 문서 브라우저를 작업창에 다시 연결하지 못했습니다.");
      }
      if (typeof record.view.setVisible === "function") record.view.setVisible(false);
      const normalizedAgentId = String(agentId || "").trim();
      if (normalizedAgentId) {
        if (
          record.agentId &&
          documentBrowserByAgent.get(record.agentId) === record.id
        ) {
          documentBrowserByAgent.delete(record.agentId);
        }
        record.agentId = normalizedAgentId;
        documentBrowserByAgent.set(normalizedAgentId, record.id);
      }
      publishDocumentBrowserCatalog();
      await refreshDocumentBrowserPreview(record, true);
      return { browserId: record.id };
    }
  }
  // Keep native views as browser tabs. Mounted pane renderers independently
  // decide which views are visible, including multiple browser panes in a split.

  const profile = browserProfile(browserSettings.get(), profileId);
  await browserExtensions.list(profile);
  const preview = folder && relativePath
    ? await documentPreviewService.issue({ folder, relativePath })
    : { token: "", url: "", relativePath: relativePath || "" };
  const browserId = restoreId || randomUUID();
  const view = new WebContentsView({
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
      backgroundThrottling: false,
      preload: browserAnnotationPreloadPath,
      // One app-local profile is shared by all tabs but never shares Chrome's
      // cookies. This lets an agent keep a login while switching tabs.
      partition: profile.partition,
    },
  });
  applyBrowserCompatibility(view.webContents, browserSettings.get().compatibility, app.getName());
  const record = {
    id: browserId,
    profileId: profile.id,
    restoreUrl: restoreId ? initialUrl : null,
    win: parentWindow,
    view,
    token: preview.token,
    previewUrl: preview.url,
    folder,
    relativePath: preview.relativePath,
    sourceTabId: String(sourceTabId || "").trim() || null,
    reuseKey,
    shellWebContentsId: parentWindow.webContents.id,
    bounds: null,
    agentId: agentId ? String(agentId) : null,
    hoveredElement: null,
    selectedElement: null,
    lastAnnotation: null,
    lastAnnotationDelivery: null,
    inspectionMode: false,
    inspectionSendToSession: false,
    persistent: true,
    background: Boolean(background),
    integrationBootstrap: Boolean(background),
    rendererHidden: false,
  };
  documentBrowserWindows.set(browserId, record);
  if (record.agentId) documentBrowserByAgent.set(record.agentId, browserId);
  if (!record.background) documentBrowserByShellWebContents.set(parentWindow.webContents.id, browserId);
  parentWindow.contentView.addChildView(view);
  if (record.background) {
    record.bounds = { x: 0, y: 0, width: 1280, height: 800 };
    view.setBounds(record.bounds);
  }
  if (typeof view.setVisible === "function") view.setVisible(false);
  installDocumentBrowserViewPolicy(record);
  view.webContents.setZoomFactor(browserSettings.get().zoom / 100);
  try {
    const target = preview.url || initialUrl || "about:blank";
    if (target !== "about:blank") {
      const parsed = new URL(target);
      if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
        throw new Error("HTTP 또는 HTTPS 주소만 열 수 있습니다.");
      }
    }
    if (restoreId) {
      let timer;
      try { await Promise.race([view.webContents.loadURL(target), new Promise((_, reject) => { timer = setTimeout(() => { view.webContents.stop(); reject(new Error("Page restore timed out. Reload to retry.")); }, 10000); })]); }
      finally { clearTimeout(timer); }
    } else await view.webContents.loadURL(target);
  } catch (error) {
    if (!restoreId) { cleanupDocumentBrowser(record); throw error; }
    publishDocumentBrowser(record, { loading: false, error: String(error.message) });
  }
  if (record.background) {
    if (typeof view.setVisible === "function") view.setVisible(false);
  } else {
    activateDocumentBrowser(record, record.agentId || "");
    publishDocumentBrowser(record);
  }
  publishDocumentBrowserCatalog();
  return { browserId };
}

async function createDocumentBrowserWindow(args) {
  const windowId = args.parentWindow.webContents.id;
  const previous = documentBrowserOpenPromises.get(windowId) ?? Promise.resolve();
  const operation = previous
    .catch(() => {})
    .then(() => createDocumentBrowserWindowNow(args));
  documentBrowserOpenPromises.set(windowId, operation);
  try {
    return await operation;
  } finally {
    if (documentBrowserOpenPromises.get(windowId) === operation) {
      documentBrowserOpenPromises.delete(windowId);
    }
  }
}

function browserIntegrationRecords(agentId = "") {
  const normalized = String(agentId || "").trim();
  return [...documentBrowserWindows.values()]
    .filter((record) => !record.view.webContents.isDestroyed())
    .sort((left, right) => (right.id === documentBrowserByAgent.get(normalized) ? 1 : 0) - (left.id === documentBrowserByAgent.get(normalized) ? 1 : 0));
}

function browserIntegrationTabSnapshot(record) {
  const snapshot = documentBrowserSnapshot(record, {
    hoveredElement: record.hoveredElement,
    selectedElement: record.selectedElement,
    hasAnnotation: Boolean(record.lastAnnotation),
  });
  if (!snapshot) return null;
  return {
    ...snapshot,
    url: sanitizeBrowserUrl(snapshot.url),
    relativePath: isHttpUrl(snapshot.relativePath)
      ? sanitizeBrowserUrl(snapshot.relativePath)
      : snapshot.relativePath,
  };
}

async function browserRecordForIntegration(agentId, body = {}, { create = true } = {}) {
  const requestedTab = typeof body.tabId === "string" ? body.tabId.trim() : "";
  let record = browserRecordForAgent(agentId, requestedTab);
  if (!record && !requestedTab) record = browserRecordForAgent(agentId);
  if (!record && !requestedTab) record = await ensureBackgroundBrowser();
  if (record) {
    const normalizedAgentId = String(agentId || "").trim();
    if (normalizedAgentId) {
      record.agentId = normalizedAgentId;
      documentBrowserByAgent.set(normalizedAgentId, record.id);
      publishDocumentBrowserCatalog();
    }
    return record;
  }
  if (!create) return null;
  const parentWindow = ensureBrowserHostWindow();
  if (!parentWindow) throw new Error("브라우저를 연결할 작업창이 없습니다.");
  const created = await createDocumentBrowserWindow({
    parentWindow,
    agentId,
    background: true,
    initialUrl: "about:blank",
  });
  return documentBrowserWindows.get(created.browserId) ?? null;
}

async function browserClick(record, selector) {
  return executeBrowserFormAction(record, "click", { selector });
}

async function browserType(record, selector, text) {
  return executeBrowserFormAction(record, "type", { selector, text });
}

async function executeBrowserFormAction(record, method, body = {}) {
  if (!record || record.view.webContents.isDestroyed()) throw new Error("브라우저 탭을 찾을 수 없습니다.");
  const raw = await record.view.webContents.executeJavaScript(
    browserFormRuntimeExpression(method, body),
    true,
  );
  return sanitizeBrowserActionResult(raw) || { ok: false, error: "invalid_browser_result" };
}

async function browserIntegrationStatus(agentId) {
  const tabs = browserIntegrationRecords(agentId).map(browserIntegrationTabSnapshot);
  return {
    ok: true,
    agentId,
    profileId: browserSettings.get().defaultProfile,
    profiles: browserSettings.get().profiles,
    activeTabId: documentBrowserByAgent.get(agentId) || null,
    tabs,
  };
}

async function handleBrowserIntegration({ agentId, action, body = {} }) {
  return projectBoard.browserAction(agentId, action, () => handleBrowserIntegrationAction({ agentId, action, body }));
}
async function handleBrowserIntegrationAction({ agentId, action, body = {} }) {
  const normalizedAgentId = String(agentId || "").trim();
  if (!normalizedAgentId) return { ok: false, httpStatus: 400, error: "agent id is required" };
  if (action === "status") return browserIntegrationStatus(normalizedAgentId);
  if (action === "show" && body.placement != null && !["right", "tab"].includes(body.placement)) return { ok: false, httpStatus: 400, error: "Invalid browser placement" };
  if (action === "show" && (typeof body.tabId !== "string" || !body.tabId.trim())) return { ok: false, httpStatus: 400, error: "tabId is required" };
  if (action === "open") {
    const target = new URL(String(body.url || browserSettings.get().home).trim());
    if (!isHttpUrl(target.href)) return { ok: false, httpStatus: 400, error: "HTTP 또는 HTTPS 주소만 열 수 있습니다." };
    // Opening an automation tab never changes the user's visible layout,
    // including legacy callers that still supply placement/reveal hints.
    const parentWindow = ensureBrowserHostWindow();
    if (!parentWindow) return { ok: false, httpStatus: 503, error: "브라우저를 연결할 작업창이 없습니다." };
    const created = await createDocumentBrowserWindow({
      parentWindow,
      agentId: normalizedAgentId,
      initialUrl: target.href,
      profileId: body.profileId,
      background: true,
    });
    const record = documentBrowserWindows.get(created.browserId);
    return { ok: true, tab: browserIntegrationTabSnapshot(record) };
  }

  const record = await browserRecordForIntegration(normalizedAgentId, body);
  if (!record) return { ok: false, httpStatus: 404, error: "브라우저 탭을 찾을 수 없습니다." };
  switch (action) {
    case "show": {
      const shown = showBrowserIntegrationTab(record, normalizedAgentId, body.placement || "right");
      return { ok: shown, ...(shown ? {} : { httpStatus: 409, error: "The session workspace is not available. Open the session in Acedia." }), tab: browserIntegrationTabSnapshot(record) };
    }
    case "navigate": {
      const target = new URL(String(body.url || "").trim());
      if (!isHttpUrl(target.href)) return { ok: false, httpStatus: 400, error: "HTTP 또는 HTTPS 주소만 열 수 있습니다." };
      await record.view.webContents.loadURL(target.href);
      return { ok: true, tab: browserIntegrationTabSnapshot(record) };
    }
    case "back":
      if (record.view.webContents.canGoBack()) record.view.webContents.goBack();
      return { ok: true, tab: browserIntegrationTabSnapshot(record) };
    case "forward":
      if (record.view.webContents.canGoForward()) record.view.webContents.goForward();
      return { ok: true, tab: browserIntegrationTabSnapshot(record) };
    case "reload":
      await refreshDocumentBrowserPreview(record);
      if (!record.view.webContents.isDestroyed()) record.view.webContents.reload();
      return { ok: true, tab: browserIntegrationTabSnapshot(record) };
    case "snapshot":
      return { ok: true, tab: browserIntegrationTabSnapshot(record), snapshot: await executeBrowserSnapshot(record) };
    case 'collect-page':
    case 'capture-asset':
    case 'collection-get': {
      const directory = path.join(app.getPath('userData'), 'browser-collections', record.id);
      try {
        const result = action === 'collect-page' ? await collectBrowserPage(record.view.webContents, body, { directory })
          : action === 'capture-asset' ? await captureBrowserAsset(record.view.webContents, body, { directory: path.join(directory, 'assets') })
          : await readBrowserCollection(body, { directory });
        return { ...result, tab: browserIntegrationTabSnapshot(record) };
      } catch (error) {
        return { ok: false, httpStatus: error.statusCode || (error.code === 'ENOENT' ? 404 : 422), error: error.message };
      }
    }
    case "click": {
      const result = await browserClick(record, body.selector);
      if (result?.ok === false) return { ok: false, httpStatus: 409, error: result.error };
      return { ok: true, result, tab: browserIntegrationTabSnapshot(record) };
    }
    case "type": {
      const result = await browserType(record, body.selector, body.text);
      if (result?.ok === false) return { ok: false, httpStatus: 409, error: result.error };
      return { ok: true, result, tab: browserIntegrationTabSnapshot(record) };
    }
    case "upload-files": {
      const result = await uploadBrowserFiles(record.view.webContents, body);
      return { ok: result.ok, error: result.error, result, tab: browserIntegrationTabSnapshot(record) };
    }
    case "get-control":
    case "form-state":
    case "set-checked":
    case "select-option":
    case "clear":
    case "scroll-into-view":
    case "wait-for": {
      const method = {
        "get-control": "getControl",
        "form-state": "formState",
        "set-checked": "setChecked",
        "select-option": "selectOption",
        clear: "clear",
        "scroll-into-view": "scrollIntoView",
        "wait-for": "waitFor",
      }[action];
      const result = await executeBrowserFormAction(record, method, body);
      if (result?.ok === false) {
        return { ok: false, httpStatus: result.error === "wait_timeout" ? 408 : 409, error: result.error, result };
      }
      return { ok: true, result, tab: browserIntegrationTabSnapshot(record) };
    }
    case "screenshot": {
      const screenshotPath = await saveBrowserScreenshot(record);
      return { ok: true, tab: browserIntegrationTabSnapshot(record), screenshotPath };
    }
    case "annotate":
      return { ok: true, annotation: await captureBrowserAnnotation(record), tab: browserIntegrationTabSnapshot(record) };
    default:
      return { ok: false, httpStatus: 404, error: `unsupported browser action: ${action}` };
  }
}

const REMOTE_BROWSER_KEYS = new Set([
  "Enter",
  "Backspace",
  "Delete",
  "Escape",
  "Tab",
  "ArrowUp",
  "ArrowDown",
  "ArrowLeft",
  "ArrowRight",
  "Home",
  "End",
  "PageUp",
  "PageDown",
  "Space",
]);

function remoteBrowserNumber(value, minimum, maximum, fallback = 0) {
  const numeric = Number(value);
  return Number.isFinite(numeric)
    ? Math.min(maximum, Math.max(minimum, numeric))
    : fallback;
}

function remoteBrowserTargetUrl(value) {
  const input = String(value || "").trim();
  if (!input || input.length > 4_096 || input.includes("\0")) {
    throw new Error("브라우저 주소가 올바르지 않습니다.");
  }
  const candidate = /^[a-z][a-z\d+.-]*:\/\//i.test(input) ? input : `http://${input}`;
  const target = new URL(candidate);
  if (!isHttpUrl(target.href)) throw new Error("HTTP 또는 HTTPS 주소만 열 수 있습니다.");
  return target.href;
}

async function captureRemoteBrowserFrame(record, body = {}) {
  if (!record || record.view.webContents.isDestroyed()) {
    return { ok: false, httpStatus: 404, error: "브라우저 탭을 찾을 수 없습니다." };
  }
  ensureRemoteBrowserViewport(record);
  if (typeof record.view.setVisible === "function") record.view.setVisible(true);
  const quality = Math.round(remoteBrowserNumber(body.quality, 40, 85, 62));
  let image;
  if (record.win === browserHostWindow) {
    // WebContentsView.capturePage rejects a fully hidden host on Windows with
    // "Current display surface not available". Keep the host off-screen, but
    // briefly make it active so Chromium produces a compositor frame for CDP.
    const hostWasVisible = record.win.isVisible();
    const remoteDebugger = record.view.webContents.debugger;
    let attachedHere = false;
    let captureTimeout = null;
    try {
      if (!hostWasVisible) {
        record.win.showInactive();
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
      if (!remoteDebugger.isAttached()) {
        remoteDebugger.attach("1.3");
        attachedHere = true;
      }
      const captured = await Promise.race([
        remoteDebugger.sendCommand("Page.captureScreenshot", {
          format: "jpeg",
          quality,
          fromSurface: true,
          captureBeyondViewport: false,
          optimizeForSpeed: true,
        }),
        new Promise((_, reject) => {
          captureTimeout = setTimeout(
            () => reject(new Error("백그라운드 브라우저 화면 캡처 시간이 초과됐습니다.")),
            5_000
          );
        }),
      ]);
      image = nativeImage.createFromBuffer(Buffer.from(captured.data || "", "base64"));
    } finally {
      if (captureTimeout) clearTimeout(captureTimeout);
      if (attachedHere && remoteDebugger.isAttached()) remoteDebugger.detach();
      if (!hostWasVisible && !record.win.isDestroyed()) record.win.hide();
    }
  } else {
    image = await record.view.webContents.capturePage();
  }
  const source = image.getSize();
  if (!source.width || !source.height) {
    return { ok: false, httpStatus: 503, error: "브라우저 화면을 캡처하지 못했습니다." };
  }
  const maxWidth = remoteBrowserNumber(body.maxWidth, 320, 2_048, 1_280);
  const maxHeight = remoteBrowserNumber(body.maxHeight, 320, 2_048, 1_280);
  const scale = Math.min(1, maxWidth / source.width, maxHeight / source.height);
  if (scale < 1) {
    image = image.resize({
      width: Math.max(1, Math.round(source.width * scale)),
      height: Math.max(1, Math.round(source.height * scale)),
      quality: "good",
    });
  }
  const frame = image.getSize();
  const data = image.toJPEG(quality);
  if (!data?.length) {
    return { ok: false, httpStatus: 503, error: "브라우저 화면을 인코딩하지 못했습니다." };
  }
  return {
    ok: true,
    contentType: "image/jpeg",
    data,
    width: frame.width,
    height: frame.height,
    sourceWidth: source.width,
    sourceHeight: source.height,
    tab: browserIntegrationTabSnapshot(record),
  };
}

function ensureRemoteBrowserViewport(record) {
  if (record?.bounds?.width >= 320 && record?.bounds?.height >= 320) return;
  const bounds = { x: 0, y: 0, width: 1280, height: 800 };
  record.bounds = bounds;
  record.view.setBounds(bounds);
}

async function handleRemoteBrowser({ agentId, action, body = {} }) {
  const normalizedAgentId = String(agentId || "").trim();
  if (!normalizedAgentId) return { ok: false, httpStatus: 400, error: "agent id is required" };
  if (action === "status") return browserIntegrationStatus(normalizedAgentId);
  if (["open", "navigate"].includes(action)) {
    try {
      body = { ...body, url: remoteBrowserTargetUrl(body.url) };
    } catch (error) {
      return { ok: false, httpStatus: 400, error: error?.message || "invalid browser url" };
    }
    if (action === "navigate") {
      return handleBrowserIntegration({ agentId: normalizedAgentId, action, body });
    }
    const created = await createDocumentBrowserWindow({
      parentWindow: ensureBrowserHostWindow(),
      agentId: normalizedAgentId,
      initialUrl: body.url,
      background: true,
    });
    const createdRecord = documentBrowserWindows.get(created.browserId);
    if (!createdRecord) return { ok: false, httpStatus: 503, error: "브라우저 탭을 만들지 못했습니다." };
    ensureRemoteBrowserViewport(createdRecord);
    return { ok: true, tab: browserIntegrationTabSnapshot(createdRecord) };
  }

  const record = await browserRecordForIntegration(normalizedAgentId, body, { create: false });
  if (!record) return { ok: false, httpStatus: 404, error: "브라우저 탭을 찾을 수 없습니다." };
  ensureRemoteBrowserViewport(record);
  if (action === "frame") return captureRemoteBrowserFrame(record, body);
  if (action === "activate") {
    activateDocumentBrowser(record, normalizedAgentId);
    return { ok: true, tab: browserIntegrationTabSnapshot(record) };
  }
  if (["back", "forward", "reload"].includes(action)) {
    return handleBrowserIntegration({ agentId: normalizedAgentId, action, body });
  }

  const webContents = record.view.webContents;
  if (action === "pointer") {
    // The client coordinates are expressed in the source viewport reported by
    // the frame endpoint. Avoid another capture here: hidden background tabs
    // do not expose an OS display surface on Windows, while their maintained
    // WebContentsView bounds are the exact input coordinate space.
    const size = record.bounds || { width: 1280, height: 800 };
    const x = Math.round(remoteBrowserNumber(body.x, 0, Math.max(0, Number(size.width) - 1), 0));
    const y = Math.round(remoteBrowserNumber(body.y, 0, Math.max(0, Number(size.height) - 1), 0));
    webContents.sendInputEvent({ type: "mouseDown", x, y, button: "left", clickCount: 1 });
    webContents.sendInputEvent({ type: "mouseUp", x, y, button: "left", clickCount: 1 });
    return { ok: true };
  }
  if (action === "wheel") {
    const x = Math.round(remoteBrowserNumber(body.x, 0, 16_384, 0));
    const y = Math.round(remoteBrowserNumber(body.y, 0, 16_384, 0));
    const deltaX = Math.round(remoteBrowserNumber(body.deltaX, -2_000, 2_000, 0));
    const deltaY = Math.round(remoteBrowserNumber(body.deltaY, -2_000, 2_000, 0));
    if (!deltaX && !deltaY) return { ok: false, httpStatus: 400, error: "scroll delta is required" };
    webContents.sendInputEvent({ type: "mouseWheel", x, y, deltaX, deltaY, canScroll: true });
    return { ok: true };
  }
  if (action === "key") {
    const keyCode = String(body.key || "").trim();
    if (!REMOTE_BROWSER_KEYS.has(keyCode)) {
      return { ok: false, httpStatus: 400, error: "unsupported browser key" };
    }
    webContents.sendInputEvent({ type: "keyDown", keyCode });
    webContents.sendInputEvent({ type: "keyUp", keyCode });
    return { ok: true };
  }
  if (action === "text") {
    const text = String(body.text ?? "");
    if (!text || text.length > 4_000 || text.includes("\0")) {
      return { ok: false, httpStatus: 400, error: "invalid browser text" };
    }
    webContents.insertText(text);
    return { ok: true };
  }
  return { ok: false, httpStatus: 404, error: `unsupported remote browser action: ${action}` };
}

const TITLEBAR_HEIGHT = 36;
const DEFAULT_TITLEBAR_OVERLAY = {
  color: "#0b0f15",
  symbolColor: "#8b949e",
  height: TITLEBAR_HEIGHT,
};

function setWorkspaceCoordinator(webContentsId) {
  coordinatorWebContentsId = webContentsId ?? null;
  for (const [id, win] of workspaceWindows) {
    const runtime = runtimeByWebContents.get(id);
    if (!runtime) continue;
    const coordinator = id === coordinatorWebContentsId;
    if (runtime.coordinator === coordinator) continue;
    runtime.coordinator = coordinator;
    sendEvent(win, "workspace:coordinator-changed", { coordinator });
  }
}

function electWorkspaceCoordinator() {
  if (
    coordinatorWebContentsId !== null &&
    workspaceWindows.has(coordinatorWebContentsId)
  ) {
    return;
  }
  const nextId = workspaceWindows.keys().next().value;
  setWorkspaceCoordinator(
    typeof nextId === "number" ? nextId : null
  );
}

function focusWorkspaceWindow(win) {
  if (!win || win.isDestroyed()) return false;
  if (win.isMinimized()) win.restore();
  if (process.platform === "win32") win.setSkipTaskbar(false);
  win.show();
  win.focus();
  const runtime = runtimeByWebContents.get(win.webContents.id);
  if (runtime?.workspace_window_id) {
    rememberWorkspaceWindowId(runtime.workspace_window_id);
  }
  return true;
}

let boardAttentionSeeded = false;
async function warmProjectBoard() {
  if (!Array.isArray(monitorService.state?.agents) || !boardAttentionSeeded) {
    const snapshot = await readStorageSnapshot();
    if (!Array.isArray(monitorService.state?.agents)) savedBoardCatalog = { agents: JSON.parse(snapshot?.values?.['multiagent.agents.v1'] || '[]'),
      projects: JSON.parse(snapshot?.values?.['multiagent.projects.v1'] || '[]') };
    if (!boardAttentionSeeded) {
      try { projectBoard.seedAttention(JSON.parse(snapshot?.values?.['multiagent.attentionItems.v1'] || '[]')); } catch { /* old notifications are optional */ }
      boardAttentionSeeded = true;
    }
  }
}
const projectBoardWindows = new ProjectBoardWindow({ BrowserWindow, screen, preload: preloadPath,
  arguments: [`--multiagent-invoke-commands=${BOARD_COMMANDS.join(',')}`, '--multiagent-delivered-events=', '--multiagent-emitted-events='], icon: iconPath, load: loadRenderer,
  settings: () => projectBoard.data.preferences,
  save: patch => { try { projectBoard.preferences(patch); } catch { /* geometry must not interrupt work */ } },
  register: (win, webContentsId) => { runtimeByWebContents.set(webContentsId, { project_board_window: true }); installNavigationPolicy(win); },
  unregister: webContentsId => runtimeByWebContents.delete(webContentsId) });
const boardSessionNavigation = new BoardSessionNavigation({ sessions: () => projectBoard.snapshot().sessions, projects: () => projectBoard.catalog().projects || [],
  owner: id => workspaceWindows.get(detachedAgents.get(id)), windows: () => workspaceWindows.values(),
  create: () => createAppWindow({ restoreWorkspace: false }), ready: win => runtimeByWebContents.get(win.webContents.id)?.ready,
  send: (win, payload) => sendEvent(win, 'projectId' in payload ? 'project-board:manage-project'
    : 'action' in payload ? 'project-board:manage-session' : 'project-board:open-session', payload),
  focus: focusWorkspaceWindow, live: id => ptys.has(id) });

function createAppWindow({
  workspaceWindowId = randomUUID(),
  openAgentId = null,
  restoreWorkspace = false,
  resumeWorkspace = false,
} = {}) {
  const win = new BrowserWindow({
    title: productName,
    width: 1200,
    height: 800,
    minWidth: 760,
    minHeight: 520,
    show: false,
    backgroundColor: "#0d1117",
    icon: fs.existsSync(iconPath) ? iconPath : undefined,
    // Custom in-app top bar; the OS still draws min/max/close as an overlay
    // so Win11 Snap Layouts and the close-confirm flow keep working.
    titleBarStyle: "hidden",
    titleBarOverlay: { ...DEFAULT_TITLEBAR_OVERLAY },
    webPreferences: {
      preload: preloadPath,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
      additionalArguments: preloadContractArguments,
    },
  });

  const webContentsId = win.webContents.id;
  runtimeByWebContents.set(webContentsId, {
    workspace_window: true,
    workspace_window_id: workspaceWindowId,
    coordinator: coordinatorWebContentsId === null,
    open_agent_id: openAgentId,
    ready: false,
  });
  workspaceWindows.set(webContentsId, win);
  if (coordinatorWebContentsId === null) {
    coordinatorWebContentsId = webContentsId;
  }
  if (openAgentId) {
    detachedAgents.set(openAgentId, webContentsId);
  }
  rememberWorkspaceWindowId(workspaceWindowId);
  installNavigationPolicy(win);
  // The application menu is removed, which also drops its accelerators.
  // Restore the developer ones here (Ctrl+R is intentionally NOT rebound —
  // terminals use it, and the old menu hijacking it was a bug).
  win.webContents.on("before-input-event", (event, input) => {
    if (input.type !== "keyDown") return;
    const key = (input.key || "").toLowerCase();
    if (input.key === "F12" || (input.control && input.shift && key === "i")) {
      event.preventDefault();
      win.webContents.toggleDevTools();
    } else if (devUrl && input.control && input.shift && key === "r") {
      event.preventDefault();
      win.webContents.reload();
    }
  });
  win.on("focus", () => {
    win.flashFrame(false);
    rememberWorkspaceWindowId(workspaceWindowId);
  });
  win.on("close", () => {
    if (forceClosing) return;
    for (const record of [...documentBrowserWindows.values()]) {
      if (record.win === win && record.persistent) parkDocumentBrowser(record);
    }
  });
  win.webContents.on("destroyed", () => {
    boardSessionNavigation.closed(webContentsId);
    for (const record of [...documentBrowserWindows.values()]) {
      if (record.win === win) cleanupDocumentBrowser(record);
    }
    terminalSessions.detachView(webContentsId);
    workspaceWindows.delete(webContentsId);
    runtimeByWebContents.delete(webContentsId);
    if (closeCoordinator?.isPending()) {
      closeCoordinator.confirm(webContentsId);
    }
    // Release any sessions this window owned and notify remaining windows.
    const released = [];
    for (const [agentId, ownerWcId] of detachedAgents) {
      if (ownerWcId === webContentsId) {
        detachedAgents.delete(agentId);
        released.push(agentId);
      }
    }
    if (released.length > 0) {
      sendEventToAll("sessions-reattached", { agentIds: released });
    }
    if (coordinatorWebContentsId === webContentsId) {
      coordinatorWebContentsId = null;
      electWorkspaceCoordinator();
    }
  });
  if (!bridgeSmoke && !singleInstanceSmoke) {
    win.once("ready-to-show", () => win.show());
  }

  void loadRenderer(win, {
    workspaceWindowId,
    restoreWorkspace: restoreWorkspace ? "1" : null,
    resumeWorkspace: resumeWorkspace ? "1" : null,
    openAgentId,
  }).catch((error) => {
    console.error("[electron] renderer load failed:", error);
    if (!win.isDestroyed()) win.show();
  });
  return win;
}

function positionPet() {
  if (!petWindow || petWindow.isDestroyed()) return;
  const referenceWindow =
    [...workspaceWindows.values()].find(
      (win) =>
        runtimeByWebContents.get(win.webContents.id)?.workspace_window_id ===
        lastWorkspaceWindowId
    ) ?? workspaceWindows.values().next().value;
  const display = referenceWindow && !referenceWindow.isDestroyed()
    ? screen.getDisplayMatching(referenceWindow.getBounds())
    : screen.getPrimaryDisplay();
  const { x, y, width, height } = display.workArea;
  petWindow.setBounds({
    x: x + width - 184 - 18,
    y: y + height - 176 - 18,
    width: 184,
    height: 176,
  });
}

function ensurePetWindow() {
  if (petWindow && !petWindow.isDestroyed()) return petWindow;
  petWindow = new BrowserWindow({
    title: `${productName} Desktop Pet`,
    width: 184,
    height: 176,
    frame: false,
    transparent: true,
    resizable: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    focusable: false,
    show: false,
    hasShadow: false,
    webPreferences: {
      preload: preloadPath,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
      additionalArguments: preloadContractArguments,
    },
  });
  installNavigationPolicy(petWindow);
  const petWebContentsId = petWindow.webContents.id;
  runtimeByWebContents.set(petWebContentsId, {
    workspace_window: false,
    workspace_window_id: null,
    coordinator: false,
    open_agent_id: null,
    ready: false,
  });
  petWindow.webContents.on("destroyed", () => {
    terminalSessions.detachView(petWebContentsId);
    runtimeByWebContents.delete(petWebContentsId);
    petWindow = null;
  });
  petWindow.once("ready-to-show", positionPet);
  const loadingPetWindow = petWindow;
  void loadRenderer(loadingPetWindow, { desktopPet: "1" }).catch((error) => {
    // Closing during a lifecycle/update shutdown can cancel the in-flight
    // file navigation. That is expected and must not become an unhandled
    // rejection in the main process.
    if (!loadingPetWindow.isDestroyed()) {
      console.error("[electron] desktop pet renderer load failed:", error);
    }
  });
  positionPet();
  return petWindow;
}

function showWorkspaceWindow(agentId = null) {
  const ownerId = agentId ? detachedAgents.get(agentId) : null;
  if (ownerId) {
    const owner = workspaceWindows.get(ownerId);
    if (focusWorkspaceWindow(owner)) return owner;
  }
  const last = [...workspaceWindows.values()].find(
    (win) =>
      runtimeByWebContents.get(win.webContents.id)?.workspace_window_id ===
      lastWorkspaceWindowId
  );
  if (focusWorkspaceWindow(last)) return last;
  const first = workspaceWindows.values().next().value;
  if (focusWorkspaceWindow(first)) return first;
  return createAppWindow({
    workspaceWindowId: lastWorkspaceWindowId,
    openAgentId: agentId,
    restoreWorkspace: true,
    resumeWorkspace: !terminalSessions.keys().next().done,
  });
}

// System tray is the only persistent application shell. Every visible
// BrowserWindow is an equal workspace; closing the last one leaves this tray
// process and all PTYs alive.
function createTray() {
  if (tray && !tray.isDestroyed()) return tray;
  let image;
  try {
    image = nativeImage.createFromPath(iconPath);
  } catch {
    image = null;
  }
  tray = new Tray(image && !image.isEmpty() ? image : iconPath);
  tray.setToolTip(productName);
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: `${productName} 열기`, click: () => showWorkspaceWindow() },
      { label: '프로젝트 보드', click: () => projectBoardWindows.open() },
      {
        label: "새 작업창",
        click: () =>
          createAppWindow({
            workspaceWindowId: randomUUID(),
            restoreWorkspace: false,
          }),
      },
      { type: "separator" },
      { label: "종료", click: () => requestGracefulClose() },
    ])
  );
  tray.on("click", () => showWorkspaceWindow());
  tray.on("double-click", () => showWorkspaceWindow());
  return tray;
}

function closePty(id) {
  terminalSessions.close(id, "close");
}

function allocateRemotePort(id) {
  let hash = 0;
  for (const character of id) hash = (hash * 31 + character.charCodeAt(0)) >>> 0;
  let port = 49152 + (hash % 10_000);
  while (remotePorts.has(port)) port = port >= 59151 ? 49152 : port + 1;
  remotePorts.add(port);
  return port;
}

function closeEverything() {
  if (forceClosing) return;
  forceClosing = true;
  closeCoordinator?.cancel();
  terminalSessions.closeAll("app-quit");
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) win.destroy();
  }
  if (closeSmokeStartedAt !== null) {
    console.log(`[electron-smoke] MULTIAGENT_ELECTRON_CLOSE_OK ${Date.now() - closeSmokeStartedAt}ms`);
  }
  app.quit();
}

function completeCloseAction(action, trigger) {
  if (action === "install-update") {
    if (isStoreBuild) {
      throw new Error("Microsoft Store 빌드는 Windows Store에서 업데이트를 설치합니다.");
    }
    if (runtimeVariant.id === "standard") {
      const installerPath = githubExeUpdater.validatedInstaller();
      const installer = spawn(installerPath, [], { detached: true, stdio: "ignore", windowsHide: false });
      installer.once("error", (error) => {
        updaterLifecycle.record("exe-install-launch-failed", error);
        sendEventToAll("app:close-cancelled", { action, message: String(error) });
        showWorkspaceWindow();
      });
      installer.once("spawn", () => { installer.unref(); closeEverything(); });
      return;
    }
    forceClosing = true;
    updaterLifecycle.record("install-requested", trigger);
    updaterLifecycle.armInstallWatchdog();
    try {
      autoUpdater.quitAndInstall(false, true);
      return;
    } catch (error) {
      updaterLifecycle.clearInstallWatchdog();
      updaterLifecycle.record("install-launch-failed", error);
      forceClosing = false;
      throw error;
    }
  }
  if (action === "relaunch") {
    app.relaunch();
  }
  closeEverything();
}

/** Ask the renderer to save running sessions, then close. Falls back to a hard
 *  close if the renderer does not call confirm_close within the timeout. */
function requestGracefulClose(action = "quit") {
  if (forceClosing) return false;
  try { return closeCoordinator?.request(action) ?? false; }
  catch (error) {
    closeCoordinator?.cancel();
    sendEventToAll('app:close-cancelled', { action, message: `현재 세션 상태를 저장하지 못했습니다: ${String(error)}` });
    showWorkspaceWindow();
    return false;
  }
}

// Check whether each agent CLI is installed/resolvable on the app's PATH, so
// Settings can show availability and the new-session picker can hide missing
// ones. Uses the same PATH the app spawns with.
const CHECKABLE_TOOLS = { claude: "claude", codex: "codex", agy: "agy", qwen: "qwen", cline: "cline" };
function checkToolAvailability() {
  const out = {};
  for (const [id, cmd] of Object.entries(CHECKABLE_TOOLS)) {
    let found = null;
    if (process.platform === "win32") {
      found =
        findExecutableOnPath(`${cmd}.cmd`) ||
        findExecutableOnPath(`${cmd}.exe`) ||
        findExecutableOnPath(cmd);
    } else {
      const which = spawnSync("which", [cmd], { encoding: "utf8", windowsHide: true });
      found = which.status === 0 ? which.stdout.trim().split(/\r?\n/)[0] || null : null;
    }
    out[id] = { available: Boolean(found), path: found || null };
  }
  return out;
}

function resolveClineExecutable() {
  if (process.platform === "win32") {
    return (
      findExecutableOnPath("cline.cmd") ||
      findExecutableOnPath("cline.exe") ||
      findExecutableOnPath("cline")
    );
  }
  const which = spawnSync("which", ["cline"], { encoding: "utf8", windowsHide: true });
  return which.status === 0 ? which.stdout.trim().split(/\r?\n/)[0] || null : null;
}

function normalizePathForMatch(value) {
  return String(value || "")
    .replace(/[\\/]+$/, "")
    .replace(/\\/g, "/")
    .toLowerCase();
}

// Cline persists its own sessions; `cline history --json` lists them with the
// workspace root and start time. On reopen we resume the most recent CLI
// session whose workspace matches the project folder — no hooks needed (unlike
// Codex/Claude, whose session ids we capture from hook events). Returns a
// session id string, or null when there is nothing to resume.
function resolveClineSession(folder) {
  const target = normalizePathForMatch(folder);
  if (!target) return null;
  const exe = resolveClineExecutable();
  if (!exe) return null;
  // A .cmd shim can't be spawned directly on Windows; route it through cmd.exe
  // with fixed literal args (no shell:true, so nothing is string-concatenated).
  const isCmd = process.platform === "win32" && exe.toLowerCase().endsWith(".cmd");
  const historyArgs = ["history", "--json", "--limit", "100"];
  let result;
  try {
    result = spawnSync(
      isCmd ? process.env.ComSpec || "cmd.exe" : exe,
      isCmd ? ["/c", exe, ...historyArgs] : historyArgs,
      {
        encoding: "utf8",
        windowsHide: true,
        timeout: 12000,
        maxBuffer: 16 * 1024 * 1024,
      }
    );
  } catch {
    return null;
  }
  if (!result || result.status !== 0 || !result.stdout) return null;
  let sessions;
  try {
    sessions = JSON.parse(result.stdout);
  } catch {
    return null;
  }
  if (!Array.isArray(sessions)) return null;
  const matches = sessions.filter((session) => {
    if (!session || session.source !== "cli") return false;
    const root = normalizePathForMatch(session.workspaceRoot || session.cwd);
    return root === target;
  });
  if (!matches.length) return null;
  // startedAt is ISO-8601, so a lexical descending sort is chronological.
  matches.sort((a, b) =>
    String(b.startedAt || "").localeCompare(String(a.startedAt || ""))
  );
  const id = matches[0]?.sessionId;
  return typeof id === "string" && id ? id : null;
}

function defaultShell(requested) {
  if (requested && fs.existsSync(requested)) return requested;
  if (process.platform !== "win32") {
    return process.env.SHELL || "/bin/bash";
  }
  const candidates = [
    path.join(process.env.ProgramW6432 || "C:\\Program Files", "PowerShell", "7", "pwsh.exe"),
    path.join(process.env.ProgramFiles || "C:\\Program Files", "PowerShell", "7", "pwsh.exe"),
    findExecutableOnPath("pwsh.exe"),
    path.join(
      process.env.SystemRoot || "C:\\Windows",
      "System32",
      "WindowsPowerShell",
      "v1.0",
      "powershell.exe"
    ),
    process.env.ComSpec,
  ];
  const executable = candidates.find(
    (candidate) => typeof candidate === "string" && fs.existsSync(candidate)
  );
  if (!executable) throw new Error("PowerShell 또는 cmd.exe를 찾을 수 없습니다.");
  return executable;
}

async function testPasswordSshConnection(ssh, password) {
  if (!password) throw new Error("저장된 SSH 비밀번호가 없습니다.");
  const executable = findWindowsExecutable(process.platform === "win32" ? "ssh.exe" : "ssh");
  if (!executable) throw new Error("OpenSSH 클라이언트를 찾을 수 없습니다.");
  return new Promise((resolve, reject) => {
    const handle = nodePty.spawn(
      executable,
      ["-tt", ...sshConnectionArgs(ssh), `${ssh.user}@${ssh.host}`, "echo multiagent-ok"],
      { name: "xterm-256color", cols: 80, rows: 24, cwd: os.homedir(), env: process.env, useConpty: true }
    );
    let output = "";
    let injected = false;
    let settled = false;
    let timer = null;
    const finish = (error = null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try { handle.kill(); } catch {}
      if (error) reject(error);
      else resolve("연결 성공");
    };
    handle.onData((data) => {
      output += data;
      if (!injected && /(?:password|암호)\s*:/i.test(data)) {
        injected = true;
        handle.write(`${password}\r`);
      }
      if (output.includes("multiagent-ok")) finish();
    });
    handle.onExit(() => {
      if (!settled) finish(new Error("SSH 비밀번호 연결에 실패했습니다."));
    });
    timer = setTimeout(
      () => finish(new Error("SSH 연결 시간이 초과되었습니다.")),
      12_000
    );
  });
}

const accountPool = new AccountPool(path.join(app.getPath("userData"), "account-pool"), {
  safeStorage,
  directTransitions: () => routingOff.snapshot(),
  onRateLimitsChanged: () => sendEventToAll("usage:changed", {}),
  nativeCommand: (args, env, context) => {
    const file = context.cliExecutable || (process.platform === "win32" ? findExecutableOnPath("codex.exe") : "codex");
    if (file && (process.platform !== "win32" || /\.(?:exe|com)$/i.test(file))) return { file, args: ["app-server", ...args] };
    const shell = path.join(process.env.SystemRoot || "C:/Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
    const script = prepareLaunchCommand("codex app-server", context.cliExecutable ? { executable: context.cliExecutable } : undefined,
      { shell, toolId: "codex", env, extraArgs: args });
    return { file: shell, args: ["-NoLogo", "-NoProfile", "-Command", script + "; exit $LASTEXITCODE"] };
  },
  transcriptUsageForPeriods: (periods) => usageIndex.poolTranscriptUsage(periods),
  command: () => {
    const native = process.platform === "win32" ? findExecutableOnPath("codex.exe") : "codex";
    return native ? { file: native, args: ["app-server", "-c", "cli_auth_credentials_store=file"] }
      : { file: defaultShell(null), args: ["-NoLogo", "-NoProfile", "-Command", "codex.cmd app-server -c cli_auth_credentials_store=file"] };
  },
});
const routingOff = new RoutingOff({
  entries: ptys,
  disabled: () => !accountPool.state.enabled && !accountPool.storageError && !accountPool.loadError &&
    !forceClosing && !sessionRecovery.waitingDecision(),
  conversation: id => agentSessionIds.get(id) || sessionModelAgent(id)?.lastSessionId,
  read: currentQuestion,
  reason: (id, entry, conversationId) => {
    if (!sessionRegistry.writable(id) || !runtimeByWebContents.get(coordinatorWebContentsId)?.ready) return 'window';
    if (accountSwitches.has(id) || sessionModels.liveChanging.has(id) || capacityRetry.isActive(id)) return 'waiting';
    if (questionResponder.isBusy(id) || startupPrompt(entry)) return 'question';
    const channel = accountPool.nativeChannelFor(id, conversationId);
    if (channel?.state === 'active' || channel?.pendingStarts?.size || channel?.pending?.kind === 'start'
      || deliveryContext(id)?.state === 'WORK') return 'working';
    if (!modelInputReady(entry)) return 'input';
    return sessionModels.canRestart(id) ? null : 'waiting';
  },
  restart: (id, expectedConversationId, directGuard) =>
    remoteSessionActivationBroker.activate(id, { restart: true, expectedConversationId, directGuard }),
});
usageIndex.codexUsageAccounts = new CodexUsageAccounts(codexAccounts, accountPool);
const spawnPty = createTerminalLauncher({
  allowedHookRoot: id => taskOrchestration.startupTrustRoot(id),
  terminalSessions,
  prepareQwenLocalModel: qwenLocalModelStartup.ensure,
  resolveModelSettings: args => sessionModelMemory.resolve(args),
  onModelSettings: entry => sessionModelMemory.remember(entry),
  onRegistered: entry => {
    // A resumed CLI need not append its transcript or emit SessionStart until
    // its first new prompt. Bind only the identity validated against argv.
    if (entry.resumeContext) agentSessionIds.set(entry.id, entry.resumeContext.sessionId);
    sessionModelMemory.started(entry);
  },
  hookService,
  ensureBrowserIntegrationReady,
  waitForHooks: () => hookService.start().catch(() => {}),
  setupAntigravityUsage: () => {
    try { installAntigravityStatusline(); }
    catch { console.warn("[electron] Antigravity quota bridge could not be configured; CLI launch continues."); }
  },
  accountsForTool,
  accountPoolLaunch: (id, preferredAccountId, preserveOwnerId, context) => accountPool.launchNative(id, preferredAccountId, preserveOwnerId, context),
  accountBindings,
  accountSwitches,
  defaultShell,
  allocateRemotePort,
  releaseRemotePort: (port) => remotePorts.delete(port),
  sshPasswords,
  browserMcpScriptPath,
  spawnProcess: (...args) => nodePty.spawn(...args),
});

function resolveExistingPath(folder, rawPath) {
  const cleaned = asString(rawPath)
    .trim()
    .replace(/^[`"'<]+|[`"'>]+$/g, "");
  if (!cleaned) throw new Error("경로가 비어 있습니다.");
  const candidates = path.isAbsolute(cleaned)
    ? [cleaned]
    : [path.resolve(folder || process.cwd(), cleaned)];
  const match = candidates.find((candidate) => fs.existsSync(candidate));
  if (!match) throw new Error(`경로를 찾을 수 없습니다: ${cleaned}`);
  return fs.realpathSync(match);
}

function isInside(root, candidate) {
  const relative = path.relative(root, candidate);
  return relative === "" || (!relative.startsWith("..") && !path.isAbsolute(relative));
}

async function collectDocs(root, dir, output) {
  if (output.length >= MAX_DOC_FILES) return;
  const entries = await fsPromises.readdir(dir, { withFileTypes: true });
  entries.sort((a, b) => a.name.localeCompare(b.name));
  for (const entry of entries) {
    if (output.length >= MAX_DOC_FILES) return;
    const absolute = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (!SKIPPED_DOC_DIRS.has(entry.name.toLowerCase())) {
        await collectDocs(root, absolute, output);
      }
    } else if (entry.isFile() && DOC_EXTENSIONS.has(path.extname(entry.name).toLowerCase())) {
      output.push({
        name: entry.name,
        relative_path: path.relative(root, absolute).split(path.sep).join("/"),
      });
    }
  }
}

async function listMarkdownFiles(folder) {
  const root = fs.realpathSync(asString(folder));
  const output = [];
  await collectDocs(root, root, output);
  return output;
}

// Live-watch resolved transcript files: on change, bust the parse cache and
// tell renderers to refetch immediately (instead of waiting for the 3s poll).
// Bounded LRU of watchers so long-lived sessions don't leak fs handles.
const chatWatchers = new Map(); // resolvedPath -> { watcher, timer }
const MAX_CHAT_WATCHERS = 12;
function ensureChatWatch(transcriptPath) {
  let resolved;
  try {
    resolved = fs.realpathSync(transcriptPath);
  } catch {
    return;
  }
  if (chatWatchers.has(resolved)) return;
  let watcher;
  try {
    watcher = fs.watch(resolved, { persistent: false }, () => {
      const entry = chatWatchers.get(resolved);
      if (!entry) return;
      clearTimeout(entry.timer);
      entry.timer = setTimeout(() => {
        chatTranscriptCache.delete(resolved);
        sendEventToAll("chat:changed", { path: resolved });
      }, 180);
    });
  } catch {
    return; // file vanished / unwatchable — the poll still covers it
  }
  chatWatchers.set(resolved, { watcher, timer: null });
  while (chatWatchers.size > MAX_CHAT_WATCHERS) {
    const oldestKey = chatWatchers.keys().next().value;
    const oldest = chatWatchers.get(oldestKey);
    try { oldest?.watcher.close(); } catch { /* already closed */ }
    clearTimeout(oldest?.timer);
    chatWatchers.delete(oldestKey);
  }
}

// Read an agent transcript and decode it into chat blocks for the conversation
// view. Sandboxed to the tool's session directory. Very large transcripts are
// read from the tail so a long session doesn't block the UI.
// Only ever parse the tail of a transcript for the chat view. A live session's
// file grows (busting the mtime cache each poll), so parsing the whole thing on
// the main thread froze the app — cap the parse to the most recent slice.
const MAX_CHAT_TRANSCRIPT_BYTES = 1024 * 1024;
const MAX_CHAT_BLOCKS = 400;
// Parsed-transcript cache keyed by path → { mtimeMs, size, result }. Re-parsing
// a large JSONL on every poll is what made the chat view lag; skip it when the
// file is unchanged.
const chatTranscriptCache = new Map();
async function readChatTranscript(tool, transcriptPath) {
  const toolId = asString(tool);
  const roots = sessionService.transcriptRoots(toolId);
  if (!roots.length) throw new Error("지원하지 않는 도구입니다.");
  const requested = normalizeTranscriptPath(asString(transcriptPath));
  if (!requested || !fs.existsSync(requested)) {
    return { blocks: [], truncated: false, missing: true };
  }
  let resolved;
  try {
    resolved = fs.realpathSync(requested);
  } catch (error) {
    if (["ENOENT", "EISDIR", "EINVAL"].includes(error?.code)) {
      return { blocks: [], truncated: false, missing: true };
    }
    throw error;
  }
  const allowed = roots.some((root) => isInside(fs.existsSync(root) ? fs.realpathSync(root) : root, resolved));
  if (!allowed) throw new Error("허용되지 않은 트랜스크립트 경로입니다.");
  const stat = await fsPromises.stat(resolved);
  const cached = chatTranscriptCache.get(resolved);
  if (cached && cached.mtimeMs === stat.mtimeMs && cached.size === stat.size) {
    return cached.result;
  }
  let result;
  if (stat.size > MAX_CHAT_TRANSCRIPT_BYTES) {
    const start = stat.size - MAX_CHAT_TRANSCRIPT_BYTES;
    const handle = await fsPromises.open(resolved, "r");
    try {
      const buffer = Buffer.alloc(stat.size - start);
      await handle.read(buffer, 0, buffer.length, start);
      let text = buffer.toString("utf8");
      const newline = text.indexOf("\n"); // drop the partial first line
      if (newline >= 0) text = text.slice(newline + 1);
      result = { blocks: parseChatTranscript(text, toolId), truncated: true, missing: false, ...deriveTurnLifecycleDetails(text, toolId), pendingQuestion: derivePendingQuestion(text, toolId) };
    } finally {
      await handle.close();
    }
  } else {
    const text = await fsPromises.readFile(resolved, "utf8");
    result = { blocks: parseChatTranscript(text, toolId), truncated: false, missing: false, ...deriveTurnLifecycleDetails(text, toolId), pendingQuestion: derivePendingQuestion(text, toolId) };
  }
  if (result.blocks.length > MAX_CHAT_BLOCKS) {
    result = { ...result, blocks: result.blocks.slice(-MAX_CHAT_BLOCKS), truncated: true };
  }
  chatTranscriptCache.set(resolved, { mtimeMs: stat.mtimeMs, size: stat.size, result });
  return result;
}

// Locate a transcript by session id when a hook didn't report its path — Codex
// filenames embed the session id; Claude names the file <sessionId>.jsonl.
function findTranscriptBySessionId(root, tool, sessionId) {
  if (!root || !sessionId || !fs.existsSync(root)) return null;
  const sid = String(sessionId).toLowerCase();
  const stack = [root];
  let scanned = 0;
  while (stack.length && scanned < 8000) {
    const dir = stack.pop();
    let entries;
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { continue; }
    for (const entry of entries) {
      scanned += 1;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) { stack.push(full); continue; }
      const name = entry.name.toLowerCase();
      if (!name.endsWith(".jsonl")) continue;
      if (['claude','qwen'].includes(tool) ? name === `${sid}.jsonl` : name.includes(sid)) return full;
    }
  }
  return null;
}

// Resolve + decode the current transcript for an agent (for the chat view).
// Locate an agent's transcript strictly by its CLI session id — the only key
// that uniquely identifies THIS session (matching by folder is unreliable when
// several sessions share a working directory). Tries the declared tool first,
// then the other CLI (in case the tool is mislabeled), and returns the matched
// transcript path AND the tool it belongs to so we decode correctly.
function resolveChatTranscriptBySession(preferredTool, sessionId, binding = null) {
  if (!sessionId) return null;
  const other = preferredTool === "codex" ? "claude" : "codex";
  const tools = binding ? [binding.toolId] : preferredTool === 'qwen' ? ['qwen']
    : preferredTool ? [preferredTool, other] : ["claude", "codex"];
  for (const tool of tools) {
    const roots = binding ? [accountTranscriptRoot(tool, binding.accountId)] : sessionService.transcriptRoots(tool);
    for (const root of roots) {
      const found = findTranscriptBySessionId(root, tool, sessionId);
      if (found) return { path: found, tool };
    }
  }
  return null;
}

const codexContextUsage = new CodexContextUsage();
const contextTranscriptLookups = new WeakMap();
let activeContextUsageRead;

function currentCodexConversation(entry) {
  return agentSessionIds.get(entry.id) || entry.resumeContext?.sessionId;
}

function contextUsageTranscript(entry, sessionId) {
  const accountId = selectedAccountId(entry);
  const root = accountTranscriptRoot("codex", accountId);
  const suffix = `-${sessionId.toLowerCase()}.jsonl`;
  const matches = candidate => candidate?.toLowerCase().endsWith(suffix)
    && isTranscriptInsideRoot(root, candidate);
  const hooked = agentTranscripts.get(entry.id);
  if (matches(hooked)) return hooked;

  const previous = contextTranscriptLookups.get(entry);
  if (previous?.sessionId === sessionId) {
    if (previous.path && matches(previous.path)) return previous.path;
    if (previous.retryAt > Date.now()) return null;
  }
  const found = resolveChatTranscriptBySession("codex", sessionId, { toolId: "codex", accountId })?.path;
  const transcript = matches(found) ? found : null;
  contextTranscriptLookups.set(entry, { sessionId, path: transcript, retryAt: Date.now() + 15_000 });
  return transcript;
}

function readActiveCodexContextUsage() {
  activeContextUsageRead ??= (async () => {
    const result = Object.create(null);
    for (const [id, entry] of [...ptys]) {
      if (entry.aiToolId !== "codex" || entry.ssh) continue;
      const sessionId = currentCodexConversation(entry);
      if (!sessionId) continue;
      try {
        const transcript = contextUsageTranscript(entry, sessionId);
        if (!transcript) continue;
        const inputTokens = await codexContextUsage.read(transcript);
        if (inputTokens !== null && ptys.get(id) === entry && currentCodexConversation(entry) === sessionId) {
          result[id] = inputTokens;
        }
      } catch { /* A removed account or rolling transcript can become unavailable. */ }
    }
    return result;
  })().finally(() => { activeContextUsageRead = undefined; });
  return activeContextUsageRead;
}

function conversationMetadataForAgent(agentId) {
  const id = asString(agentId).trim();
  const catalogAgent = usageIndex.catalog.agents.find((agent) => agent.id === id);
  const live = ptys.get(id);
  return {
    id,
    catalogAgent,
    provider: live?.aiToolId || catalogAgent?.aiToolId || agentTranscriptTool.get(id) || null,
    projectPath: catalogAgent?.folder || live?.cwd || null,
    title: catalogAgent?.name || live?.name || null,
  };
}

async function storedChatBlocks({ id, sessionId, tool, beforeSequence, afterSequence, conversationId, turnLimit, limit, deferFiles }) {
  if (!sessionId || !['codex','claude','qwen'].includes(tool)) return null;
  return conversationStoreManager.listBlocks({
    agentId: id,
    sessionId,
    provider: tool,
    beforeSequence,
    afterSequence, conversationId, turnLimit, deferFiles,
    limit,
  });
}

async function chatBlocksForAgent(agentId, sessionIdArg, options = {}) {
  const id = asString(agentId).trim();
  const entry = ptys.get(id);
  const result = await readAgentChatBlocks(agentId, sessionIdArg, options);
  const approval = ptys.get(id) === entry ? commandApprovals.read(id, result.sessionId) : null;
  if (approval && approval.sessionId === result.sessionId) result.pendingQuestion = approval.question;
  else if (result.pendingQuestion?.toolName === 'command-approval') result.pendingQuestion = null;
  return presentChatSessionMessages(result, { agentId: id, messages: sessionMessages, deliveries: sessionDeliveries });
}

async function readAgentChatBlocks(agentId, sessionIdArg, options = {}) {
  const id = asString(agentId).trim();
  // Prefer the live PTY, but fall back to the synced catalog so idle/restored
  // sessions (no live PTY, no fresh hook) still resolve their tool + session.
  const metadata = conversationMetadataForAgent(id);
  const catalogAgent = metadata.catalogAgent;
  const declaredTool = metadata.provider;
  if (declaredTool === 'qwen' && (!agentTranscripts.has(id) || !agentSessionIds.has(id))) {
    const owned = ownedQwenTranscript(sessionService.notes.get(id), {
      roots: sessionService.transcriptRoots('qwen'), folder: metadata.projectPath,
      sessionId: asString(sessionIdArg).trim() || agentSessionIds.get(id) || catalogAgent?.lastSessionId,
    });
    if (owned) {
      agentTranscripts.set(id, owned.path); agentSessionIds.set(id, owned.sessionId); agentTranscriptTool.set(id, 'qwen');
    }
  }
  // A just-switched account overrides stale renderer/catalog snapshots until
  // its own hook or scoped startup lookup reports the selected conversation.
  const binding = accountBindings.get(id) || (!catalogAgent?.sshHostId && accountsForTool(declaredTool)
    ? { toolId: declaredTool, accountId: selectedAccountId({ ...catalogAgent, aiToolId: declaredTool }), sessionId: catalogAgent?.lastSessionId || asString(sessionIdArg).trim() || null }
    : null);
  const sessionId = binding
    ? agentSessionIds.get(id) || binding.sessionId || null
    : asString(sessionIdArg).trim() || agentSessionIds.get(id) || catalogAgent?.lastSessionId || null;

  let transcriptPath = normalizeTranscriptPath(agentTranscripts.get(id));
  let tool = agentTranscriptTool.get(id) || declaredTool;
  if (transcriptPath && binding && !isTranscriptInsideRoot(accountTranscriptRoot(binding.toolId, binding.accountId), transcriptPath)) {
    transcriptPath = null;
  }
  // Drop a cached path that doesn't belong to the current session id (a resumed
  // session gets a new rollout; both CLIs embed the session id in the path).
  if (transcriptPath && sessionId && !transcriptPath.toLowerCase().includes(sessionId.toLowerCase())) {
    transcriptPath = null;
  }
  if (!transcriptPath || !fs.existsSync(transcriptPath)) {
    if ((transcriptMissUntil.get(id) ?? 0) > Date.now()) {
      const stored = await storedChatBlocks({
        id,
        sessionId,
        tool: declaredTool,
        ...options,
        limit: options.limit,
      });
      if (stored?.conversationId) {
        return { ...stored, truncated: stored.hasOlder, missing: true, tool: declaredTool, sessionId };
      }
      return { blocks: [], truncated: false, missing: true, tool: declaredTool ?? undefined, sessionId };
    }
    const resolved = resolveChatTranscriptBySession(declaredTool, sessionId, binding);
    if (resolved) {
      transcriptPath = resolved.path;
      tool = resolved.tool;
      agentTranscripts.set(id, transcriptPath);
      agentTranscriptTool.set(id, tool);
      transcriptMissUntil.delete(id);
    } else {
      transcriptMissUntil.set(id, Date.now() + 15_000);
    }
  }
  if (!transcriptPath) {
    if (!['codex','claude','qwen'].includes(declaredTool)) {
      return { blocks: [], truncated: false, missing: true, unsupported: true, sessionId };
    }
    const stored = await storedChatBlocks({
      id,
      sessionId,
      tool: declaredTool,
      ...options,
      limit: options.limit,
    });
    if (stored?.conversationId) {
      return { ...stored, truncated: stored.hasOlder, missing: true, tool: declaredTool, sessionId };
    }
    return { blocks: [], truncated: false, missing: true, tool: declaredTool, sessionId };
  }
  ensureChatWatch(transcriptPath); // push a refresh when the file changes
  const result = { ...await readChatTranscript(tool, transcriptPath) };
  const liveQuestion = await currentQuestion(id);
  const liveEntry = ptys.get(id);
  if (liveEntry && liveQuestion) capacityRetry.observe(id, liveEntry, liveQuestion);
  if (capacityRetry.isActive(id)) result.lifecycle = 'working';
  if (liveQuestion?.sessionId === sessionId) result.pendingQuestion = liveQuestion.question;
  else if (result.pendingQuestion?.async) result.pendingQuestion = null;
  try {
    const ingestInput = {
      agentId: id,
      sessionId,
      provider: tool,
      transcriptPath,
      projectPath: metadata.projectPath,
      title: metadata.title,
    };
    const transcriptStat = await fsPromises.stat(transcriptPath);
    const progress = await conversationStoreManager.sourceProgress(ingestInput);
    const remainingBytes = Math.max(0, transcriptStat.size - progress.lastOffset);
    if (
      remainingBytes > (options.turnLimit ? 256 * 1024 : MAX_FOREGROUND_CONVERSATION_INGEST_BYTES)
    ) {
      // A multi-GB provider transcript must never block opening Chat. Keep the
      // recent direct tail visible while the durable store catches up in the
      // background; source offsets make this resumable after restart.
      void conversationStoreManager.ingestTranscript(ingestInput).catch((error) => {
        console.warn("[electron] background conversation ingest failed", error?.message || error);
      });
      const page = options.afterSequence || options.beforeSequence
        ? await storedChatBlocks({ id, sessionId, tool, ...options }) : null;
      return {
        ...(page?.blocks?.length || page?.pageMode === 'delta' ? page : { ...result,
          blocks: options.turnLimit ? compactChatBlocks(selectChatTurns(result.blocks, options.turnLimit).blocks) : result.blocks,
          pageMode: 'tail', hasOlder: false }),
        indexing: true,
        conversationId: progress.conversationId,
        lifecycle: result.lifecycle,
        lifecycleAt: result.lifecycleAt,
        activeTool: result.activeTool,
        pendingQuestion: result.pendingQuestion,
        tool,
        sessionId,
      };
    }
    if (remainingBytes > 0) {
      await conversationStoreManager.ingestTranscript(ingestInput);
    }
    const stored = await storedChatBlocks({
      id,
      sessionId,
      tool,
      ...options,
      limit: options.limit,
    });
    if (stored?.conversationId) {
      return {
        ...stored,
        truncated: stored.hasOlder,
        missing: false,
        lifecycle: result.lifecycle,
        lifecycleAt: result.lifecycleAt,
        activeTool: result.activeTool,
        pendingQuestion: result.pendingQuestion,
        tool,
        sessionId,
      };
    }
  } catch (error) {
    console.warn("[electron] conversation store read failed", error?.message || error);
  }
  return { ...result, blocks: options.turnLimit ? compactChatBlocks(selectChatTurns(result.blocks, options.turnLimit).blocks) : result.blocks,
    pageMode: 'tail', hasOlder: false, tool, sessionId };
}

function resolveDocPath(folder, requested) {
  const raw = asString(requested).trim();
  if (!raw) throw new Error("문서 경로가 비어 있습니다.");
  const root = fs.realpathSync(asString(folder));
  const candidates = path.isAbsolute(raw)
    ? [raw]
    : [path.join(root, raw), path.join(root, "Docs", raw)];
  for (const candidate of candidates) {
    if (!fs.existsSync(candidate)) continue;
    const absolute = fs.realpathSync(candidate);
    if (!DOC_EXTENSIONS.has(path.extname(absolute).toLowerCase())) continue;
    return isInside(root, absolute)
      ? path.relative(root, absolute).split(path.sep).join("/")
      : absolute;
  }
  throw new Error(`문서를 찾을 수 없습니다: ${raw}`);
}

async function readMarkdownFile(folder, requested) {
  const raw = asString(requested);
  const resolved = path.isAbsolute(raw)
    ? fs.realpathSync(raw)
    : fs.realpathSync(path.join(asString(folder), raw));
  if (!DOC_EXTENSIONS.has(path.extname(resolved).toLowerCase())) {
    throw new Error("지원하는 문서 파일이 아닙니다.");
  }
  const stats = await fsPromises.stat(resolved);
  if (stats.size > MAX_DOC_BYTES) throw new Error("문서 파일이 너무 큽니다.");
  return fsPromises.readFile(resolved, "utf8");
}

// File-tree browsing for the right sidebar. Unlike readMarkdownFile this is
// strictly sandboxed to the project root via isInside.
// Bounded recursive file search under a project folder for @file autocomplete.
// Ranks basename-prefix matches first; skips vendor/build dirs.
async function searchFiles(folder, query, limit) {
  const rootRaw = asString(folder);
  if (!rootRaw || !fs.existsSync(rootRaw)) return [];
  const root = fs.realpathSync(rootRaw);
  const cap = Number.isInteger(limit) && limit > 0 ? Math.min(limit, 50) : 30;
  const q = asString(query).toLowerCase();
  const results = [];
  const stack = [root];
  let scanned = 0;
  while (stack.length && results.length < cap * 4 && scanned < 8000) {
    const dir = stack.pop();
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      scanned += 1;
      if (entry.isDirectory()) {
        const lower = entry.name.toLowerCase();
        if (!SKIPPED_TREE_DIRS.has(lower) && !entry.name.startsWith(".")) {
          stack.push(path.join(dir, entry.name));
        }
      } else if (entry.isFile()) {
        const rel = path.relative(root, path.join(dir, entry.name)).split(path.sep).join("/");
        if (!q || rel.toLowerCase().includes(q)) results.push(rel);
      }
    }
  }
  const rank = (rel) => {
    const base = rel.split("/").pop().toLowerCase();
    if (!q) return 2;
    if (base.startsWith(q)) return 0;
    if (base.includes(q)) return 1;
    return 2;
  };
  results.sort((a, b) => rank(a) - rank(b) || a.length - b.length || a.localeCompare(b));
  return results.slice(0, cap);
}

async function listDirectory(folder, relative) {
  const root = fs.realpathSync(asString(folder));
  const requested = asString(relative ?? "").trim();
  const joined = requested ? path.join(root, requested) : root;
  if (!fs.existsSync(joined)) {
    throw new Error(`폴더를 찾을 수 없습니다: ${requested || "."}`);
  }
  const resolved = fs.realpathSync(joined);
  if (!isInside(root, resolved)) {
    throw new Error("프로젝트 폴더 밖은 조회할 수 없습니다.");
  }
  const entries = await fsPromises.readdir(resolved, { withFileTypes: true });
  const dirs = [];
  const files = [];
  for (const entry of entries) {
    if (entry.isDirectory()) {
      if (SKIPPED_TREE_DIRS.has(entry.name.toLowerCase())) continue;
      dirs.push(entry.name);
    } else if (entry.isFile() || entry.isSymbolicLink()) {
      files.push(entry.name);
    }
    if (dirs.length + files.length >= MAX_TREE_ENTRIES_PER_DIR) break;
  }
  dirs.sort((a, b) => a.localeCompare(b));
  files.sort((a, b) => a.localeCompare(b));
  const toEntry = (name, isDir) => ({
    name,
    relative_path: (requested ? `${requested.split(path.sep).join("/")}/${name}` : name)
      .replace(/\\/g, "/"),
    is_dir: isDir,
  });
  return [
    ...dirs.map((name) => toEntry(name, true)),
    ...files.map((name) => toEntry(name, false)),
  ];
}

async function readTextFile(folder, relativePath) {
  const root = fs.realpathSync(asString(folder));
  const requested = asString(relativePath).trim();
  if (!requested) throw new Error("파일 경로가 비어 있습니다.");
  const joined = path.join(root, requested);
  if (!fs.existsSync(joined)) {
    throw new Error(`파일을 찾을 수 없습니다: ${requested}`);
  }
  const resolved = fs.realpathSync(joined);
  if (!isInside(root, resolved)) {
    throw new Error("프로젝트 폴더 밖은 읽을 수 없습니다.");
  }
  const stats = await fsPromises.stat(resolved);
  if (!stats.isFile()) throw new Error("파일이 아닙니다.");
  if (stats.size > MAX_DOC_BYTES) {
    return { kind: "too_large", size: stats.size };
  }
  const data = await fsPromises.readFile(resolved);
  const probe = data.subarray(0, 8192);
  if (probe.includes(0)) return { kind: "binary" };
  return { kind: "text", content: data.toString("utf8") };
}

// Git status for the file tree (M/A/U/D/R badges). Repository probing is
// separate so timeout/missing-git errors are not mislabeled as non-repo.
async function gitStatusForTree(folder) {
  const root = fs.realpathSync(asString(folder));
  if (!(await isGitRepository(root))) {
    return { is_repo: false, entries: [] };
  }
  const stdout = await gitWorkingStatus(root);
  const entries = [];
  const tokens = stdout.split("\0");
  for (let i = 0; i < tokens.length; i += 1) {
    const token = tokens[i];
    if (token.length < 4 || token[2] !== " ") continue;
    const x = token[0];
    const y = token[1];
    const relative = token.slice(3).replace(/\\/g, "/");
    // Rename/copy entries are followed by the original path as its own token.
    if (x === "R" || x === "C") i += 1;
    let status;
    if (x === "?" || y === "?") status = "U";
    else if (x === "D" || y === "D") status = "D";
    else if (x === "R" || x === "C") status = "R";
    else if (x === "A") status = "A";
    else status = "M";
    entries.push({ relative_path: relative, status });
    if (entries.length >= 2000) break;
  }
  return { is_repo: true, entries };
}

// ---- Resource monitor: per-session process-tree CPU/memory ----

// One snapshot of every process: pid → { ppid, cpuPercent, memoryBytes }.
// Windows uses a cheap Win32_Process CIM query (~100ms; the PerfProc class
// with formatted CPU% takes seconds). CPU% is derived from the delta of
// User+Kernel time (100ns units) between two polls, normalized by core
// count — the first sample reports 0%. POSIX falls back to `ps`.
let lastCpuSample = null; // { at: epochMs, times: Map<pid, cpuTime100ns> }

async function snapshotProcessStats() {
  const stats = new Map();
  if (process.platform === "win32") {
    const script =
      "[Console]::OutputEncoding = [Text.Encoding]::UTF8; Get-CimInstance Win32_Process -Property Name,CreationDate,ProcessId,ParentProcessId,PrivatePageCount,UserModeTime,KernelModeTime | " +
      "Select-Object Name,@{Name='Born';Expression={if ($_.CreationDate) { $_.CreationDate.ToFileTimeUtc().ToString() }}},ProcessId,ParentProcessId,PrivatePageCount,UserModeTime,KernelModeTime | " +
      "ConvertTo-Json -Compress";
    const stdout = await new Promise((resolve) => {
      execFile(
        "powershell.exe",
        ["-NoProfile", "-NonInteractive", "-Command", script],
        { timeout: 8000, windowsHide: true, maxBuffer: 32 * 1024 * 1024 },
        (error, out) => resolve(error ? null : out)
      );
    });
    if (!stdout) return stats;
    let rows;
    try {
      rows = JSON.parse(stdout);
    } catch {
      return stats;
    }
    const now = Date.now();
    const cpuCount = Math.max(1, os.cpus().length);
    const previous = lastCpuSample;
    const times = new Map();
    const elapsed100ns = previous ? (now - previous.at) * 10_000 : 0;
    for (const row of Array.isArray(rows) ? rows : [rows]) {
      const pid = Number(row?.ProcessId);
      if (!Number.isSafeInteger(pid) || pid <= 0) continue;
      const cpuTime =
        (Number(row?.UserModeTime) || 0) + (Number(row?.KernelModeTime) || 0);
      const key = pid + ":" + row.Born;
      times.set(key, cpuTime);
      let cpuPercent = 0;
      if (previous && elapsed100ns > 0) {
        const before = previous.times.get(key);
        if (typeof before === "number" && cpuTime >= before) {
          cpuPercent = ((cpuTime - before) / elapsed100ns) * (100 / cpuCount);
        }
      }
      stats.set(pid, {
        name: row.Name, born: row.Born,
        ppid: Number(row?.ParentProcessId) || 0,
        cpuPercent,
        memoryBytes: Number(row?.PrivatePageCount) || 0,
      });
    }
    lastCpuSample = { at: now, times };
    return stats;
  }
  const stdout = await new Promise((resolve) => {
    execFile(
      "ps",
      ["-eo", "pid=,ppid=,pcpu=,rss=,comm="],
      { timeout: 5000, maxBuffer: 16 * 1024 * 1024 },
      (error, out) => resolve(error ? null : out)
    );
  });
  if (!stdout) return stats;
  for (const line of stdout.split("\n")) {
    const parts = line.trim().split(/\s+/);
    if (parts.length < 4) continue;
    const pid = Number(parts[0]);
    if (!Number.isSafeInteger(pid) || pid <= 0) continue;
    stats.set(pid, {
      name: path.basename(parts.slice(4).join(" ")),
      ppid: Number(parts[1]) || 0,
      cpuPercent: Number(parts[2]) || 0,
      memoryBytes: (Number(parts[3]) || 0) * 1024,
    });
  }
  return stats;
}

function sumProcessTree(rootPid, stats, childrenByPpid) {
  let cpuPercent = 0;
  let memoryBytes = 0;
  let processCount = 0;
  const queue = [rootPid];
  const seen = new Set();
  while (queue.length > 0) {
    const pid = queue.shift();
    if (seen.has(pid)) continue;
    seen.add(pid);
    const stat = stats.get(pid);
    if (stat) {
      cpuPercent += stat.cpuPercent;
      memoryBytes += stat.memoryBytes;
      processCount += 1;
    }
    for (const child of childrenByPpid.get(pid) ?? []) queue.push(child);
  }
  return { cpuPercent, memoryBytes, processCount };
}

let resourceUsagePending;
let resourceUsageSample;
function resourceUsage() {
  if (!resourceUsagePending && resourceUsageSample && Date.now() - resourceUsageSample.updated_at < 2000) return resourceUsageSample;
  resourceUsagePending ??= collectResourceUsage().then(sample => {
    if (sample.sampled) resourceUsageSample = sample;
    return sample;
  }).finally(() => { resourceUsagePending = undefined; });
  return resourceUsagePending;
}

async function collectResourceUsage() {
  const entries = [...ptys.values()].filter(entry => entry.process?.pid && !entry.ssh);
  const stats = await snapshotProcessStats();
  const childrenByPpid = processChildren(stats);
  const protectedIds = new Set([process.pid, ...entries.map(entry => entry.process.pid)]);
  const sessions = [];
  for (const entry of entries) {
    if (ptys.get(entry.id) !== entry) continue;
    const pid = entry.process.pid;
    const processes = sessionProcesses(pid, stats, childrenByPpid, protectedIds);
    sessions.push({
      id: entry.id, pid, processes,
      cpu_percent: Math.round(processes.reduce((total, p) => total + stats.get(p.pid).cpuPercent, 0) * 10) / 10,
      memory_bytes: processes.reduce((total, p) => total + p.memory_bytes, 0),
      process_count: processes.length,
    });
  }

  // The whole app tree (main + renderer/GPU + every local session).
  const appUsage = sumProcessTree(process.pid, stats, childrenByPpid);
  return {
    updated_at: Date.now(),
    sampled: stats.size > 0,
    total_cpu_percent: Math.round(appUsage.cpuPercent * 10) / 10,
    total_memory_bytes: appUsage.memoryBytes,
    memory_kind: process.platform === "win32" ? "private-commit" : "resident",
    total_process_count: appUsage.processCount,
    system_memory_bytes: os.totalmem(),
    sessions,
  };
}

async function killResourceProcess(args) {
  const entry = ptys.get(args.id);
  if (process.platform !== "win32" || !entry || entry.ssh) throw Error("실행 중인 Windows 로컬 세션이 필요합니다.");
  const find = sample => sample?.sessions.find(s => s.id === args.id);
  const selected = find(resourceUsageSample);
  const [target] = terminationTargets(selected, args);
  const name = monitorService.state?.agents?.find(agent => agent.id === entry.id)?.name || entry.id;
  const { response } = await dialog.showMessageBox({
    type: "warning", buttons: ["취소", "강제 종료"], defaultId: 0, cancelId: 0, noLink: true,
    message: args.tree ? name + " 세션의 프로세스 전체를 강제 종료할까요?" : target.name + " (PID " + target.pid + ")만 강제 종료할까요?",
    detail: (args.tree ? "루트 PID " + selected.pid + " 및 소속 프로세스가 종료됩니다. 별도 하위 세션은 유지됩니다."
      : name + " 세션의 작업에 영향을 줄 수 있습니다.") + " 저장하지 않은 작업은 사라질 수 있습니다.",
  });
  if (response !== 1) return false;
  const fresh = find(await collectResourceUsage());
  if (ptys.get(args.id) !== entry) throw Error("세션이 변경되었습니다.");
  const targets = terminationTargets(fresh, args);
  try { await terminateWindowsProcesses(targets); }
  finally { await resourceUsagePending; resourceUsageSample = undefined; }
  return true;
}

// ---- Ports monitor: listening TCP ports attributed to projects ----

const MAX_PORTS = 200;

function normalizeConnectHost(bindHost) {
  const host = (bindHost || "").trim();
  if (!host || host === "*" || host === "0.0.0.0" || host === "::" || host === "[::]") {
    return "localhost";
  }
  return host.replace(/^\[|\]$/g, "");
}

// Parse `netstat -ano -p tcp` LISTENING rows → [{ bindHost, port, pid }].
function parseNetstatListening(stdout) {
  const rows = [];
  for (const line of stdout.split("\n")) {
    const parts = line.trim().split(/\s+/);
    if (parts.length < 5 || parts[0].toUpperCase() !== "TCP") continue;
    if (!/LISTEN/i.test(parts[3])) continue;
    const local = parts[1];
    const pid = Number(parts[4]);
    const sep = local.lastIndexOf(":");
    if (sep <= 0 || !Number.isSafeInteger(pid) || pid <= 0) continue;
    const port = Number(local.slice(sep + 1));
    if (!Number.isInteger(port) || port < 1 || port > 65535) continue;
    rows.push({ bindHost: local.slice(0, sep), port, pid });
  }
  return rows;
}

// Parse `lsof -nP -iTCP -sTCP:LISTEN -F pcn` field output (POSIX).
function parseLsofListening(stdout) {
  const rows = [];
  let pid = 0;
  let name = "";
  for (const line of stdout.split("\n")) {
    if (line.startsWith("p")) pid = Number(line.slice(1)) || 0;
    else if (line.startsWith("c")) name = line.slice(1);
    else if (line.startsWith("n") && pid > 0) {
      const address = line.slice(1);
      const sep = address.lastIndexOf(":");
      if (sep <= 0) continue;
      const port = Number(address.slice(sep + 1));
      if (!Number.isInteger(port) || port < 1 || port > 65535) continue;
      rows.push({ bindHost: address.slice(0, sep), port, pid, processName: name });
    }
  }
  return rows;
}

function runCommand(command, commandArgs, timeout = 5000) {
  return new Promise((resolve) => {
    execFile(
      command,
      commandArgs,
      { timeout, windowsHide: true, maxBuffer: 16 * 1024 * 1024 },
      (error, out) => resolve(error ? null : out)
    );
  });
}

// A project path appears in a command line as a whole token (bounded by
// whitespace/quotes before and whitespace/quote/separator after) to avoid
// substring false positives.
function commandLineMatchesFolder(commandLineLower, folderLower) {
  let index = 0;
  while (index < commandLineLower.length) {
    const found = commandLineLower.indexOf(folderLower, index);
    if (found < 0) return false;
    const before = found === 0 ? " " : commandLineLower[found - 1];
    const afterIndex = found + folderLower.length;
    const after =
      afterIndex >= commandLineLower.length
        ? " "
        : commandLineLower[afterIndex];
    if (
      /[\s"'=]/.test(before) &&
      /[\s"'\\/:,;)]/.test(after)
    ) {
      return true;
    }
    index = found + 1;
  }
  return false;
}

async function listPorts(rawProjects) {
  const projects = (Array.isArray(rawProjects) ? rawProjects : [])
    .filter((p) => p && typeof p.id === "string" && typeof p.folder === "string" && p.folder.trim())
    .map((p) => ({
      id: p.id,
      folderLower: p.folder.trim().replace(/[\\/]+$/, "").toLowerCase().replace(/\//g, "\\"),
      folderLowerPosix: p.folder.trim().replace(/[\\/]+$/, "").toLowerCase().replace(/\\/g, "/"),
    }))
    // Deepest folder wins when projects nest.
    .sort((a, b) => b.folderLower.length - a.folderLower.length);

  let listeners = [];
  let processInfo = new Map(); // pid → { name, commandLineLower, ppid }

  if (process.platform === "win32") {
    // No "-p tcp": that flag hides IPv6-only listeners ([::] binds); the
    // parser keeps TCP rows (v4+v6) and drops UDP by the first column.
    const netstatOut = await runCommand("netstat.exe", ["-ano"]);
    if (netstatOut === null) return { updated_at: Date.now(), sampled: false, ports: [] };
    listeners = parseNetstatListening(netstatOut);
    // One full Win32_Process query: names + command lines for display and
    // attribution, plus ppids so listener pids can be walked up to a
    // session's PTY root.
    const script =
      "Get-CimInstance Win32_Process -Property ProcessId,ParentProcessId,Name,CommandLine | " +
      "Select-Object ProcessId,ParentProcessId,Name,CommandLine | ConvertTo-Json -Compress";
    const cimOut = await runCommand(
      "powershell.exe",
      ["-NoProfile", "-NonInteractive", "-Command", script],
      8000
    );
    if (cimOut) {
      try {
        const rows = JSON.parse(cimOut);
        for (const row of Array.isArray(rows) ? rows : [rows]) {
          const pid = Number(row?.ProcessId);
          if (!Number.isSafeInteger(pid) || pid <= 0) continue;
          processInfo.set(pid, {
            name: typeof row?.Name === "string" ? row.Name : "",
            commandLineLower:
              typeof row?.CommandLine === "string"
                ? row.CommandLine.toLowerCase()
                : "",
            ppid: Number(row?.ParentProcessId) || 0,
          });
        }
      } catch {}
    }
  } else {
    const lsofOut = await runCommand("lsof", ["-nP", "-iTCP", "-sTCP:LISTEN", "-F", "pcn"]);
    if (lsofOut === null) return { updated_at: Date.now(), sampled: false, ports: [] };
    listeners = parseLsofListening(lsofOut);
    const psOut = await runCommand("ps", ["-eo", "pid=,ppid=,args="]);
    if (psOut) {
      for (const line of psOut.split("\n")) {
        const match = line.trim().match(/^(\d+)\s+(\d+)\s+(.*)$/);
        if (!match) continue;
        processInfo.set(Number(match[1]), {
          name: "",
          commandLineLower: match[3].toLowerCase(),
          ppid: Number(match[2]) || 0,
        });
      }
    }
  }

  // Session PTY roots → agent id (local sessions only).
  const sessionRootByPid = new Map();
  for (const entry of ptys.values()) {
    const pid = entry.process?.pid;
    if (pid && !entry.ssh) sessionRootByPid.set(pid, entry.id);
  }

  const findSessionAncestor = (pid) => {
    let current = pid;
    for (let depth = 0; depth < 32; depth += 1) {
      if (sessionRootByPid.has(current)) return sessionRootByPid.get(current);
      const info = processInfo.get(current);
      if (!info || !info.ppid || info.ppid === current) return null;
      current = info.ppid;
    }
    return null;
  };

  const matchProjectByCommandLine = (commandLineLower) => {
    if (!commandLineLower) return null;
    const posix = commandLineLower.replace(/\\/g, "/");
    for (const project of projects) {
      if (
        commandLineMatchesFolder(commandLineLower, project.folderLower) ||
        commandLineMatchesFolder(posix, project.folderLowerPosix)
      ) {
        return project.id;
      }
    }
    return null;
  };

  const seen = new Set();
  const ports = [];
  for (const listener of listeners) {
    const connectHost = normalizeConnectHost(listener.bindHost);
    const key = `${connectHost}:${listener.port}:${listener.pid}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const info = processInfo.get(listener.pid);
    const terminalId = findSessionAncestor(listener.pid);
    const projectId = terminalId
      ? null
      : matchProjectByCommandLine(info?.commandLineLower ?? "");
    ports.push({
      port: listener.port,
      pid: listener.pid,
      connect_host: connectHost,
      process_name:
        info?.name || listener.processName || "",
      kind: terminalId || projectId ? "workspace" : "external",
      terminal_id: terminalId,
      project_id: projectId,
      own_app: listener.pid === process.pid,
    });
    if (ports.length >= MAX_PORTS) break;
  }

  ports.sort((a, b) => {
    const rank = (p) => (p.kind === "workspace" ? 0 : 1);
    return rank(a) - rank(b) || a.port - b.port;
  });

  return { updated_at: Date.now(), sampled: true, ports };
}

async function killPortProcess(pid, port) {
  const targetPid = Number(pid);
  const targetPort = Number(port);
  if (!Number.isSafeInteger(targetPid) || targetPid <= 0) {
    throw new Error("잘못된 프로세스입니다.");
  }
  if (targetPid === process.pid) {
    throw new Error("앱 자신의 프로세스는 종료할 수 없습니다.");
  }
  // Re-verify: the pid must still own a LISTENING socket on that port.
  const current = await listPorts([]);
  const stillOwns = current.ports.some(
    (entry) => entry.pid === targetPid && entry.port === targetPort
  );
  if (!stillOwns) {
    throw new Error("해당 포트를 사용하는 프로세스를 찾을 수 없습니다.");
  }
  process.kill(targetPid);
  return null;
}

// ---- Source control view: aggregated repo state + stage/commit ----

function assertGitPaths(paths) {
  if (!Array.isArray(paths) || paths.length < 1 || paths.length > 500) {
    throw new Error("경로 목록이 잘못되었습니다.");
  }
  for (const p of paths) {
    if (typeof p !== "string" || !p.trim() || p.length > 4096) {
      throw new Error("경로 목록이 잘못되었습니다.");
    }
  }
  return paths;
}

async function gitStage(folder, paths) {
  const root = fs.realpathSync(asString(folder));
  await runGit(root, ["add", "--", ...assertGitPaths(paths)], 10000);
  return null;
}

async function gitUnstage(folder, paths) {
  const root = fs.realpathSync(asString(folder));
  await runGit(root, ["restore", "--staged", "--", ...assertGitPaths(paths)], 10000);
  return null;
}

async function gitCommit(folder, message, paths) {
  const root = fs.realpathSync(asString(folder));
  const trimmed = asString(message).trim();
  if (!trimmed) throw new Error("커밋 메시지가 비어 있습니다.");
  const args = ["commit", "-m", trimmed];
  // Path-limited commit ("commit this file"): commits only the given paths'
  // current content, leaving any other staged changes untouched.
  if (Array.isArray(paths) && paths.length > 0) {
    args.push("--", ...assertGitPaths(paths));
  }
  await runGit(root, args, 20000);
  return null;
}

// Discard working-tree changes for the given paths (destructive; the renderer
// confirms first). Classified from a fresh porcelain scan:
//   untracked (??)         → move to the OS trash (recoverable)
//   staged-new  (X === A)  → unstage, then trash the file
//   tracked else           → git restore --source=HEAD --staged --worktree
async function gitDiscard(folder, paths) {
  const root = fs.realpathSync(asString(folder));
  const requested = new Set(assertGitPaths(paths));
  const statusOut = await runGit(root, ["status", "--porcelain", "-z"]);
  const codeByPath = new Map();
  const tokens = statusOut.split("\0");
  for (let i = 0; i < tokens.length; i += 1) {
    const token = tokens[i];
    if (token.length < 4 || token[2] !== " ") continue;
    const x = token[0];
    const relative = token.slice(3).replace(/\\/g, "/");
    if (x === "R" || x === "C") i += 1;
    codeByPath.set(relative, token.slice(0, 2));
  }

  const toRestore = [];
  const toTrash = [];
  const toUnstageThenTrash = [];
  for (const rel of requested) {
    const code = codeByPath.get(rel);
    if (!code) continue; // no longer changed
    if (code[0] === "?") toTrash.push(rel);
    else if (code[0] === "A") toUnstageThenTrash.push(rel);
    else toRestore.push(rel);
  }

  if (toRestore.length) {
    await runGit(
      root,
      ["restore", "--source=HEAD", "--staged", "--worktree", "--", ...toRestore],
      15000
    );
  }
  if (toUnstageThenTrash.length) {
    await runGit(root, ["restore", "--staged", "--", ...toUnstageThenTrash], 15000);
    toTrash.push(...toUnstageThenTrash);
  }
  for (const rel of toTrash) {
    const joined = path.join(root, rel);
    if (!fs.existsSync(joined)) continue;
    const resolved = fs.realpathSync(joined);
    if (!isInside(root, resolved)) continue;
    await shell.trashItem(resolved).catch(() => {});
  }
  return null;
}

// Local branches (most-recent first) plus the current branch, for the Source
// Control branch switcher.
async function gitBranches(folder) {
  const root = fs.realpathSync(asString(folder));
  let current = "";
  try {
    current = (await runGit(root, ["rev-parse", "--abbrev-ref", "HEAD"])).trim();
  } catch {
    current = "";
  }
  let branches = [];
  try {
    const out = await runGit(root, [
      "for-each-ref",
      "--format=%(refname:short)",
      "--sort=-committerdate",
      "refs/heads",
    ]);
    branches = out.split("\n").map((line) => line.trim()).filter(Boolean);
  } catch {
    branches = [];
  }
  return { current, branches };
}

async function gitCheckout(folder, branch) {
  const root = fs.realpathSync(asString(folder));
  const name = asString(branch).trim();
  // Names come from the switcher (real refs), but validate defensively.
  if (!name || name.length > 255 || /[\s~^:?*[\\]/.test(name)) {
    throw new Error("잘못된 브랜치 이름입니다.");
  }
  await runGit(root, ["checkout", name], 30000);
  return null;
}

// Launch the user-configured external diff program comparing the file's HEAD
// (and, for staged rows, index) version against the working-tree version. The
// "before" side is materialized to a temp file so the tool has two real paths.
// $LOCAL / $REMOTE in the command are substituted; if neither is present the
// two paths are appended. Spawned detached so a GUI tool never blocks the app.
async function gitDiffTool(folder, relativePath, staged, command, ref) {
  const root = fs.realpathSync(asString(folder));
  const rel = asString(relativePath).trim().replace(/^[\\/]+/, "");
  if (!rel || rel.length > 4096) throw new Error("경로가 잘못되었습니다.");
  const cmd = asString(command).trim();
  if (!cmd) {
    throw new Error("설정 → Version Control에서 외부 diff 프로그램을 먼저 지정하세요.");
  }
  const refStr = asString(ref).trim();
  if (refStr && !/^[\w./~^@{}-]{1,255}$/.test(refStr)) {
    throw new Error("잘못된 커밋 참조입니다.");
  }

  const gitPath = rel.split(path.sep).join("/");
  const workingAbs = path.join(root, rel);
  const ext = path.extname(rel);
  const base = path.basename(rel, ext) || "file";
  const tmpDir = path.join(os.tmpdir(), "multiagent-diff");
  await fsPromises.mkdir(tmpDir, { recursive: true });
  const stamp = Date.now();
  const writeTemp = async (label, content) => {
    const safe = String(label).replace(/[^\w.-]/g, "").slice(0, 16) || "ref";
    const target = path.join(tmpDir, `${base}~${safe}~${stamp}${ext}`);
    await fsPromises.writeFile(target, content ?? "");
    return target;
  };

  const workingSide = async () => {
    if (fs.existsSync(workingAbs)) {
      const resolved = fs.realpathSync(workingAbs);
      if (!isInside(root, resolved)) throw new Error("경로가 프로젝트 밖입니다.");
      return resolved;
    }
    return writeTemp("working", "");
  };

  let localPath;
  let remotePath;
  if (refStr) {
    // File History: compare the file at <ref> against the working tree.
    const refContent = await runGit(root, ["show", `${refStr}:${gitPath}`]).catch(() => "");
    localPath = await writeTemp(refStr.slice(0, 12), refContent);
    remotePath = await workingSide();
  } else {
    const headContent = await runGit(root, ["show", `HEAD:${gitPath}`]).catch(() => "");
    localPath = await writeTemp("HEAD", headContent);
    if (staged) {
      const indexContent = await runGit(root, ["show", `:${gitPath}`]).catch(() => "");
      remotePath = await writeTemp("staged", indexContent);
    } else {
      remotePath = await workingSide();
    }
  }

  const quote = (p) =>
    process.platform === "win32" ? `"${p}"` : `'${String(p).replace(/'/g, "'\\''")}'`;
  const hasLocal = /\$\{?LOCAL\}?/.test(cmd);
  const hasRemote = /\$\{?REMOTE\}?/.test(cmd);
  let finalCmd = cmd
    .replace(/\$\{?LOCAL\}?/g, quote(localPath))
    .replace(/\$\{?REMOTE\}?/g, quote(remotePath));
  if (!hasLocal && !hasRemote) {
    finalCmd = `${finalCmd} ${quote(localPath)} ${quote(remotePath)}`;
  }

  const child = spawn(finalCmd, {
    cwd: root,
    shell: true,
    detached: true,
    stdio: "ignore",
    windowsHide: false,
  });
  child.on("error", () => {});
  child.unref();
  return null;
}

// Commit history for a single file (follows renames), for the row's File
// History submenu. Each commit can then be diffed against the working tree.
async function gitFileHistory(folder, relativePath) {
  const root = fs.realpathSync(asString(folder));
  const rel = asString(relativePath).trim().replace(/^[\\/]+/, "");
  if (!rel || rel.length > 4096) throw new Error("경로가 잘못되었습니다.");
  const gitPath = rel.split(path.sep).join("/");
  let out = "";
  try {
    out = await runGit(
      root,
      ["log", "--follow", "-n", "80", "--format=%H%x1f%s%x1f%cr%x1f%an", "--", gitPath],
      10000
    );
  } catch {
    out = "";
  }
  const commits = [];
  for (const line of out.split("\n")) {
    if (!line.trim()) continue;
    const [hash, subject, date, author] = line.split("\x1f");
    if (hash) {
      commits.push({
        hash,
        subject: subject || "",
        date: date || "",
        author: author || "",
      });
    }
  }
  return { commits };
}

// ---- Git History view (main-pane tab): paginated log, per-commit changed
// files with +/- stats, and per-file unified diff parsed for inline render.

const GIT_HASH_RE = /^[0-9a-fA-F]{4,64}$/;

function assertGitHash(value) {
  const hash = asString(value).trim();
  if (!GIT_HASH_RE.test(hash)) throw new Error("잘못된 커밋 해시입니다.");
  return hash;
}

function gitPathArg(relativePath) {
  const rel = asString(relativePath).trim().replace(/^[\\/]+/, "");
  if (rel.length > 4096) throw new Error("경로가 잘못되었습니다.");
  return rel ? rel.split(path.sep).join("/") : "";
}

// Parse `git show -p` unified diff into { type, text }[] for the shared diff
// renderer. Bounded so a huge commit can't blow up the renderer; the chat-view
// parser caps at 160 lines for bubbles, but the history viewer wants the full
// file diff, so this uses a larger ceiling.
function gitDiffToLines(text, maxLines = 4000) {
  const rows = String(text ?? "").split(/\r?\n/);
  const lines = [];
  let truncated = false;
  for (const row of rows) {
    if (lines.length >= maxLines) {
      truncated = true;
      break;
    }
    if (
      row.startsWith("@@") ||
      row.startsWith("diff ") ||
      row.startsWith("index ") ||
      row.startsWith("--- ") ||
      row.startsWith("+++ ") ||
      row.startsWith("new file") ||
      row.startsWith("deleted file") ||
      row.startsWith("rename ") ||
      row.startsWith("similarity ")
    ) {
      lines.push({ type: "meta", text: row });
    } else if (row.startsWith("+")) {
      lines.push({ type: "add", text: row.slice(1) });
    } else if (row.startsWith("-")) {
      lines.push({ type: "del", text: row.slice(1) });
    } else {
      lines.push({ type: "context", text: row.startsWith(" ") ? row.slice(1) : row });
    }
  }
  if (truncated) lines.push({ type: "meta", text: "… (diff truncated)" });
  return lines;
}

async function gitLog(folder, options = {}) {
  const root = fs.realpathSync(asString(folder));
  const skip = Math.max(0, asPositiveInt(options.skip, 0) ?? 0);
  const limit = Math.min(200, Math.max(1, asPositiveInt(options.limit, 50) ?? 50));
  const gitPath = gitPathArg(options.path);
  const search = asString(options.search).trim().slice(0, 200);
  // %x1f = per-field unit separator, %x1e = per-record separator (so multi-line
  // fields could never split a record — subjects are single-line but this keeps
  // parsing robust). Fetch limit+1 to detect whether an older page exists.
  const format =
    "%H%x1f%h%x1f%P%x1f%an%x1f%ad%x1f%cr%x1f%D%x1f%s%x1e";
  const args = [
    "log",
    `--skip=${skip}`,
    "-n",
    String(limit + 1),
    "--date=iso-strict",
    `--pretty=format:${format}`,
  ];
  if (search) args.push("-i", `--grep=${search}`);
  if (gitPath) args.push("--", gitPath);
  let out = "";
  try {
    out = await runGit(root, args, 10000);
  } catch {
    return { commits: [], hasMore: false };
  }
  const records = out.split("\x1e").map((r) => r.replace(/^\r?\n/, "")).filter((r) => r.trim());
  const hasMore = records.length > limit;
  const commits = records.slice(0, limit).map((record) => {
    const [hash, shortHash, parents, author, date, relDate, refs, subject] =
      record.split("\x1f");
    return {
      hash: hash ?? "",
      shortHash: shortHash ?? "",
      parents: (parents ?? "").trim() ? parents.trim().split(/\s+/) : [],
      author: author ?? "",
      date: date ?? "",
      relDate: relDate ?? "",
      refs: (refs ?? "")
        .split(",")
        .map((r) => r.trim())
        .filter(Boolean),
      subject: subject ?? "",
    };
  });
  return { commits, hasMore };
}

async function gitCommitFiles(folder, hash) {
  const root = fs.realpathSync(asString(folder));
  const h = assertGitHash(hash);
  const metaOut = await runGit(
    root,
    [
      "show",
      "-s",
      "--date=iso-strict",
      "--pretty=format:%H%x1f%h%x1f%P%x1f%an%x1f%ae%x1f%ad%x1f%cr%x1f%B",
      h,
    ],
    10000
  );
  const [full, short, parents, author, email, date, relDate, ...bodyParts] =
    metaOut.split("\x1f");
  // numstat gives additions/deletions; name-status gives the A/M/D/R letter.
  const [numstatOut, nameStatusOut] = await Promise.all([
    runGit(root, ["show", "--numstat", "--format=", h], 10000).catch(() => ""),
    runGit(root, ["show", "--name-status", "--format=", h], 10000).catch(() => ""),
  ]);
  const stats = parseNumstat(numstatOut);
  const files = [];
  for (const line of nameStatusOut.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const parts = trimmed.split("\t");
    const code = parts[0]?.[0] ?? "M";
    // Renames/copies carry two paths ("R100\told\tnew"); show the new path.
    const rel = (parts.length >= 3 ? parts[2] : parts[1] ?? "").replace(/\\/g, "/");
    if (!rel) continue;
    const stat = stats.get(rel) ?? { additions: 0, deletions: 0 };
    files.push({
      relative_path: rel,
      status: gitLetterFromCode(code),
      additions: stat.additions,
      deletions: stat.deletions,
    });
    if (files.length >= 2000) break;
  }
  return {
    hash: full ?? h,
    shortHash: short ?? "",
    parents: (parents ?? "").trim() ? parents.trim().split(/\s+/) : [],
    author: author ?? "",
    email: email ?? "",
    date: date ?? "",
    relDate: relDate ?? "",
    message: bodyParts.join("\x1f").trim(),
    files,
  };
}

async function gitCommitDiff(folder, hash, relativePath) {
  const root = fs.realpathSync(asString(folder));
  const h = assertGitHash(hash);
  const gitPath = gitPathArg(relativePath);
  if (!gitPath) throw new Error("경로가 비어 있습니다.");
  let out = "";
  try {
    out = await runGit(root, ["show", "--format=", "-p", h, "--", gitPath], 10000);
  } catch {
    out = "";
  }
  return { diff: gitDiffToLines(out) };
}

// ---- File tree write operations (context menu). All sandboxed to the
// project root; delete moves to the OS recycle bin instead of erasing.

function assertValidEntryName(name) {
  const trimmed = asString(name).trim();
  if (
    !trimmed ||
    trimmed === "." ||
    trimmed === ".." ||
    /[\\/:*?"<>|]/.test(trimmed) ||
    trimmed.length > 255
  ) {
    throw new Error("사용할 수 없는 이름입니다.");
  }
  return trimmed;
}

function resolveTreeWriteTarget(folder, relativePath) {
  const root = fs.realpathSync(asString(folder));
  const requested = asString(relativePath).trim().replace(/^[\\/]+/, "");
  if (!requested) throw new Error("경로가 비어 있습니다.");
  const joined = path.join(root, requested);
  const parent = path.dirname(joined);
  if (!fs.existsSync(parent)) throw new Error("상위 폴더가 없습니다.");
  const parentReal = fs.realpathSync(parent);
  if (!isInside(root, parentReal)) {
    throw new Error("프로젝트 폴더 밖은 사용할 수 없습니다.");
  }
  assertValidEntryName(path.basename(joined));
  return path.join(parentReal, path.basename(joined));
}

function resolveTreeExistingTarget(folder, relativePath) {
  const root = fs.realpathSync(asString(folder));
  const requested = asString(relativePath).trim();
  if (!requested) throw new Error("경로가 비어 있습니다.");
  const joined = path.join(root, requested);
  if (!fs.existsSync(joined)) {
    throw new Error(`경로를 찾을 수 없습니다: ${requested}`);
  }
  const resolved = fs.realpathSync(joined);
  if (!isInside(root, resolved) || resolved === root) {
    throw new Error("프로젝트 폴더 밖은 사용할 수 없습니다.");
  }
  return { root, resolved };
}

function treeRelative(root, absolute) {
  return path.relative(root, absolute).split(path.sep).join("/");
}

async function createFileEntry(folder, relativePath) {
  const target = resolveTreeWriteTarget(folder, relativePath);
  await fsPromises.writeFile(target, "", { flag: "wx" });
  return null;
}

async function createDirectoryEntry(folder, relativePath) {
  const target = resolveTreeWriteTarget(folder, relativePath);
  await fsPromises.mkdir(target);
  return null;
}

async function renamePathEntry(folder, relativePath, newName) {
  const { root, resolved } = resolveTreeExistingTarget(folder, relativePath);
  const name = assertValidEntryName(newName);
  const target = path.join(path.dirname(resolved), name);
  if (target === resolved) return treeRelative(root, resolved);
  if (fs.existsSync(target)) throw new Error("같은 이름이 이미 있습니다.");
  await fsPromises.rename(resolved, target);
  return treeRelative(root, target);
}

async function duplicatePathEntry(folder, relativePath) {
  const { root, resolved } = resolveTreeExistingTarget(folder, relativePath);
  const stats = await fsPromises.stat(resolved);
  const dir = path.dirname(resolved);
  const base = path.basename(resolved);
  const ext = stats.isDirectory() ? "" : path.extname(base);
  const stem = base.slice(0, base.length - ext.length);
  let target = null;
  for (let n = 1; n < 100; n += 1) {
    const candidate = path.join(
      dir,
      `${stem} copy${n > 1 ? ` ${n}` : ""}${ext}`
    );
    if (!fs.existsSync(candidate)) {
      target = candidate;
      break;
    }
  }
  if (!target) throw new Error("복제본 이름을 만들 수 없습니다.");
  await fsPromises.cp(resolved, target, { recursive: true });
  return treeRelative(root, target);
}

async function deletePathEntry(folder, relativePath) {
  const { resolved } = resolveTreeExistingTarget(folder, relativePath);
  await shell.trashItem(resolved);
  return null;
}

// ---- Qwen region (ModelStudio Token Plan endpoint) ----
// Qwen Code's ~/.qwen/settings.json pins every provider baseUrl to a regional
// MaaS host (token-plan.<region>.maas.aliyuncs.com). The CLI has no in-app
// region switch, so we read/rewrite it here (Beijing ↔ Singapore …).
const QWEN_SETTINGS_PATH = () => path.join(os.homedir(), ".qwen", "settings.json");
const QWEN_REGIONS = [
  { id: "cn-beijing", label: "중국 (베이징)" },
  { id: "ap-southeast-1", label: "싱가포르 (국제)" },
];
const QWEN_HOST_RE = /token-plan\.[a-z0-9-]+\.maas\.aliyuncs\.com/g;

function qwenRegionGet() {
  const file = QWEN_SETTINGS_PATH();
  let text;
  try {
    text = fs.readFileSync(file, "utf8");
  } catch {
    return { available: false, region: null, regions: QWEN_REGIONS };
  }
  const match = text.match(/token-plan\.([a-z0-9-]+)\.maas\.aliyuncs\.com/);
  return { available: true, region: match ? match[1] : null, regions: QWEN_REGIONS };
}

async function qwenRegionSet(region) {
  const target = asString(region).trim();
  if (!QWEN_REGIONS.some((r) => r.id === target)) throw new Error("지원하지 않는 리전입니다.");
  const file = QWEN_SETTINGS_PATH();
  const text = await fsPromises.readFile(file, "utf8"); // throws if missing → surfaced to UI
  const next = text.replace(QWEN_HOST_RE, `token-plan.${target}.maas.aliyuncs.com`);
  const changed = next !== text;
  if (changed) {
    await fsPromises.writeFile(`${file}.bak-${process.pid}`, text, "utf8").catch(() => {});
    await fsPromises.writeFile(file, next, "utf8");
  }
  const count = (text.match(QWEN_HOST_RE) || []).length;
  return { ok: true, region: target, changed, count };
}

async function saveClipboardBytes(bytes, extension) {
  const dir = path.join(os.tmpdir(), "multiagent-pasted");
  await fsPromises.mkdir(dir, { recursive: true });
  const file = path.join(dir, "paste-" + randomUUID() + extension);
  await fsPromises.writeFile(file, bytes, { flag: "wx" });
  return file;
}

async function readImageDataUrl(requested, folder) {
  const resolved = resolveExistingPath(asString(folder), requested);
  const mime = IMAGE_MIME.get(path.extname(resolved).toLowerCase());
  if (!mime) throw new Error("지원하는 이미지 파일이 아닙니다.");
  const stats = await fsPromises.stat(resolved);
  if (stats.size > MAX_IMAGE_BYTES) throw new Error("이미지 파일이 너무 큽니다.");
  const data = await fsPromises.readFile(resolved);
  return `data:${mime};base64,${data.toString("base64")}`;
}

async function openPath(target) {
  const error = await shell.openPath(target);
  if (error) throw new Error(error);
}

async function showOpenDialog(event, args) {
  const parent = eventSenderWindow(event) ?? undefined;
  const properties = [];
  properties.push(args.directory ? "openDirectory" : "openFile");
  if (args.multiple) properties.push("multiSelections");
  const options = {
    properties,
    filters: Array.isArray(args.filters) ? args.filters : undefined,
    defaultPath: typeof args.defaultPath === "string" && args.defaultPath.length <= 4096
      && !/[\x00-\x1f]/.test(args.defaultPath) && path.isAbsolute(args.defaultPath) ? args.defaultPath : undefined,
  };
  const result = parent
    ? await dialog.showOpenDialog(parent, options)
    : await dialog.showOpenDialog(options);
  if (result.canceled || result.filePaths.length === 0) return null;
  return args.multiple ? result.filePaths : result.filePaths[0];
}

function storageSnapshotPath() {
  return path.join(hookBaseDir, "storage-export.json");
}

function sshSecretsPath() {
  return path.join(app.getPath("userData"), "ssh-secrets.electron.json");
}

async function loadSshSecrets() {
  if (!safeStorage.isEncryptionAvailable()) return;
  try {
    const stored = JSON.parse(await fsPromises.readFile(sshSecretsPath(), "utf8"));
    for (const [hostId, encrypted] of Object.entries(asObject(stored))) {
      if (typeof encrypted !== "string") continue;
      const password = safeStorage.decryptString(Buffer.from(encrypted, "base64"));
      if (password) sshPasswords.set(hostId, password);
    }
  } catch {
    // A missing or legacy secrets file simply starts with an empty keychain.
  }
}

async function saveSshSecrets() {
  if (!safeStorage.isEncryptionAvailable()) return;
  const stored = {};
  for (const [hostId, password] of sshPasswords) {
    stored[hostId] = safeStorage.encryptString(password).toString("base64");
  }
  await fsPromises.mkdir(app.getPath("userData"), { recursive: true });
  await fsPromises.writeFile(sshSecretsPath(), JSON.stringify(stored), "utf8");
}

async function persistStorageSnapshot(snapshot) {
  const candidate = asObject(snapshot);
  const values = asObject(candidate.values);
  const cleanValues = {};
  let total = 0;
  for (const [key, value] of Object.entries(values)) {
    if (!SHARED_WORKSPACE_KEYS.has(key) || typeof value !== "string") continue;
    total += key.length + value.length;
    if (total > 50 * 1024 * 1024) throw new Error("저장소 스냅샷이 너무 큽니다.");
    cleanValues[key] = value;
  }
  const clean = {
    version: 2,
    revision: asString(candidate.revision).slice(0, 128) || `${Date.now()}-${process.pid}`,
    updatedAt: new Date().toISOString(),
    values: cleanValues,
  };
  await fsPromises.mkdir(hookBaseDir, { recursive: true });
  const target = storageSnapshotPath();
  const temporary = `${target}.${process.pid}.tmp`;
  await fsPromises.writeFile(temporary, JSON.stringify(clean), "utf8");
  try {
    await fsPromises.rename(temporary, target);
  } catch {
    await fsPromises.writeFile(target, JSON.stringify(clean), "utf8");
    await fsPromises.rm(temporary, { force: true }).catch(() => {});
  }
  return clean;
}

async function readStorageSnapshot() {
  try {
    const raw = await fsPromises.readFile(storageSnapshotPath(), "utf8");
    const parsed = JSON.parse(raw);
    if ((parsed?.version !== 1 && parsed?.version !== 2) || !parsed.values) return null;
    return parsed;
  } catch {
    return null;
  }
}

const submitChatMessage = createChatMessageSubmitter({
    latestHook: id => monitorHooks.get(id),
    terminalSessions, isClosing: () => forceClosing, questionResponder, currentQuestion,
    getSessionId: id => agentSessionIds.get(id) || accountBindings.get(id)?.sessionId,
    composerReady: deliveryComposerReady, modelChanging: id => sessionModels.liveChanging.has(id),
    cancelRetry: id => capacityRetry.cancel(id),
    confirmReset: ({ id, ...args }) => confirmCodexConversationReset({
      ...args, sessionId: () => agentSessionIds.get(id),
    }),
    onReset: (id, entry, nextId) => {
      agentTranscripts.delete(id); agentTranscriptTool.delete(id); transcriptMissUntil.delete(id);
      publishAgentHookEvent('agent:hook-event', { id, event: 'session-start',
        hook_event_name: 'ChatConversationReset', session_id: nextId, cwd: entry.cwd, received_at: Date.now() });
    },
});

const terminalHandlers = createTerminalHandlers({
  terminalSessions,
  spawnPty,
  submitChatMessage: submitChatMessage.desktop,
  confirmClose: (webContentsId) =>
    closeCoordinator?.confirm(webContentsId) ?? false,
});

async function invokeCommand(event, command, rawArgs) {
  const args = assertInvokeRequest(command, rawArgs);
  assertBoardAccess(runtimeByWebContents.get(event.sender.id), command);
  if (command === 'write_pty' && questionResponder.isBusy(args.id)) throw new Error('An answer is being submitted');
  if (isCompanyBuild && COMPANY_DISABLED_COMMANDS.has(command)) {
    throw new Error("Company 빌드에서는 Remote와 Tunnel 기능을 사용할 수 없습니다.");
  }
  if (terminalHandlers.has(command)) {
    const runtime = runtimeByWebContents.get(event.sender.id);
    const ownershipCommands = new Set([
      "spawn_pty",
      "attach_terminal",
      "terminal_session_action",
      "write_pty",
      "submit_chat_message",
      "resize_pty",
      "kill_pty",
    ]);
    if (
      runtime?.workspace_window &&
      ownershipCommands.has(command) &&
      !claimAgentForWindow(args.id, event.sender.id)
    ) {
      throw new Error("이 세션은 다른 작업창에서 사용 중입니다.");
    }
    if (command === "kill_pty" || (command === "terminal_session_action" && ["sleep", "close", "restart", "quit"].includes(args.action))) {
      const stoppingEntry = ptys.get(args.id);
      await rememberSessionModel(args.id);
      if (ptys.has(args.id) && ptys.get(args.id) !== stoppingEntry) throw new Error("세션 프로세스가 바뀌었습니다. 다시 확인하세요.");
    }
    const result = await terminalHandlers.invoke(event, command, args);
    if (command === 'attach_terminal' && monitorHooks.get(args.id)?.question_id) sendEventToWebContentsId(event.sender.id, 'agent:hook-event', { ...monitorHooks.get(args.id), question_notification: false });
    if (
      (command === "kill_pty" ||
        (command === "terminal_session_action" &&
          (args.action === "sleep" || args.action === "close"))) &&
      runtime?.workspace_window
    ) {
      releaseAgentFromWindow(args.id, event.sender.id);
    }
    return result;
  }
  switch (command) {
    case 'open_project_board': {
      await warmProjectBoard();
      const win = projectBoardWindows.open(); return { windowId: win.webContents.id };
    }
    case 'project_board_snapshot':
      await warmProjectBoard(); return projectBoard.snapshot(args.revision);
    case 'project_board_delegated_wait':
      await warmProjectBoard(); return projectBoard.delegatedWaitSnapshot(args.revision);
    case 'project_board_transfer_detail':
      await warmProjectBoard(); return projectBoard.transferDetail(args.id);
    case 'project_board_question': {
      await warmProjectBoard();
      const stillShown = () => projectBoard.snapshot().items.some(row => row.id === args.itemId && row.sessionId === args.id && row.kind === 'question' && row.fingerprint === args.fingerprint);
      if (!stillShown()) throw new Error('The board question changed.');
      const current = await currentQuestion(args.id);
      if (!current?.sessionId || !current.question?.id || current.question.toolName === 'command-approval' || !stillShown()) return null;
      return { sessionId: current.sessionId, question: current.question };
    }
    case 'project_board_retry_transfer': {
      await warmProjectBoard();
      const transfer = projectBoard.snapshot().transfers.find(row => row.id === args.id && row.isMessage && row.status === 'queued');
      if (!transfer) throw new Error('The queued handoff changed.');
      return sessionMessages.retryQueued(transfer.id);
    }
    case 'project_board_ack':
      await warmProjectBoard(); return projectBoard.acknowledge(args.id, args.fingerprint, args.itemId);
    case 'project_board_ack_results':
      await warmProjectBoard(); return projectBoard.acknowledgeResults(args.id, args.results);
    case 'project_board_preferences':
      return projectBoard.preferences(args.preferences);
    case 'project_board_session_action':
      return new BoardSessionActions({ active: id => ptys.has(id), start: body => sessionStart.handle(body), stop: (operation, body) => sessionRegistry.handle(operation, body) }).handle(args);
    case 'project_board_manage_session':
      await warmProjectBoard(); return boardSessionNavigation.manage(args);
    case 'project_board_manage_project':
      await warmProjectBoard(); return boardSessionNavigation.manageProject(args);
    case 'project_board_open_session': {
      await warmProjectBoard();
      const opened = boardSessionNavigation.open(args);
      return args.reviewResults ? { ...opened, snapshot: projectBoard.acknowledgeResults(args.id, args.reviewResults) } : opened;
    }
    case 'task_orchestration': {
      const runtime = runtimeByWebContents.get(event.sender.id);
      if (!runtime?.workspace_window) throw new Error('작업창에서 작업 분담을 확인하세요.');
      return taskOrchestration.handle({ action: args.action, body: args.body, operator: true });
    }
    case 'session_queue_get':
      if (args.sequence !== undefined) return sessionMessages.queuedText(args.id, args.sequence);
      if (args.previews === true) return sessionMessages.queuePreviews(args.id);
      return sessionMessages.queueSummary(args.id);
    case 'session_queue_resume':
    case 'session_queue_clear': {
      if (!runtimeByWebContents.get(event.sender.id)?.workspace_window || !claimAgentForWindow(args.id, event.sender.id))
        throw new Error('이 세션의 작업창에서 대기열을 비우세요.');
      if (command === 'session_queue_resume') {
        const resumed = sessionMessages.resumeQueue(args.id, args.through);
        return { resumed, ...sessionMessages.queueSummary(args.id) };
      }
      const cleared = sessionMessages.clearQueue(args.id, args.through);
      return { cleared, ...sessionMessages.queueSummary(args.id) };
    }
    case 'external_mailbox':
      if (!runtimeByWebContents.get(event.sender.id)?.workspace_window) throw Error('Workspace required.');
      return externalMail.manage(args);
    case 'session_delivery_text':
      return sessionMessages.originalFor(args.id, args.messageId);
    case 'session_deliveries_get':
      { const notices = (await sessionMessages.list(args.id)).map(value => sessionMessages.notice(value));
        return [...new Map([...sessionDeliveries.list(args.id), ...notices].map(value => [value.sourceId + ':' + value.requestKey, value])).values()].sort((a, b) => b.createdAt - a.createdAt).slice(0, 20); }
    case 'capacity_retry_get':
      return capacityRetry.get(args.id);
    case 'capacity_retry_cancel': {
      if (!claimAgentForWindow(args.id, event.sender.id)) throw new Error('다른 작업창에서 사용 중인 세션입니다.');
      return capacityRetry.cancel(args.id);
    }
    case 'session_recovery': {
      const runtime = runtimeByWebContents.get(event.sender.id);
      if (!runtime?.workspace_window || event.sender.id !== coordinatorWebContentsId) throw new Error('기본 작업창에서 이전 세션을 복구하세요.');
      await warmProjectBoard();
      if (args.action === 'offer') return sessionRecovery.offer();
      if (args.action === 'status') return sessionRecovery.status();
      if (args.action === 'decide') return sessionRecovery.decide(args);
      if (args.action === 'claim') return sessionRecovery.claim(args);
      return sessionRecovery.launched(args);
    }
    case "runtime_flags":
      return {
        ...(runtimeByWebContents.get(event.sender.id) ?? {
          workspace_window: false,
          workspace_window_id: null,
          coordinator: false,
          open_agent_id: null,
        }),
        build_variant: runtimeVariant.id,
        advanced_launch_options: true,
        remote_enabled: runtimeVariant.remoteEnabled,
        update_provider: runtimeVariant.updateProvider,
        startup_update_enabled: startupUpdates.enabled,
        live_agent_ids: [...terminalSessions.keys()],
      };
    case "renderer_ready": {
      const runtime = runtimeByWebContents.get(event.sender.id);
      if (runtime) runtime.ready = true;
      const workspace = workspaceWindows.get(event.sender.id);
      if (workspace) {
        const completions = projectBoard.reviewedCompletions();
        if (completions.length) sendEvent(workspace, 'project-board:completions-reviewed', completions);
      }
      boardSessionNavigation.loaded(event.sender.id);
      if (closeSmoke) console.log("[electron-smoke] renderer ready for close test");
      if (closeSmoke && eventSenderWindow(event) === initialWindow && closeSmokeStartedAt === null) {
        setTimeout(() => {
          if (!initialWindow || initialWindow.isDestroyed()) return;
          closeSmokeStartedAt = Date.now();
          requestGracefulClose("quit");
        }, 100);
      }
      if (
        workspaceSmoke &&
        !workspaceSmokeStarted &&
        eventSenderWindow(event) === initialWindow
      ) {
        workspaceSmokeStarted = true;
        const closingWindow = initialWindow;
        const closingRuntime = runtimeByWebContents.get(event.sender.id);
        const expectedWorkspaceId = closingRuntime?.workspace_window_id;
        setTimeout(() => {
          if (!closingWindow || closingWindow.isDestroyed()) return;
          closingWindow.destroy();
          setTimeout(() => {
            if (workspaceWindows.size !== 0 || forceClosing) {
              console.error(
                `[electron-smoke] workspace close failed windows=${workspaceWindows.size} forceClosing=${forceClosing}`
              );
              app.exit(1);
              return;
            }
            const reopened = showWorkspaceWindow();
            reopened.webContents.once("did-finish-load", () => {
              const runtime = runtimeByWebContents.get(
                reopened.webContents.id
              );
              if (
                runtime?.workspace_window &&
                runtime.workspace_window_id === expectedWorkspaceId
              ) {
                console.log(
                  "[electron-smoke] MULTIAGENT_ELECTRON_WORKSPACE_TRAY_OK"
                );
                closeEverything();
              } else {
                console.error(
                  `[electron-smoke] workspace reopen failed expected=${expectedWorkspaceId} actual=${runtime?.workspace_window_id}`
                );
                app.exit(1);
              }
            });
          }, 150);
        }, 100);
      }
      return null;
    }
    case "show_main_window":
      showWorkspaceWindow(asString(args.agentId) || null);
      return null;
    case "open_new_app_window": {
      const agentId = asString(args.agentId) || null;
      if (agentId) {
        const ownerWcId = detachedAgents.get(agentId);
        if (ownerWcId && ownerWcId !== event.sender.id) {
          // Already detached to another window — bring it to front instead.
          const ownerWin = BrowserWindow.getAllWindows().find(
            (w) => !w.isDestroyed() && w.webContents.id === ownerWcId
          );
          if (ownerWin) {
            if (ownerWin.isMinimized()) ownerWin.restore();
            ownerWin.show();
            ownerWin.focus();
          }
          return null;
        }
      }
      createAppWindow({
        workspaceWindowId: randomUUID(),
        openAgentId: agentId,
        restoreWorkspace: false,
      });
      // The new peer owns the transferred session. Notify the caller so its
      // local layout prunes the session immediately.
      if (agentId) sendEventToWebContentsId(
        event.sender.id,
        "session-detached",
        { agentId }
      );
      return null;
    }
    case "get_detached_agents": {
      const callerId = event.sender.id;
      const result = {};
      for (const [agentId, wcId] of detachedAgents) {
        if (wcId !== callerId) result[agentId] = wcId;
      }
      return result;
    }
    case "get_agent_window_usage": {
      return buildWindowSessionUsage({
        detachedAgents,
        callerViewId: event.sender.id,
      });
    }
    case "get_active_codex_context_usage":
      if (!runtimeByWebContents.get(event.sender.id)?.workspace_window) return {};
      return readActiveCodexContextUsage();
    case "get_sidebar_session_models": {
      if (!runtimeByWebContents.get(event.sender.id)?.workspace_window) return {};
      const agents = Array.isArray(monitorService.state?.agents) ? monitorService.state.agents : savedBoardCatalog.agents;
      return Object.fromEntries(agents.flatMap(agent => {
        if (agent.sidebarArchived || agent.sshHostId) return [];
        const entry = ptys.get(agent.id);
        const settings = entry ? sessionModelMemory.currentSettings(entry) : sessionModelMemory.lastSettings(agent);
        return settings ? [[agent.id, settings]] : [];
      }));
    }
    case "claim_agent_for_window": {
      const runtime = runtimeByWebContents.get(event.sender.id);
      if (!runtime?.workspace_window) {
        throw new Error("작업창에서만 세션을 선택할 수 있습니다.");
      }
      const agentId = asString(args.agentId);
      const claimed = claimAgentForWindow(agentId, event.sender.id);
      return { claimed };
    }
    case "set_desktop_pet_enabled": {
      const win = ensurePetWindow();
      if (args.enabled) {
        positionPet();
        win.showInactive();
      } else {
        win.hide();
      }
      return null;
    }
    case "update_desktop_pet":
      desktopPetUpdate = asObject(args.update);
      sendEvent(petWindow, "desktop-pet:update", desktopPetUpdate);
      return null;
    case "desktop_pet_snapshot":
      return desktopPetUpdate;
    case "reset_desktop_pet_position":
      positionPet();
      sendEvent(petWindow, "desktop-pet:position-reset", null);
      return null;
    case "show_open_dialog":
      return showOpenDialog(event, args);
    case "idle_preferences_get": return idleSettings.get();
    case "idle_preferences_set": return idleSettings.set(args.patch, args.revision);
    case "idle_view_update": {
      if (!runtimeByWebContents.get(event.sender.id)?.workspace_window || !Array.isArray(args.ids) || args.ids.length > 500 || args.ids.some(id => typeof id !== 'string')) throw Error('Invalid workspace visibility');
      idleViews.set(event.sender.id, {ids:new Set(args.ids),updatedAt:Date.now()});
      return null;
    }
    case "idle_session_suspend": {
      const result = await idlePolicy.trySuspend(asString(args.id), event.sender.id);
      if (result) {
        sendEventToAll('agent:idle-suspended', result);
        releaseAgentFromWindow(result.id, event.sender.id);
      }
      return result;
    }
    case "notification_preferences_get": return notificationSettings.get();
    case "notification_preferences_set": {
      const next = notificationSettings.set(args.patch, args.revision);
      powerPolicy.setMode(next.powerMode);
      return next;
    }
    case "power_policy_status": return powerPolicy.status();
    case "notification_policy_check": {
      const focused = BrowserWindow.fromWebContents(event.sender)?.isFocused() ?? false;
      if (args.kind === 'completion' && args.id && completionBlocked(args.id)) return false;
      return allowNotification(notificationSettings.get(), args.kind, focused, args.id ? sessionNotifications.get(args.id).enabled : true);
    }
    case "session_notifications_get": return sessionNotificationPreference(asString(args.id));
    case "session_favorites_init": return sessionFavorites.migrate(args.ids);
    case "session_favorite_set": return sessionFavorites.set(args.id, args.favorite);
    case "session_notes_get": return sessionNoteProvider.read(args.id);
    case "session_notes_save": return sessionNoteProvider.save(args);
    case "session_notifications_set": return sessionNotificationPreference(asString(args.id), args);
    case "answer_question": return questionResponder.answer(asString(args.id), args);
    case "saved_commands_get": return savedCommands.store.get();
    case "saved_commands_set": return savedCommands.store.set(asObject(args.patch), args.revision);
    case "saved_command_resolve":
    case "project_startup_claim": {
      const project = asObject(args.project);
      if (typeof project.id !== "string" || !project.id) throw new Error("Select a project.");
      if (command === "project_startup_claim" && !savedCommands.store.get().startups[project.id]?.automatic) return null;
      if (project.sshHostId) {
        if (typeof project.remoteFolder !== "string" || !project.remoteFolder.trim()) throw new Error("Remote working folder is required.");
      } else if (typeof project.folder !== "string" || !path.isAbsolute(project.folder) || !fs.statSync(project.folder, { throwIfNoEntry: false })?.isDirectory()) throw new Error("Project working folder is unavailable.");
      return command === "project_startup_claim" ? savedCommands.claimStartup(project.id) : savedCommands.resolve(args.commandId, project.id);
    }
    case "browser_preferences_get":
      return browserSettings.get();
    case "browser_extensions_list":
    case "browser_extensions_change": {
      if (!runtimeByWebContents.get(event.sender.id)?.workspace_window) throw new Error("Open extension settings in a workspace window.");
      const profile = browserProfile(browserSettings.get(), args.profileId);
      return command === "browser_extensions_list" ? browserExtensions.list(profile)
        : browserExtensions.change(profile, args.action, args);
    }
    case "collector_status": return getCentralCollector().status();
    case "collector_pause": return getCentralCollector().pause();
    case "collector_enroll": return getCentralCollector().enroll(args.server, args.code, args.name);
    case "collector_accounts": return getCentralCollector().accounts();
    case "collector_configure": return getCentralCollector().configure(args.config);
    case "collector_flush": return getCentralCollector().tick();
    case "collector_sources": return [
      ...[{ id: 'default', label: 'Existing login' }, ...codexAccounts.accounts].map(a => ({ provider: 'codex', label: a.label, path: path.join(codexAccounts.home(a.id), 'sessions') })),
      ...[{ id: 'default', label: 'Existing login' }, ...claudeAccounts.accounts].map(a => ({ provider: 'claude', label: a.label, path: path.join(claudeAccounts.home(a.id), 'projects') })),
    ].filter(source => fs.existsSync(source.path));
    case "browser_preferences_set": {
      const patch = asObject(args.patch);
      const previous = browserSettings.get();
      if (Array.isArray(patch.profiles) && [...documentBrowserWindows.values()].some(r => !patch.profiles.some(p => p.id === r.profileId))) throw new Error("Close a profile's browser tabs before removing it.");
      const next = browserSettings.set(patch, args.revision);
      for (const profile of previous.profiles.filter(p => !next.profiles.some(n => n.id === p.id))) {
        await browserExtensions.removeProfile(browserProfile(previous, profile.id));
      }
      for (const record of documentBrowserWindows.values()) {
        if (!record.view.webContents.isDestroyed()) {
          record.view.webContents.setZoomFactor(next.zoom / 100);
          applyBrowserCompatibility(record.view.webContents, next.compatibility, app.getName());
        }
      }
      publishDocumentBrowserCatalog();
      return next;
    }
    case "document_browser_open": {
      const runtime = runtimeByWebContents.get(event.sender.id);
      if (!runtime?.workspace_window) {
        throw new Error("작업창에서만 전용 HTML 브라우저를 열 수 있습니다.");
      }
      const folder = asString(args.folder);
      const relativePath = asString(args.relativePath);
      const workspaceId = runtime.workspace_window_id || String(event.sender.id);
      const reuseKey = documentBrowserReuseKey(workspaceId, folder, relativePath);
      return createDocumentBrowserWindow({
        folder,
        relativePath,
        sourceTabId: asString(args.sourceTabId).trim(),
        reuseKey,
        agentId: asString(args.agentId).trim() || null,
        initialUrl: asString(args.initialUrl).trim() || (!folder && !relativePath ? browserSettings.get().home : ""),
        profileId: args.profileId,
        parentWindow: eventSenderWindow(event),
      });
    }
    case "document_browser_activity_list":
    case "document_browser_activity_action": {
      const runtime = runtimeByWebContents.get(event.sender.id);
      if (!runtime?.workspace_window) throw new Error("작업창에서만 브라우저 기록을 관리할 수 있습니다.");
      if (command === "document_browser_activity_list") return browserActivity.list();
      browserActivity.action(args.action, args.id);
      return null;
    }
    case "document_browser_list": {
      const runtime = runtimeByWebContents.get(event.sender.id);
      if (!runtime?.workspace_window) {
        throw new Error("작업창에서만 브라우저 목록을 볼 수 있습니다.");
      }
      return { tabs: documentBrowserCatalogSnapshots() };
    }
    case "document_browser_attach": {
      const runtime = runtimeByWebContents.get(event.sender.id);
      if (!runtime?.workspace_window) {
        throw new Error("작업창에서만 브라우저 탭을 연결할 수 있습니다.");
      }
      const record = documentBrowserWindows.get(asString(args.browserId));
      if (!record || !isDocumentBrowserCatalogRecord(record)) {
        throw new Error("브라우저 탭을 찾을 수 없습니다.");
      }
      record.rendererHidden = true;
      if (!attachDocumentBrowserToWindow(record, eventSenderWindow(event))) {
        throw new Error("브라우저 탭을 현재 작업창에 연결하지 못했습니다.");
      }
      if (typeof record.view.setVisible === "function") record.view.setVisible(false);
      return documentBrowserSnapshot(record);
    }
    case "document_browser_hub_close": {
      const runtime = runtimeByWebContents.get(event.sender.id);
      if (!runtime?.workspace_window) {
        throw new Error("작업창에서만 브라우저 탭을 닫을 수 있습니다.");
      }
      const record = documentBrowserWindows.get(asString(args.browserId));
      if (!record || !isDocumentBrowserCatalogRecord(record)) {
        throw new Error("브라우저 탭을 찾을 수 없습니다.");
      }
      cleanupDocumentBrowser(record, { closeSourceTab: true });
      return null;
    }
    case "document_browser_ready": {
      const record = documentBrowserRecordForSender(
        event.sender.id,
        asString(args.browserId),
      );
      if (!record || record.id !== asString(args.browserId)) {
        throw new Error("전용 HTML 브라우저를 찾을 수 없습니다.");
      }
      publishDocumentBrowser(record);
      return documentBrowserSnapshot(record);
    }
    case "document_browser_bounds": {
      const record = documentBrowserRecordForSender(
        event.sender.id,
        asString(args.browserId),
      );
      if (!record) throw new Error("전용 HTML 브라우저를 찾을 수 없습니다.");
      positionDocumentBrowserView(record, {
        x: asPositiveInt(args.x, 0),
        y: asPositiveInt(args.y, 0),
        width: asPositiveInt(args.width, 1),
        height: asPositiveInt(args.height, 1),
      });
      return null;
    }
    case "document_browser_visibility": {
      const record = documentBrowserRecordForSender(
        event.sender.id,
        asString(args.browserId),
      );
      if (!record) throw new Error("전용 HTML 브라우저를 찾을 수 없습니다.");
      record.rendererHidden = args.visible !== true;
      if (args.visible === true) {
        activateDocumentBrowser(record, record.agentId || "");
        positionDocumentBrowserView(record);
      } else if (typeof record.view.setVisible === "function") {
        record.view.setVisible(false);
      }
      return null;
    }
    case "document_browser_back": {
      const record = documentBrowserRecordForSender(
        event.sender.id,
        asString(args.browserId),
      );
      if (!record || record.id !== asString(args.browserId)) throw new Error("전용 HTML 브라우저를 찾을 수 없습니다.");
      if (record.view.webContents.canGoBack()) record.view.webContents.goBack();
      return null;
    }
    case "document_browser_forward": {
      const record = documentBrowserRecordForSender(
        event.sender.id,
        asString(args.browserId),
      );
      if (!record || record.id !== asString(args.browserId)) throw new Error("전용 HTML 브라우저를 찾을 수 없습니다.");
      if (record.view.webContents.canGoForward()) record.view.webContents.goForward();
      return null;
    }
    case "document_browser_reload": {
      const record = documentBrowserRecordForSender(
        event.sender.id,
        asString(args.browserId),
      );
      if (!record || record.id !== asString(args.browserId)) throw new Error("전용 HTML 브라우저를 찾을 수 없습니다.");
      await refreshDocumentBrowserPreview(record);
      if (!record.view.webContents.isDestroyed()) record.view.webContents.reload();
      return null;
    }
    case "document_browser_navigate": {
      const record = documentBrowserRecordForSender(
        event.sender.id,
        asString(args.browserId),
      );
      if (!record || record.id !== asString(args.browserId)) {
        throw new Error("전용 HTML 브라우저를 찾을 수 없습니다.");
      }
      const target = new URL(args.addressBar === true ? browserAddress(args.url, browserSettings.get()) : asString(args.url).trim());
      if (target.protocol !== "http:" && target.protocol !== "https:") {
        throw new Error("HTTP 또는 HTTPS 주소만 열 수 있습니다.");
      }
      await record.view.webContents.loadURL(target.href);
      return null;
    }
    case "document_browser_open_external": {
      const record = documentBrowserRecordForSender(
        event.sender.id,
        asString(args.browserId),
      );
      if (!record || record.id !== asString(args.browserId)) throw new Error("전용 HTML 브라우저를 찾을 수 없습니다.");
      const currentUrl = record.view.webContents.getURL();
      if (isHttpUrl(currentUrl) && !documentPreviewService.isPreviewUrl(currentUrl, record.token)) {
        await shell.openExternal(currentUrl);
      } else {
        await openPath(resolveExistingPath(record.folder, record.relativePath));
      }
      return null;
    }
    case "document_browser_inspect": {
      const record = documentBrowserRecordForSender(
        event.sender.id,
        asString(args.browserId),
      );
      if (!record || record.id !== asString(args.browserId)) throw new Error("전용 HTML 브라우저를 찾을 수 없습니다.");
      return setDocumentBrowserInspection(
        record,
        args.enabled === true,
        args.sendToSession === true,
      );
    }
    case "document_browser_attach_annotation": {
      const record = documentBrowserRecordForSender(
        event.sender.id,
        asString(args.browserId),
      );
      if (!record || record.id !== asString(args.browserId)) throw new Error("전용 HTML 브라우저를 찾을 수 없습니다.");
      const annotation = await captureBrowserAnnotation(record);
      const delivery = args.sendToSession === true
        ? deliverBrowserAnnotation(record, annotation)
        : copyBrowserAnnotation(annotation);
      record.lastAnnotationDelivery = delivery;
      return { ...annotation, delivery };
    }
    case "document_browser_close": {
      const record = documentBrowserRecordForSender(
        event.sender.id,
        asString(args.browserId),
      );
      if (!record || record.id !== asString(args.browserId)) throw new Error("전용 HTML 브라우저를 찾을 수 없습니다.");
      cleanupDocumentBrowser(record, { closeSourceTab: true });
      return null;
    }
    case "open_store_product": {
      const productId = runtimeVariant.storeProductId;
      if (!isStoreBuild || !/^[A-Z0-9]{12}$/.test(productId ?? "")) {
        throw new Error("Microsoft Store 제품 페이지는 Store 빌드에서만 열 수 있습니다.");
      }
      await shell.openExternal(
        `ms-windows-store://pdp/?ProductId=${encodeURIComponent(productId)}`,
      );
      return null;
    }
    case "open_external_url": {
      const target = new URL(asString(args.url));
      if (!["http:", "https:"].includes(target.protocol)) throw new Error("Unsupported web link.");
      const parentWindow = eventSenderWindow(event);
      if (browserSettings.get().links === "internal" && runtimeByWebContents.get(event.sender.id)?.workspace_window) {
        const result = await createDocumentBrowserWindow({ initialUrl: target.href, parentWindow });
        sendEvent(parentWindow, "document-browser:show-tab", result);
      } else await shell.openExternal(target.href);
      return null;
    }
    case "open_local_path":
      await openPath(resolveExistingPath("", args.path));
      return null;
    case "open_folder_path":
      await openPath(resolveExistingPath(asString(args.folder), args.path));
      return null;
    case "reveal_local_path":
      shell.showItemInFolder(resolveExistingPath("", args.path));
      return null;
    case "check_tools":
      return checkToolAvailability();
    case "qwen_region_get":
      return qwenRegionGet();
    case "qwen_region_set":
      return qwenRegionSet(args.region);
    case "list_markdown_files":
      return listMarkdownFiles(args.folder);
    case "read_markdown_file":
      return readMarkdownFile(args.folder, args.relativePath);
    case "resolve_markdown_path":
      return resolveDocPath(args.folder, args.path);
    case "list_directory":
      return listDirectory(args.folder, args.relative);
    case "list_git_submodules":
      return discoverGitSubmodules(args.folder);
    case "search_files":
      return searchFiles(args.folder, args.query, args.limit);
    case "read_text_file":
      return readTextFile(args.folder, args.relativePath);
    case "read_chat_transcript":
      return readChatTranscript(args.tool, args.path);
    case "subagent_list": {
      const parentId = agentSessionIds.get(asString(args.id)) || asString(args.sessionId);
      const binding = accountBindings.get(asString(args.id));
      const roots = binding ? [accountTranscriptRoot('codex', binding.accountId)] : sessionService.transcriptRoots('codex');
      return listSubagents(await sessionService.scan('codex'), parentId, roots.filter(Boolean));
    }
    case "chat_blocks":
      return chatBlocksForAgent(args.id, args.sessionId, {
        beforeSequence: args.beforeSequence,
        afterSequence: args.afterSequence, conversationId: args.conversationId, turnLimit: args.turnLimit,
        limit: args.limit,
      });
    case "read_chat_images":
      return conversationStoreManager.readImages({ agentId: asString(args.id), sequence: args.sequence });
    case 'chat_block_details':
      return conversationStoreManager.readBlockDetails({ agentId: args.id, sessionId: args.sessionId, conversationId: args.conversationId, sequences: args.sequences });
    case "conversation_record_user_message": {
      const metadata = conversationMetadataForAgent(args.id);
      const sessionId =
        asString(args.sessionId).trim() ||
        agentSessionIds.get(metadata.id) ||
        metadata.catalogAgent?.lastSessionId ||
        null;
      if (
        !sessionId ||
        !['codex','claude','qwen'].includes(metadata.provider)
      ) {
        return null;
      }
      const recorded = await conversationStoreManager.recordUserMessage({
        agentId: metadata.id,
        sessionId,
        provider: metadata.provider,
        projectPath: metadata.projectPath,
        title: metadata.title,
        text: args.text,
      });
      if (recorded) {
        sendEventToAll("chat:changed", { agentId: metadata.id, conversationId: recorded.conversationId });
      }
      return recorded;
    }
    case "conversation_storage_get":
      return conversationStoreManager.status();
    case "conversation_storage_set":
      return conversationStoreManager.setRoot(args.path ?? null);
    case "session_storage_list": {
      const sessions = await sessionService.storageForSessions({
        folder: args.folder,
        sessions: args.sessions,
        includeAllProjectSessions: args.includeAllProjectSessions === true,
      });
      return {
        sessions,
        totalBytes: sessions.reduce((total, entry) => total + entry.bytes, 0),
      };
    }
    case "session_storage_delete": {
      const requestedSession = {
        aiToolId: args.aiToolId,
        sessionId: args.sessionId,
      };
      const runningAgentIds = new Set([
        ...(args.agentId ? [args.agentId] : []),
        ...sessionService.agentIdsForSession({
          folder: args.folder,
          sessionId: args.sessionId,
        }),
      ]);
      if ([...runningAgentIds].some((agentId) => terminalSessions.has(agentId))) {
        throw new Error("실행 중인 세션의 JSONL은 삭제할 수 없습니다. 세션을 먼저 비활성화하세요.");
      }
      const [storage] = await sessionService.storageForSessions({
        folder: args.folder,
        sessions: [requestedSession],
        force: true,
      });
      if (!storage) {
        throw new Error("현재 프로젝트에서 해당 세션 JSONL을 찾을 수 없습니다.");
      }
      let trashedFiles = 0;
      for (const transcriptPath of storage.paths) {
        if (!fs.existsSync(transcriptPath)) continue;
        await shell.trashItem(transcriptPath);
        trashedFiles += 1;
      }
      await sessionService.forgetSession({
        folder: args.folder,
        aiToolId: args.aiToolId,
        sessionId: args.sessionId,
        transcriptPaths: storage.paths,
      });
      const normalizedSessionId = args.sessionId.trim().toLowerCase();
      for (const [agentId, transcriptPath] of agentTranscripts) {
        if (String(transcriptPath).toLowerCase().includes(normalizedSessionId)) {
          agentTranscripts.delete(agentId);
        }
      }
      return { trashedFiles, reclaimedBytes: storage.bytes };
    }
    case "git_status":
      return gitStatusForTree(args.folder);
    case "git_create_session_worktree": {
      if (!runtimeByWebContents.get(event.sender.id)?.workspace_window) throw new Error('A workspace window is required.');
      const project = miraControlCatalog().projects.find(candidate => candidate.id === args.projectId);
      if (!project?.folder || project.sshHostId) throw new Error('Select a local Git project.');
      return createSessionWorktree(project.folder, args.sessionId);
    }
    case "git_changes":
      return gitChanges(args.folder);
    case "kill_resource_process":
      return killResourceProcess(args);
    case "resource_usage":
      return resourceUsage();
    case "list_ports":
      return listPorts(args.projects);
    case "session_web_servers": {
      const result = await listPorts(args.projects);
      return sessionWebServers(result.ports, args.id, args.projectId);
    }
    case "open_server_chrome":
      return openServerChrome(args.url);
    case "kill_port_process":
      return killPortProcess(args.pid, args.port);
    case "set_titlebar_overlay": {
      // Keep the native window-control overlay in sync with the app theme.
      const overlay = {
        color: asString(args.color) || DEFAULT_TITLEBAR_OVERLAY.color,
        symbolColor:
          asString(args.symbolColor) || DEFAULT_TITLEBAR_OVERLAY.symbolColor,
        height: TITLEBAR_HEIGHT,
      };
      for (const win of BrowserWindow.getAllWindows()) {
        if (win === petWindow) continue;
        try {
          win.setTitleBarOverlay(overlay);
        } catch {}
      }
      return null;
    }
    case "git_stage":
      return gitStage(args.folder, args.paths);
    case "git_unstage":
      return gitUnstage(args.folder, args.paths);
    case "git_commit":
      return gitCommit(args.folder, args.message, args.paths);
    case "git_discard":
      return gitDiscard(args.folder, args.paths);
    case "git_branches":
      return gitBranches(args.folder);
    case "git_checkout":
      return gitCheckout(args.folder, args.branch);
    case "git_diff_tool":
      return gitDiffTool(args.folder, args.relativePath, args.staged, args.command, args.ref);
    case "git_file_history":
      return gitFileHistory(args.folder, args.relativePath);
    case "git_log":
      return gitLog(args.folder, {
        path: args.path,
        skip: args.skip,
        limit: args.limit,
        search: args.search,
      });
    case "git_commit_files":
      return gitCommitFiles(args.folder, args.hash);
    case "git_commit_diff":
      return gitCommitDiff(args.folder, args.hash, args.relativePath);
    case "create_file":
      return createFileEntry(args.folder, args.relativePath);
    case "create_directory":
      return createDirectoryEntry(args.folder, args.relativePath);
    case "rename_path":
      return renamePathEntry(args.folder, args.relativePath, args.newName);
    case "duplicate_path":
      return duplicatePathEntry(args.folder, args.relativePath);
    case "delete_path":
      return deletePathEntry(args.folder, args.relativePath);
    case "resolve_terminal_path":
      return resolveTerminalPath(asString(args.folder), asString(args.path));
    case "read_image_data_url":
      return readImageDataUrl(args.path, args.folder);
    case "play_system_sound":
      shell.beep();
      return null;
    case "clipboard_read_text": {
      const entry = ptys.get(args.terminalId);
      if (!entry || entry.ssh || !["codex", "claude"].includes(entry.aiToolId)) return clipboard.readText();
      return terminalClipboardText(clipboard, MAX_IMAGE_BYTES, bytes => saveClipboardBytes(bytes, ".gif"), process.platform === "win32");
    }
    case "clipboard_write_text":
      clipboard.writeText(asString(args.text));
      return null;
    case "save_pasted_text":
      return savePastedText(path.join(os.tmpdir(), "multiagent-pasted"), args.text);
    case "clipboard_write_image": {
      const dataUrl = asString(args.dataUrl);
      if (!/^data:image\/[a-z0-9.+-]+;base64,[A-Za-z0-9+/=]+$/i.test(dataUrl) || dataUrl.length > Math.ceil(MAX_IMAGE_BYTES * 4 / 3) + 128) throw new Error("올바른 이미지 데이터가 필요합니다.");
      const image = nativeImage.createFromDataURL(dataUrl);
      if (image.isEmpty()) throw new Error("이미지를 복사하지 못했습니다.");
      if (args.gifDataUrl != null) clipboard.write({ image, html: gifClipboardHtml(args.gifDataUrl, MAX_IMAGE_BYTES) });
      else clipboard.writeImage(image);
      return null;
    }
    case "save_clipboard_image": {
      const gif = readClipboardGif(clipboard, args.gifBytes, MAX_IMAGE_BYTES);
      const image = gif ? null : clipboard.readImage();
      if (!gif && (!image || image.isEmpty())) return null;
      return saveClipboardBytes(gif || image.toPNG(), gif ? ".gif" : ".png");
    }
    case "show_native_notification": {
      return nativeNotifications.show({
        title: asString(args.title, runtimeVariant.displayName),
        body: asString(args.body),
        silent: Boolean(args.silent),
        onClick: () => {
          const agentId = asString(args.agentId) || null;
          const target = showWorkspaceWindow(agentId);
          sendEvent(target, "native-notification:clicked", {
            notificationKey: asString(args.notificationKey),
          });
        },
      });
    }
    case "persist_storage_snapshot":
      return persistStorageSnapshot(args.snapshot);
    case "storage_snapshot_get":
      return readStorageSnapshot();
    case "reopen_state_get":
      return reopenJournal.load();
    case "reopen_state_clear":
      reopenJournal.clear();
      return null;
    case "read_audio_file":
      return [...(await fsPromises.readFile(resolveExistingPath("", args.path)))];
    case "claude_accounts_switch":
    case "codex_accounts_switch": {
      const toolId = command.startsWith("claude_") ? "claude" : "codex";
      const id = asString(args.id).trim();
      if (!id || ptys.has(id) || accountSwitches.has(id)) throw new Error("세션을 비활성화한 뒤 계정을 변경하세요.");
      const runtime = runtimeByWebContents.get(event.sender.id);
      if (runtime?.workspace_window && !claimAgentForWindow(id, event.sender.id)) {
        throw new Error("이 세션은 다른 작업창에서 사용 중입니다.");
      }
      const root = accountTranscriptRoot(toolId, args.accountId);
      accountSwitches.add(id);
      terminalSessions.beginSpawn(id);
      try {
        const sessionId = await sessionService.resolve({ aiToolId: toolId, folder: args.folder,
          preferredSessionId: args.sessionId, transcriptRoot: root, allowFolderFallback: false });
        if (ptys.has(id)) throw new Error("세션을 비활성화한 뒤 계정을 변경하세요.");
        accountsForTool(toolId).home(args.accountId);
        accountBindings.set(id, { toolId, accountId: args.accountId, sessionId });
        agentTranscripts.delete(id);
        agentTranscriptTool.delete(id);
        agentSessionIds.delete(id);
        transcriptMissUntil.delete(id);
        monitorHooks.delete(id);
        return sessionId;
      } finally { accountSwitches.delete(id); }
    }
    case "accounts_removed": return removedAccountIds();
    case "codex_accounts_rename":
    case "claude_accounts_rename": {
      const provider = command.startsWith("codex_") ? "codex" : "claude";
      const result = accountsForTool(provider).rename(args.accountId, args.label);
      sendEventToAll("accounts:changed", { provider, accountId: args.accountId, action: "renamed" });
      return result;
    }
    case "codex_accounts_remove":
    case "claude_accounts_remove": {
      const provider = command.startsWith("codex_") ? "codex" : "claude";
      const agentIds = removeProviderAccount({ provider, accountId: args.accountId, accounts: accountsForTool(provider),
        sessions: terminalSessions, bindings: accountBindings, catalog: usageIndex.catalog.agents,
        clearSession(id) {
          agentTranscripts.delete(id); agentTranscriptTool.delete(id); agentSessionIds.delete(id);
          transcriptMissUntil.delete(id); monitorHooks.delete(id);
          const owner = detachedAgents.get(id); if (owner !== undefined) releaseAgentFromWindow(id, owner);
        },
      });
      const result = { provider, accountId: args.accountId, action: "removed", agentIds, removed: removedAccountIds() };
      sendEventToAll("accounts:changed", result);
      return result;
    }
    case "codex_accounts_list": return codexAccounts.list();
    case "account_pool_choices": return accountPool.choices();
    case "account_session_status": {
      const live = ptys.get(args.id);
      if (live?.poolRouted && live.aiToolId === "codex") {
        return { mode: "pool", directTransition: routingOff.pending.get(args.id)?.reason, ...accountPool.sessionAssignment(args.id) };
      }
      if (!live && args.aiToolId === "codex" && accountPool.state.enabled) {
        const choices = accountPool.choices().accounts;
        const pinned = choices.find(account => account.id === args.codexPoolAccountId);
        if (pinned?.reason === "account-disabled") return {
          mode: "pool_next", preferred: false, label: pinned.label, excludedPin: true,
          hasReplacement: choices.some(account => account.available),
        };
        if (args.codexPoolAccountId) return {
          mode: "pool_next", preferred: true,
          label: pinned?.label ?? null,
        };
        return { mode: "pool_next", preferred: false, ...accountPool.sessionAssignment(args.id) };
      }
      const provider = live?.aiToolId || args.aiToolId;
      const accountId = (provider === "codex" ? live?.codexAccountId : live?.claudeAccountId) || args.accountId;
      const account = accountsForTool(provider)?.list().find(item => item.id === accountId);
      return { mode: live ? "direct" : "inactive", label: account?.label ?? null };
    }
    case "codex_accounts_create": return codexAccounts.create(args.label);
    case "codex_accounts_login":
      if ([...ptys.values()].some((entry) => entry.codexAccountId === args.accountId)) {
        throw new Error("이 계정의 세션을 비활성화한 뒤 로그인하세요.");
      }
      return codexAccounts.beginLogin(args.accountId);
    case "codex_accounts_cancel_login": codexAccounts.cancelLogin({ accountId: args.accountId }); return null;
    case "claude_accounts_list": return claudeAccounts.list();
    case "claude_accounts_create": return claudeAccounts.create(args.label);
    case "claude_accounts_login": return beginClaudeAccountLogin(args.accountId);
    case "claude_accounts_cancel_login": claudeAccounts.cancelLogin({ accountId: args.accountId }); return null;
    case "resolve_cli_session": {
      if (args.aiToolId === "agy") return sessionService.resolveAntigravity({
        agentId: args.agentId, folder: args.folder, preferredSessionId: args.preferredSessionId,
      });
      const previousBinding = accountBindings.get(args.agentId);
      if (accountSwitches.has(args.agentId) || (previousBinding &&
          (previousBinding.toolId !== args.aiToolId || previousBinding.accountId !== selectedAccountId(args)))) {
        throw new Error("계정 선택이 변경되었습니다. 세션을 다시 열어 주세요.");
      }
      const sessionId = await (args.strictExact ? sessionService.resolveExact.bind(sessionService) : sessionService.resolve.bind(sessionService))({
        aiToolId: args.aiToolId,
        folder: args.folder,
        preferredSessionId: args.preferredSessionId,
        transcriptRoot: accountTranscriptRoot(args.aiToolId, selectedAccountId(args)),
        agentId: args.agentId,
        // Automatic startup must not attach a different agent's newest
        // conversation merely because both agents share the same folder.
        allowFolderFallback: false,
      });
      accountsForTool(args.aiToolId)?.home(selectedAccountId(args));
      if (accountBindings.get(args.agentId) !== previousBinding || accountSwitches.has(args.agentId)) {
        throw new Error("계정 선택이 변경되었습니다. 세션을 다시 열어 주세요.");
      }
      if (args.agentId && accountsForTool(args.aiToolId) && !ptys.has(args.agentId)) {
        accountBindings.set(args.agentId, { toolId: args.aiToolId, accountId: selectedAccountId(args), sessionId });
        agentSessionIds.delete(args.agentId);
        agentTranscripts.delete(args.agentId);
        agentTranscriptTool.delete(args.agentId);
        transcriptMissUntil.delete(args.agentId);
      }
      return sessionId;
    }
    case "resolve_cline_session":
      return resolveClineSession(args.folder);
    case "relink_cli_session":
      return sessionService.resolve({
        aiToolId: args.aiToolId,
        folder: args.folder,
        preferredSessionId: null,
        transcriptRoot: accountTranscriptRoot(args.aiToolId, selectedAccountId(args)),
        agentId: args.agentId,
        allowFolderFallback: true,
      });
    case "sync_remote_agents":
      remoteService.syncAgents(args.agents);
      return null;
    case "sync_remote_view":
      remoteService.syncView(args.view);
      return null;
    case "sync_usage_catalog":
      usageIndex.syncCatalog(args.projects, args.agents);
      usageDashboard.sync({ language: args.language, projects: args.projects, agents: args.agents });
      return null;
    case "sync_monitor_state":
      monitorService.sync(args);
      return null;
    case "complete_remote_session_create": {
      const runtime = runtimeByWebContents.get(event.sender.id);
      if (
        event.sender.id !== coordinatorWebContentsId ||
        !runtime?.workspace_window ||
        !runtime.coordinator
      ) {
        throw new Error("세션 생성 결과는 coordinator 창에서만 전달할 수 있습니다.");
      }
      return remoteSessionCreateBroker.complete(args);
    }
    case "session_restart_request_pending": {
      const runtime = runtimeByWebContents.get(event.sender.id);
      if (event.sender.id !== coordinatorWebContentsId || !runtime?.workspace_window || !runtime.coordinator) {
        throw new Error("재시작 요청은 coordinator 창에서만 확인할 수 있습니다.");
      }
      const broker = args.kind === 'model' ? remoteSessionModelBroker : remoteSessionActivationBroker;
      const pending = broker.pending.get(args.requestId);
      return !!pending && pending.id === args.id;
    }
    case "complete_remote_session_activation": {
      const runtime = runtimeByWebContents.get(event.sender.id);
      if (
        event.sender.id !== coordinatorWebContentsId ||
        !runtime?.workspace_window ||
        !runtime.coordinator
      ) {
        throw new Error("세션 활성화 결과는 coordinator 창에서만 전달할 수 있습니다.");
      }
      return remoteSessionActivationBroker.complete(args);
    }
    case "get_model_defaults":
    case "get_default_model_catalog":
    case "set_model_defaults": {
      const runtime = runtimeByWebContents.get(event.sender.id);
      if (!runtime?.workspace_window) throw new Error("작업창의 설정에서 기본 모델을 변경하세요.");
      if (command === "get_model_defaults") return sessionModelDefaults.get(args.provider);
      const catalog = await defaultModelCatalog(args);
      if (command === "get_default_model_catalog") return catalog;
      return sessionModelDefaults.save(args.provider, args.settings, args.revision, catalog.models);
    }
    case "get_session_model": {
      const runtime = runtimeByWebContents.get(event.sender.id);
      if (!runtime?.workspace_window) throw new Error("작업창에서 모델 설정을 확인하세요.");
      const result = await sessionModels.read(args.id);
      const owner = detachedAgents.get(args.id);
      return { ...result, canEdit: event.sender.id === coordinatorWebContentsId
        && (!owner || owner === event.sender.id) };
    }
    case "set_session_model": {
      const runtime = runtimeByWebContents.get(event.sender.id);
      const owner = detachedAgents.get(args.id);
      if (!runtime?.workspace_window || event.sender.id !== coordinatorWebContentsId
        || (owner && owner !== event.sender.id)) throw new Error("기본 작업창에서 모델 설정을 변경하세요.");
      return sessionModels.save(args);
    }
    case "complete_remote_session_model": {
      const runtime = runtimeByWebContents.get(event.sender.id);
      if (event.sender.id !== coordinatorWebContentsId || !runtime?.workspace_window || !runtime.coordinator) {
        throw new Error("세션 설정 결과는 coordinator 창에서만 전달할 수 있습니다.");
      }
      const pending = remoteSessionModelBroker.pending.get(args.requestId);
      if (args.ok && pending?.id === args.id && pending.restart) {
        try {
          if (!args.restarted) throw new Error("새 CLI를 시작하지 못했습니다.");
          await verifyModelSessionStart({ id: args.id, settings: pending.settings,
            entryFor: id => ptys.get(id), hookFor: id => monitorHooks.get(id), inputReady: modelInputReady });
        } catch (error) {
          return remoteSessionModelBroker.complete({ ...args, ok: false, error: error.message, statusCode: 409 });
        }
      }
      return remoteSessionModelBroker.complete(args);
    }
    case "complete_session_launch_settings": {
      const runtime = runtimeByWebContents.get(event.sender.id);
      if (event.sender.id !== coordinatorWebContentsId || !runtime?.workspace_window || !runtime.coordinator) {
        throw new Error('세션 설정 결과는 coordinator 창에서만 전달할 수 있습니다.');
      }
      return sessionLaunchSettings.complete(args);
    }
    case "validate_session_routing":
    case "complete_session_routing": {
      const runtime = runtimeByWebContents.get(event.sender.id);
      if (event.sender.id !== coordinatorWebContentsId || !runtime?.workspace_window || !runtime.coordinator) throw new Error('기본 작업창에서만 라우팅 설정을 저장할 수 있습니다.');
      if (command === 'complete_session_routing') return sessionRouting.complete(args);
      try { return { ok: true, change: sessionRouting.validate(args) }; }
      catch (error) { return { ok: false, error: String(error.message || error).slice(0, 1000), statusCode: [400, 404, 409, 503].includes(error.statusCode) ? error.statusCode : 500 }; }
    }
    case "validate_session_relocation":
    case "complete_session_relocation": {
      const runtime = runtimeByWebContents.get(event.sender.id);
      if (event.sender.id !== coordinatorWebContentsId || !runtime?.workspace_window || !runtime.coordinator) throw new Error('기본 작업창에서만 세션 등록을 변경할 수 있습니다.');
      if (command === 'complete_session_relocation') return sessionRelocation.complete(args);
      try { return { ok: true, moves: sessionRelocation.validate(args) }; }
      catch (error) { return { ok: false, error: String(error.message || error).slice(0, 1000), statusCode: [400, 404, 409, 503].includes(error.statusCode) ? error.statusCode : 500 }; }
    }
    case "validate_session_registry_change":
    case "complete_session_registry_change": {
      const runtime = runtimeByWebContents.get(event.sender.id);
      if (event.sender.id !== coordinatorWebContentsId || !runtime?.workspace_window || !runtime.coordinator) throw new Error('기본 작업창에서만 세션 등록을 변경할 수 있습니다.');
      if (command === 'complete_session_registry_change') return sessionRegistry.complete(args);
      try { return { ok: true, ...sessionRegistry.validate(args) }; }
      catch (error) { return { ok: false, error: String(error.message || error).slice(0, 1000), statusCode: [400, 404, 409, 503].includes(error.statusCode) ? error.statusCode : 500 }; }
    }
    case "restart_session_model": {
      const id = asString(args.id);
      if (args.interrupt != null && typeof args.interrupt !== "boolean") throw new Error("Invalid restart option.");
      const pending = args.activationRequestId && remoteSessionActivationBroker.pending.get(args.activationRequestId);
      if (args.activationRequestId && (event.sender.id !== coordinatorWebContentsId || pending?.id !== id || !pending.restart)) {
        throw new Error("재시작 요청이 만료되었습니다. 세션 상태를 다시 조회하세요.");
      }
      const manualRestart = args.interrupt === true && !pending?.expectedConversationId;
      const restartAllowed = () => {
        if (pending && remoteSessionActivationBroker.pending.get(args.activationRequestId) !== pending) return false;
        if (pending?.expectedConversationId) {
          assertWorkspaceRestart(id, pending.expectedConversationId, pending.previousRuntime, pending.directGuard);
          return true;
        }
        return manualRestart || sessionModels.canRestart(id);
      };
      if ((!manualRestart && event.sender.id !== coordinatorWebContentsId)
        || !claimAgentForWindow(id, event.sender.id)) throw new Error("다른 작업창에서 사용 중인 세션입니다.");
      const agent = sessionModels.agent(id), live = ptys.get(id);
      if (!restartAllowed()) throw new Error("작업이 끝난 뒤 재시작하세요.");
      const sessionId = agentSessionIds.get(id) || agent.lastSessionId || null;
      if (args.expectedSessionId && args.expectedSessionId !== sessionId) throw new Error("고정된 대화와 현재 세션이 다릅니다. 세션 고정을 확인하세요.");
      if (live && !sessionId && !manualRestart) throw new Error("대화 ID를 아직 확인하지 못했습니다. 첫 대화 완료 후 재시작하세요.");
      if (sessionId) {
        const resolved = await sessionService.resolveExact({ aiToolId: agent.aiToolId, folder: agent.folder,
          agentId: id, preferredSessionId: sessionId,
          transcriptRoot: accountTranscriptRoot(agent.aiToolId, selectedAccountId(live || agent)), allowFolderFallback: false });
        if (resolved !== sessionId) throw new Error("기존 대화를 찾을 수 없어 재시작하지 않았습니다.");
      }
      const current = sessionModels.agent(id);
      if (ptys.get(id) !== live || !restartAllowed()) throw new Error("세션 상태가 바뀌었습니다. 다시 확인하세요.");
      if (current.aiToolId !== agent.aiToolId) throw new Error("세션의 도구가 바뀌었습니다. 다시 확인하세요.");
      if ((agentSessionIds.get(id) || current.lastSessionId || null) !== sessionId) throw new Error("현재 대화가 바뀌었습니다. 다시 확인하세요.");
      if (selectedAccountId(current) !== selectedAccountId(agent)
        || (live && selectedAccountId(live) !== selectedAccountId(current))) throw new Error("세션 계정이 바뀌었습니다. 다시 확인하세요.");
      const checkLaunchAccount = () => {
        if (agent.aiToolId === "codex" && !agent.sshHostId) accountPool.launchAccount(id, args.codexPoolAccountId ?? null);
      };
      if (manualRestart) checkLaunchAccount();
      const toDirect = !!pending?.directGuard;
      const poolResumeOwnerId = !manualRestart && !toDirect && agent.aiToolId === "codex" && (live ? live.poolRouted : accountPool.state.enabled) ? accountPool.state.sessions[id]?.accountId : undefined;
      if (!manualRestart && !toDirect && ((live?.poolRouted && !poolResumeOwnerId) || (poolResumeOwnerId && (!accountPool.state.enabled || !accountPool.eligible(accountPool.account(poolResumeOwnerId)))))) {
        throw new Error("현재 분산 계정을 사용할 수 없습니다. 계정 상태를 확인한 뒤 다시 시도하세요.");
      }
      await rememberSessionModel(id);
      if (ptys.get(id) !== live || !restartAllowed()) throw new Error("세션 상태가 바뀌었습니다. 작업이 끝난 뒤 다시 시도하세요.");
      const latest = sessionModels.agent(id);
      if ((agentSessionIds.get(id) || latest.lastSessionId || null) !== sessionId
        || latest.aiToolId !== current.aiToolId || selectedAccountId(latest) !== selectedAccountId(current)) throw new Error("현재 대화 또는 계정이 바뀌었습니다. 다시 확인하세요.");
      if (manualRestart) checkLaunchAccount();
      if (poolResumeOwnerId && (!accountPool.state.enabled || !accountPool.eligible(accountPool.account(poolResumeOwnerId))
        || accountPool.state.sessions[id]?.accountId !== poolResumeOwnerId)) throw new Error("분산 계정 상태가 바뀌었습니다. 다시 확인하세요.");
      terminalSessions.action(id, "restart");
      return { sessionId, poolResumeOwnerId };
    }
    case "repair_active_hooks":
      return repairActiveHooks();
    case "export_diagnostics": {
      const suffix = new Date().toISOString().replace(/[:.]/g, "-");
      const options = {
        title: `${productName} 진단 번들 저장`,
        defaultPath: path.join(
          app.getPath("documents"),
          `Acedia-diagnostics-${suffix}.json`
        ),
        filters: [{ name: "JSON", extensions: ["json"] }],
      };
      const parent = eventSenderWindow(event);
      const selected = parent
        ? await dialog.showSaveDialog(parent, options)
        : await dialog.showSaveDialog(options);
      if (selected.canceled || !selected.filePath) return null;
      return diagnosticsService.exportTo(selected.filePath);
    }
    case "usage_ingest_now":
      return usageIndex.ingestAll();
    case "usage_rate_limits_get":
      return usageIndex.getRateLimits(args.refresh === true);
    case "usage_profile_visibility_set":
      return usageIndex.setProfileVisibility(args.profileKey, args.hidden);
    case 'app_startup_get': return loginStartup.read();
    case 'app_startup_set': return loginStartup.set(args.enabled, args.background);
    case "remote_config_get":
      return remoteService.config;
    case "remote_config_set":
      return remoteService.setConfig(asObject(args.config));
    case "remote_server_status":
      return { ...remoteService.status(), startup: remoteStartup.status() };
    case "start_remote_server":
      remoteStartup.clear();
      assertRemoteConfigured(remoteService.config);
      return remoteService.start();
    case "stop_remote_server": {
      const wasStarting = remoteStartup.status().phase === 'starting';
      remoteStartup.cancel();
      if (wasStarting) await tunnelService.stop();
      return remoteService.stop();
    }
    case "tunnel_status":
      return tunnelService.status();
    case "start_tunnel":
      remoteStartup.clear();
      tunnelService.validateConfiguration();
      if (!remoteService.status().running) await remoteService.start();
      return tunnelService.start();
    case "stop_tunnel":
      remoteStartup.cancel();
      return tunnelService.stop();
    case "remote_access_list":
      return remoteService.accessList();
    case "remote_access_approve":
      return remoteService.approve(asString(args.login));
    case "remote_access_revoke":
      return remoteService.revoke(asString(args.login));
    case "monitor_config_get":
      return monitorService.config;
    case "monitor_config_set":
      return monitorService.setConfig(asObject(args.config));
    case "monitor_server_status":
      return monitorService.status();
    case "monitor_lan_set":
      if (args.allowedNetworks !== undefined) return monitorService.setLanNetworks(args.allowedNetworks);
      if (args.directAccess !== undefined) return monitorService.setLanDirectAccess(args.directAccess);
      return monitorService.setLanEnabled(args.enabled === true);
    case "monitor_lan_reset_link":
      return monitorService.resetLanLink();
    case "start_monitor_server":
      return monitorService.start();
    case "stop_monitor_server":
      return monitorService.stop();
    case "usage_config_get":
      return usageDashboard.config;
    case "usage_config_set":
      return usageDashboard.setConfig(asObject(args.config));
    case "usage_server_status":
      return usageDashboard.status();
    case "start_usage_server":
      return usageDashboard.start();
    case "stop_usage_server":
      return usageDashboard.stop();
    case "ssh_password_set":
      sshPasswords.set(asString(args.hostId), asString(args.password));
      await saveSshSecrets();
      return null;
    case "ssh_password_clear":
      sshPasswords.delete(asString(args.hostId));
      await saveSshSecrets();
      return null;
    case "ssh_password_has":
      return sshPasswords.has(asString(args.hostId));
    case "ssh_test":
      {
        const ssh = asObject(args.ssh);
        if (ssh.authMethod === "password") {
          return testPasswordSshConnection(
            ssh,
            asString(ssh.password) || sshPasswords.get(asString(ssh.hostId))
          );
        }
        return testSshConnection(ssh);
      }
    case "get_ssh_public_key":
      return readPublicKey();
    case "generate_ssh_key":
      return generateSshKey();
    case "startup_update_check":
      return workspaceWindows.has(eventSenderWindow(event)?.id) ? startupUpdates.claim(event.sender.id) : null;
    case "startup_update_dismiss":
      if (workspaceWindows.has(eventSenderWindow(event)?.id)) startupUpdates.dismiss(event.sender.id);
      return null;
    case "check_for_update":
      return checkForElectronUpdate();
    case "download_and_install_update":
      return downloadElectronUpdate();
    case "relaunch":
      if (updateDownloaded) {
        requestGracefulClose("install-update");
        return null;
      }
      updaterLifecycle.record("relaunch-requested");
      requestGracefulClose("relaunch");
      return null;
    default:
      throw new Error(`Electron에서 아직 지원하지 않는 command: ${command}`);
  }
}

ipcMain.handle("multiagent:invoke", (event, command, args) => {
  assertTrustedSender(event);
  return invokeCommand(event, asString(command), args);
});

ipcMain.handle("multiagent:window", (event, operation, value) => {
  assertTrustedSender(event);
  const win = eventSenderWindow(event);
  if (!win) throw new Error("현재 Electron 창을 찾을 수 없습니다.");
  switch (operation) {
    case "setAlwaysOnTop":
      win.setAlwaysOnTop(Boolean(value));
      return null;
    case "isFocused":
      return win.isFocused();
    case "requestUserAttention":
      win.flashFrame(!win.isFocused());
      return null;
    default:
      throw new Error(`지원하지 않는 window operation: ${operation}`);
  }
});

ipcMain.on("multiagent:emit", (_event, eventName, payload) => {
  assertTrustedSender(_event);
  const name = asString(eventName);
  assertAllowed(emittedSet, name, "event emission");
  if (name === "desktop-pet:activate") {
    showWorkspaceWindow(asString(payload?.agentId) || null);
  } else if (name === "desktop-pet:close-requested") {
    petWindow?.hide();
  }
  sendEventToAll(name, payload);
});

app.on("before-quit", (event) => {
  codexAccounts.cancelLogin();
  claudeAccounts.cancelLogin();
  if (
    singleInstanceLockAcquired &&
    !forceClosing &&
    workspaceWindows.size > 0
  ) {
    event.preventDefault();
    requestGracefulClose("quit");
    return;
  }
  forceClosing = true;
  powerPolicy.dispose();
  accountPool.close();
  if (tray && !tray.isDestroyed()) {
    tray.destroy();
    tray = null;
  }
  updaterLifecycle.clearInstallWatchdog();
  if (questionPollTimer) { clearInterval(questionPollTimer); questionPollTimer = null; }
  capacityRetry.dispose();
  externalMail.close();
  sessionMessages.close();
  sessionDeliveries.dispose();
  sessionRuns.close();
  taskOrchestration.close();
  if (hookMaintenanceTimer) {
    clearInterval(hookMaintenanceTimer);
    hookMaintenanceTimer = null;
  }
  if (sessionCatalogTimer) {
    clearInterval(sessionCatalogTimer);
    sessionCatalogTimer = null;
  }
  terminalSessions.closeAll("app-quit");
  remoteSessionCreateBroker.close();
  remoteSessionActivationBroker.close();
  remoteSessionModelBroker.close();
  sessionLaunchSettings.close();
  sessionRouting.close();
  sessionRelocation.close();
  sessionRegistry.close();
  void hookService.stop();
  void monitorService.stop();
  void usageDashboard.stop();
  void documentPreviewService.close();
  usageIndex.close();
  if (centralCollector) { const collector = centralCollector; centralCollector = null; void collector.stop(); }
  conversationStoreManager.close();
  remoteStartup.cancel();
  void remoteService.stop();
  void tunnelService.stop();
});

// The tray owns the application lifetime. No workspace windows is a normal
// background state, not a request to terminate PTYs or services.
app.on("window-all-closed", () => {});

app.on("activate", () => {
  showWorkspaceWindow();
});

console.log(
  `[electron] boot ${productVersion} variant=${runtimeVariant.id} devUrl=${devUrl ?? "production"}`
);
if (singleInstanceLockAcquired) void app.whenReady().then(async () => {
  try { powerPolicy.setMode(notificationSettings.get().powerMode); } catch (error) { console.warn('[electron] notification preferences unavailable', error.message); }
  console.log("[electron] ready");
  const smokeMode = bridgeSmoke || closeSmoke || workspaceSmoke || securitySmoke || singleInstanceSmoke;
  if (!smokeMode) {
    if (externalMail.rows.length) void externalMail.start().catch(() => console.warn('[electron] External mailbox unavailable'));
    try { getCentralCollector().start(); } catch (error) { console.warn('[electron] usage collector unavailable:', error.message); }
  }
  if (profileMigration?.migrated && profileMigration.secondaryCount > 0 && !smokeMode) {
    void dialog.showMessageBox({
      type: "info", title: "Acedia 공유 데이터 이전",
      message: "EXE와 Store의 프로젝트·세션 목록을 합쳤습니다.",
      detail: "최근 사용한 프로필의 설정을 공통 설정으로 사용합니다. 다른 프로필의 설정과 별도 대화 보관 DB는 공유 폴더의 legacy에 보존했습니다. 기존 원본도 삭제하지 않았습니다. 별도 보관 DB의 내용은 자동 병합하지 않습니다.",
      buttons: ["확인", "보존한 데이터 폴더 열기"],
    }).then(result => { if (result.response === 1) void shell.openPath(path.join(sharedRoot, "legacy")); });
  }
  if (process.platform === "win32" && app.isPackaged && !smokeMode) {
    const removedShortcuts = cleanupLegacyElectronShortcuts({
      appDataDir: app.getPath("appData"),
      readShortcutLink: (shortcutPath) => shell.readShortcutLink(shortcutPath),
    });
    if (removedShortcuts.length > 0) {
      console.log(`[electron] removed ${removedShortcuts.length} legacy Electron shortcut(s)`);
    }
  }
  // Custom top bar replaces the native File/Edit/View/Window menu.
  Menu.setApplicationMenu(null);
  if (!bridgeSmoke) {
    try { createTray(); } catch (error) { console.warn("[electron] tray init failed", error); }
  }
  // The browser is an app-lifetime background service. Its persistent Chromium
  // profile and the authenticated MCP broker must exist before a restored CLI
  // session is allowed to start.
  try {
    await ensureBrowserIntegrationReady();
    console.log(`[electron] background browser ready tab=${backgroundBrowserTabId}`);
  } catch (error) {
    console.error("[electron] browser integration failed to start", error);
  }
  hookMaintenanceTimer = setInterval(async () => {
    if (forceClosing) return;
    await maintainActiveHooks();
  }, 60_000);
  hookMaintenanceTimer.unref?.();
  questionPollTimer = setInterval(() => { void pollActiveQuestions().catch(error => console.warn('[electron] question monitor unavailable', error.message)); }, 1500);
  questionPollTimer.unref?.();
  if (!smokeMode) {
    void sessionService.refreshCatalog().then((catalog) => {
      console.log(`[electron] session catalog ready files=${catalog.files}`);
    }).catch((error) => {
      console.warn("[electron] session catalog refresh failed", error);
    });
    sessionCatalogTimer = setInterval(() => {
      if (forceClosing) return;
      void sessionService.refreshCatalog().catch((error) => {
        console.warn("[electron] session catalog refresh failed", error);
      });
    }, 5 * 60_000);
    sessionCatalogTimer.unref?.();
  }
  await loadSshSecrets();
  if (monitorService.config.enabled) await monitorService.start().catch(console.error);
  if (usageDashboard.config.enabled) await usageDashboard.start().catch(console.error);
  if (smokeMode || !tray || !process.argv.includes(BACKGROUND_HOST_ARGUMENT)) {
    initialWindow = createAppWindow({ workspaceWindowId: lastWorkspaceWindowId, restoreWorkspace: true });
    console.log(`[electron] workspace window created id=${initialWindow.id} workspace=${lastWorkspaceWindowId}`);
  } else {
    console.log('[electron] background host ready');
  }
  // Do not await a network connection before showing the app. Stored opt-in is
  // independent from Windows registration and manual Remote Start/Stop.
  void remoteStartup.run();
  void (async () => {
    try {
      const settings = browserSettings.get();
      if (!smokeMode) await restoreBrowserTabs(settings, browserTabs, tab => createDocumentBrowserWindow({ parentWindow: ensureBrowserHostWindow(), initialUrl: tab.url, profileId: tab.profileId, restoreId: tab.id, background: true }));
    } finally { restoringBrowserTabs = false; persistBrowserTabs(); }
  })().catch(error => console.warn("[browser] restore failed:", error.message));
  if (bridgeSmoke) {
    const runBridgeSmoke = async () => {
      const id = "electron-bridge-smoke";
      const marker = "MULTIAGENT_ELECTRON_BRIDGE_OK";
      try {
        console.log("[electron-smoke] bridge verification started");
        if (app.isPackaged && process.platform === "win32") {
          const gitRoot = path.join(app.getPath("userData"), "git-query-fixture");
          await fsPromises.mkdir(gitRoot);
          await runGit(gitRoot, ["init", "--quiet", "--initial-branch=main"]);
          const relative = `${"Unreal_SourceAssets_long_directory/".repeat(8)}asset.json`;
          await fsPromises.mkdir(path.dirname(path.join(gitRoot, relative)), { recursive: true });
          await fsPromises.writeFile(path.join(gitRoot, relative), "fixture\n");
          await runGit(gitRoot, ["add", "--", relative]);
          await fsPromises.writeFile(path.join(gitRoot, "new.txt"), "fixture\n");
          const changes = await gitChanges(gitRoot);
          if (!changes.is_repo || !changes.staged.some(entry => entry.relative_path === relative) || !changes.unstaged.some(entry => entry.relative_path === "new.txt")) {
            throw new Error("Packaged Git failed to read staged and untracked files");
          }
          console.log("[electron-smoke] MULTIAGENT_PACKAGED_GIT_QUERY_OK");
        }
        // Production starts the shared browser broker before an AI CLI so its
        // MCP handshake cannot race startup. Exercise the Remote frame bridge
        // in that same order, independently of the PTY smoke below.
        const browserStatus = await handleRemoteBrowser({
          agentId: id,
          action: "status",
          body: {},
        });
        console.log("[electron-smoke] remote browser status received");
        const browserTabId = browserStatus.tabs?.[0]?.tabId;
        const browserFrame = browserTabId
          ? await handleRemoteBrowser({
              agentId: id,
              action: "frame",
              body: { tabId: browserTabId, quality: 45, maxWidth: 640, maxHeight: 480 },
            })
          : null;
        if (
          !browserStatus.ok ||
          !browserTabId ||
          !browserFrame?.ok ||
          !Buffer.isBuffer(browserFrame.data) ||
          browserFrame.data.length < 100 ||
          browserFrame.sourceWidth < 320 ||
          browserFrame.sourceHeight < 320
        ) {
          throw new Error("Remote browser frame validation failed");
        }
        console.log("[electron-smoke] MULTIAGENT_REMOTE_BROWSER_BRIDGE_OK");
        const browserHubBridgeOk = await initialWindow.webContents.executeJavaScript(`
          (async () => {
            const catalog = await window.multiAgentElectron.invoke("document_browser_list", {});
            const tab = catalog?.tabs?.find((candidate) => candidate.browserId === ${JSON.stringify(browserTabId)});
            if (!tab) return false;
            const attached = await window.multiAgentElectron.invoke("document_browser_attach", {
              browserId: tab.browserId
            });
            return attached?.browserId === tab.browserId;
          })()
        `);
        if (!browserHubBridgeOk) {
          throw new Error("Browser Hub bridge validation failed");
        }
        console.log("[electron-smoke] MULTIAGENT_BROWSER_HUB_BRIDGE_OK");
        const { verifyBrowserSettings } = await import("./services/browser-settings-smoke.mjs");
        await verifyBrowserSettings(initialWindow, documentBrowserWindows, handleBrowserIntegration);
        const { verifySavedCommands } = await import("./services/saved-commands-smoke.mjs");
        await verifySavedCommands(initialWindow);
        const defaultsBridgeOk = await initialWindow.webContents.executeJavaScript(`
          (async () => {
            const codex = await window.multiAgentElectron.invoke("get_model_defaults", { provider: "codex" });
            const claude = await window.multiAgentElectron.invoke("get_model_defaults", { provider: "claude" });
            let rejected = false;
            try { await window.multiAgentElectron.invoke("get_model_defaults", { provider: "shell" }); }
            catch { rejected = true; }
            return rejected && codex?.settings?.model === "gpt-6.1-sol" && codex.settings.effort === "xhigh"
              && codex.settings.serviceTier === "default" && claude?.settings?.model === "sonnet"
              && claude.settings.effort === "medium" && !Object.hasOwn(claude.settings, "serviceTier");
          })()
        `);
        if (!defaultsBridgeOk) throw new Error("Model defaults IPC validation failed");
        console.log("[electron-smoke] ACEDIA_MODEL_DEFAULTS_BRIDGE_OK");
        const { verifyNotificationPolicy } = await import("./services/notification-policy-smoke.mjs");
        await verifyNotificationPolicy(initialWindow, powerPolicy);
        const { verifyIdleSessions } = await import("./services/idle-session-smoke.mjs");
        await verifyIdleSessions(initialWindow, {ptys,hooks:monitorHooks,transcripts:agentTranscripts,accounts:codexAccounts});
        const { verifyAccountManagement } = await import("./services/account-management-smoke.mjs");
        await verifyAccountManagement(initialWindow, { ptys, stores: { codex: codexAccounts, claude: claudeAccounts }, bindings: accountBindings });
        const documentBrowserReuseOk = await initialWindow.webContents.executeJavaScript(`
          (async () => {
            const args = {
              folder: ${JSON.stringify(appRoot)},
              relativePath: "electron/services/browser-form-fixture.html",
              sourceTabId: "doc:electron-smoke:electron/services/browser-form-fixture.html"
            };
            let resolveClosed;
            const closedEvent = new Promise((resolve) => { resolveClosed = resolve; });
            const unlisten = window.multiAgentElectron.onEvent(
              "document-browser:catalog-updated",
              (payload) => {
                if (payload?.closedSourceTabId === args.sourceTabId) resolveClosed(payload);
              }
            );
            const first = await window.multiAgentElectron.invoke("document_browser_open", args);
            const second = await window.multiAgentElectron.invoke("document_browser_open", args);
            const catalog = await window.multiAgentElectron.invoke("document_browser_list", {});
            const matches = catalog?.tabs?.filter(
              (candidate) => candidate.relativePath === args.relativePath
            ) ?? [];
            const reused = first?.browserId && first.browserId === second?.browserId && matches.length === 1;
            if (first?.browserId) {
              await window.multiAgentElectron.invoke("document_browser_hub_close", {
                browserId: first.browserId
              });
            }
            const closed = await Promise.race([
              closedEvent,
              new Promise((resolve) => setTimeout(() => resolve(null), 1000))
            ]);
            unlisten();
            return Boolean(
              reused &&
              closed?.closedBrowserId === first.browserId &&
              closed?.closedSourceTabId === args.sourceTabId
            );
          })()
        `);
        if (!documentBrowserReuseOk) {
          throw new Error("Document browser reuse validation failed");
        }
        console.log("[electron-smoke] MULTIAGENT_DOCUMENT_BROWSER_REUSE_OK");
        await initialWindow.webContents.executeJavaScript(`
          new Promise(async (resolve, reject) => {
            const id = ${JSON.stringify(id)};
            const marker = ${JSON.stringify(marker)};
            let output = "";
            const timeout = setTimeout(
              () => reject(new Error("bridge PTY timeout; output=" + JSON.stringify(output.slice(-500)))),
              8000
            );
            const unlisten = window.multiAgentElectron.onEvent("pty:data", (payload) => {
              if (payload?.id !== id) return;
              output += payload.data ?? "";
              if (!output.includes(marker)) return;
              clearTimeout(timeout);
              unlisten();
              window.multiAgentElectron.invoke("kill_pty", { id }).finally(() => resolve(true));
            });
            try {
              await window.multiAgentElectron.invoke("spawn_pty", {
                id,
                shell: null,
                cwd: ${JSON.stringify(os.homedir())},
                initCommand: null,
                aiToolId: "shell",
                ssh: null,
                cols: 80,
                rows: 24
              });
              const replay = await window.multiAgentElectron.invoke("attach_terminal", {
                id,
                afterSequence: 0
              });
              output += replay?.data ?? "";
              await window.multiAgentElectron.invoke("write_pty", {
                id,
                data: "echo " + marker + "\\r"
              });
            } catch (error) {
              clearTimeout(timeout);
              unlisten();
              reject(error);
            }
          })
        `);
        console.log(`[electron-smoke] ${marker}`);
        const integrationHeaders = {
          authorization: `Bearer ${hookService.token}`,
        };
        const integrationBase = `http://127.0.0.1:${hookService.port}/integration/v1`;
        const healthResponse = await fetch(`${integrationBase}/health`, {
          headers: integrationHeaders,
          signal: AbortSignal.timeout(2_000),
        });
        const sessionsResponse = await fetch(`${integrationBase}/sessions`, {
          headers: integrationHeaders,
          signal: AbortSignal.timeout(2_000),
        });
        const integrationState = await sessionsResponse.json();
        if (
          !healthResponse.ok ||
          !sessionsResponse.ok ||
          integrationState.schemaVersion !== 1 ||
          !Array.isArray(integrationState.sessions)
        ) {
          throw new Error("MiraControl integration endpoint validation failed");
        }
        console.log("[electron-smoke] MULTIAGENT_MIRACONTROL_BRIDGE_OK");
        closeEverything();
      } catch (error) {
        console.error("[electron-smoke] bridge failed", error);
        forceClosing = true;
        for (const ptyId of [...ptys.keys()]) closePty(ptyId);
        app.exit(1);
      }
    };
    initialWindow.webContents.once("did-finish-load", runBridgeSmoke);
    if (!initialWindow.webContents.isLoadingMainFrame()) {
      initialWindow.webContents.removeListener("did-finish-load", runBridgeSmoke);
      void runBridgeSmoke();
    }
  }
  if (securitySmoke) {
    initialWindow.webContents.once("did-finish-load", async () => {
      const original = initialWindow.webContents.getURL();
      await initialWindow.webContents.executeJavaScript(
        `location.href = "data:text/html,<h1>untrusted</h1>"; true`
      );
      setTimeout(async () => {
        const current = initialWindow.webContents.getURL();
        const bridgePresent = await initialWindow.webContents
          .executeJavaScript("Boolean(window.multiAgentElectron)")
          .catch(() => false);
        if (current === original && bridgePresent) {
          console.log("[electron-smoke] MULTIAGENT_ELECTRON_SECURITY_OK");
          closeEverything();
        } else {
          console.error(`[electron-smoke] security failure original=${original} current=${current} bridge=${bridgePresent}`);
          app.exit(1);
        }
      }, 300);
    });
  }
});
