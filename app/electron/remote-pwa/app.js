import { createDictation } from './dictation.js';
import { remotePath, remoteLocalPath, REMOTE_BASE_PATH } from './base-path.js';
import { renderMarkdownBlocks } from './markdown-blocks.js';
import { createWorkspaceReview, reviewEntries } from './workspace-shell.js';
import { createHostingView } from './hosting.js';
import { createImageZoom } from './image-zoom.js';
import { createImageAnnotation } from './image-annotation.js';
import { createSessionModelEditor } from './session-model.js';
import { createSessionNotes } from './session-notes.js';
import { createAccountPoolView } from './account-pool.js';
import { requestClaudeAccounts } from './claude-accounts.js';
import { createSessionUsageView } from './usage-sessions.js';
import { createTaskFlowView, taskDelegationRequest } from './task-flow.js';
import { t, getLanguage, setLanguage, bindShellTranslations, monthLabel, bucketLabel } from "./i18n.js";
import { submissionId, requestJson, LatestRequest } from "./requests.js";
import { text, make, copyText } from "./dom.js";
import { escapeHtml, cleanChatFilePath, isAbsoluteChatFilePath, chatFileKind, localHostingUrl, inlineMd, mdToHtml } from "./chat-markup.js";
import { providerLogo, screenColor, searchText, reconcileChat } from './workspace-ui.js';
import { buildSessionFamilies, normalizeChildSessionVisibility, createSessionIndex } from './session-tree.js';
import { createChatRequests } from './chat-requests.js';
import { createQueueInputGate } from './queue-delivery.js';
import { filesForTurn, renderStoredImages } from './chat-files.js';
import { renderChatUser, renderAssistantTurn } from "./chat-render.js";
import { loadVideoPreview, cancelVideoPreview } from './video-preview.js';
import { mergeChatPages, rawChatKey } from "./chat-history.js";
import { CHAT_TURNS_PER_PAGE, CHAT_CACHED_TURNS, CHAT_CACHED_SESSIONS, selectChatTurns, touchChatCache } from './chat-pagination.js';
import { parseChatPrompt, promptSignature, questionDetails as parseQuestionDetails } from "./chat-prompt.js";
import { questionForm } from './question-form.js';
import { isSleepingSession, matchesSessionWorkFilter, normalizeSessionFilter as lifecycleFilter, sessionFilterCounts, resolveSessionWorkStatus, childSessionVisibilityState } from "./session-state.js";
import { MAX_REMOTE_ATTACHMENTS as MAX_ATTACHMENTS, REMOTE_ATTACHMENT_ACCEPT, remoteAttachmentType, remoteAttachmentMaxBytes, remoteAttachmentMessage, remoteAttachmentIsText, remoteAttachmentSizeError, remoteTextAttachmentExtension, remoteImageTag, replaceRemoteImageTags, shouldAttachPastedText } from "./attachments.js";

bindShellTranslations(document);

const $ = (selector) => document.querySelector(selector);

const ui = {
  appShell: $(".app-shell"),
  chatButton: $("#chatButton"),
  sessionDocumentsButton: $("#sessionDocumentsButton"),
  workspaceFolder: $("#workspaceFolder"),
  documentRawButton: $("#documentRawButton"),
  documentSource: $("#documentSource"),
  documentScope: $("#documentScope"),
  connection: $("#connection"),
  updated: $("#updated"),
  workingCount: $("#workingCount"),
  questionCount: $("#questionCount"),
  doneCount: $("#doneCount"),
  idleCount: $("#idleCount"),
  offlineCount: $("#offlineCount"),
  totalCount: $("#totalCount"),
  summaryGrid: $("#summaryGrid"),
  navigationPane: $("#navigationPane"),
  sidebarToggle: $("#sidebarToggle"),
  sidebarBackdrop: $("#sidebarBackdrop"),
  overviewButton: $("#overviewButton"),
  documentsButton: $("#documentsButton"),
  hostingButton: $("#hostingButton"),
  hostingView: $("#hostingView"),
  mobileHostingButton: $("#mobileHostingButton"),
  documentProjectCount: $("#documentProjectCount"),
  usageButton: $("#usageButton"),
  usageProviderCount: $("#usageProviderCount"),
  searchInput: $("#searchInput"),
  screensSection: $("#screensSection"),
  screenCount: $("#screenCount"),
  screenList: $("#screenList"),
  visibleSessionCount: $("#visibleSessionCount"),
  newSessionButton: $("#newSessionButton"),
  filters: $("#filters"),
  childSessionVisibility: $("#childSessionVisibility"),
  sessionList: $("#sessionList"),
  emptyState: $("#emptyState"),
  emptySessionMessage: $("#emptySessionMessage"),
  resetSessionFilter: $("#resetSessionFilter"),
  monitorView: $("#monitorView"),
  monitorTitle: $("#monitorTitle"),
  monitorMeta: $("#monitorMeta"),
  monitorBoard: $("#monitorBoard"),
  screenView: $("#screenView"),
  screenTitle: $("#screenTitle"),
  screenMeta: $("#screenMeta"),
  screenPaneTabs: $("#screenPaneTabs"),
  screenLayout: $("#screenLayout"),
  screenOpenSession: $("#screenOpenSession"),
  documentsView: $("#documentsView"),
  documentSidebar: $("#documentSidebar"),
  documentSidebarToggle: $("#documentSidebarToggle"),
  documentSidebarClose: $("#documentSidebarClose"),
  documentSidebarBackdrop: $("#documentSidebarBackdrop"),
  documentProjectSelect: $("#documentProjectSelect"),
  documentSearchInput: $("#documentSearchInput"),
  refreshDocumentsButton: $("#refreshDocumentsButton"),
  documentListTitle: $("#documentListTitle"),
  documentListCount: $("#documentListCount"),
  documentList: $("#documentList"),
  documentContextMenu: $("#documentContextMenu"),
  documentPathDialog: $("#documentPathDialog"),
  documentPathClose: $("#documentPathClose"),
  documentRelativePath: $("#documentRelativePath"),
  documentAbsolutePath: $("#documentAbsolutePath"),
  documentCopyRelative: $("#documentCopyRelative"),
  documentCopyAbsolute: $("#documentCopyAbsolute"),
  documentEmptyState: $("#documentEmptyState"),
  documentName: $("#documentName"),
  documentPath: $("#documentPath"),
  documentKind: $("#documentKind"),
  documentDownloadButton: $("#documentDownloadButton"),
  documentMessage: $("#documentMessage"),
  documentMarkdown: $("#documentMarkdown"),
  documentHtmlLaunch: $("#documentHtmlLaunch"),
  documentOpenHtmlButton: $("#documentOpenHtmlButton"),
  filePreviewOverlay: $("#filePreviewOverlay"),
  filePreviewTitle: $("#filePreviewTitle"),
  filePreviewPath: $("#filePreviewPath"),
  filePreviewKind: $("#filePreviewKind"),
  filePreviewDownload: $("#filePreviewDownload"),
  filePreviewClose: $("#filePreviewClose"),
  filePreviewMessage: $("#filePreviewMessage"),
  filePreviewOpen: $("#filePreviewOpen"),
  filePreviewMarkdown: $("#filePreviewMarkdown"),
  filePreviewImageWrap: $("#filePreviewImageWrap"),
  filePreviewVideo: $("#filePreviewVideo"),
  filePreviewImage: $("#filePreviewImage"),
  sessionEditorOverlay: $("#sessionEditorOverlay"),
  sessionEditorForm: $("#sessionEditorForm"),
  sessionEditorTitle: $("#sessionEditorTitle"),
  sessionEditorClose: $("#sessionEditorClose"),
  sessionEditorProjectField: $("#sessionEditorProjectField"),
  sessionEditorProject: $("#sessionEditorProject"),
  sessionEditorName: $("#sessionEditorName"),
  sessionEditorToolField: $("#sessionEditorToolField"),
  sessionEditorTool: $("#sessionEditorTool"),
  sessionEditorPoolField: $("#sessionEditorPoolField"),
  sessionEditorPool: $("#sessionEditorPool"),
  sessionEditorClaudeField: $("#sessionEditorClaudeField"),
  sessionEditorClaude: $("#sessionEditorClaude"),
  sessionEditorDangerousField: $("#sessionEditorDangerousField"),
  sessionEditorDangerous: $("#sessionEditorDangerous"),
  sessionEditorMessage: $("#sessionEditorMessage"),
  sessionEditorCancel: $("#sessionEditorCancel"),
  sessionEditorSubmit: $("#sessionEditorSubmit"),
  usageView: $("#usageView"),
  refreshUsageButton: $("#refreshUsageButton"),
  usageTokenEvents: $("#usageTokenEvents"),
  usageTotalTokens: $("#usageTotalTokens"),
  usageInputTokens: $("#usageInputTokens"),
  usageOutputTokens: $("#usageOutputTokens"),
  usageCacheReadTokens: $("#usageCacheReadTokens"),
  usageCacheWriteTokens: $("#usageCacheWriteTokens"),
  usageReasoningTokens: $("#usageReasoningTokens"),
  usageHistoryMode: $("#usageHistoryMode"),
  usageHistoryTitle: $("#usageHistoryTitle"),
  usageHistoryDescription: $("#usageHistoryDescription"),
  usagePreviousPeriod: $("#usagePreviousPeriod"),
  usageYearSelect: $("#usageYearSelect"),
  usageMonthSelect: $("#usageMonthSelect"),
  usageWeekSelect: $("#usageWeekSelect"),
  usageCurrentPeriod: $("#usageCurrentPeriod"),
  usageNextPeriod: $("#usageNextPeriod"),
  usageHistoryRange: $("#usageHistoryRange"),
  usageHistoryQuick: $("#usageHistoryQuick"),
  usageSelectedLabel: $("#usageSelectedLabel"),
  usageSelectedTotal: $("#usageSelectedTotal"),
  usageSelectedMeta: $("#usageSelectedMeta"),
  usageComparisonLabel: $("#usageComparisonLabel"),
  usageComparisonValue: $("#usageComparisonValue"),
  usageComparisonMeta: $("#usageComparisonMeta"),
  usageAverageLabel: $("#usageAverageLabel"),
  usageAverageValue: $("#usageAverageValue"),
  usageAverageMeta: $("#usageAverageMeta"),
  usagePeakLabel: $("#usagePeakLabel"),
  usagePeakValue: $("#usagePeakValue"),
  usagePeakMeta: $("#usagePeakMeta"),
  usageChartTitle: $("#usageChartTitle"),
  usageChartDescription: $("#usageChartDescription"),
  usageChart: $("#usageChart"),
  usageChartSummary: $("#usageChartSummary"),
  usageChartEmpty: $("#usageChartEmpty"),
  usageBreakdownTitle: $("#usageBreakdownTitle"),
  usageRemainingSummary: $("#usageRemainingSummary"),
  usageProviderSummary: $("#usageProviderSummary"),
  usageUpdatedSummary: $("#usageUpdatedSummary"),
  usageMessage: $("#usageMessage"),
  usageProviderGrid: $("#usageProviderGrid"),
  sessionView: $("#sessionView"),
  detailStatus: $("#detailStatus"),
  detailName: $("#detailName"),
  detailMeta: $("#detailMeta"),
  detailFamily: $("#detailFamily"),
  renameSessionButton: $("#renameSessionButton"),
  sessionNotifications: $("#sessionNotifications"),
  sessionNavButton: $("#sessionNavButton"),
  sessionToolsToggle: $("#sessionToolsToggle"),
  sessionTools: $("#sessionTools"),
  backToScreenButton: $("#backToScreenButton"),
  chatPrompt: $("#chatPrompt"),
  questionPanel: $("#questionPanel"),
  questionText: $("#questionText"),
  questionOptions: $("#questionOptions"),
  focusAnswerButton: $("#focusAnswerButton"),
  promptPanel: $("#promptPanel"),
  promptText: $("#promptText"),
  sessionRetryNote: $("#sessionRetryNote"),
  outputText: $("#outputText"),
  sessionOffline: $("#sessionOffline"),
  restartSessionButton: $("#restartSessionButton"),
  sessionMode: $("#sessionMode"),
  chatView: $("#chatView"),
  outputPanel: $("#outputPanel"),
  terminalMount: $("#terminalMount"),
  terminalLive: $("#terminalLive"),
  terminalFollowButton: $("#terminalFollowButton"),
  copyOutputButton: $("#copyOutputButton"),
  browserPanel: $("#browserPanel"),
  browserBackButton: $("#browserBackButton"),
  browserForwardButton: $("#browserForwardButton"),
  browserReloadButton: $("#browserReloadButton"),
  browserNewTabButton: $("#browserNewTabButton"),
  browserTabSelect: $("#browserTabSelect"),
  browserAddressForm: $("#browserAddressForm"),
  browserAddressInput: $("#browserAddressInput"),
  browserViewport: $("#browserViewport"),
  browserFrame: $("#browserFrame"),
  browserMessage: $("#browserMessage"),
  browserInputForm: $("#browserInputForm"),
  browserTextInput: $("#browserTextInput"),
  composerForm: $("#composerForm"),
  composerQueue: $("#composerQueue"),
  composerAc: $("#composerAc"),
  composerAttachments: $("#composerAttachments"),
  attachmentButton: $("#attachmentButton"),
  attachmentInput: $("#attachmentInput"),
  messageInput: $("#messageInput"),
  composerSettingsSlot: $("#composerSettingsSlot"),
  composerSettings: $("#composerSettings"),
  sendButton: $("#sendButton"),
  refreshButton: $("#refreshButton"),
  installButton: $("#installButton"),
  androidDownloadButton: $("#androidDownloadButton"),
  apkCompatibilityNote: $("#apkCompatibilityNote"),
  notifyButton: $("#notifyButton"),
  logoutButton: $("#logoutButton"),
  mobileMonitorButton: $("#mobileMonitorButton"),
  mobileSessionsButton: $("#mobileSessionsButton"),
  mobileDocumentsButton: $("#mobileDocumentsButton"),
  mobileUsageButton: $("#mobileUsageButton"),
  toast: $("#toast"),
};

const STATUS = {
  working: { get label() { return t("작업 중"); }, rank: 0 },
  background: { get label() { return t('백그라운드 대기'); }, rank: 0 },
  attention: { get label() { return t("답변 필요"); }, rank: 1 },
  question: { get label() { return t("질문 · 답변 대기"); }, rank: 1 },
  recovering: { get label() { return t("복구 중"); }, rank: 2 },
  starting: { get label() { return t("시작 중"); }, rank: 2 },
  done: { get label() { return t("완료"); }, rank: 3 },
  idle: { get label() { return t("대기"); }, rank: 4 },
  sleeping: { get label() { return t("Sleeping"); }, rank: 5 },
  offline: { get label() { return t("비활성"); }, rank: 5 },
};
const STATUS_ORDER = Object.keys(STATUS);
const normalizeSessionFilter = value => value === 'favorites' ? value : lifecycleFilter(value);
const favoriteIds = new Set();
const pendingFavorites = new Set();
let favoriteRevision = -1;
function applyFavorites(value) {
  if (!Array.isArray(value?.ids) || value.revision < favoriteRevision) return;
  favoriteRevision = value.revision;
  favoriteIds.clear();
  for (const id of value.ids) favoriteIds.add(id);
}
async function toggleSessionFavorite(id) {
  if (pendingFavorites.has(id)) return;
  const favorite = !favoriteIds.has(id);
  pendingFavorites.add(id);
  try {
    const response = await fetch(remotePath('/api/session/favorite'), {
      method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ id, favorite }),
    });
    if (!response.ok) throw Error('Favorite update failed');
    const result = await response.json();
    if (result.revision >= favoriteRevision) {
      favoriteRevision = result.revision;
      if (favorite) favoriteIds.add(id); else favoriteIds.delete(id);
    }
  } catch { showToast(t('즐겨찾기를 저장하지 못했습니다.')); }
  finally {
    pendingFavorites.delete(id);
    renderNavigation();
    if (selection.type === 'monitor') renderMonitor();
  }
}
const FILTER_LABELS = { get favorites() { return t('즐겨찾기'); }, get all() { return t("전체 세션"); }, get active() { return t("활성 세션"); }, get sleeping() { return t("휴면 세션"); } };
const SESSION_FILTER_KEY = "multiagent.remote.sessionFilter.v1";
const CHILD_SESSION_VISIBILITY_KEY = 'multiagent.remote.childSessionVisibility.v1';

function loadChildSessionVisibility() {
  try { return normalizeChildSessionVisibility(JSON.parse(localStorage.getItem(CHILD_SESSION_VISIBILITY_KEY))); }
  catch { return normalizeChildSessionVisibility(null); }
}
let childSessionVisibility = loadChildSessionVisibility();

function isChildSessionVisible(agent) {
  return childSessionVisibility[childSessionVisibilityState(agent)] !== false;
}

function syncChildSessionVisibility() {
  ui.childSessionVisibility.hidden = activeFilter === 'favorites';
  for (const button of ui.childSessionVisibility.querySelectorAll('[data-child-visibility]')) {
    button.hidden = activeFilter === 'active' && button.dataset.childVisibility === 'idle';
    const shown = childSessionVisibility[button.dataset.childVisibility] !== false;
    button.setAttribute('aria-pressed', String(shown));
    button.title = t(shown ? '{0} 자식 세션 숨기기' : '{0} 자식 세션 보기', [button.textContent]);
    button.setAttribute('aria-label', button.title);
  }
  ui.childSessionVisibility.setAttribute('aria-label', t('자식 세션 표시'));
}

function bindChildSessionVisibility() {
  ui.childSessionVisibility.addEventListener('click', event => {
    const button = event.target.closest('[data-child-visibility]');
    if (!button || !Object.hasOwn(childSessionVisibility, button.dataset.childVisibility)) return;
    const key = button.dataset.childVisibility;
    childSessionVisibility[key] = !childSessionVisibility[key];
    try { localStorage.setItem(CHILD_SESSION_VISIBILITY_KEY, JSON.stringify(childSessionVisibility)); } catch {}
    renderNavigation();
  });
}

function storedList(key) { try { const value = JSON.parse(localStorage.getItem(key) || '[]'); return Array.isArray(value) ? value.slice(-500) : []; } catch { return []; } }
function launchPreferences() { try { const value = JSON.parse(localStorage.getItem(launchPreferenceKey) || '{}'); return value && typeof value === 'object' ? value : {}; } catch { return {}; } }
const projectFolds = new Set(storedList('multiagent.remote.projectFolds.v1').filter(id => typeof id === 'string'));
const sessionFamilyFolds = new Set(storedList('multiagent.remote.sessionFamilyFolds.v1').filter(id => typeof id === 'string'));
let sessionFamilyRevealKey = '';
let sessionFamilyTrailKey = '';
const rememberSessionFamilyFolds = () => { try { localStorage.setItem('multiagent.remote.sessionFamilyFolds.v1', JSON.stringify([...sessionFamilyFolds])); } catch {} };
const completedUnread = new Map(storedList('multiagent.remote.completedUnread.v1').filter(row => Array.isArray(row) && row.length === 2));
const completionSeen = new Map(storedList('multiagent.remote.completionSeen.v1').filter(row => Array.isArray(row) && row.length === 2));
const deliveryModes = new Map();
const launchPreferenceKey = 'multiagent.remote.launchPreferences.v1';
const rememberCompletion = () => { try { localStorage.setItem('multiagent.remote.completedUnread.v1', JSON.stringify([...completedUnread].slice(-500))); localStorage.setItem('multiagent.remote.completionSeen.v1', JSON.stringify([...completionSeen].slice(-500))); } catch {} };
function acknowledgeCompletion(id) { if (completedUnread.has(id)) { completionSeen.set(id, completedUnread.get(id)); completedUnread.delete(id); rememberCompletion(); renderNavigation(); } }
let remoteState = { agents: [], view: { projects: [], agents: [], groups: [] } };
const initialUrl = new URL(location.href);
let openLinkedQuestionInChat = initialUrl.searchParams.has('agent');
let routeDepth = Number.isSafeInteger(Number(history.state?.multiagentDepth))
  ? Math.max(0, Number(history.state.multiagentDepth))
  : 0;
function loadSessionFilter(url) {
  if (url.searchParams.has("filter")) return normalizeSessionFilter(url.searchParams.get("filter"));
  try { return normalizeSessionFilter(localStorage.getItem(SESSION_FILTER_KEY)); } catch { return "all"; }
}
let activeFilter = loadSessionFilter(initialUrl);
function selectionFromUrl(url) {
  if (url.searchParams.get('tasks') === '1') return { type: 'tasks', id: null };
  if (url.searchParams.get("hosting") === "1") return { type: "hosting", id: null };
  if (url.searchParams.get("usage") === "1") return { type: "usage", id: null };
  if (url.searchParams.get("docs")) return { type: "documents", id: url.searchParams.get("docs") };
  if (url.searchParams.get("screen")) return { type: "screen", id: url.searchParams.get("screen") };
  if (url.searchParams.get("agent")) return { type: "session", id: url.searchParams.get("agent") };
  return { type: "monitor", id: null };
}
let selection = selectionFromUrl(initialUrl);
let lastViewedSessionId = selection.type === "session" ? selection.id : null;
let documentRaw = false;
const hosting = createHostingView(ui.hostingView);
const taskFlow = createTaskFlowView(document.getElementById('taskFlowView'), {
  api: async (action, body) => {
    const { response, data } = await requestJson('/api/tasks', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action, body }) });
    if (!response.ok) throw Error(data.error || '작업 요청 실패'); return data;
  },
  openSession: id => selectSession(id),
});
const taskButton = document.createElement('button'); taskButton.type = 'button'; taskButton.className = 'overview-button'; taskButton.id = 'taskFlowButton';
const taskButtonCopy = make('span', ''); taskButtonCopy.append(make('strong', '', t('작업 흐름')));
taskButton.append(make('span', 'overview-icon', '⇄'), taskButtonCopy);
ui.hostingButton.after(taskButton);
taskButton.onclick = () => { selection = { type: 'tasks', id: null }; returnScreenId = null; updateUrl({ push: true }); renderNavigation(); renderSelection(); closeSidebar(); };
const taskModes = new Set();
const taskModeButton = document.createElement('button'); taskModeButton.type = 'button'; taskModeButton.className = 'small-button task-mode-button'; taskModeButton.textContent = '작업 분담 꺼짐';
document.querySelector('.composer-settings').append(taskModeButton);
taskModeButton.onclick = () => { if (selection.type !== 'session' || agentMap().get(selection.id)?.aiToolId !== 'codex') return; taskModes.has(selection.id) ? taskModes.delete(selection.id) : taskModes.add(selection.id); updateComposerSendState(); };
const sessionUsageView = createSessionUsageView(document.querySelector('#sessionUsageView'), {
  isPageActive: () => nativePageActive,
  toast: message => showToast(message),
});
const accountPoolView = createAccountPoolView(document.querySelector('#accountPoolView'), {
  onViewChange: view => sessionUsageView.setVisible(view === 'sessions'),
  onChange: () => { if (selection.type === "usage") void loadUsage(false); },
  sessionLabel: (id) => {
    const agent = agentMap().get(id);
    return agent ? `${projectName(agent)} · ${text(agent.name || agent.id)}` : id;
  },
});
let hostingLoaded = false;
let selectedDocumentPath = initialUrl.searchParams.get("file") || null;
let documentSidebarOpen = selection.type === "documents" && !selectedDocumentPath;
let returnScreenId = null;
let mobilePaneId = null;
let deferredInstallPrompt = null;
let firstSnapshot = true;
let pollTimer = null;
let toastTimer = null;
let screenRenderKey = "";
let sessionNavigationStructureKey = "";
const sessionRows = new Map();
const rowState = new WeakMap();
let previousActivity = new Map();
let backgroundPushEnabled = false;
const leafTabSelection = new Map();
const screenDrafts = new Map();
const screenPaneModes = new Map();
const screenChatCache = new Map();
const screenChatLoads = new Map();
const documentLists = new Map();
const documentListLoads = new Map();
const documentExpandedFolders = new Map();
const attachmentDrafts = new Map();
const sessionDrafts = new Map();
const composerRevisions = new Map();
const sendingAgents = new Set();
const pendingSubmissions = new Map();
const uncertainSubmissions = new Set();
const blockedSubmissions = new Set();
const sessionQueues = new Map();
const sessionLastSendAt = new Map();
const sessionQueueErrors = new Map();
let composerAgentId = null;
const voiceButton = $('#voiceButton');
const voiceStatus = $('#voiceStatus');
const mic = createDictation(remotePath('/pwa/voice/dictation-worker.js'), (phase, message) => {
  voiceStatus.hidden = !message;
  voiceStatus.textContent = message;
  voiceButton.setAttribute('aria-pressed', String(phase !== 'idle'));
  voiceButton.title = phase === 'recording' ? '녹음 완료' : phase === 'idle' ? '한국어 음성 입력 · 첫 사용 시 약 80 MB 다운로드' : '받아쓰기 취소';
  voiceButton.setAttribute('aria-label', voiceButton.title);
  updateComposerSendState();
}, text => {
  const input = ui.messageInput;
  const pos = input.selectionEnd;
  const snippet = (pos && !/\s/.test(input.value[pos - 1]) ? ' ' : '') + text + (/^\S/.test(input.value.slice(pos)) ? ' ' : '');
  if (input.value.length + snippet.length > input.maxLength) {
    voiceStatus.hidden = false;
    voiceStatus.textContent = '입력 길이 초과 · 복사해서 사용하세요 — ' + text;
    return;
  }
  input.setRangeText(snippet, pos, pos, 'end');
  input.dispatchEvent(new Event('input', { bubbles: true }));
});
voiceButton.addEventListener('click', () => void mic.toggle());
new ResizeObserver(() => {
  if (mic.busy && !voiceButton.getClientRects().length) mic.cancel();
}).observe(voiceButton);

let nativePageActive = window.__MULTIAGENT_NATIVE_ACTIVE__ !== false;
const remoteBrowser = {
  agentId: "",
  tabs: [],
  activeTabId: "",
  statusAt: 0,
  statusLoading: false,
  frameLoading: false,
  frameTimer: null,
  frameAbort: null,
  frameObjectUrl: "",
  frameWidth: 0,
  frameHeight: 0,
  sourceWidth: 0,
  sourceHeight: 0,
  pointer: null,
};
let documentContent = null;
let documentContentKey = "";
let documentContentLoading = false;
let documentContentError = "";
let documentProjectsRenderKey = "";
let documentListRenderKey = "";
let documentMenuFile = null;
let documentMenuTrigger = null;
let documentPathTrigger = null;
const deletingDocuments = new Set();
const downloadingFiles = new Set();
let filePreviewRequest = 0;
let filePreviewObjectUrl = "";
let filePreviewPreviousFocus = null;
let filePreviewContext = null;
let filePreviewImageAgentId = "";
let htmlPreviewLaunch = null;
let sessionEditorMode = null;
let sessionEditorAgentId = null;
let sessionEditorPoolChoices = [];
let sessionEditorPoolEnabled = false;
let sessionEditorClaudeEnabled = false;
let sessionEditorAccountRequest = 0;
let sessionEditorPreviousFocus = null;
let usageSummary = null;
let usageLoading = false;
let usageRefreshing = false;
let usageError = "";
let usageLoadedAt = 0;
let usageLoadAttempted = false;
const usageNow = new Date();
let usageSelection = {
  mode: "month",
  year: usageNow.getFullYear(),
  month: usageNow.getMonth() + 1,
  week: null,
};
let usageRequestSerial = 0;
let usageQuickRenderKey = "";
let usageRefreshPollTimer = 0;

function pendingQuestionFor(agent, data) {
  if (!agent || ["idle", "exited", "unreachable", "offline", "starting", "recovering"].includes(agent.status)
    || ["cancelled", "canceled", "interrupted", "aborted"].includes(agent.hook?.event)) return null;
  data ||= chatAgent === agent.id ? lastChatData : screenChatCache.get(agent.id)?.data;
  if (data?.sessionId && agent.hook?.session_id && data.sessionId !== agent.hook.session_id) return null;
  return data?.pendingQuestion ?? (agent.hook?.question_id && agent.hook?.event === 'waiting' ? { id: agent.hook.question_id, question: agent.hook.interactive_question } : null);
}

function promptFor(agent, data) {
  if (!agent) return null;
  const pending = pendingQuestionFor(agent, data);
  const raw = pending?.answeredIndices?.length ? JSON.stringify({ questions: parseQuestionDetails(pending.question).questions.filter((_, i) => !pending.answeredIndices.includes(i)).map(q => ({ id: q.id, question: q.text, options: q.options })) }) : pending?.question || agent.hook?.interactive_question;
  return parseChatPrompt(pending ? "attention" : statusOf(agent), raw, agent.hook?.assistant_message, agent.aiToolId);
}

function blockingPrompt(agent, data) { return !pendingQuestionFor(agent, data)?.async && !!promptFor(agent, data); }

function questionDetails(agent) {
  const prompt = promptFor(agent);
  return { text: prompt?.text || "", options: prompt?.options.map(option => option.label) || [] };
}
function questionOf(agent) { return questionDetails(agent).text; }

const promptResponses = new Map();
const questionDrafts = new Map();
function promptKey(agent, prompt, data) {
  data ||= chatAgent === agent.id ? lastChatData : screenChatCache.get(agent.id)?.data;
  return prompt ? `${agent.id}|${agent.hook?.session_id || data?.sessionId || ''}|${pendingQuestionFor(agent, data)?.id || agent.hook?.received_at || agent.hook?.lastTs || ""}|${promptSignature(prompt)}` : "";
}
function refreshPromptViews(agentId) {
  if (selectedAgent()?.id === agentId) renderWaitingPrompt(selectedAgent(), lastChatData);
  const agent = agentMap().get(agentId);
  const cached = screenChatCache.get(agentId);
  if (agent && cached) {
    for (const container of document.querySelectorAll('[data-screen-chat]')) {
      if (container.dataset.screenChat === agentId) renderScreenChat(container, cached.data, agent);
    }
  }
}
async function respondPrompt(agentId, prompt, option, key) {
  const previous = promptResponses.get(agentId);
  if (previous?.key === key && (previous.sending || previous.sent)) return;
  const state = { key, sending: true, sent: false, error: false };
  promptResponses.set(agentId, state);
  refreshPromptViews(agentId);
  const keys = prompt.answerStyle === "arrow"
    ? [...Array(Math.max(0, Number(option.send) - 1)).fill("\x1b[B"), "\r"]
    : [option.send, "\r"];
  try {
    if (prompt.answerStyle === 'codex-approval') {
      const agent = agentMap().get(agentId);
      const data = chatAgent === agentId ? lastChatData : screenChatCache.get(agentId)?.data;
      const pending = pendingQuestionFor(agent, data);
      if (!pending?.id || promptKey(agent, promptFor(agent, data), data) !== key) throw new Error('Approval changed');
      const result = await requestJson('/api/session/answer', { method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ id: agentId, sessionId: data?.sessionId || agent.hook?.session_id,
          questionId: pending.id, approvalChoice: Number(option.send) - 1 }) }, 30000);
      if (!result.response.ok) throw new Error('Approval unavailable');
      state.sent = true; lastChatFetch = { id: null, at: 0 }; return;
    }
    for (const input of keys) {
      const current = agentMap().get(agentId);
      if (!current || promptKey(current, promptFor(current)) !== key) return;
      if (!(await sendRaw(agentId, input))) throw new Error("answer write failed");
      await new Promise(resolve => setTimeout(resolve, 60));
    }
    state.sent = true;
    lastChatFetch = { id: null, at: 0 };
  } catch { state.error = true; }
  finally { state.sending = false; refreshPromptViews(agentId); }
}

function promptCard(agent, prompt, data, openTerminal) {
  const key = promptKey(agent, prompt, data);
  const state = promptResponses.get(agent.id)?.key === key ? promptResponses.get(agent.id) : null;
  const asyncQuestion = pendingQuestionFor(agent, data)?.async === true;
  const card = make("div", `chat-prompt ${prompt.kind}${asyncQuestion ? ' async-question' : ''}`);
  card.classList.toggle('chat-prompt-command', prompt.answerStyle === 'codex-approval');
  card.classList.toggle('has-answer-state', !!(state?.sending || state?.sent || state?.error));
  card.setAttribute("role", "status");
  card.appendChild(make("strong", "chat-prompt-heading", t(prompt.kind === "authentication" ? "Claude 로그인 필요" : prompt.kind === 'permission' ? '승인 필요' : asyncQuestion ? '작업 중 질문' : "답변 대기 중")));
  if (['codex-form','claude-form'].includes(prompt.answerStyle)) {
    let draft = questionDrafts.get(agent.id);
    if (draft?.key !== key) { draft = { key, answers: prompt.questions.map(q => ({ id: q.id, optionIndex: q.options.length ? undefined : null, text: '' })) }; questionDrafts.set(agent.id, draft); }
    card.appendChild(questionForm(prompt.questions, { disabled: !pendingQuestionFor(agent, data)?.id || !!(state?.sending || state?.sent || (state?.error && !state.retryable)), answers: draft.answers,
      onSubmit: async answers => {
        const previous = promptResponses.get(agent.id);
        if (previous?.key === key && (previous.sending || previous.sent)) return;
        const responseState = { key, sending: true, sent: false, error: false };
        promptResponses.set(agent.id, responseState); refreshPromptViews(agent.id);
        try {
          const result = await requestJson('/api/session/answer', { method: 'POST', headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ id: agent.id, sessionId: agent.hook?.session_id || data?.sessionId, questionId: pendingQuestionFor(agent, data)?.id, answers }) }, 30000);
          if (!result.response.ok) {
            responseState.retryable = prompt.answerStyle === 'claude-form' && result.data?.answerNotSent === true;
            throw new Error('Answer unavailable');
          }
          responseState.sent = true; lastChatFetch = { id: null, at: 0 };
        } catch { responseState.error = true; }
        finally {
          responseState.sending = false;
          refreshPromptViews(agent.id);
          if (prompt.answerStyle === 'claude-form' && selectedAgent()?.id === agent.id && chatAgent === agent.id)
            void fetchChat(agent.id);
        }
      } }));
  } else {
    const details = make("div", "chat-prompt-text", prompt.text || t("에이전트가 질문 또는 승인을 기다리고 있습니다. 터미널에서 내용을 확인하고 답변해 주세요."));
    if (prompt.answerStyle === 'codex-approval') {
      const scope = make('div', 'chat-prompt-approval-scope');
      scope.appendChild(make('strong', '', t('반복 승인 범위')));
      scope.appendChild(document.createTextNode('\n' + prompt.options[1].label));
      details.appendChild(scope);
    }
    card.appendChild(details);
  }
  card.appendChild(make("div", "chat-prompt-hint", prompt.kind === "authentication"
    ? t("이 세션의 터미널에서 /login을 실행하고 브라우저에서 로그인해 주세요. 로그인 후 요청을 다시 보내세요.")
    : state?.sent
    ? t("답변을 보냈습니다. 계속 대기하면 터미널에서 확인해 주세요.")
    : prompt.answerStyle === 'codex-approval' ? t('명령과 허용 범위를 검토한 뒤 아래에서 선택해 주세요.')
    : asyncQuestion ? t('작업은 계속 진행 중입니다. 답변을 선택해 보낼 수 있습니다.') : ['codex-form','claude-form'].includes(prompt.answerStyle) ? t('답변을 선택한 뒤 보내기를 누르면 작업이 이어집니다.') : t("답변을 기다리는 상태입니다. 터미널에서 질문에 답하면 작업이 이어집니다.")));
  if (state?.error) {
    const error = make("div", "chat-prompt-error", t(state.retryable
      ? "Claude 질문 화면을 확인하지 못해 입력하지 않았습니다. 선택을 확인하고 다시 보내세요."
      : prompt.answerStyle === 'claude-form'
        ? "답변 접수 여부를 확인할 수 없습니다. 다시 보내기 전에 터미널을 확인하세요."
        : "답변을 보내지 못했습니다. 터미널에서 질문을 확인해 주세요."));
    error.setAttribute("role", "alert");
    card.appendChild(error);
  }
  const options = make("div", "chat-prompt-options");
  for (const [index, option] of prompt.options.entries()) {
    const approval = prompt.answerStyle === 'codex-approval';
    const button = make("button", "chat-prompt-option", approval
      ? t(['이번만 허용', '이 접두어는 다시 묻지 않기', '거절'][index]) : option.label);
    if (approval) button.title = option.label;
    button.type = "button";
    button.disabled = Boolean(state?.sending || state?.sent || state?.error);
    button.addEventListener("click", () => { void respondPrompt(agent.id, prompt, option, key); });
    options.appendChild(button);
  }
  const terminal = make("button", "chat-prompt-option", t(prompt.kind === "authentication" ? "로그인할 터미널 열기" : ['codex-form','claude-form'].includes(prompt.answerStyle) ? '터미널 보기' : "터미널에서 답변"));
  terminal.type = "button";
  terminal.addEventListener("click", openTerminal);
  options.appendChild(terminal);
  card.appendChild(options);
  return card;
}

function renderWaitingPrompt(agent, data) {
  if (!ui.chatPrompt) return;
  const prompt = agent ? promptFor(agent, data) : null;
  ui.chatPrompt.hidden = sessionViewMode !== "chat" || !prompt;
  if (!prompt) {
    if (agent) promptResponses.delete(agent.id);
    ui.chatPrompt.replaceChildren();
    ui.chatPrompt.dataset.renderKey = "";
    return;
  }
  const key = `${getLanguage()}|${promptKey(agent, prompt, data)}|${pendingQuestionFor(agent, data)?.async === true}|${JSON.stringify(promptResponses.get(agent.id) || {})}`;
  if (key !== ui.chatPrompt.dataset.renderKey) {
    const position = captureChatScroll();
    ui.chatPrompt.dataset.renderKey = key;
    ui.chatPrompt.replaceChildren(promptCard(agent, prompt, data, () => setSessionViewMode("term")));
    restoreChatScroll(position);
  }
}

function statusOf(agent) {
  const hookEvent = text(agent?.hook?.event).toLowerCase();
  const rawStatus = resolveSessionWorkStatus(agent);
  if (["exited", "unreachable", "offline"].includes(rawStatus)) return "offline";
  if (["cancelled", "canceled", "interrupted", "aborted"].includes(hookEvent)) return "idle";
  if (rawStatus === "recovering") return "recovering";
  if (rawStatus === "starting") return "starting";
  if (rawStatus === 'background' || hookEvent === 'background-wait') return 'background';
  if (rawStatus === 'question' || hookEvent === 'question' || (hookEvent === 'waiting' && agent.hook?.interactive_question)) return 'question';
  if (["waiting", "question", "blocked", "permission-request"].includes(rawStatus)
    || ["waiting", "question", "blocked", "permission-request"].includes(hookEvent)) return "attention";
  if (rawStatus === "working"
    || ["working", "tool-start", "tool-end"].includes(hookEvent)) return "working";
  if (hookEvent === "done" || rawStatus === "done") return "done";
  if (["running", "idle"].includes(rawStatus)) return "idle";
  return "offline";
}

function displayStatusOf(agent) {
  if (isSleepingSession(agent)) return "sleeping";
  if (["starting", "recovering"].includes(agent?.runtimeStatus)) return agent.runtimeStatus;
  return statusOf(agent);
}

function stripTerminal(value) {
  return String(value ?? "")
    .replace(/\x1b\][^\x07]*(?:\x07|\x1b\\)/g, "")
    .replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, "")
    .replace(/\x1b[()][0-2A-Z]/g, "")
    .replace(/\x1b[@-_]/g, "")
    .replace(/\r/g, "")
    .replace(/[^\x09\x0a\x20-\x7e\u00a0-\uffff]/g, "");
}

function recentOutput(agent, maxLines = 100) {
  const lines = stripTerminal(agent?.output)
    .split("\n")
    .map((line) => line.replace(/[ \t]+$/g, ""));
  while (lines.length > 0 && !lines[lines.length - 1].trim()) lines.pop();
  return lines.slice(-maxLines).join("\n").trim();
}

function outputPreview(agent) {
  const prompt = text(agent?.hook?.prompt);
  if (prompt) return prompt;
  const lines = recentOutput(agent, 8).split("\n").map((line) => line.trim()).filter(Boolean);
  return lines.slice(-2).join(" · ") || t("표시할 최근 내용이 없습니다.");
}

const sessionIndex = createSessionIndex();
function projectMap() {
  return sessionIndex(remoteState).projectMap;
}

function localDocumentProjects() {
  return (remoteState.view?.projects || []).filter((project) => (
    text(project?.id) && text(project?.folder) && !text(project?.sshHostId)
  ));
}

function allAgents() {
  return [...agentMap().values()];
}

function agentMap() {
  return sessionIndex(remoteState).byId;
}

function projectName(agent) {
  return text(agent?.project || projectMap().get(agent?.projectId)?.name) || t("기타");
}

function toolName(agent) {
  return text(agent?.tool || agent?.aiToolId) || "shell";
}

function collectLeaves(node, output = []) {
  if (!node || typeof node !== "object") return output;
  if (node.type === "leaf") {
    output.push(node);
    return output;
  }
  if (node.type === "split" && Array.isArray(node.children)) {
    for (const child of node.children) collectLeaves(child, output);
  }
  return output;
}

function collectAgentIds(node, output = []) {
  for (const leaf of collectLeaves(node)) {
    for (const id of Array.isArray(leaf.tabs) ? leaf.tabs : []) {
      if (!output.includes(id)) output.push(id);
    }
  }
  return output;
}

function activeAgentIdForLeaf(group, leaf) {
  const agentsById = agentMap();
  const knownTabs = (Array.isArray(leaf.tabs) ? leaf.tabs : []).filter((id) => agentsById.has(id));
  const key = `${group.id}:${leaf.id}`;
  const localSelection = leafTabSelection.get(key);
  if (knownTabs.includes(localSelection)) return localSelection;
  const stored = knownTabs.includes(leaf.tabs?.[leaf.activeIndex]) ? leaf.tabs[leaf.activeIndex] : null;
  return stored || knownTabs[0] || null;
}

function screenGroups() {
  const agentsById = agentMap();
  const result = [];
  const groups = Array.isArray(remoteState.view?.groups) ? remoteState.view.groups : [];
  for (const group of groups) {
    if (!group?.id || group.layout?.type !== "split") continue;
    const leaves = collectLeaves(group.layout).filter((leaf) =>
      (leaf.tabs || []).some((id) => agentsById.has(id))
    );
    const memberIds = collectAgentIds(group.layout).filter((id) => agentsById.has(id));
    if (leaves.length < 2 || memberIds.length < 2) continue;
    const number = result.length + 1;
    const paneNames = leaves.map((leaf) => {
      const knownTabs = (leaf.tabs || []).filter((id) => agentsById.has(id));
      const activeId = activeAgentIdForLeaf(group, leaf);
      const activeName = text(agentsById.get(activeId)?.name || activeId || "Empty");
      return knownTabs.length > 1 ? `${activeName}(+${knownTabs.length - 1})` : activeName;
    });
    result.push({ ...group, number, leaves, memberIds, label: paneNames.join(" + ") });
  }
  return result;
}

function sortedAgents() {
  return allAgents().sort((left, right) => {
    const statusDifference = STATUS[displayStatusOf(left)].rank - STATUS[displayStatusOf(right)].rank;
    if (statusDifference !== 0) return statusDifference;
    const projectDifference = projectName(left).localeCompare(projectName(right), getLanguage());
    if (projectDifference !== 0) return projectDifference;
    return text(left.name || left.id).localeCompare(text(right.name || right.id), getLanguage());
  });
}

function matchesQuery(agent, query) {
  if (!query) return true;
  const project = projectMap().get(agent.projectId);
  const folder = remoteState.view?.projectFolders?.find((item) => item.id === project?.projectFolderId);
  return [agent.name, agent.id, projectName(agent), agent.folder, project?.folder, folder?.name, toolName(agent), agent.hook?.prompt]
    .some((value) => searchText(value).includes(searchText(query)));
}

function navigationAgents() {
  return allAgents().filter(agent => !agent.sidebarArchived).sort((left, right) => {
    const projectDifference = projectName(left).localeCompare(projectName(right), getLanguage());
    return projectDifference || text(left.name || left.id).localeCompare(text(right.name || right.id), getLanguage());
  });
}

function sessionFamilyAncestors(agent, catalog = navigationAgents()) {
  const families = buildSessionFamilies([agent], catalog), byId = new Map(families.agents.map(value => [value.id, value]));
  const ancestors = [];
  for (let id = families.parentById.get(agent.id); id; id = families.parentById.get(id)) ancestors.unshift(byId.get(id));
  return ancestors.filter(Boolean);
}

function renderSessionFamilyTrail(agent) {
  if (!ui.detailFamily) return;
  const trail = sessionFamilyAncestors(agent);
  const key = JSON.stringify([getLanguage(), trail.map(parent => [parent.id, parent.name])]);
  if (key === sessionFamilyTrailKey) return;
  sessionFamilyTrailKey = key;
  const fragment = document.createDocumentFragment();
  for (const [index, parent] of trail.entries()) {
    if (index) fragment.append(make('span', 'session-ancestor-separator', '›'));
    const button = make('button', 'session-ancestor-link', parent.name || parent.id);
    button.type = 'button'; button.dataset.ancestorId = parent.id;
    button.title = t('상위 세션 열기: {0}', [parent.name || parent.id]);
    button.addEventListener('click', () => selectSession(parent.id)); fragment.append(button);
  }
  ui.detailFamily.hidden = trail.length === 0;
  ui.detailFamily.setAttribute('aria-label', t('상위 세션'));
  ui.detailFamily.replaceChildren(fragment);
}

function visibleAgents(catalog = navigationAgents()) {
  const query = ui.searchInput.value.trim().toLowerCase();
  return catalog.filter((agent) => {
    const included = activeFilter === 'favorites' ? favoriteIds.has(agent.id) : matchesSessionWorkFilter(agent, activeFilter);
    return included && matchesQuery(agent, query);
  });
}

function setConnection(state, label) {
  ui.connection.dataset.state = state;
  ui.connection.querySelector("span").textContent = label;
}

function showToast(message) {
  if (toastTimer) clearTimeout(toastTimer);
  // Keep upload and delivery feedback clear of the composer, including on mobile.
  const composer = ui.composerForm?.getBoundingClientRect();
  ui.toast.style.bottom = composer?.height && composer.top > 100
    ? `${Math.max(0, window.innerHeight - composer.top) + 8}px` : "";
  ui.toast.textContent = message;
  ui.toast.hidden = false;
  toastTimer = setTimeout(() => { ui.toast.hidden = true; }, 2800);
}

function syncDocumentSidebar() {
  const mobile = isMobile();
  const open = selection.type === "documents" && mobile && documentSidebarOpen;
  if (!open && mobile && ui.documentSidebar.contains(document.activeElement)) {
    ui.documentSidebarToggle.focus({ preventScroll: true });
  }
  ui.documentsView.classList.toggle("document-sidebar-open", open);
  ui.documentSidebarToggle.setAttribute("aria-expanded", String(open));
  ui.documentSidebarToggle.setAttribute("aria-label", open ? t("문서 목록 닫기") : t("문서 목록 열기"));
  ui.documentSidebar.toggleAttribute("inert", mobile && !open);
  ui.documentSidebar.setAttribute("aria-hidden", String(mobile && !open));
}

function setDocumentSidebarOpen(open) {
  documentSidebarOpen = Boolean(open);
  syncDocumentSidebar();
}

function updateUrl({ push = false } = {}) {
  const url = new URL(location.href);
  url.searchParams.delete("agent");
  url.searchParams.delete("screen");
  url.searchParams.delete("docs");
  url.searchParams.delete("file");
  url.searchParams.delete("usage");
  url.searchParams.delete("hosting");
  url.searchParams.delete('tasks');
  if (selection.type === 'tasks') url.searchParams.set('tasks', '1');
  if (selection.type === "hosting") url.searchParams.set("hosting", "1");
  if (selection.type === "session") url.searchParams.set("agent", selection.id);
  if (selection.type === "screen") url.searchParams.set("screen", selection.id);
  if (selection.type === "usage") url.searchParams.set("usage", "1");
  if (selection.type === "documents") {
    url.searchParams.set("docs", selection.id);
    if (selectedDocumentPath) url.searchParams.set("file", selectedDocumentPath);
  }
  if (activeFilter === "all") url.searchParams.delete("filter");
  else url.searchParams.set("filter", activeFilter);
  if (push && url.href !== location.href) {
    routeDepth += 1;
    history.pushState({ multiagent: true, multiagentDepth: routeDepth }, "", url);
  } else {
    history.replaceState({ multiagent: true, multiagentDepth: routeDepth }, "", url);
  }
  if (window.ReactNativeWebView?.postMessage) {
    window.ReactNativeWebView.postMessage(JSON.stringify({
      type: "multiagent:route-state",
      canGoBack: routeDepth > 0,
    }));
  }
}

function setActiveFilter(filter, { updateHistory = true, push = false } = {}) {
  activeFilter = normalizeSessionFilter(filter);
  try { localStorage.setItem(SESSION_FILTER_KEY, activeFilter); } catch {}
  for (const button of ui.filters.querySelectorAll("[data-filter]")) {
    const selected = button.dataset.filter === activeFilter;
    button.classList.toggle("active", selected);
    button.setAttribute("aria-pressed", String(selected));
  }
  for (const card of ui.summaryGrid.querySelectorAll("[data-summary-filter]")) {
    card.classList.toggle("active", card.dataset.summaryFilter === activeFilter);
  }
  if (updateHistory) updateUrl({ push });
}

function renderSummary() {
  const counts = Object.fromEntries(STATUS_ORDER.map((status) => [status, 0]));
  for (const agent of allAgents()) counts[displayStatusOf(agent)] += 1;
  ui.workingCount.textContent = String(counts.working);
  ui.questionCount.textContent = String(counts.attention + counts.question);
  ui.doneCount.textContent = String(counts.done);
  ui.idleCount.textContent = String(counts.idle);
  ui.offlineCount.textContent = String(counts.offline);
  ui.totalCount.textContent = String(allAgents().length);
  ui.documentProjectCount.textContent = String(localDocumentProjects().length);
  if ("setAppBadge" in navigator) {
    const unread = new Set(allAgents().filter(agent => ['attention', 'question'].includes(displayStatusOf(agent)) || completedUnread.has(agent.id)).map(agent => agent.id)).size;
    if (unread > 0) navigator.setAppBadge(unread).catch(() => {});
    else navigator.clearAppBadge?.().catch(() => {});
  }
}

const sessionNotesView = createSessionNotes({ getAgent: id => agentMap().get(id), selectedId: () => selection.type === 'session' ? selection.id : null });
const workspaceReview = createWorkspaceReview({
  mount: document.querySelector('.session-note-workspace'), trigger: document.getElementById('workspaceReviewButton'),
  getEntries: () => reviewEntries(navigationAgents(), completedUnread, displayStatusOf),
  projectName: id => (remoteState.view?.projects || []).find(p => p.id === id)?.name || '',
  openSession: id => selectSession(id), beforeOpen: () => { sessionNotesView.close(); setSessionToolsOpen(false); },
  returnFocus: () => ui.sessionToolsToggle,
});
document.getElementById('sessionNoteButton').addEventListener('click', () => workspaceReview.close());
const sessionModelEditor = createSessionModelEditor({
  note: id => { workspaceReview.close(); sessionNotesView.open(id); },
  getAgent: id => agentMap().get(id),
  selectedId: () => selection.type === "session" ? selection.id : null,
  projectName, statusOf, showToast,
  rename: id => { selectSession(id); openRenameSessionEditor(); }, closeSession: closeRemoteSession,
  restartSession: id => requestSessionActivation(id, { restart: true }),
  refresh: async () => { await fetchState(); },
});

function renderNavigation() {
  sessionModelEditor.update();
  syncChildSessionVisibility();
  const catalog = navigationAgents();
  const counts = sessionFilterCounts(catalog, matchesSessionWorkFilter);
  const byId = new Map(catalog.map(agent => [agent.id, agent]));
  counts.favorites = catalog.reduce((count, agent) => count + Number(favoriteIds.has(agent.id)), 0);
  for (const button of ui.filters.querySelectorAll("[data-filter]")) {
    const filter = button.dataset.filter;
    button.querySelector(".session-filter-count").textContent = String(counts[filter]);
    button.querySelector(".session-filter-label").textContent = filter === "all" ? t("전체")
      : filter === "favorites" ? t("즐겨찾기") : filter === "active" ? getLanguage() === "ko" ? "Active" : t("활성") : t("Sleeping");
    button.setAttribute("aria-label", t("{0} · {1}개 세션", [button.querySelector(".session-filter-label").textContent, counts[filter]]));
  }
  const query = ui.searchInput.value.trim().toLowerCase();
  const groups = screenGroups();
  const screens = groups.filter((screen) => {
    if (!query) return true;
    const members = screen.memberIds.map((id) => byId.get(id)).filter(Boolean);
    return `screen ${screen.number} ${screen.label}`.toLowerCase().includes(query)
      || members.some((agent) => matchesQuery(agent, query));
  });
  ui.screenCount.textContent = String(groups.length);
  if (ui.screensSection) ui.screensSection.hidden = ui.appShell.classList.contains('touch-workspace') || groups.length === 0;
  const screenFragment = document.createDocumentFragment();
  for (const screen of screens) {
    const button = make("button", "screen-row");
    button.type = "button";
    button.classList.toggle("selected", selection.type === "screen" && selection.id === screen.id);
    const rail = make("span", "screen-rail");
    rail.setAttribute("aria-hidden", "true"); rail.style.background = screenColor(screen.number);
    const copy = make("span", "screen-copy");
    copy.append(make("strong", "", `Screen ${screen.number}`), make("small", "", screen.label));
    button.append(rail, copy, make("span", "screen-direction", screen.layout.direction === "v" ? "↕" : "↔"));
    button.addEventListener("click", () => selectScreen(screen.id));
    screenFragment.appendChild(button);
  }
  if (screens.length === 0) screenFragment.appendChild(make("p", "empty-state", query ? t("검색된 Screen이 없습니다.") : t("분할 Screen이 없습니다.")));
  ui.screenList.replaceChildren(screenFragment);

  const visible = visibleAgents(catalog);
  const families = activeFilter === 'favorites' ? buildSessionFamilies(visible, visible)
    : buildSessionFamilies(visible, catalog, { includeDescendants: activeFilter === 'active' && !query,
      showInactiveChildren: true, isChildVisible: agent => !!query
        || (activeFilter === 'active' && matchesSessionWorkFilter(agent, 'active')) || isChildSessionVisible(agent) });
  const agents = families.agents;
  const selected = selection.type === 'session' ? catalog.find(agent => agent.id === selection.id) : null;
  const ancestors = [];
  for (let parent = selected && families.parentById.get(selected.id); parent; parent = families.parentById.get(parent)) ancestors.push(parent);
  const revealKey = JSON.stringify([selected?.id, ancestors]);
  if (revealKey !== sessionFamilyRevealKey) {
    sessionFamilyRevealKey = revealKey;
    let changed = false;
    for (const id of ancestors) changed = sessionFamilyFolds.delete(id) || changed;
    if (changed) rememberSessionFamilyFolds();
    if (selected && projectFolds.delete(selected.projectId)) {
      try { localStorage.setItem('multiagent.remote.projectFolds.v1', JSON.stringify([...projectFolds])); } catch {}
    }
  }
  ui.visibleSessionCount.textContent = String(agents.length);
  const memberships = new Map();
  for (const screen of groups) for (const id of screen.memberIds) memberships.set(id, screen);
  const projects = new Map((remoteState.view?.projects || []).map(project => [project.id, project]));
  for (const agent of agents) if (!projects.has(agent.projectId)) projects.set(agent.projectId, { id: agent.projectId, name: projectName(agent) });
  const structureKey = JSON.stringify([getLanguage(), agents.map(agent => [agent.id, agent.name, agent.projectId, agent.aiToolId, families.parentById.get(agent.id)]), [...projectFolds], [...sessionFamilyFolds], query,
    [...projects.values()].map(project => [project.id, project.name]), [...memberships].map(([id, screen]) => [id, screen.number])]);
  if (structureKey !== sessionNavigationStructureKey) {
    sessionNavigationStructureKey = structureKey;
    const fragment = document.createDocumentFragment();
    sessionRows.clear();
    const sizes = new Map(), roots = new Map();
    for (const { projectId } of agents) sizes.set(projectId, (sizes.get(projectId) || 0) + 1);
    for (const root of families.roots) {
      if (!roots.has(root.projectId)) roots.set(root.projectId, []);
      roots.get(root.projectId).push(root);
    }
    for (const project of projects.values()) {
      const size = sizes.get(project.id);
      if (!size) continue;
      const expanded = !!query || !projectFolds.has(project.id);
      const heading = make('button', 'project-label project-toggle', (expanded ? '▾ ' : '▸ ') + (project.name || t('기타')) + ' · ' + size);
      heading.type = 'button'; heading.dataset.projectId = project.id; heading.setAttribute('aria-expanded', String(expanded));
      heading.addEventListener('click', () => { projectFolds.has(project.id) ? projectFolds.delete(project.id) : projectFolds.add(project.id); try { localStorage.setItem('multiagent.remote.projectFolds.v1', JSON.stringify([...projectFolds])); } catch {} sessionNavigationStructureKey = ''; renderNavigation(); });
      fragment.append(heading);
      if (!expanded) continue;
      const renderFamily = (agent, depth = 0) => {
        const family = make('div', 'session-family'); family.dataset.familyId = agent.id;
        const children = families.children.get(agent.id) || [];
        const expanded = !!query || !sessionFamilyFolds.has(agent.id);
        const row = make('div', 'session-row'); row.dataset.agentId = agent.id;
        sessionRows.set(agent.id, row);
        const copy = make('span', 'session-copy'), metadata = make('span', 'session-meta');
        row.dataset.depth = String(depth);
        if (families.parentById.has(agent.id)) row.dataset.parentId = families.parentById.get(agent.id);
        if (children.length) {
          const toggle = make('button', 'session-family-toggle', expanded ? '▾' : '▸');
          toggle.type = 'button'; toggle.setAttribute('aria-expanded', String(expanded));
          toggle.disabled = !!query;
          toggle.setAttribute('aria-controls', `session-children-${encodeURIComponent(agent.id)}`);
          toggle.setAttribute('aria-label', `${expanded ? t('하위 세션 접기') : t('하위 세션 펼치기')} · ${agent.name || agent.id} · ${children.length}`);
          toggle.title = toggle.getAttribute('aria-label');
          toggle.addEventListener('click', () => {
            sessionFamilyFolds.has(agent.id) ? sessionFamilyFolds.delete(agent.id) : sessionFamilyFolds.add(agent.id);
            rememberSessionFamilyFolds(); renderNavigation();
            [...ui.sessionList.querySelectorAll('.session-row')].find(item => item.dataset.agentId === agent.id)?.querySelector('.session-family-toggle')?.focus({ preventScroll: true });
          });
          metadata.append(toggle);
        }
        const button = make('button', 'session-select'); button.type = 'button';
        const dot = make('span', 'status-dot'); dot.setAttribute('aria-hidden', 'true');
        const title = make('span', 'session-title-line'); title.append(make('strong', ''));
        button.append(title); button.addEventListener('click', () => selectSession(agent.id));
        metadata.append(dot, providerLogo(agent.aiToolId), make('span', 'session-status'));
        if (children.length) { const count = make('span', 'session-family-count', String(children.length)); count.title = t('표시 중인 하위 세션 {0}개', [children.length]); metadata.append(count); }
        metadata.append(make('small', ''));
        const star = make('button', 'session-favorite');
        star.type = 'button';
        star.addEventListener('click', () => { star.disabled = true; rowState.delete(row); void toggleSessionFavorite(agent.id); });
        metadata.append(star);
        const actions = make('span', 'session-row-actions');
        const screen = memberships.get(agent.id);
        if (screen) { row.style.setProperty('--screen-color', screenColor(screen.number)); row.classList.add('has-screen'); actions.append(make('span', 'session-screen-badge', 'S' + screen.number)); }
        const close = make('button', 'session-close', '×'); close.type = 'button'; close.setAttribute('aria-label', t('세션 닫기') + ' · ' + agent.name);
        close.addEventListener('click', () => { void closeRemoteSession(agent.id); }); actions.append(close);
        metadata.append(actions); copy.append(button, metadata); row.append(copy); family.append(row);
        row.addEventListener('click', event => { if (!event.target.closest('button')) selectSession(agent.id); });
        if (children.length) {
          const group = make('div', 'session-family-children');
          group.classList.toggle('is-deep', depth >= 3);
          group.id = `session-children-${encodeURIComponent(agent.id)}`; group.setAttribute('role', 'group');
          group.setAttribute('aria-label', agent.name || agent.id); group.hidden = !expanded;
          if (expanded) for (const child of children) group.append(renderFamily(child, depth + 1));
          family.append(group);
        }
        return family;
      };
      for (const agent of roots.get(project.id) || []) fragment.append(renderFamily(agent));
    }
    ui.sessionList.replaceChildren(fragment);
  }
  for (const agent of agents) {
    const row = sessionRows.get(agent.id); if (!row) continue;
    const status = displayStatusOf(agent), preview = outputPreview(agent) || projectName(agent);
    const selectedRow = selection.type === 'session' && selection.id === agent.id;
    const favorite = favoriteIds.has(agent.id), pending = pendingFavorites.has(agent.id);
    const unread = completedUnread.has(agent.id), background = agent.hook?.background_count;
    const previous = rowState.get(row);
    if (previous && previous.status === status && previous.preview === preview && previous.selectedRow === selectedRow
      && previous.favorite === favorite && previous.pending === pending && previous.unread === unread && previous.background === background) continue;
    rowState.set(row, { status, preview, selectedRow, favorite, pending, unread, background });
    row.dataset.status = status;
    row.classList.toggle('selected', selectedRow);
    row.classList.toggle('unread-completion', unread);
    row.querySelector('.status-dot').className = 'status-dot ' + status;
    const name = text(agent.name || agent.id);
    row.querySelector('.session-copy strong').textContent = name;
    row.querySelector('.session-copy strong').title = name;
    row.querySelector('.session-select').setAttribute('aria-label', name);
    const parent = byId.get(families.parentById.get(agent.id));
    const subtitle = row.querySelector('.session-copy small');
    subtitle.classList.toggle('session-parent', !!parent);
    subtitle.textContent = parent ? `↳ ${parent.name || parent.id}` : preview;
    subtitle.title = parent ? `${t('상위 세션')}: ${parent.name || parent.id}\n${preview}` : preview;
    const statusLabel = row.querySelector('.session-status');
    statusLabel.hidden = status !== 'background' && (completedUnread.has(agent.id) || status === 'done');
    const star = row.querySelector('.session-favorite');
    star.disabled = pending;
    if (star.getAttribute('aria-pressed') !== String(favorite)) {
      star.setAttribute('aria-pressed', String(favorite));
      star.textContent = favorite ? '★' : '☆';
      star.title = t(favorite ? '즐겨찾기 해제' : '즐겨찾기 추가');
      star.setAttribute('aria-label', star.title + ' · ' + name);
    }
    statusLabel.textContent = statusLabel.hidden ? '' : status === 'background' && agent.hook?.background_count
      ? t('백그라운드 {0}개 대기', [agent.hook.background_count]) : STATUS[status].label;
    statusLabel.title = statusLabel.textContent;
  }
  ui.emptyState.hidden = agents.length !== 0;
  ui.emptySessionMessage.textContent = query ? t("조건에 맞는 세션이 없습니다.")
    : activeFilter === "favorites" ? t("즐겨찾기에 추가한 세션이 없습니다.")
    : activeFilter === "sleeping" ? t("휴면 세션이 없습니다.")
    : activeFilter === "active" ? t("활성 세션이 없습니다.") : t("조건에 맞는 세션이 없습니다.");
  ui.resetSessionFilter.hidden = activeFilter === "all" && !query && Object.values(childSessionVisibility).every(Boolean);
  ui.overviewButton.classList.toggle("selected", selection.type === "monitor");
  ui.documentsButton.classList.toggle("selected", selection.type === "documents");
  ui.usageButton.classList.toggle("selected", selection.type === "usage");
  ui.hostingButton.classList.toggle("selected", selection.type === "hosting");
  ui.mobileHostingButton.classList.toggle("active", selection.type === "hosting");
}

function renderMonitor() {
  const statuses = ["all", "favorites"].includes(activeFilter)
    ? STATUS_ORDER
    : activeFilter === "active"
      ? STATUS_ORDER.filter((status) => !["offline", "sleeping"].includes(status))
      : [activeFilter];
  const filterLabel = FILTER_LABELS[activeFilter] || STATUS[activeFilter].label;
  ui.monitorTitle.textContent = filterLabel;
  ui.monitorMeta.textContent = activeFilter === "all"
    ? t("PC에서 실행 중인 작업을 상태별로 확인합니다.")
    : t("{0}만 표시하고 있습니다.", [filterLabel]);
  ui.monitorBoard.dataset.filtered = ["all", "active", "favorites"].includes(activeFilter) ? "false" : "true";
  const fragment = document.createDocumentFragment();
  const lanes = new Map(statuses.map(status => [status, []]));
  for (const agent of visibleAgents(sortedAgents().filter(a => !a.sidebarArchived))) {
    lanes.get(displayStatusOf(agent))?.push(agent);
  }
  for (const [status, agents] of lanes) {
    const lane = make("section", "status-lane");
    lane.dataset.status = status;
    const head = make("div", "lane-head");
    const title = make("span", "lane-title");
    title.append(make("i", ""), make("strong", "", STATUS[status].label));
    head.append(title, make("b", "", String(agents.length)));
    const cards = make("div", "lane-cards");
    for (const agent of agents) {
      const card = make("button", "monitor-card");
      card.type = "button";
      card.append(
        make("strong", "", text(agent.name || agent.id)),
        make("span", "", `${projectName(agent)} · ${toolName(agent)}`),
        make("p", "", outputPreview(agent))
      );
      card.addEventListener("click", () => selectSession(agent.id));
      cards.appendChild(card);
    }
    if (agents.length === 0) cards.appendChild(make("p", "lane-empty", t("해당 세션 없음")));
    lane.append(head, cards);
    fragment.appendChild(lane);
  }
  ui.monitorBoard.replaceChildren(fragment);
}

function selectedScreen() {
  return selection.type === "screen" ? screenGroups().find((screen) => screen.id === selection.id) || null : null;
}

function selectedAgent() {
  return selection.type === "session" ? agentMap().get(selection.id) || null : null;
}

function activeScreenAgentId(screen = selectedScreen()) {
  if (!screen) return null;
  const leaf = screen.leaves.find((candidate) => candidate.id === mobilePaneId) || screen.leaves[0];
  return leaf ? activeAgentIdForLeaf(screen, leaf) : screen.memberIds[0] || null;
}

function updateMobilePaneVisibility() {
  for (const leaf of ui.screenLayout.querySelectorAll(".screen-leaf")) {
    leaf.classList.toggle("mobile-pane-active", leaf.dataset.leafId === mobilePaneId);
  }
}

function renderScreenPaneTabs(screen) {
  if (!screen.leaves.some((leaf) => leaf.id === mobilePaneId)) mobilePaneId = screen.leaves[0]?.id || null;
  const fragment = document.createDocumentFragment();
  for (let index = 0; index < screen.leaves.length; index += 1) {
    const leaf = screen.leaves[index];
    const agentId = activeAgentIdForLeaf(screen, leaf);
    const agent = agentMap().get(agentId);
    const button = make("button", "screen-pane-tab");
    button.type = "button";
    button.classList.toggle("active", leaf.id === mobilePaneId);
    button.textContent = `${index + 1}. ${text(agent?.name || agentId || "Empty")}`;
    button.addEventListener("click", () => {
      mobilePaneId = leaf.id;
      renderScreenPaneTabs(screen);
      updateMobilePaneVisibility();
      updateScreenHeader(screen);
      syncTerminal();
      syncScreenChats(screen);
    });
    fragment.appendChild(button);
  }
  ui.screenPaneTabs.replaceChildren(fragment);
}

function screenPaneKey(screen, leaf) {
  return `${screen.id}:${leaf.id}`;
}

function screenPaneMode(screen, leaf) {
  return screenPaneModes.get(screenPaneKey(screen, leaf)) === "chat" ? "chat" : "term";
}

function setScreenPaneMode(screen, leaf, mode) {
  screenPaneModes.set(screenPaneKey(screen, leaf), mode === "chat" ? "chat" : "term");
  screenRenderKey = "";
  renderScreen();
  syncTerminal();
}

function renderLayoutNode(node, screen) {
  if (node?.type === "split") {
    const split = make("div", `screen-split direction-${node.direction === "v" ? "v" : "h"}`);
    for (const child of node.children || []) split.appendChild(renderLayoutNode(child, screen));
    return split;
  }
  const leaf = node || { id: "empty", tabs: [], activeIndex: 0 };
  const agentsById = agentMap();
  const knownTabs = (leaf.tabs || []).filter((id) => agentsById.has(id));
  const activeAgentId = activeAgentIdForLeaf(screen, leaf);
  const activeAgent = agentsById.get(activeAgentId);
  const panel = make("section", "screen-leaf");
  panel.dataset.leafId = leaf.id;
  panel.classList.toggle("mobile-pane-active", leaf.id === mobilePaneId);
  if (!activeAgent) {
    panel.appendChild(make("p", "lane-empty", t("세션을 찾을 수 없습니다.")));
    return panel;
  }
  panel.dataset.screenAgent = activeAgent.id;
  const paneMode = screenPaneMode(screen, leaf);
  panel.dataset.paneMode = paneMode;
  const terminal = make("div", "screen-terminal");
  const head = make("div", "screen-terminal-head");
  const tabs = make("div", "screen-tabs");
  for (const id of knownTabs) {
    const agent = agentsById.get(id);
    const tab = make("button", "screen-tab");
    tab.type = "button";
    tab.dataset.tabAgent = id;
    tab.classList.toggle("active", id === activeAgent.id);
    tab.append(make("span", `status-dot ${displayStatusOf(agent)}`), make("span", "", text(agent.name || id)));
    tab.addEventListener("click", () => {
      leafTabSelection.set(`${screen.id}:${leaf.id}`, id);
      screenRenderKey = "";
      renderScreen();
    });
    tabs.appendChild(tab);
  }
  const actions = make("div", "screen-terminal-actions");
  const modeSwitch = make("div", "screen-pane-mode");
  for (const [mode, label] of [["chat", t("채팅")], ["term", t("터미널")]]) {
    const button = make("button", paneMode === mode ? "active" : "", label);
    button.type = "button";
    button.dataset.screenPaneMode = mode;
    button.title = mode === "chat" ? t("대화로 보기") : t("라이브 터미널로 보기");
    button.addEventListener("click", () => setScreenPaneMode(screen, leaf, mode));
    modeSwitch.appendChild(button);
  }
  const expand = make("button", "expand-session", "↗");
  expand.type = "button";
  expand.title = t("세션 크게 보기");
  expand.addEventListener("click", () => selectSession(activeAgent.id, screen.id));
  actions.append(modeSwitch, expand);
  head.append(tabs, actions);

  const body = make("div", "terminal-body");
  const meta = make("div", "terminal-meta");
  const status = make("span", `status-chip ${displayStatusOf(activeAgent)}`, STATUS[displayStatusOf(activeAgent)].label);
  status.dataset.role = "status";
  const metaText = make("span", "", `${projectName(activeAgent)} · ${toolName(activeAgent)}`);
  metaText.dataset.role = "meta";
  meta.append(status, metaText);
  const question = make("p", "terminal-question", questionOf(activeAgent));
  question.dataset.role = "question";
  question.hidden = !questionOf(activeAgent);
  body.append(meta, question);
  if (paneMode === "chat") {
    const chat = make("div", "screen-chat-view chat-view");
    chat.dataset.screenChat = activeAgent.id;
    chat.appendChild(make("div", "chat-empty", t("대화를 불러오는 중…")));
    body.append(chat);
  } else if (terminalSupported) {
    // syncTerminal() attaches a live xterm to this mount after render.
    const mount = make("div", "screen-terminal-mount");
    mount.dataset.terminalMount = activeAgent.id;
    body.append(mount);
  } else {
    const output = make("pre", "terminal-output", recentOutput(activeAgent, 70) || t("출력 대기 중…"));
    output.dataset.role = "output";
    body.append(output);
  }

  const form = make("form", "screen-composer");
  const input = document.createElement("input");
  input.maxLength = 4000;
  const activeStatus = statusOf(activeAgent);
  const inactiveTerminal = ["offline", "recovering", "starting"].includes(activeStatus) && paneMode === "term";
  input.placeholder = inactiveTerminal
    ? activeStatus === "offline"
      ? t("비활성 세션은 채팅 모드에서 활성화할 수 있습니다")
      : t("세션 초기화가 끝나면 입력할 수 있습니다")
    : t("메시지 또는 답변");
  input.disabled = inactiveTerminal;
  input.value = screenDrafts.get(activeAgent.id) || "";
  input.addEventListener("input", () => screenDrafts.set(activeAgent.id, input.value));
  const send = make("button", "", t("전송"));
  send.type = "submit";
  send.disabled = inactiveTerminal;
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const message = input.value.trim();
    if (!message) return;
    send.disabled = true;
    const latestStatus = statusOf(agentMap().get(activeAgent.id) || activeAgent);
    if (latestStatus === "offline") {
      if (paneMode !== "chat") {
        showToast(t("비활성 세션에는 채팅 모드에서만 메시지를 보낼 수 있습니다."));
        send.disabled = false;
        return;
      }
      const requested = await requestSessionActivation(activeAgent.id, { queuedMessage: true });
      if (!requested || !(await waitForSessionReady(activeAgent.id))) {
        if (requested) showToast(t("세션을 활성화하지 못해 메시지를 전송하지 않았습니다."));
        send.disabled = false;
        return;
      }
    }
    if (["recovering", "starting"].includes(statusOf(agentMap().get(activeAgent.id) || activeAgent))) {
      if (!(await waitForSessionReady(activeAgent.id))) {
        showToast(t("세션 초기화가 끝나지 않아 메시지를 전송하지 않았습니다."));
        send.disabled = false;
        return;
      }
    }
    const replaceDraft = paneMode === "chat" && !["offline", "recovering", "starting"].includes(latestStatus);
    const sent = await sendInput(activeAgent.id, message, { replaceDraft });
    if (sent) {
      input.value = "";
      screenDrafts.delete(activeAgent.id);
    }
    send.disabled = false;
  });
  form.append(input, send);
  terminal.append(head, body, form);
  panel.appendChild(terminal);
  return panel;
}

function screenChatRenderKey(data, agent) {
  const blocks = Array.isArray(data?.blocks) ? data.blocks : [];
  const prompt = promptFor(agent, data);
  return JSON.stringify([
    getLanguage(),
    agent?.id,
    blocks,
    data?.artifacts,
    data?.unsupported ? 1 : 0,
    data?.missing ? 1 : 0,
    data?.error ? 1 : 0,
    statusOf(agent),
    promptKey(agent, prompt, data),
    data?.lifecycle,
    promptResponses.get(agent?.id),
  ]);
}

function capacityRetryLabel(retry) {
  const ko = getLanguage() === 'ko';
  if (retry.status === 'scheduled') {
    const seconds = Math.max(0, Math.ceil((retry.nextRetryAt - Date.now()) / 1000));
    return ko ? `모델 용량 부족 · ${seconds}초 후 같은 모델로 재시도 ${retry.attempt + 1}/${retry.maxAttempts}`
      : `Model at capacity · retry ${retry.attempt + 1}/${retry.maxAttempts} in ${seconds}s with the same model`;
  }
  if (retry.status === 'failed') return ko ? `자동 재시도를 멈췄습니다 (${retry.attempt}/${retry.maxAttempts}). 세션을 확인해 주세요.`
    : `Automatic retries stopped (${retry.attempt}/${retry.maxAttempts}). Check this session.`;
  return ko ? `같은 모델로 이어서 진행 중 · 재시도 ${retry.attempt}/${retry.maxAttempts}`
    : `Continuing with the same model · retry ${retry.attempt}/${retry.maxAttempts}`;
}
function capacityRetryCard(agent) {
  const retry = agent.capacityRetry;
  if (!retry || !['scheduled', 'retrying', 'working', 'failed'].includes(retry.status)) return null;
  const card = make('div', `capacity-retry-notice ${retry.status}`);
  card.setAttribute('role', retry.status === 'failed' ? 'alert' : 'status');
  card.appendChild(make('span', '', capacityRetryLabel(retry)));
  if (retry.status === 'scheduled') {
    const cancel = make('button', '', getLanguage() === 'ko' ? '재시도 취소' : 'Cancel retry');
    cancel.type = 'button'; cancel.addEventListener('click', () => { void cancelSession(agent.id); }); card.appendChild(cancel);
  }
  return card;
}
function updateCapacityRetryCard(container, agent) {
  if (!container || !agent) return;
  const previous = container.querySelector('.capacity-retry-notice');
  const retry = agent.capacityRetry;
  if (!retry || !['scheduled', 'retrying', 'working', 'failed'].includes(retry.status)) { previous?.remove(); return; }
  if (previous?.dataset.agentId === agent.id && previous.dataset.retryStatus === retry.status) {
    previous.querySelector('span').textContent = capacityRetryLabel(retry); return;
  }
  const card = capacityRetryCard(agent);
  card.dataset.agentId = agent.id; card.dataset.retryStatus = retry.status;
  if (previous) previous.replaceWith(card); else container.appendChild(card);
}

function renderScreenChat(container, data, agent) {
  if (!container || !agent) return;
  updateCapacityRetryCard(container, agent);
  const key = screenChatRenderKey(data, agent);
  if (container.dataset.renderKey === key) return;
  container.dataset.renderKey = key;
  const nearBottom = container.scrollHeight - container.scrollTop - container.clientHeight < 80;
  const blocks = Array.isArray(data?.blocks) ? data.blocks : [];
  const fragment = document.createDocumentFragment();

  if (data?.unsupported) {
    fragment.appendChild(make("div", "chat-empty", t("이 세션은 대화 보기를 지원하지 않습니다.")));
  } else if (data?.error) {
    const error = make("div", "chat-error");
    error.append(make("strong", "", t("대화를 불러오지 못했습니다")), make("span", "", t("터미널 보기로 전환하거나 다시 시도해 주세요.")));
    const retry = make("button", "", t("다시 시도"));
    retry.type = "button";
    retry.addEventListener("click", () => {
      screenChatCache.delete(agent.id);
      void loadScreenChat(agent.id, container, true);
    });
    const actions = make("div", "chat-error-actions");
    actions.appendChild(retry);
    error.appendChild(actions);
    fragment.appendChild(error);
  } else if (!blocks.length) {
    fragment.appendChild(make("div", "chat-empty", data?.missing ? t("아직 대화 기록이 없습니다.") : t("대화를 불러오는 중…")));
  } else {
    const ranges = [];
    let index = 0;
    while (index < blocks.length) {
      const block = blocks[index];
      if (block.role === "user" && ['text', 'image'].includes(block.kind)) {
        const start = index; do { index += 1; } while (index < blocks.length && blocks[index].role === 'user' && blocks[index].kind === 'image');
        ranges.push({ user: true, start, end: index });
      } else {
        const start = index;
        do { index += 1; }
        while (index < blocks.length && !(blocks[index].role === "user" && ['text', 'image'].includes(blocks[index].kind)));
        ranges.push({ user: false, start, end: index });
      }
    }
    const visible = ranges.slice(-12);
    if (ranges.length > visible.length) {
      const more = make("button", "chat-more", t("↗ 이전 대화 {0}개 · 크게 보기", [ranges.length - visible.length]));
      more.type = "button";
      more.addEventListener("click", () => selectSession(agent.id, selectedScreen()?.id || null));
      fragment.appendChild(more);
    }
    for (const range of visible) {
      appendConversationTurn(container, fragment, range, blocks, agent, data);
    }
  }

  const retryCard = capacityRetryCard(agent);
  if (retryCard) fragment.appendChild(retryCard);
  const chatStatus = statusOf(agent);
  if (!data?.unsupported && chatStatus === "working" && data?.lifecycle !== "idle" && !blockingPrompt(agent, data)) {
    const thinking = make("div", "chat-thinking");
    const dots = make("span", "chat-thinking-dots");
    dots.append(make("i", ""), make("i", ""), make("i", ""));
    thinking.append(dots, document.createTextNode(t("작업 중…")));
    const stop = make("button", "chat-stop", t("■ 중단"));
    stop.type = "button";
    stop.addEventListener("click", () => { void cancelSession(agent.id); });
    thinking.appendChild(stop);
    fragment.appendChild(thinking);
  } else if (!data?.unsupported && ["recovering", "starting"].includes(chatStatus)) {
    const thinking = make("div", "chat-thinking");
    const dots = make("span", "chat-thinking-dots");
    dots.append(make("i", ""), make("i", ""), make("i", ""));
    thinking.append(
      dots,
      document.createTextNode(chatStatus === "recovering" ? t("세션 복구 중…") : t("세션 시작 중…")),
    );
    fragment.appendChild(thinking);
  }
  const prompt = promptFor(agent, data);
  if (prompt) {
    fragment.appendChild(promptCard(agent, prompt, data, () => { selectSession(agent.id); setSessionViewMode("term"); }));
  } else promptResponses.delete(agent.id);

  reconcileChat(container, fragment);
  if (nearBottom) requestAnimationFrame(() => { container.scrollTop = container.scrollHeight; });
}

async function loadScreenChat(agentId, container, force = false) {
  const agent = agentMap().get(agentId);
  if (!agent || !container?.isConnected || container.dataset.screenChat !== agentId) return;
  const cached = screenChatCache.get(agentId);
  if (cached) renderScreenChat(container, cached.data, agent);
  if (!force && cached && Date.now() - cached.at < 3000) return;
  let pending = screenChatLoads.get(agentId);
  if (!pending) {
    const query = new URLSearchParams({id:agentId,turns:String(CHAT_TURNS_PER_PAGE)});
    if (cached?.data?.conversationId && cached.data.lastSequence) { query.set('conversation',cached.data.conversationId);query.set('after',String(cached.data.lastSequence)); }
    pending = fetch(remotePath(`/api/chat?${query}`), { credentials: "same-origin" })
      .then(async (response) => {
        const data = await response.json().catch(() => ({ blocks: [] }));
        return response.ok ? data : { blocks: [], error: true };
      })
      .catch(() => ({ blocks: [], error: true }))
      .finally(() => screenChatLoads.delete(agentId));
    screenChatLoads.set(agentId, pending);
  }
  let data = await pending;
  if (data.pageMode === 'delta' && data.conversationId === cached?.data?.conversationId) {
    const blocks = selectChatTurns(mergeChatPages(cached.data.blocks || [],data.blocks || []),CHAT_TURNS_PER_PAGE).blocks;
    const sequences = new Set(blocks.map(block => block.sequence));
    data = {...data,blocks,artifacts:[...(cached.data.artifacts||[]),...(data.artifacts||[])].filter(file=>sequences.has(file.sourceSequence))};
  }
  touchChatCache(screenChatCache,agentId,{at:Date.now(),data});
  if (container.isConnected && container.dataset.screenChat === agentId) {
    renderScreenChat(container, data, agentMap().get(agentId));
  }
}

function syncScreenChats(screen = selectedScreen()) {
  if (!screen || selection.type !== "screen") return;
  for (const container of ui.screenLayout.querySelectorAll("[data-screen-chat]")) {
    if (isMobile() && !container.closest(".screen-leaf")?.classList.contains("mobile-pane-active")) continue;
    void loadScreenChat(container.dataset.screenChat, container);
  }
}

function updateScreenHeader(screen) {
  const activeId = activeScreenAgentId(screen);
  ui.screenOpenSession.hidden = !activeId;
  ui.screenOpenSession.dataset.agentId = activeId || "";
}

function updateScreenLive(screen) {
  const agentsById = agentMap();
  for (const panel of ui.screenLayout.querySelectorAll("[data-screen-agent]")) {
    const agent = agentsById.get(panel.dataset.screenAgent);
    if (!agent) continue;
    const status = displayStatusOf(agent);
    const statusNode = panel.querySelector('[data-role="status"]');
    statusNode.className = `status-chip ${status}`;
    statusNode.textContent = STATUS[status].label;
    panel.querySelector('[data-role="meta"]').textContent = `${projectName(agent)} · ${toolName(agent)}`;
    const question = panel.querySelector('[data-role="question"]');
    question.textContent = questionOf(agent);
    question.hidden = !questionOf(agent);
    const output = panel.querySelector('[data-role="output"]');
    if (output) {
      const nextOutput = recentOutput(agent, 70) || t("출력 대기 중…");
      if (output.textContent !== nextOutput) {
        const nearBottom = output.scrollHeight - output.scrollTop - output.clientHeight < 42;
        output.textContent = nextOutput;
        if (nearBottom) requestAnimationFrame(() => { output.scrollTop = output.scrollHeight; });
      }
    }
  }
  for (const tab of ui.screenLayout.querySelectorAll("[data-tab-agent]")) {
    const agent = agentsById.get(tab.dataset.tabAgent);
    const dot = tab.querySelector(".status-dot");
    if (agent && dot) dot.className = `status-dot ${displayStatusOf(agent)}`;
  }
  updateScreenHeader(screen);
  syncScreenChats(screen);
}

function renderScreen() {
  const screen = selectedScreen();
  if (!screen) {
    selectMonitor();
    return;
  }
  ui.screenTitle.textContent = `Screen ${screen.number}`;
  ui.screenMeta.textContent = t("{0}개 패널 · {1}개 세션 · {2}", [screen.leaves.length, screen.memberIds.length, screen.label]);
  if (!screen.leaves.some((leaf) => leaf.id === mobilePaneId)) mobilePaneId = screen.leaves[0]?.id || null;
  renderScreenPaneTabs(screen);
  const nextKey = JSON.stringify([
    screen.id,
    screen.layout,
    [...leafTabSelection.entries()].filter(([key]) => key.startsWith(`${screen.id}:`)),
    [...screenPaneModes.entries()].filter(([key]) => key.startsWith(`${screen.id}:`)),
  ]);
  if (screenRenderKey !== nextKey) {
    screenRenderKey = nextKey;
    ui.screenLayout.replaceChildren(renderLayoutNode(screen.layout, screen));
  }
  updateMobilePaneVisibility();
  updateScreenLive(screen);
}

function bellIcon(enabled) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('width', '18'); svg.setAttribute('height', '18');
  svg.setAttribute('fill', 'none'); svg.setAttribute('stroke', 'currentColor'); svg.setAttribute('stroke-width', '1.7'); svg.setAttribute('stroke-linecap', 'round'); svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(svg.namespaceURI, 'path');
  path.setAttribute('d', `M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4${enabled ? '' : 'M3 3l18 18'}`);
  svg.appendChild(path); return svg;
}
let savingNotifications = false;
function renderSessionNotifications(agent) {
  if (!ui.sessionNotifications) return;
  const enabled = agent.notifications?.enabled !== false;
  const label = t(enabled ? '세션 알림 켜짐 · 클릭하여 끄기' : '세션 알림 꺼짐 · 클릭하여 켜기');
  ui.sessionNotifications.disabled = savingNotifications || !agent.notifications;
  ui.sessionNotifications.setAttribute('aria-label', label);
  ui.sessionNotifications.setAttribute('aria-pressed', String(enabled));
  ui.sessionNotifications.dataset.tooltip = label;
  ui.sessionNotifications.classList.toggle('muted', !enabled);
  ui.sessionNotifications.replaceChildren(bellIcon(enabled));
}
ui.sessionNotifications?.addEventListener('click', async () => {
  const agent = selectedAgent(); if (!agent?.notifications || savingNotifications) return;
  savingNotifications = true; renderSessionNotifications(agent);
  try {
    const result = await requestJson('/api/session/notifications', { method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ id: agent.id, enabled: !agent.notifications.enabled, revision: agent.notifications.revision }) });
    if (!result.response.ok) throw new Error('Preference changed');
    agent.notifications = result.data;
  } catch { showToast(t('알림 설정을 저장하지 못했습니다. 다시 시도해 주세요.')); }
  finally { savingNotifications = false; if (selectedAgent()) renderSessionNotifications(selectedAgent()); }
});

function renderSessionRequest(agent) {
  const prompt = text(agent.hook?.prompt).trim();
  if (ui.promptPanel.dataset.sessionId !== agent.id || !prompt) ui.promptPanel.open = false;
  ui.promptPanel.dataset.sessionId = agent.id;
  ui.promptPanel.hidden = !prompt;
  ui.promptText.textContent = prompt;
  const retry = agent.capacityRetry;
  const showRetry = !!retry && ['scheduled', 'retrying', 'working', 'failed'].includes(retry.status);
  ui.sessionRetryNote.hidden = !showRetry;
  ui.sessionRetryNote.textContent = showRetry ? capacityRetryLabel(retry) : '';
}

function renderSession() {
  const agent = selectedAgent();
  if (!agent) {
    selectMonitor();
    return;
  }
  lastViewedSessionId = agent.id;
  const status = statusOf(agent);
  const displayStatus = displayStatusOf(agent);
  if (openLinkedQuestionInChat) { openLinkedQuestionInChat = false; if (status === 'question') setSessionViewMode('chat'); }
  const question = questionDetails(agent);
  ui.detailStatus.className = `status-chip ${displayStatus}`;
  ui.detailStatus.textContent = STATUS[displayStatus].label;
  ui.detailName.textContent = text(agent.name || agent.id);
  ui.detailName.title = ui.detailName.textContent;
  ui.detailMeta.textContent = `${projectName(agent)} · ${toolName(agent)}`;
  ui.workspaceFolder.textContent = text(agent.folder || projectMap().get(agent.projectId)?.folder);
  ui.workspaceFolder.title = ui.workspaceFolder.textContent;
  ui.sessionDocumentsButton.disabled = !localDocumentProjects().some(p => p.id === agent.projectId);
  workspaceReview.update();
  renderSessionFamilyTrail(agent);
  renderSessionNotifications(agent);
  if (ui.sessionOffline) ui.sessionOffline.hidden = status !== "offline";
  ui.questionPanel.hidden = !question.text;
  ui.questionText.textContent = question.text;
  const optionFragment = document.createDocumentFragment();
  for (const option of question.options) {
    const button = make("button", "question-option", option);
    button.type = "button";
    button.addEventListener("click", () => {
      ui.messageInput.value = option;
      if (composerAgentId) sessionDrafts.set(composerAgentId, option);
      resizeComposerInput();
      updateComposerSendState();
      ui.messageInput.focus();
    });
    optionFragment.appendChild(button);
  }
  ui.questionOptions.replaceChildren(optionFragment);
  renderSessionRequest(agent);
  updateCapacityRetryCard(ui.chatView, agent);
  // The live xterm owns the terminal area; only feed the fallback <pre> when
  // xterm is unavailable (very old browser).
  if (!terminalSupported) {
    const output = recentOutput(agent) || t("출력 대기 중…");
    const nearBottom = ui.outputText.scrollHeight - ui.outputText.scrollTop - ui.outputText.clientHeight < 48;
    if (ui.outputText.textContent !== output) {
      ui.outputText.textContent = output;
      if (nearBottom) requestAnimationFrame(() => { ui.outputText.scrollTop = ui.outputText.scrollHeight; });
    }
  }
  const canReturn = !isChatOnly() && returnScreenId && screenGroups().some((screen) => screen.id === returnScreenId);
  ui.backToScreenButton.hidden = !canReturn;
}

function documentInlineMarkdown(value) {
  const tokens = [];
  const stash = (html) => {
    const token = `\u0000DOC${tokens.length}\u0000`;
    tokens.push(html);
    return token;
  };
  let source = String(value ?? "");
  source = source.replace(/`([^`\n]+)`/g, (_match, code) => stash(`<code>${escapeHtml(code)}</code>`));
  source = source.replace(/!\[([^\]]*)\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g, (match, label, href) => {
    const target = String(href).trim();
    if (!/^[a-z][a-z0-9+.-]*:/i.test(target) && chatFileKind(target) === "image") {
      return stash(`<button type="button" class="document-inline-file" data-document-link="${escapeHtml(target)}">🖼 ${escapeHtml(label || target)}</button>`);
    }
    return match;
  });
  source = source.replace(/\[([^\]]+)\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g, (match, label, href) => {
    const target = String(href).trim();
    if (/^https?:\/\//i.test(target)) {
      return stash(`<a href="${escapeHtml(target)}" target="_blank" rel="noopener noreferrer">${escapeHtml(label)}</a>`);
    }
    if (!/^[a-z][a-z0-9+.-]*:/i.test(target) && chatFileKind(target)) {
      return stash(`<a href="#" data-document-link="${escapeHtml(target)}">${escapeHtml(label)}</a>`);
    }
    return match;
  });
  let output = escapeHtml(source)
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
    .replace(/~~([^~]+)~~/g, "<del>$1</del>")
    .replace(/(^|[\s(])\*([^*\n]+)\*(?=$|[\s).,!?:;])/g, "$1<em>$2</em>");
  output = output.replace(/\u0000DOC(\d+)\u0000/g, (_match, index) => tokens[Number(index)] || "");
  return output;
}

function documentMarkdownToHtml(value) { return renderMarkdownBlocks(value, documentInlineMarkdown, { copyLabel: t('복사') }); }

async function apiError(response) {
  try {
    const body = await response.json();
    return body.error || `HTTP ${response.status}`;
  } catch {
    return `HTTP ${response.status}`;
  }
}

function documentKey(projectId, relativePath) {
  return `${projectId}\u0000${relativePath}`;
}

function expandedDocumentFolders(projectId) {
  if (!documentExpandedFolders.has(projectId)) {
    documentExpandedFolders.set(projectId, new Set());
  }
  return documentExpandedFolders.get(projectId);
}

function documentFolderAncestors(relativePath) {
  const parts = String(relativePath || "").split("/").filter(Boolean);
  parts.pop();
  const ancestors = [];
  for (let index = 1; index <= parts.length; index += 1) {
    ancestors.push(parts.slice(0, index).join("/"));
  }
  return ancestors;
}

function expandDocumentParents(projectId, relativePath) {
  const expanded = expandedDocumentFolders(projectId);
  for (const folder of documentFolderAncestors(relativePath)) expanded.add(folder);
}

function buildDocumentTree(documents) {
  const root = { name: "", path: "", folders: new Map(), files: [], count: 0 };
  for (const file of documents) {
    const parts = String(file.path || "").split("/").filter(Boolean);
    if (!parts.length) continue;
    const fileName = parts.pop();
    let node = root;
    node.count += 1;
    const folderParts = [];
    for (const folderName of parts) {
      folderParts.push(folderName);
      if (!node.folders.has(folderName)) {
        node.folders.set(folderName, {
          name: folderName,
          path: folderParts.join("/"),
          folders: new Map(),
          files: [],
          count: 0,
        });
      }
      node = node.folders.get(folderName);
      node.count += 1;
    }
    node.files.push({ ...file, name: file.name || fileName });
  }
  return root;
}

function sortedDocumentFolders(node) {
  return [...node.folders.values()].sort((left, right) =>
    left.name.localeCompare(right.name, undefined, { sensitivity: "base" })
  );
}

function sortedDocumentFiles(node) {
  return [...node.files].sort((left, right) =>
    left.name.localeCompare(right.name, undefined, { sensitivity: "base" })
  );
}

function closeDocumentMenu({ restoreFocus = false } = {}) {
  ui.documentContextMenu.hidden = true;
  documentMenuFile = null;
  if (restoreFocus && documentMenuTrigger?.isConnected) documentMenuTrigger.focus({ preventScroll: true });
  documentMenuTrigger = null;
}

function openDocumentMenu(projectId, file, trigger, x, y) {
  closeDocumentMenu();
  documentMenuFile = { projectId, path: file.path, name: file.name };
  documentMenuTrigger = trigger;
  ui.documentContextMenu.hidden = false;
  const width = ui.documentContextMenu.offsetWidth;
  const height = ui.documentContextMenu.offsetHeight;
  ui.documentContextMenu.style.left = `${Math.max(8, Math.min(x, window.innerWidth - width - 8))}px`;
  ui.documentContextMenu.style.top = `${Math.max(8, Math.min(y, window.innerHeight - height - 8))}px`;
  ui.documentContextMenu.querySelector("button")?.focus({ preventScroll: true });
}

async function copyDocumentPath(value) {
  try {
    await copyText(value);
    showToast(t("경로를 복사했습니다."));
  } catch {
    showToast(t("경로를 복사하지 못했습니다."));
  }
}

async function showDocumentPath(file, trigger) {
  try {
    const query = new URLSearchParams({ projectId: file.projectId, path: file.path });
    const response = await fetch(remotePath(`/api/docs/path?${query}`), { cache: "no-store", credentials: "same-origin" });
    if (!response.ok) throw new Error(await apiError(response));
    const result = await response.json();
    ui.documentRelativePath.textContent = result.relativePath;
    ui.documentAbsolutePath.textContent = result.path;
    documentPathTrigger = trigger;
    ui.documentPathDialog.showModal();
    ui.documentPathClose.focus();
  } catch (error) {
    showToast(error.message || t("문서 경로를 불러오지 못했습니다."));
  }
}

async function deleteRemoteDocument(file) {
  const key = `${file.projectId}:${file.path}`;
  if (deletingDocuments.has(key) || !window.confirm(t("{0} 파일을 휴지통으로 이동할까요?", [file.name]))) return;
  deletingDocuments.add(key);
  try {
    const query = new URLSearchParams({ projectId: file.projectId, path: file.path });
    const response = await fetch(remotePath(`/api/docs/file?${query}`), { method: "DELETE", credentials: "same-origin" });
    if (!response.ok) throw new Error(await apiError(response));
    if (selection.type === "documents" && selection.id === file.projectId && selectedDocumentPath === file.path) {
      selectedDocumentPath = null;
      documentContent = null;
      documentContentKey = "";
      documentContentLoading = false;
      documentContentError = "";
    }
    await loadDocumentList(file.projectId, { force: true });
    showToast(t("파일을 휴지통으로 이동했습니다."));
  } catch (error) {
    showToast(error.message || t("파일을 삭제하지 못했습니다."));
  } finally {
    deletingDocuments.delete(key);
  }
}

function appendDocumentTree(container, node, projectId, query, depth = 0) {
  const expanded = expandedDocumentFolders(projectId);
  for (const folder of sortedDocumentFolders(node)) {
    const isExpanded = Boolean(query) || expanded.has(folder.path);
    const wrapper = make("div", "document-tree-folder");
    const button = make("button", "document-folder-row");
    button.type = "button";
    button.style.setProperty("--tree-indent", `${depth * 14}px`);
    button.setAttribute("role", "treeitem");
    button.setAttribute("aria-expanded", String(isExpanded));
    button.title = folder.path;
    button.append(
      make("span", "document-folder-caret", isExpanded ? "▾" : "▸"),
      make("span", "document-folder-icon", "▰"),
      make("strong", "document-folder-name", folder.name),
      make("span", "document-folder-count", String(folder.count)),
    );
    button.addEventListener("click", () => {
      if (expanded.has(folder.path)) expanded.delete(folder.path);
      else expanded.add(folder.path);
      documentListRenderKey = "";
      renderDocuments();
    });
    wrapper.appendChild(button);
    if (isExpanded) {
      const children = make("div", "document-tree-children");
      children.setAttribute("role", "group");
      appendDocumentTree(children, folder, projectId, query, depth + 1);
      wrapper.appendChild(children);
    }
    container.appendChild(wrapper);
  }

  for (const file of sortedDocumentFiles(node)) {
    const entry = make("div", "document-file-entry");
    const button = make("button", "document-row document-tree-file");
    button.type = "button";
    button.dataset.kind = file.kind;
    button.style.setProperty("--tree-indent", `${depth * 14}px`);
    button.setAttribute("role", "treeitem");
    button.setAttribute("aria-selected", String(file.path === selectedDocumentPath));
    button.classList.toggle("selected", file.path === selectedDocumentPath);
    button.title = file.path;
    const icon = make("span", "document-row-icon", file.kind === "video" ? "VIDEO" : file.kind === "html" ? "HTML" : "MD");
    const copy = make("span", "document-row-copy");
    copy.append(make("strong", "", file.name), make("small", "", file.path));
    button.append(icon, copy);
    button.addEventListener("click", () => {
      selectedDocumentPath = file.path;
      expandDocumentParents(projectId, file.path);
      documentContent = null;
      documentContentKey = "";
      documentContentError = "";
      renderDocuments();
      updateUrl({ push: true });
      void loadDocument(projectId, file.path);
      if (isMobile()) setDocumentSidebarOpen(false);
    });
    const actions = make("button", "document-file-actions", "⋮");
    actions.type = "button";
    actions.setAttribute("aria-label", t("{0} 문서 작업", [file.name]));
    actions.title = t("문서 작업");
    actions.addEventListener("click", () => {
      const rect = actions.getBoundingClientRect();
      openDocumentMenu(projectId, file, actions, rect.right, rect.bottom);
    });
    entry.addEventListener("contextmenu", (event) => {
      event.preventDefault();
      openDocumentMenu(projectId, file, button, event.clientX, event.clientY);
    });
    button.addEventListener("keydown", (event) => {
      if (event.key !== "ContextMenu" && !(event.shiftKey && event.key === "F10")) return;
      event.preventDefault();
      const rect = button.getBoundingClientRect();
      openDocumentMenu(projectId, file, button, rect.left + 16, rect.top + 16);
    });
    entry.append(button, actions);
    container.appendChild(entry);
  }
}

async function loadDocumentList(projectId, { force = false } = {}) {
  if (!projectId || (!force && documentLists.has(projectId))) return;
  if (documentListLoads.has(projectId)) return documentListLoads.get(projectId);
  if (force) documentLists.delete(projectId);
  const promise = (async () => {
    try {
      const query = new URLSearchParams({ projectId });
      const response = await fetch(remotePath(`/api/docs?${query}`), { cache: "no-store", credentials: "same-origin" });
      if (!response.ok) throw new Error(await apiError(response));
      const result = await response.json();
      documentLists.set(projectId, {
        documents: Array.isArray(result.documents) ? result.documents : [],
        truncated: Boolean(result.truncated),
        error: "",
      });
      if (selection.type === "documents" && selection.id === projectId) {
        const documents = documentLists.get(projectId).documents;
        if (!documents.some((document) => document.path === selectedDocumentPath)) {
          // On mobile the document drawer is the initial selection surface.
          // Do not render an arbitrary first HTML iframe behind that drawer.
          selectedDocumentPath = isMobile() ? null : (documents[0]?.path || null);
          documentContent = null;
          documentContentKey = "";
        }
        if (selectedDocumentPath) expandDocumentParents(projectId, selectedDocumentPath);
      }
    } catch (error) {
      documentLists.set(projectId, { documents: [], truncated: false, error: error.message });
    } finally {
      documentListLoads.delete(projectId);
      if (selection.type === "documents" && selection.id === projectId) {
        renderDocuments();
        updateUrl();
      }
    }
  })();
  documentListLoads.set(projectId, promise);
  renderDocuments();
  return promise;
}

async function loadDocument(projectId, relativePath, { force = false } = {}) {
  if (!projectId || !relativePath) return;
  const key = documentKey(projectId, relativePath);
  if (!force && documentContentKey === key && (documentContent || documentContentError || documentContentLoading)) return;
  documentContentKey = key;
  documentContentLoading = true;
  documentContentError = "";
  if (force || documentContent?.path !== relativePath) documentContent = null;
  renderDocumentPreview();
  if (/\.(?:html?|mp4|webm)$/i.test(relativePath)) {
    documentContent = {
      kind: /\.(?:mp4|webm)$/i.test(relativePath) ? "video" : "html",
      name: relativePath.split("/").pop() || relativePath,
      path: relativePath,
    };
    documentContentLoading = false;
    renderDocumentPreview();
    return;
  }
  try {
    const query = new URLSearchParams({ projectId, path: relativePath });
    const response = await fetch(remotePath(`/api/docs/read?${query}`), { cache: "no-store", credentials: "same-origin" });
    if (!response.ok) throw new Error(await apiError(response));
    const result = await response.json();
    if (documentContentKey !== key) return;
    documentContent = result;
  } catch (error) {
    if (documentContentKey !== key) return;
    documentContent = null;
    documentContentError = error.message;
  } finally {
    if (documentContentKey === key) {
      documentContentLoading = false;
      renderDocumentPreview();
    }
  }
}

function renderDocumentPreview() {
  syncFileDownloadButtons();
  const relativePath = selectedDocumentPath;
  const key = relativePath && selection.type === "documents"
    ? documentKey(selection.id, relativePath)
    : "";
  if (documentContent?.kind !== "video" || documentContentKey !== key) {
    if (ui.documentMarkdown.querySelector("video")) delete ui.documentMarkdown.dataset.renderKey;
    ui.documentMarkdown.querySelectorAll("video").forEach(video => { cancelVideoPreview(video); video.pause(); video.removeAttribute("src"); video.load(); video.remove(); });
  }
  ui.documentMarkdown.hidden = true;
  ui.documentSource.hidden = true;
  ui.documentRawButton.hidden = true;
  ui.documentHtmlLaunch.hidden = true;
  ui.documentKind.hidden = true;

  if (!relativePath) {
    ui.documentName.textContent = t("문서를 선택하세요");
    ui.documentPath.textContent = "";
    ui.documentMessage.hidden = false;
    ui.documentMessage.textContent = t("왼쪽 목록에서 Markdown·HTML·영상 파일을 선택하세요.");
    return;
  }
  ui.documentName.textContent = relativePath.split("/").pop() || relativePath;
  ui.documentPath.textContent = relativePath;
  if (documentContentKey !== key || documentContentLoading) {
    ui.documentMessage.hidden = false;
    ui.documentMessage.textContent = t("문서를 불러오는 중…");
    return;
  }
  if (documentContentError) {
    ui.documentMessage.hidden = false;
    ui.documentMessage.textContent = t("문서를 열지 못했습니다: {0}", [documentContentError]);
    return;
  }
  if (!documentContent) {
    ui.documentMessage.hidden = false;
    ui.documentMessage.textContent = t("문서를 불러오지 못했습니다.");
    return;
  }

  ui.documentMessage.hidden = true;
  ui.documentKind.hidden = false;
  ui.documentKind.textContent = documentContent.kind === "html" ? "HTML · SANDBOX" : "MARKDOWN";
  if (documentContent.kind === "video") {
    ui.documentKind.textContent = "VIDEO";
    ui.documentMarkdown.hidden = false;
    if (ui.documentMarkdown.dataset.renderKey !== key) {
      ui.documentMarkdown.dataset.renderKey = key;
      const video = make("video", "remote-video");
      video.controls = true; video.playsInline = true; video.preload = "metadata";
      ui.documentMarkdown.replaceChildren(video);
      void loadVideoPreview(video, `/api/files/video?${remoteFileQuery(selection.id, relativePath, "")}`, {
        isCurrent: () => video.isConnected && ui.documentMarkdown.dataset.renderKey === key,
        onError: message => { video.dataset.previewError = message; video.hidden = true; ui.documentMessage.textContent = message; ui.documentMessage.hidden = false; },
      });
    }
    const error = ui.documentMarkdown.querySelector('video')?.dataset.previewError;
    if (error) { ui.documentMessage.textContent = error; ui.documentMessage.hidden = false; }
  } else if (documentContent.kind === "html") {
    ui.documentHtmlLaunch.hidden = false;
  } else {
    const renderKey = `${key}\u0000${documentContent.modifiedAt || ""}\u0000${documentContent.size || 0}`;
    ui.documentRawButton.hidden = false;
    ui.documentRawButton.textContent = t(documentRaw ? '미리보기' : '원문');
    ui.documentRawButton.setAttribute('aria-pressed', String(documentRaw));
    ui.documentSource.hidden = !documentRaw;
    if (documentRaw && ui.documentSource.textContent !== (documentContent.content || '')) ui.documentSource.textContent = documentContent.content || '';
    ui.documentMarkdown.hidden = documentRaw;
    if (ui.documentMarkdown.dataset.renderKey !== renderKey) {
      ui.documentMarkdown.dataset.renderKey = renderKey;
      ui.documentMarkdown.innerHTML = documentMarkdownToHtml(documentContent.content || "");
      ui.documentMarkdown.scrollTop = 0;
    }
  }
}

function isLocalPreviewAssetRef(value) {
  const ref = String(value ?? "").trim();
  if (!ref || ref.startsWith("#") || ref.startsWith("//")) return false;
  if (/^[a-z]:[\\/]/i.test(ref)) return true;
  return !/^[a-z][a-z0-9+.-]*:/i.test(ref);
}

function resolveRelativePreviewPath(containerPath, rawTarget) {
  let target = cleanChatFilePath(rawTarget).replaceAll("\\", "/");
  if (!target || !isLocalPreviewAssetRef(target)) return null;
  if (/^[a-z]:\//i.test(target) || target.startsWith("/")) return target;
  const parts = String(containerPath || "").replaceAll("\\", "/").split("/");
  parts.pop();
  for (const part of target.split("/")) {
    if (!part || part === ".") continue;
    if (part === "..") {
      if (!parts.length) return null;
      parts.pop();
    } else {
      parts.push(part);
    }
  }
  return parts.join("/");
}

function remoteFileQuery(projectId, relativePath, agentId = "") {
  const values = { projectId, path: relativePath };
  if (agentId) values.agentId = agentId;
  return new URLSearchParams(values);
}

function currentDocumentDownload() {
  return selection.type === "documents" && selection.id && selectedDocumentPath
    ? { projectId: selection.id, path: selectedDocumentPath }
    : null;
}

function syncFileDownloadButtons() {
  for (const [button, file] of [[ui.documentDownloadButton, currentDocumentDownload()], [ui.filePreviewDownload, filePreviewContext]]) {
    button.hidden = !file;
    const busy = Boolean(file && downloadingFiles.has(remoteFileQuery(file.projectId, file.path, file.agentId).toString()));
    button.disabled = busy;
    button.setAttribute("aria-busy", String(busy));
    button.textContent = t(busy ? "다운로드 준비 중…" : "다운로드");
    const label = file ? t("{0} 다운로드", [file.name || file.path.split(/[\\/]/).pop()]) : t("다운로드");
    button.title = label;
    button.setAttribute("aria-label", label);
  }
}

async function downloadRemoteFile(file) {
  if (!file?.projectId || !file.path) return;
  const query = remoteFileQuery(file.projectId, file.path, file.agentId).toString();
  if (downloadingFiles.has(query)) return;
  downloadingFiles.add(query);
  syncFileDownloadButtons();
  try {
    const href = remotePath(`/api/docs/download?${query}`);
    // Check errors before starting a browser-managed, streaming download. The
    // original bytes never need to be buffered in the PWA as a Blob.
    const response = await fetch(href, {
      method: "HEAD", cache: "no-store", credentials: "same-origin", signal: AbortSignal.timeout(15000),
    });
    if (!response.ok) throw new Error(await apiError(response));
    const anchor = document.createElement("a");
    anchor.href = href;
    anchor.download = file.name || file.path.split(/[\\/]/).pop() || "";
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    showToast(t("다운로드를 시작했습니다."));
  } catch (error) {
    showToast(t("파일을 다운로드하지 못했습니다: {0}", [error.message || error]));
  } finally {
    downloadingFiles.delete(query);
    syncFileDownloadButtons();
  }
}

const remoteImageZoom = createImageZoom(ui.filePreviewImageWrap, ui.filePreviewImage, $("#filePreviewImageSurface"), $("#filePreviewImageTools"));
const remoteImageAnnotation = createImageAnnotation({
  image: ui.filePreviewImage,
  canvas: $("#filePreviewImageInk"),
  toggle: $("#imageDrawToggle"),
  tools: $("#imageDrawTools"),
  color: $("#imageDrawColor"),
  width: $("#imageDrawWidth"),
  undo: $("#imageDrawUndo"),
  attach: $("#imageDrawAttach"),
  maxBytes: remoteAttachmentMaxBytes("image/png"),
  onAttach(blob) {
    const agent = selectedAgent();
    if (!filePreviewImageAgentId) {
      showToast(t("세션을 먼저 선택하세요."));
      return;
    }
    if (agent?.id !== filePreviewImageAgentId) {
      showToast(t("이미지를 열었던 채팅에서 다시 시도하세요."));
      return;
    }
    const stem = ui.filePreviewTitle.textContent.replace(/\.[^./\\]+$/, "").trim() || "image";
    const file = new File([blob], `${stem}-annotated.png`, { type: "image/png" });
    if (!addAttachments([file], { source: "annotation" })) return;
    closeFilePreview();
    if (sessionViewMode !== "chat") setSessionViewMode("chat");
    if (!isMobile()) ui.messageInput.focus();
  },
  onError: () => showToast(t("편집한 이미지를 만들지 못했습니다.")),
});

async function openRemoteHtmlPreview(projectId, relativePath, agentId = "", hostedUrl = "", hostedName = "") {
  if ((!projectId && !hostedUrl) || !relativePath) return;
  const requestId = ++filePreviewRequest;
  if (ui.filePreviewOverlay.hidden) filePreviewPreviousFocus = document.activeElement;
  resetFilePreviewContent();
  filePreviewContext = hostedUrl ? null : { agentId, projectId, path: relativePath, kind: "html" };
  syncFileDownloadButtons();
  ui.filePreviewTitle.textContent = relativePath.split(/[\\/]/).pop() || relativePath;
  ui.filePreviewPath.textContent = relativePath;
  ui.filePreviewKind.textContent = "HTML";
  ui.filePreviewMessage.textContent = t("HTML을 불러오는 중…");
  ui.filePreviewMessage.setAttribute("aria-busy", "true");
  ui.filePreviewOverlay.hidden = false;
  document.documentElement.classList.add("file-preview-open");
  ui.filePreviewClose.focus();

  const nativeExternal = window.__MULTIAGENT_NATIVE_EXTERNAL_PREVIEW__ && window.ReactNativeWebView?.postMessage;
  const launch = { controller: new AbortController(), popup: null };
  htmlPreviewLaunch = launch;
  // Reserve the browser tab during the original click, before awaiting fetch.
  // If popups are blocked, a normal link remains available in the dialog.
  if (!nativeExternal && !window.__MULTIAGENT_NATIVE_APP__) {
    try {
      launch.popup = window.open("about:blank", "_blank");
      if (launch.popup) {
        launch.popup.opener = null;
        launch.popup.document.title = t("HTML을 불러오는 중…");
        launch.popup.document.body.textContent = t("HTML을 불러오는 중…");
        launch.popup.document.body.style.cssText = "margin:0;padding:32px;background:#07111a;color:#dceaf4;font:16px system-ui";
      }
    } catch { launch.popup?.close(); launch.popup = null; }
  }
  const query = remoteFileQuery(projectId, relativePath, agentId);
  query.set("format", "json");
  try {
    const response = await fetch(remotePath(hostedUrl ? '/api/hosting' : `/api/docs/preview?${query}`), {
      cache: "no-store", credentials: "same-origin",
      signal: AbortSignal.any([launch.controller.signal, AbortSignal.timeout(30000)]),
      ...(hostedUrl ? { method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ action: 'open-url', url: hostedUrl, name: hostedName }) } : {}),
    });
    const result = await response.json();
    if (requestId !== filePreviewRequest) return;
    if (!response.ok) {
      const error = new Error(result.error || String(response.status));
      error.previewDetails = result;
      throw error;
    }
    const previewUrl = new URL(result.url, window.location.origin);
    const expectedPrefix = hostedUrl ? /^\/hosting-preview\/[A-Za-z0-9_-]{43}\// : /^\/preview\/[A-Za-z0-9_-]{43}\//;
    if (previewUrl.origin !== window.location.origin || !expectedPrefix.test(remoteLocalPath(previewUrl.pathname) || '')) {
      throw new Error(t("올바른 미리보기 주소를 받지 못했습니다."));
    }
    if (hostedUrl) {
      hostingLoaded = false;
      const probe = await fetch(previewUrl.href, { method: 'HEAD', cache: 'no-store',
        signal: AbortSignal.any([launch.controller.signal, AbortSignal.timeout(12000)]) });
      if (!probe.ok) throw new Error(t('페이지에 연결할 수 없습니다. 개발 PC의 서버와 URL을 확인하세요.'));
      if (requestId !== filePreviewRequest) return;
      previewUrl.hash = new URL(hostedUrl).hash;
    }
    if (hostedUrl && window.__MULTIAGENT_NATIVE_APP__) {
      // Existing APKs only accept /preview in their external-open bridge.
      // Keep hosted scripts inside Hosting's isolated frame in the app shell.
      htmlPreviewLaunch = null;
      closeFilePreview();
      hosting.openPreview(result.entry, previewUrl.href);
      selectHosting();
      return;
    }
    if (nativeExternal && !hostedUrl) {
      window.ReactNativeWebView.postMessage(JSON.stringify({
        type: "multiagent:open-external-preview",
        url: previewUrl.href,
      }));
    } else if (window.__MULTIAGENT_NATIVE_APP__) {
      window.location.assign(previewUrl.href);
    } else if (launch.popup && !launch.popup.closed) {
      launch.popup.location.replace(previewUrl.href);
    } else {
      htmlPreviewLaunch = null;
      ui.filePreviewMessage.setAttribute("aria-busy", "false");
      ui.filePreviewMessage.textContent = t("미리보기가 준비되었습니다. 아래 버튼으로 새 창에서 여세요.");
      ui.filePreviewOpen.href = previewUrl.href;
      ui.filePreviewOpen.hidden = false;
      ui.filePreviewOpen.focus();
      return;
    }
    // The browser now owns the navigation; closing the dialog must not close it.
    htmlPreviewLaunch = null;
    closeFilePreview();
  } catch (error) {
    if (requestId !== filePreviewRequest) return;
    launch.popup?.close();
    htmlPreviewLaunch = null;
    ui.filePreviewMessage.setAttribute("aria-busy", "false");
    const details = error.previewDetails;
    ui.filePreviewMessage.textContent = details?.code === "HTML_PREVIEW_TOO_LARGE"
      ? t("HTML 미리보기는 {0}MiB까지 지원합니다. 이 파일은 다운로드해서 열어주세요.", [details.limitBytes / (1024 * 1024)])
      : t("HTML을 열지 못했습니다: {0}", [error.message || error]);
  }
}

function resetFilePreviewContent() {
  remoteImageAnnotation.clear();
  remoteImageZoom.clear();
  filePreviewImageAgentId = "";
  htmlPreviewLaunch?.controller.abort();
  htmlPreviewLaunch?.popup?.close();
  htmlPreviewLaunch = null;
  ui.filePreviewOpen.hidden = true;
  ui.filePreviewOpen.removeAttribute("href");
  ui.filePreviewMessage.setAttribute("aria-busy", "false");
  cancelVideoPreview(ui.filePreviewVideo);
  ui.filePreviewVideo.pause();
  ui.filePreviewVideo.removeAttribute("src");
  ui.filePreviewVideo.load();
  ui.filePreviewVideo.hidden = true;
  if (filePreviewObjectUrl) {
    URL.revokeObjectURL(filePreviewObjectUrl);
    filePreviewObjectUrl = "";
  }
  ui.filePreviewImage.removeAttribute("src");
  document.getElementById('filePreviewCopy').hidden = true;
  ui.filePreviewImage.alt = "";
  ui.filePreviewMarkdown.replaceChildren();
  ui.filePreviewMarkdown.hidden = true;
  ui.filePreviewImageWrap.hidden = true;
  ui.filePreviewMessage.hidden = false;
}

function displayFilePreviewImage(src, name) {
  ui.filePreviewMessage.hidden = true;
  ui.filePreviewImageWrap.hidden = false;
  ui.filePreviewImage.alt = name;
  ui.filePreviewImage.src = src;
  document.getElementById('filePreviewCopy').hidden = false;
}

document.addEventListener('chat:image', event => {
  if (ui.filePreviewOverlay.hidden) filePreviewPreviousFocus = document.activeElement;
  resetFilePreviewContent(); ++filePreviewRequest;
  filePreviewContext = null; syncFileDownloadButtons();
  filePreviewImageAgentId = event.detail.agentId || selectedAgent()?.id || "";
  ui.filePreviewTitle.textContent = event.detail.name || t('이미지'); ui.filePreviewPath.textContent = '';
  ui.filePreviewKind.textContent = t('이미지');
  ui.filePreviewOverlay.hidden = false;
  document.documentElement.classList.add('file-preview-open');
  displayFilePreviewImage(event.detail.src, ui.filePreviewTitle.textContent);
  ui.filePreviewClose.focus();
});
document.getElementById('filePreviewCopy').addEventListener('click', async () => {
  try {
    const image = ui.filePreviewImage;
    if (!navigator.clipboard?.write || !window.ClipboardItem || !image.naturalWidth) throw Error(t('이미지 복사를 사용할 수 없습니다.'));
    const png = new Promise((resolve, reject) => {
      const canvas = document.createElement('canvas'); canvas.width = image.naturalWidth; canvas.height = image.naturalHeight;
      canvas.getContext('2d').drawImage(image, 0, 0); canvas.toBlob(blob => blob ? resolve(blob) : reject(Error(t('이미지 복사 실패'))), 'image/png');
    });
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': png })]); showToast(t('이미지를 복사했습니다.'));
  } catch (error) { showToast(error.message || t('이미지 복사 실패')); }
});

function closeFilePreview() {
  filePreviewRequest += 1;
  resetFilePreviewContent();
  filePreviewContext = null;
  syncFileDownloadButtons();
  ui.filePreviewOverlay.hidden = true;
  document.documentElement.classList.remove("file-preview-open");
  const previousFocus = filePreviewPreviousFocus;
  filePreviewPreviousFocus = null;
  previousFocus?.focus?.();
}

async function openChatHtmlDocument(agentId, projectId, rawPath) {
  const path = cleanChatFilePath(rawPath);
  if (!projectId || !path) return;
  if (!ui.filePreviewOverlay.hidden) closeFilePreview();
  await openRemoteHtmlPreview(projectId, path, agentId);
}

async function openChatFolder(agentId, projectId, rawPath, trail = []) {
  const path = cleanChatFilePath(rawPath);
  if (!projectId || !path) return;
  const requestId = ++filePreviewRequest;
  if (ui.filePreviewOverlay.hidden) filePreviewPreviousFocus = document.activeElement;
  resetFilePreviewContent();
  filePreviewContext = null;
  syncFileDownloadButtons();
  ui.filePreviewTitle.textContent = path.split(/[\\/]/).filter(Boolean).pop() || path;
  ui.filePreviewPath.textContent = path;
  ui.filePreviewKind.textContent = t("폴더");
  ui.filePreviewMessage.textContent = t("파일을 불러오는 중…");
  ui.filePreviewOverlay.hidden = false;
  document.documentElement.classList.add("file-preview-open");
  ui.filePreviewClose.focus();
  try {
    const response = await fetch(remotePath(`/api/files/folder?${remoteFileQuery(projectId, path, agentId)}`), { cache: "no-store", credentials: "same-origin" });
    if (!response.ok) throw new Error(await apiError(response));
    const result = await response.json();
    if (requestId !== filePreviewRequest) return;
    const list = document.createElement("ul");
    list.className = "chat-folder-list";
    for (const entry of result.entries || []) {
      const item = document.createElement("li");
      const node = document.createElement(entry.kind ? "button" : "span");
      node.textContent = `${entry.kind === 'folder' ? '📁 ' : ''}${entry.name}`;
      if (entry.kind) {
        node.type = "button";
        node.addEventListener("click", () => {
          if (entry.kind === 'folder') void openChatFolder(agentId, projectId, entry.path, [...trail, path]);
          else void openChatFilePreview(agentId, projectId, entry.path, entry.kind);
        });
      }
      item.append(node); list.append(item);
    }
    ui.filePreviewMarkdown.replaceChildren(list);
    if (trail.length) {
      const back = document.createElement('button');
      back.type = 'button'; back.textContent = t('상위 폴더로');
      back.dataset.folderBack = 'true';
      back.addEventListener('click', () => void openChatFolder(agentId, projectId, trail.at(-1), trail.slice(0, -1)));
      ui.filePreviewMarkdown.prepend(back);
    }
    ui.filePreviewMarkdown.hidden = false;
    ui.filePreviewMarkdown.scrollTop = 0;
    ui.filePreviewMessage.hidden = result.entries?.length > 0 && !result.truncated;
    ui.filePreviewMessage.textContent = result.truncated ? t("처음 {0}개 항목만 표시합니다.", [result.limit]) : t("폴더가 비어 있습니다.");
  } catch (error) {
    if (requestId !== filePreviewRequest) return;
    ui.filePreviewMessage.textContent = t("폴더를 열지 못했습니다: {0}", [error.message || error]);
  }
}

async function openChatFilePreview(agentId, projectId, rawPath, kind) {
  if (['archive', 'download'].includes(kind) || ['archive', 'download'].includes(chatFileKind(rawPath))) {
    await downloadRemoteFile({ agentId, projectId, path: cleanChatFilePath(rawPath) });
    return;
  }
  if (kind === "folder") {
    await openChatFolder(agentId, projectId, rawPath);
    return;
  }
  if (kind === "html") {
    await openChatHtmlDocument(agentId, projectId, rawPath);
    return;
  }
  const path = cleanChatFilePath(rawPath);
  if (!projectId || !path || !["markdown", "text", "image", "video"].includes(kind)) return;
  const requestId = ++filePreviewRequest;
  if (ui.filePreviewOverlay.hidden) filePreviewPreviousFocus = document.activeElement;
  resetFilePreviewContent();
  filePreviewContext = { agentId, projectId, path, displayPath: path, kind };
  if (kind === "image") filePreviewImageAgentId = agentId || selectedAgent()?.id || "";
  syncFileDownloadButtons();
  ui.filePreviewOverlay.hidden = false;
  document.documentElement.classList.add("file-preview-open");
  ui.filePreviewTitle.textContent = path.split(/[\\/]/).pop() || path;
  ui.filePreviewPath.textContent = path;
  ui.filePreviewKind.textContent = kind === "video" ? "VIDEO" : kind === "markdown" ? "MARKDOWN" : kind === "text" ? path.split('.').at(-1).toUpperCase() : "IMAGE";
  ui.filePreviewMessage.textContent = t("파일을 불러오는 중…");
  ui.filePreviewClose.focus();

  try {
    const query = remoteFileQuery(projectId, path, agentId);
    if (kind === "video") {
      const ready = await loadVideoPreview(ui.filePreviewVideo, `/api/files/video?${query}`, {
        isCurrent: () => requestId === filePreviewRequest,
        onError: message => { ui.filePreviewVideo.hidden = true; ui.filePreviewMessage.textContent = message; ui.filePreviewMessage.hidden = false; },
      });
      if (ready && requestId === filePreviewRequest) { ui.filePreviewVideo.hidden = false; ui.filePreviewMessage.hidden = true; }
      return;
    }
    if (kind === "markdown" || kind === "text") {
      const response = await fetch(remotePath(`/api/docs/read?${query}`), { cache: "no-store", credentials: "same-origin" });
      if (!response.ok) throw new Error(await apiError(response));
      const result = await response.json();
      if (requestId !== filePreviewRequest) return;
      ui.filePreviewTitle.textContent = result.name || ui.filePreviewTitle.textContent;
      ui.filePreviewPath.textContent = result.path || path;
      const resolvedProjectId = text(result.project?.id) || projectId;
      const absolutePath = isAbsoluteChatFilePath(path) || path.startsWith("/");
      const context = {
        // Absolute paths are returned project-relative by the server. Resolve
        // their assets from that project root, not the originating session cwd.
        agentId: resolvedProjectId === projectId && !absolutePath ? agentId : "",
        projectId: resolvedProjectId,
        path: absolutePath ? path : (result.basePath || path),
        displayPath: result.path || path,
        kind: result.kind || kind,
      };
      filePreviewContext = context;
      syncFileDownloadButtons();
      if (kind === "text") {
        const pre = document.createElement("pre"); pre.textContent = result.content || "";
        ui.filePreviewMarkdown.replaceChildren(pre);
        if (result.truncated) {
          const notice = document.createElement("p");
          notice.setAttribute("role", "status");
          notice.textContent = t("파일의 마지막 부분을 표시합니다. 전체 원본은 다운로드할 수 있습니다.");
          ui.filePreviewMarkdown.prepend(notice);
        }
      } else ui.filePreviewMarkdown.innerHTML = documentMarkdownToHtml(result.content || "");
      ui.filePreviewMessage.hidden = true;
      ui.filePreviewMarkdown.hidden = false;
      ui.filePreviewMarkdown.scrollTop = 0;
      return;
    }

    const response = await fetch(remotePath(`/api/files/image?${query}`), { cache: "no-store", credentials: "same-origin" });
    if (!response.ok) throw new Error(await apiError(response));
    const blob = await response.blob();
    if (requestId !== filePreviewRequest) return;
    filePreviewContext = { agentId, projectId, path, displayPath: path, kind };
    filePreviewObjectUrl = URL.createObjectURL(blob);
    displayFilePreviewImage(filePreviewObjectUrl, ui.filePreviewTitle.textContent);
  } catch (error) {
    if (requestId !== filePreviewRequest) return;
    ui.filePreviewMessage.hidden = false;
    ui.filePreviewMessage.textContent = t("파일을 열지 못했습니다: {0}", [error.message || error]);
  }
}

function renderDocuments() {
  const projects = localDocumentProjects();
  const projectsRenderKey = JSON.stringify(projects.map((project) => [project.id, project.name]));
  if (documentProjectsRenderKey !== projectsRenderKey) {
    documentProjectsRenderKey = projectsRenderKey;
    const optionFragment = document.createDocumentFragment();
    for (const project of projects) {
      const option = make("option", "", text(project.name || project.id));
      option.value = project.id;
      optionFragment.appendChild(option);
    }
    ui.documentProjectSelect.replaceChildren(optionFragment);
  }
  if (selection.type === "documents") ui.documentProjectSelect.value = selection.id;
  ui.documentProjectSelect.disabled = projects.length === 0;
  ui.refreshDocumentsButton.disabled = projects.length === 0;

  const project = projects.find((candidate) => candidate.id === selection.id);
  ui.documentScope.textContent = project?.folder ? t('프로젝트 폴더') + ' · ' + project.folder : '';
  ui.documentScope.title = project?.folder || '';
  if (!project) {
    ui.documentListTitle.textContent = t("문서");
    ui.documentListCount.textContent = "0";
    if (documentListRenderKey !== "no-project") {
      documentListRenderKey = "no-project";
      ui.documentList.replaceChildren();
    }
    ui.documentEmptyState.hidden = false;
    ui.documentEmptyState.textContent = projects.length
      ? t("프로젝트를 선택하세요.")
      : t("Remote에서 볼 수 있는 로컬 프로젝트가 없습니다.");
    selectedDocumentPath = null;
    renderDocumentPreview();
    return;
  }

  ui.documentListTitle.textContent = text(project.name || project.id);
  const cached = documentLists.get(project.id);
  if (!cached) {
    const loadingKey = `loading:${project.id}`;
    if (documentListRenderKey !== loadingKey) {
      documentListRenderKey = loadingKey;
      ui.documentList.replaceChildren();
    }
    ui.documentListCount.textContent = "…";
    ui.documentEmptyState.hidden = false;
    ui.documentEmptyState.textContent = t("문서 목록을 불러오는 중…");
    void loadDocumentList(project.id);
    renderDocumentPreview();
    return;
  }

  const query = ui.documentSearchInput.value.trim().toLowerCase();
  const visible = cached.documents.filter((document) => !query || document.path.toLowerCase().includes(query));
  ui.documentListCount.textContent = cached.truncated
    ? `${visible.length}/${cached.documents.length}+`
    : String(visible.length);
  const listRenderKey = JSON.stringify([
    project.id,
    query,
    selectedDocumentPath,
    cached.error,
    [...expandedDocumentFolders(project.id)].sort(),
    visible.map((document) => [document.path, document.kind]),
  ]);
  if (documentListRenderKey !== listRenderKey) {
    documentListRenderKey = listRenderKey;
    const fragment = document.createDocumentFragment();
    appendDocumentTree(fragment, buildDocumentTree(visible), project.id, query);
    ui.documentList.replaceChildren(fragment);
  }
  ui.documentEmptyState.hidden = visible.length > 0 && !cached.error;
  ui.documentEmptyState.textContent = cached.error
    ? t("문서 목록을 불러오지 못했습니다: {0}", [cached.error])
    : (query ? t("검색된 문서가 없습니다.") : t("Markdown 또는 HTML 문서가 없습니다."));
  renderDocumentPreview();
  if (selectedDocumentPath && documentContentKey !== documentKey(project.id, selectedDocumentPath)) {
    void loadDocument(project.id, selectedDocumentPath);
  }
}

function clampUsage(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) return 0;
  return Math.min(100, Math.max(0, number));
}

function usageRemaining(value) {
  return 100 - clampUsage(value);
}

function formatUsagePercent(value) {
  const percent = clampUsage(value);
  return `${percent >= 10 ? Math.round(percent) : Math.round(percent * 10) / 10}%`;
}

function formatRemainingPercent(value) {
  const percent = usageRemaining(value);
  return `${percent >= 10 ? Math.round(percent) : Math.round(percent * 10) / 10}%`;
}

function formatUsageWindow(minutes) {
  const value = Number(minutes);
  if (!Number.isFinite(value) || value <= 0) return t("사용 한도");
  if (value === 10_080) return t("주간 한도");
  if (value % 1_440 === 0) return t("{0}일 한도", [value / 1_440]);
  if (value % 60 === 0) return t("{0}시간 한도", [value / 60]);
  return t("{0}분 한도", [value]);
}

function formatUsageReset(resetsAt) {
  const seconds = Number(resetsAt);
  if (!Number.isFinite(seconds) || seconds <= 0) return t("초기화 시간 미확인");
  const value = new Date(seconds * 1000);
  const date = new Intl.DateTimeFormat(getLanguage(), { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }).format(value);
  return t("{0} 초기화", [date]);
}

function formatUsageUpdated(updatedAt) {
  const timestamp = Number(updatedAt);
  if (!Number.isFinite(timestamp) || timestamp <= 0) return t("아직 갱신되지 않음");
  const elapsedMinutes = Math.max(0, Math.floor((Date.now() - timestamp) / 60_000));
  if (elapsedMinutes < 1) return t("방금 갱신");
  if (elapsedMinutes < 60) return t("{0}분 전", [elapsedMinutes]);
  const hours = Math.floor(elapsedMinutes / 60);
  if (hours < 24) return t("{0}시간 전", [hours]);
  return t("{0}일 전", [Math.floor(hours / 24)]);
}

function tokenCount(value) {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? Math.trunc(number) : 0;
}

function formatTokenCount(value) {
  return new Intl.NumberFormat(getLanguage()).format(tokenCount(value));
}

function formatCompactTokenCount(value) {
  return new Intl.NumberFormat(getLanguage(), {
    notation: "compact",
    maximumFractionDigits: 1,
  }).format(tokenCount(value));
}

function usagePeriodMeta(period) {
  return t("{0}개 기록", [formatTokenCount(period?.events)]);
}

function usageSvgNode(name, attributes = {}) {
  const node = document.createElementNS("http://www.w3.org/2000/svg", name);
  for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, String(value));
  return node;
}

let usageMeasure = "tokens";
const usageAmount = row => usageMeasure === "usd" ? Number(row?.baselineUsd) || 0 : tokenCount(row?.totalTokens);
const usageMoney = value => '$' + (Number(value) || 0).toLocaleString('en-US', {minimumFractionDigits:2,maximumFractionDigits:2});
const usageFormat = value => usageMeasure === "usd" ? usageMoney(value) : formatTokenCount(value);
const usageCompact = value => usageMeasure === "usd" ? usageMoney(value) : formatCompactTokenCount(value);
$('#usageMeasure').addEventListener('click', event => {
  const measure = event.target.closest('[data-measure]')?.dataset.measure;
  if (!measure) return;
  usageMeasure = measure;
  renderUsageHistory();
});
function renderUsageChart() {
  const history = usageSummary?.history || {};
  const timeline = Array.isArray(history.buckets) ? history.buckets : [];
  const total = usageAmount(history.totals);
  const maximum = Math.max(0, ...timeline.map((bucket) => usageAmount(bucket)));
  ui.usageChartEmpty.hidden = maximum > 0;
  ui.usageChart.hidden = maximum <= 0;
  ui.usageChart.replaceChildren();
  if (maximum <= 0 || timeline.length === 0) return;

  const width = Math.max(240, Math.round(ui.usageChart.clientWidth || 920));
  const height = width < 600 ? 240 : 280;
  const margin = { top: 20, right: 18, bottom: 40, left: 66 };
  const plotWidth = width - margin.left - margin.right;
  const plotHeight = height - margin.top - margin.bottom;
  const slotWidth = plotWidth / timeline.length;
  const barWidth = Math.max(4, Math.min(24, slotWidth * 0.56));
  const labelEvery = Math.max(1, Math.ceil(timeline.length / Math.max(2, Math.floor(plotWidth / 70))));
  const currentKey = text(history?.range?.endDate);
  const svg = usageSvgNode("svg", {
    viewBox: `0 0 ${width} ${height}`,
    preserveAspectRatio: "xMidYMid meet",
    width: "100%",
    height,
    "aria-hidden": "true",
    focusable: "false",
  });

  for (let step = 0; step <= 4; step += 1) {
    const ratio = step / 4;
    const y = margin.top + plotHeight * ratio;
    const value = maximum * (1 - ratio);
    svg.appendChild(usageSvgNode("line", {
      class: "usage-chart-grid-line",
      x1: margin.left,
      x2: width - margin.right,
      y1: y,
      y2: y,
    }));
    const label = usageSvgNode("text", {
      class: "usage-chart-axis-label",
      x: margin.left - 8,
      y: y + 3,
      "text-anchor": "end",
    });
    label.textContent = usageCompact(value);
    svg.appendChild(label);
  }

  timeline.forEach((bucket, index) => {
    const value = usageAmount(bucket);
    const barHeight = value > 0 ? Math.max(2, (value / maximum) * plotHeight) : 0;
    const x = margin.left + index * slotWidth + (slotWidth - barWidth) / 2;
    const y = margin.top + plotHeight - barHeight;
    const bucketKey = text(bucket?.key || bucket?.date);
    const selectedCurrent = bucketKey === currentKey
      || (history?.selection?.mode === "year" && bucketKey === currentKey.slice(0, 7));
    const bar = usageSvgNode("rect", {
      class: `usage-chart-bar${selectedCurrent ? " today" : ""}`,
      x,
      y,
      width: barWidth,
      height: barHeight,
      rx: Math.min(4, barWidth / 2),
    });
    const title = usageSvgNode("title");
    title.textContent = t(usageMeasure === "usd" ? "{0} · {1} USD 기준 환산액 · {2}개 기록" : "{0} · {1} 토큰 · {2}개 기록", [bucketLabel(bucket, usageSelection.mode), usageFormat(value), formatTokenCount(bucket?.events)]);
    bar.appendChild(title);
    svg.appendChild(bar);

    if (index === 0 || index === timeline.length - 1 || (index % labelEvery === 0 && timeline.length - 1 - index >= labelEvery)) {
      const label = usageSvgNode("text", {
        class: "usage-chart-axis-label usage-chart-date-label",
        x: margin.left + index * slotWidth + slotWidth / 2,
        y: height - 9,
        "text-anchor": "middle",
      });
      label.textContent = bucketLabel(bucket, usageSelection.mode);
      svg.appendChild(label);
    }
  });

  ui.usageChart.setAttribute(
    "aria-label",
    t(usageMeasure === "usd" ? "USD 기준 환산액. 합계 {0}, 최고 구간 {1}" : "선택 기간 토큰 사용량 그래프. 합계 {0} 토큰, 최고 구간 {1} 토큰", [usageFormat(total), usageFormat(maximum)]),
  );
  ui.usageChart.appendChild(svg);
}

function usageProviderMeta(limit) {
  const id = text(limit?.limitId).toLowerCase();
  if (limit?.profile?.key) {
    const profile = limit.profile;
    const base = profile.provider === "agy" ? { label: "Antigravity", icon: "✦", color: "#a78bfa" } : profile.provider === "claude" ? { label: "Claude", icon: "✻", color: "#cc785c" } : { label: "Codex", icon: "⬢", color: "#10a37f" };
    return { ...base, key: profile.key, label: profile.id === "default" ? base.label : `${base.label} · ${profile.label}` };
  }
  if (id === "codex" || id.startsWith("codex")) {
    return { key: "codex", label: "Codex", icon: "⬢", color: "#10a37f" };
  }
  if (id === "claude" || id.startsWith("claude")) {
    return { key: "claude", label: "Claude", icon: "✻", color: "#cc785c" };
  }
  if (id === "gemini" || id.startsWith("gemini")) {
    return { key: "gemini", label: "Gemini", icon: "✦", color: "#4796e3" };
  }
  return {
    key: id || "unknown",
    label: text(limit?.limitName || limit?.limitId) || t("기타"),
    icon: "•",
    color: "#8b949e",
  };
}

function usageGroups() {
  const groups = [];
  const byKey = new Map();
  for (const limit of Array.isArray(usageSummary?.limits) ? usageSummary.limits : []) {
    const meta = usageProviderMeta(limit);
    let group = byKey.get(meta.key);
    if (!group) {
      group = { ...meta, limits: [], profile: limit.profile };
      byKey.set(meta.key, group);
      groups.push(group);
    }
    group.limits.push(limit);
  }
  for (const profile of Array.isArray(usageSummary?.profiles) ? usageSummary.profiles : []) {
    const meta = usageProviderMeta({ profile });
    const group = byKey.get(meta.key);
    if (group) { group.profile = profile; group.label = meta.label; }
    else { const next = { ...meta, profile, limits: [] }; groups.push(next); byKey.set(meta.key, next); }
  }
  for (const group of groups) group.limits.sort((a, b) => {
    const base = limit => limit.profile ? limit.limitId === (limit.profile.id === "default" ? limit.profile.provider : limit.profile.key) : false;
    return Number(base(b)) - Number(base(a));
  });
  const order = group => ({ codex: 0, claude: 1, gemini: 2 })[group.key.split(":")[0]] ?? 3;
  return groups.sort((a, b) => order(a) - order(b) || Number(b.profile?.id === "default") - Number(a.profile?.id === "default"));
}

let usageVisibilitySaving = false;
async function changeUsageVisibility(profile) {
  if (usageVisibilitySaving) return;
  usageVisibilitySaving = true;
  ++usageRequestSerial;
  usageLoading = false; usageRefreshing = false;
  renderUsage();
  try {
    const response = await fetch(remotePath("/api/usage/profile-visibility"), { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" }, body: JSON.stringify({ profileKey: profile.key, hidden: profile.visible }) });
    const result = await response.json();
    if (!response.ok) throw new Error(text(result?.error) || `HTTP ${response.status}`);
    usageSummary = { ...usageSummary, limits: result.limits, profiles: result.profiles ?? usageSummary?.profiles, updatedAt: result.updatedAt };
    usageError = "";
  } catch (error) { usageError = error?.message || t("표시 설정을 저장하지 못했습니다."); }
  finally { usageVisibilitySaving = false; renderUsage(); }
}

function usageToneClass(remaining) {
  if (remaining <= 10) return "critical";
  if (remaining <= 30) return "warning";
  return "healthy";
}

function usageLimitName(limit, providerLabel) {
  const label = text(limit?.limitName || limit?.limitId);
  if (!label || label.toLowerCase() === providerLabel.toLowerCase()) return t("기본 한도");
  if (label.toLowerCase().startsWith(`${providerLabel.toLowerCase()} `)) {
    return label.slice(providerLabel.length + 1);
  }
  return label;
}

function usageWindowCard(window, index) {
  const remaining = usageRemaining(window.usedPercent);
  const tone = usageToneClass(remaining);
  const card = make("div", `usage-window usage-tone-${tone}`);
  const heading = make("div", "usage-window-heading");
  heading.append(
    make("span", "", formatUsageWindow(window.windowMinutes)),
    make("strong", "", t("{0} 남음", [formatRemainingPercent(window.usedPercent)])),
  );
  const progress = make("span", "usage-remaining-progress");
  const fill = make("span", "usage-remaining-fill");
  fill.style.width = `${remaining}%`;
  progress.appendChild(fill);
  const meta = make("div", "usage-window-meta");
  meta.append(
    make("span", "", t("{0} 사용", [formatUsagePercent(window.usedPercent)])),
    make("span", "", formatUsageReset(window.resetsAt)),
  );
  card.dataset.window = String(index);
  card.append(heading, progress, meta);
  return card;
}

function usageHistoryCopy(mode) {
  if (mode === "week") return {
    heading: t("주간 토큰 사용량"),
    description: t("연도와 주차를 선택하면 7일 사용량을 조회합니다."),
    unit: t("주"),
    previous: t("전주"),
    previousButton: t("이전 주"),
    currentButton: t("이번 주"),
    nextButton: t("다음 주"),
    average: t("하루"),
    peak: t("일"),
  };
  if (mode === "year") return {
    heading: t("연간 토큰 사용량"),
    description: t("연도를 선택하면 12개월 사용량을 비교합니다."),
    unit: t("연도"),
    previous: t("전년"),
    previousButton: t("이전 연도"),
    currentButton: t("올해"),
    nextButton: t("다음 연도"),
    average: t("월"),
    peak: t("월"),
  };
  return {
    heading: t("월간 토큰 사용량"),
    description: t("연도와 월을 선택하면 일별 사용량을 조회합니다."),
    unit: t("달"),
    previous: t("전월"),
    previousButton: t("이전 달"),
    currentButton: t("이번 달"),
    nextButton: t("다음 달"),
    average: t("하루"),
    peak: t("일"),
  };
}

function usageWeeksInYear(year) {
  const date = new Date(year, 11, 28);
  date.setHours(0, 0, 0, 0);
  date.setDate(date.getDate() + 4 - (date.getDay() || 7));
  const start = new Date(date.getFullYear(), 0, 1);
  return Math.ceil((((date - start) / 86_400_000) + 1) / 7);
}

function adjacentUsageSelection(direction, selection = usageSelection) {
  const next = { ...selection };
  if (next.mode === "year") next.year += direction;
  if (next.mode === "month") {
    next.month += direction;
    if (next.month < 1) { next.month = 12; next.year -= 1; }
    if (next.month > 12) { next.month = 1; next.year += 1; }
  }
  if (next.mode === "week") {
    next.week += direction;
    if (next.week < 1) {
      next.year -= 1;
      next.week = usageWeeksInYear(next.year);
    } else if (next.week > usageWeeksInYear(next.year)) {
      next.year += 1;
      next.week = 1;
    }
  }
  return next;
}

function canSelectUsagePeriod(selection, history = usageSummary?.history) {
  const current = history?.current || {};
  const availableYears = Array.isArray(history?.availableYears) ? history.availableYears : [];
  const latestYear = selection.mode === "week"
    ? Number(current.weekYear ?? current.year)
    : Number(current.year);
  const earliestYear = availableYears.length > 0 ? Math.min(...availableYears) : latestYear || usageNow.getFullYear();
  if (selection.year < earliestYear || selection.year > latestYear) return false;
  if (selection.year < latestYear) return true;
  if (selection.mode === "year") return true;
  if (selection.mode === "week") return selection.week <= Number(current.week);
  return selection.month <= Number(current.month);
}

function replaceSelectOptions(select, values, selectedValue, label) {
  const signature = JSON.stringify([getLanguage(), values]);
  if (select.dataset.options !== signature) {
    select.dataset.options = signature;
    select.replaceChildren(...values.map((value) => {
      const option = document.createElement("option");
      option.value = String(value);
      option.textContent = label(value);
      return option;
    }));
  }
  select.value = String(selectedValue);
}

function renderUsageHistory() {
  const history = usageSummary?.history;
  if (!history?.selection) return;
  const copy = usageHistoryCopy(usageSelection.mode);
  const totals = history.totals || {};
  const previousTotals = history.previous?.totals || {};
  const buckets = Array.isArray(history.buckets) ? history.buckets : [];
  const quickBuckets = Array.isArray(history.quickBuckets) ? history.quickBuckets : [];
  const total = usageAmount(totals);
  const previousTotal = usageAmount(previousTotals);
  const delta = previousTotal > 0 ? ((total - previousTotal) / previousTotal) * 100 : null;
  const visibleEnd = text(history.range?.endDate);
  const visibleBuckets = buckets.filter((bucket) => {
    const key = text(bucket?.key);
    return usageSelection.mode === "year" ? key <= visibleEnd.slice(0, 7) : key <= visibleEnd;
  });
  const averageDivisor = Math.max(1, visibleBuckets.length);
  const peak = visibleBuckets.reduce((best, bucket) => (
    usageAmount(bucket) > usageAmount(best) ? bucket : best
  ), null);

  ui.usageHistoryTitle.textContent = usageMeasure === "usd" ? t("API 기준 환산액 (USD)") : copy.heading;
  for (const button of $('#usageMeasure').querySelectorAll('button')) { button.classList.toggle('selected',button.dataset.measure===usageMeasure); button.setAttribute('aria-pressed',String(button.dataset.measure===usageMeasure)); }
  $('#usageCostNote').hidden = usageMeasure !== 'usd';
  $('#usageCostNote').textContent = t("표준·짧은 문맥 단가 기준. 실제 청구액·주간 한도가 아닙니다. Fast·긴 문맥·캐시 쓰기·도구 비용 제외. 환산 {0}건, 제외 {1}건. 단가 {2}.", [totals.pricedEvents || 0, totals.unpricedEvents || 0, history.pricing?.date || '—']);
  ui.usageHistoryDescription.textContent = copy.description;
  ui.usageHistoryRange.textContent = `${text(history.range?.startDate)} — ${visibleEnd}`;
  ui.usagePreviousPeriod.textContent = copy.previousButton;
  ui.usageCurrentPeriod.textContent = copy.currentButton;
  ui.usageNextPeriod.textContent = copy.nextButton;
  ui.usagePreviousPeriod.disabled = !canSelectUsagePeriod(adjacentUsageSelection(-1), history);
  ui.usageNextPeriod.disabled = !canSelectUsagePeriod(adjacentUsageSelection(1), history);
  for (const button of ui.usageHistoryMode.querySelectorAll("button")) {
    button.classList.toggle("selected", button.dataset.usagePeriod === usageSelection.mode);
  }

  const years = Array.isArray(history.availableYears) && history.availableYears.length > 0
    ? history.availableYears
    : [history.current?.year || usageSelection.year];
  replaceSelectOptions(ui.usageYearSelect, years, usageSelection.year, (value) => t("{0}년", [value]));
  replaceSelectOptions(ui.usageMonthSelect, Array.from({ length: 12 }, (_, index) => index + 1), usageSelection.month, (value) => monthLabel(value));
  replaceSelectOptions(ui.usageWeekSelect, Array.from({ length: usageWeeksInYear(usageSelection.year) }, (_, index) => index + 1), usageSelection.week, (value) => t("{0}주차", [value]));
  ui.usageMonthSelect.hidden = usageSelection.mode !== "month";
  ui.usageWeekSelect.hidden = usageSelection.mode !== "week";
  for (const option of ui.usageMonthSelect.options) {
    option.disabled = usageSelection.year === Number(history.current?.year) && Number(option.value) > Number(history.current?.month);
  }
  for (const option of ui.usageWeekSelect.options) {
    option.disabled = usageSelection.year === Number(history.current?.weekYear ?? history.current?.year)
      && Number(option.value) > Number(history.current?.week);
  }

  const quickRenderKey = JSON.stringify([
    getLanguage(), usageMeasure,
    usageSelection.mode,
    usageSelection.year,
    usageSelection.month,
    usageSelection.week,
    history.current,
    quickBuckets.map((bucket) => [bucket?.value, bucket?.totalTokens, bucket?.baselineUsd]),
  ]);
  if (quickRenderKey !== usageQuickRenderKey) {
    usageQuickRenderKey = quickRenderKey;
    const quickFragment = document.createDocumentFragment();
    for (const bucket of quickBuckets) {
      const value = Number(bucket?.value);
      const period = usageSelection.mode === "week"
        ? { ...usageSelection, week: value }
        : { ...usageSelection, mode: "month", month: value };
      const button = make("button");
      button.type = "button";
      button.dataset.value = String(value);
      button.disabled = !canSelectUsagePeriod(period, history);
      const selected = usageSelection.mode === "week"
        ? value === usageSelection.week
        : usageSelection.mode === "month" && value === usageSelection.month;
      button.classList.toggle("selected", selected);
      button.append(
        make("span", "", usageSelection.mode === "week" ? t("{0}주차", [value]) : monthLabel(value)),
        make("small", "", usageCompact(usageAmount(bucket))),
      );
      quickFragment.appendChild(button);
    }
    ui.usageHistoryQuick.replaceChildren(quickFragment);
    requestAnimationFrame(() => ui.usageHistoryQuick.querySelector(".selected")?.scrollIntoView({ block: "nearest", inline: "center" }));
  }

  ui.usageSelectedLabel.textContent = t("선택 {0}", [copy.unit]);
  ui.usageSelectedTotal.textContent = usageFormat(total);
  ui.usageSelectedMeta.textContent = usagePeriodMeta(totals);
  ui.usageComparisonLabel.textContent = t("{0} 대비", [copy.previous]);
  ui.usageComparisonValue.textContent = delta == null ? "—" : `${delta >= 0 ? "+" : ""}${delta.toFixed(1)}%`;
  ui.usageComparisonValue.className = delta == null ? "" : delta >= 0 ? "usage-summary-healthy" : "usage-summary-critical";
  ui.usageComparisonMeta.textContent = t("{0} 사용량 {1}", [copy.previous, usageFormat(previousTotal)]);
  ui.usageAverageLabel.textContent = t("{0} 평균", [copy.average]);
  ui.usageAverageValue.textContent = usageFormat(usageMeasure === "usd" ? total / averageDivisor : Math.round(total / averageDivisor));
  ui.usageAverageMeta.textContent = t("{0}{1} 집계", [visibleBuckets.length, usageSelection.mode === "year" ? t("개월") : t("일")]);
  ui.usagePeakLabel.textContent = t("최고 사용{0}", [copy.peak]);
  ui.usagePeakValue.textContent = usageFormat(usageAmount(peak));
  ui.usagePeakMeta.textContent = peak ? bucketLabel(peak, usageSelection.mode) : "—";
  ui.usageChartTitle.textContent = usageSelection.mode === "year"
    ? t("{0}년 월별 사용량", [usageSelection.year])
    : usageSelection.mode === "week"
      ? t("{0}년 {1}주차 일별 사용량", [usageSelection.year, usageSelection.week])
      : t("{0} · {1} 일별 사용량", [usageSelection.year, monthLabel(usageSelection.month, "long")]);
  ui.usageChartDescription.textContent = usageSelection.mode === "year"
    ? t("월별 장기 추세를 비교합니다.")
    : t("선택 기간 안의 일별 사용량 분포입니다.");
  ui.usageChartSummary.textContent = t("{0}{1} 합계 {2}", [visibleBuckets.length, usageSelection.mode === "year" ? t("개월") : t("일"), usageFormat(total)]);
  ui.usageBreakdownTitle.textContent = t("선택 {0} 토큰 상세", [copy.unit]);
  ui.usageTotalTokens.textContent = formatTokenCount(totals.totalTokens);
  ui.usageInputTokens.textContent = formatTokenCount(totals.inputTokens);
  ui.usageOutputTokens.textContent = formatTokenCount(totals.outputTokens);
  ui.usageCacheReadTokens.textContent = formatTokenCount(totals.cacheReadTokens);
  ui.usageCacheWriteTokens.textContent = formatTokenCount(totals.cacheWriteTokens);
  ui.usageReasoningTokens.textContent = formatTokenCount(totals.reasoningOutputTokens);
  renderUsageChart();
}

function renderUsage() {
  const allGroups = usageGroups();
  const current = group => group.profile?.visible !== false;
  const groups = allGroups.filter(current);
  const otherGroups = allGroups.filter(group => !current(group));
  const tokens = usageSummary?.tokens || {};
  const windows = groups.flatMap((group) => group.limits.flatMap((limit) => (
    [limit?.primary, limit?.secondary].filter((window) => (
      window && Number.isFinite(Number(window.usedPercent))
    ))
  )));
  const remaining = windows.length > 0
    ? Math.min(...windows.map((window) => usageRemaining(window.usedPercent)))
    : null;
  const updatedAt = Math.max(
    0,
    ...groups.flatMap((group) => group.limits.map((limit) => Number(limit?.updatedAt) || 0)),
  );
  ui.usageProviderCount.textContent = String(groups.length);
  ui.usageTokenEvents.textContent = t("{0}개 사용 기록 기준", [formatTokenCount(tokens.events)]);
  if (usageSummary?.tokensUpdatedAt) ui.usageTokenEvents.textContent += ` · ${formatUsageUpdated(usageSummary.tokensUpdatedAt)}`;
  if (usageSummary?.tokensRefreshPending) ui.usageTokenEvents.textContent += ` · ${t("사용 기록 집계 중…")}`;
  renderUsageHistory();
  ui.usageProviderSummary.textContent = String(groups.length);
  ui.usageRemainingSummary.textContent = remaining == null
    ? "—"
    : `${remaining >= 10 ? Math.round(remaining) : Math.round(remaining * 10) / 10}%`;
  ui.usageRemainingSummary.className = remaining == null
    ? ""
    : `usage-summary-${usageToneClass(remaining)}`;
  ui.usageUpdatedSummary.textContent = formatUsageUpdated(updatedAt);
  ui.refreshUsageButton.disabled = usageLoading || usageVisibilitySaving || usageSummary?.refreshPending === true;
  ui.refreshUsageButton.textContent = usageRefreshing || usageSummary?.refreshPending ? t("갱신 중…") : t("새로고침");

  if (usageError) {
    ui.usageMessage.hidden = false;
    ui.usageMessage.dataset.state = "error";
    ui.usageMessage.textContent = t("사용량을 불러오지 못했습니다: {0}", [usageError]);
  } else if (usageLoading && !usageSummary) {
    ui.usageMessage.hidden = false;
    ui.usageMessage.dataset.state = "loading";
    ui.usageMessage.textContent = t("Codex·Claude 사용량을 확인하고 있습니다.");
  } else if (usageSummary?.tokensRefreshFailed) {
    ui.usageMessage.hidden = false;
    ui.usageMessage.dataset.state = "error";
    ui.usageMessage.textContent = t("일부 사용 기록을 갱신하지 못했습니다. 저장된 집계를 표시합니다. 새로고침으로 다시 시도하세요.");
  } else if (groups.length === 0) {
    ui.usageMessage.hidden = false;
    ui.usageMessage.dataset.state = "empty";
    ui.usageMessage.textContent = otherGroups.length ? t("기본 화면에 표시 중인 계정이 없습니다. 이전·기타 프로필에서 다시 표시할 수 있습니다.") : t("사용량 정보가 아직 없습니다. Codex 또는 Claude 세션을 실행한 뒤 새로고침하세요.");
  } else {
    ui.usageMessage.hidden = true;
    delete ui.usageMessage.dataset.state;
  }

  const expanded = new Set([...ui.usageProviderGrid.querySelectorAll("details[open][data-usage-section]")].map(element => element.dataset.usageSection));
  const fragment = document.createDocumentFragment();
  const review = make("details", "usage-profile-review");
  review.dataset.usageSection = "profile-review";
  review.open = expanded.has("profile-review");
  review.append(make("summary", "", t("이전·기타 프로필 {0}개", [otherGroups.length])), make("p", "usage-profile-note", t("이전용 이름으로 보관된 프로필, 등록이 해제된 계정과 직접 숨긴 프로필입니다. 표시를 숨겨도 로그인·대화·사용량 기록은 유지됩니다. 이름이나 사용률만으로 같은 계정으로 합치지 않습니다.")));
  for (const provider of allGroups) {
    const card = make("section", "usage-provider-card");
    card.dataset.provider = provider.key;
    const header = make("div", "usage-provider-heading");
    const identity = make("div", "usage-provider-identity");
    const icon = make("span", "usage-provider-icon", provider.icon);
    icon.style.color = provider.color;
    const title = make("div");
    title.append(make("strong", "", provider.label));
    const plan = provider.limits.find((limit) => text(limit?.planType))?.planType;
    if (plan) title.append(make("span", "", text(plan)));
    identity.append(icon, title);
    const providerUpdated = Math.max(
      0,
      ...provider.limits.map((limit) => Number(limit?.updatedAt) || 0),
    );
    header.append(identity, make("span", "usage-provider-updated", formatUsageUpdated(providerUpdated)));
    const profile = provider.profile;
    if (profile) {
      const toggle = make("button", "usage-profile-toggle", profile.visible ? t("기본 표시에서 숨기기") : t("기본 화면에 표시"));
      toggle.type = "button"; toggle.disabled = usageVisibilitySaving;
      toggle.onclick = () => void changeUsageVisibility(profile);
      header.append(toggle);
    }

    const limitList = make("div", "usage-limit-list");
    if (profile?.routing) {
      const routing = make("p", "usage-profile-note", t(profile.routing.enabled ? "분산 참여" : "분산 제외 · 사용량 표시 유지"));
      routing.dataset.routing = profile.routing.enabled ? "included" : "excluded";
      limitList.append(routing);
      const status = profile.refresh?.status;
      if (status && status !== "success") limitList.append(make("p", "usage-profile-note", t(
        status === "refreshing" ? "최신 한도 조회 중…"
          : status === "login_required" ? "로그인이 필요합니다. 계정 관리·분산에서 다시 로그인하세요."
          : status === "unavailable" ? "한도를 아직 조회하지 않았습니다."
          : "한도 갱신에 실패했습니다. 이전 조회값을 유지합니다.")));
    }
    if (!provider.limits.length) limitList.append(make("p", "usage-profile-note", t("한도 확인 전입니다. 등록된 계정의 한도가 수집되면 표시됩니다.")));
    const extras = make("details", "usage-extra-limits");
    extras.dataset.usageSection = provider.key;
    extras.open = expanded.has(provider.key);
    extras.append(make("summary", "", t("추가 한도 {0}개", [Math.max(0, provider.limits.length - 1)])));
    for (const [limitIndex, limit] of provider.limits.entries()) {
      const limitCard = make("article", "usage-limit-card");
      limitCard.appendChild(make("strong", "usage-limit-name", usageLimitName(limit, provider.label)));
      limitCard.appendChild(make("small", "usage-provider-updated", formatUsageUpdated(Number(limit.updatedAt) || 0)));
      const limitWindows = [limit?.primary, limit?.secondary].filter((window) => (
        window && Number.isFinite(Number(window.usedPercent))
      ));
      const windowGrid = make("div", "usage-window-grid");
      limitWindows.forEach((window, index) => windowGrid.appendChild(usageWindowCard(window, index)));
      limitCard.appendChild(windowGrid);
      if (limit?.credits?.unlimited || limit?.credits?.hasCredits) {
        limitCard.appendChild(make(
          "p",
          "usage-credit",
          limit.credits.unlimited
            ? t("추가 사용량 무제한")
            : t("추가 사용량 {0}", [text(limit.credits.balance) || t("확인 가능")]),
        ));
      }
      (limitIndex === 0 ? limitList : extras).appendChild(limitCard);
    }
    if (provider.limits.length > 1) limitList.appendChild(extras);
    card.append(header, limitList);
    if (profile && !profile.registered) card.append(make("p", "usage-profile-note", t("등록된 계정이 없는 저장된 한도입니다.")));
    (current(provider) ? fragment : review).appendChild(card);
  }
  if (otherGroups.length) fragment.appendChild(review);
  ui.usageProviderGrid.replaceChildren(fragment);
}

function scheduleUsageRefresh() {
  if (selection.type !== "usage" || accountPoolView.view() === 'sessions' || document.hidden || !nativePageActive) {
    window.clearTimeout(usageRefreshPollTimer);
    usageRefreshPollTimer = 0;
    return;
  }
  if (usageRefreshPollTimer) return;
  usageRefreshPollTimer = window.setTimeout(() => {
    usageRefreshPollTimer = 0;
    if (selection.type === "usage" && !document.hidden && nativePageActive &&
      !usageLoading && !usageVisibilitySaving) void loadUsage(false);
    else scheduleUsageRefresh();
  }, usageSummary?.refreshPending || usageSummary?.tokensRefreshPending ? 1_000 : 30_000);
}

async function loadUsage(refresh = false) {
  if (usageVisibilitySaving) return;
  const requestSerial = ++usageRequestSerial;
  // Keep the user's requested period stable while the previous history is
  // still rendered. renderUsage() must never be allowed to turn this request
  // back into the period from the last response.
  const requestedSelection = { ...usageSelection };
  usageLoadAttempted = true;
  usageLoading = true;
  usageRefreshing = refresh;
  usageError = "";
  renderUsage();
  try {
    const query = new URLSearchParams({
      period: requestedSelection.mode,
      year: String(requestedSelection.year),
    });
    if (requestedSelection.mode === "month") query.set("month", String(requestedSelection.month));
    if (requestedSelection.mode === "week" && requestedSelection.week != null) query.set("week", String(requestedSelection.week));
    if (refresh) query.set("refresh", "1");
    const response = await fetch(remotePath(`/api/usage?${query}`), {
      cache: "no-store",
      credentials: "same-origin",
    });
    if (response.status === 401 || response.status === 403) {
      location.reload();
      return;
    }
    const result = await response.json();
    if (!response.ok) throw new Error(text(result?.error) || `HTTP ${response.status}`);
    if (requestSerial !== usageRequestSerial) return;
    usageSummary = {
      updatedAt: Number(result?.updatedAt) || 0,
      tokensUpdatedAt: Number(result?.tokensUpdatedAt) || 0,
      tokensRefreshPending: result?.tokensRefreshPending === true,
      tokensRefreshFailed: result?.tokensRefreshFailed === true,
      refreshPending: result?.refreshPending === true,
      limits: Array.isArray(result?.limits) ? result.limits : [],
      profiles: Array.isArray(result?.profiles) ? result.profiles : [],
      tokens: result?.tokens && typeof result.tokens === "object" ? result.tokens : {},
      periods: result?.periods && typeof result.periods === "object" ? result.periods : {},
      timeline: Array.isArray(result?.timeline) ? result.timeline : [],
      history: result?.history && typeof result.history === "object" ? result.history : null,
    };
    if (usageSummary.history?.selection) {
      usageSelection = { ...usageSelection, ...usageSummary.history.selection };
    }
    usageLoadedAt = Date.now();
  } catch (error) {
    if (requestSerial !== usageRequestSerial) return;
    usageError = error instanceof Error ? error.message : String(error);
  } finally {
    if (requestSerial !== usageRequestSerial) return;
    usageLoading = false;
    usageRefreshing = false;
    renderUsage();
    window.clearTimeout(usageRefreshPollTimer);
    usageRefreshPollTimer = 0;
    scheduleUsageRefresh();
  }
}

function renderSelection() {
  taskButtonCopy.querySelector('strong').textContent = t('작업 흐름');
  document.getElementById('taskFlowView').hidden = selection.type !== 'tasks';
  taskButton.classList.toggle('selected', selection.type === 'tasks');
  if (selection.type === 'tasks') taskFlow.enter(); else taskFlow.leave();
  syncFileDownloadButtons();
  hosting.translate();
  accountPoolView.translate();
  sessionUsageView.translate();
  ui.appShell.dataset.view = selection.type;
  document.documentElement.classList.toggle(
    "remote-workspace-locked",
    ["screen", "session", "documents", "usage"].includes(selection.type),
  );
  ui.monitorView.hidden = selection.type !== "monitor";
  ui.screenView.hidden = selection.type !== "screen";
  ui.documentsView.hidden = selection.type !== "documents";
  if (ui.documentsView.hidden) ui.documentMarkdown.querySelectorAll("video").forEach(video => video.pause());
  ui.usageView.hidden = selection.type !== "usage";
  if (selection.type !== "usage") accountPoolView.leave(); else accountPoolView.enter();
  if (selection.type !== 'usage') sessionUsageView.leave(); else sessionUsageView.enter();
  ui.hostingView.hidden = selection.type !== "hosting";
  if (selection.type === "hosting" && !hostingLoaded) { hostingLoaded = true; void hosting.load(); }
  ui.sessionView.hidden = selection.type !== "session";
  syncDocumentSidebar();
  if (selection.type === "monitor") renderMonitor();
  if (selection.type === "screen") renderScreen();
  if (selection.type === "documents") renderDocuments();
  if (selection.type === "usage") {
    renderUsage();
    if (!usageLoadAttempted && accountPoolView.view() !== 'sessions') void loadUsage(true);
  }
  scheduleUsageRefresh();
  if (selection.type === "session") renderSession();
  syncTerminal();
  syncSessionView();
  sessionNotesView.update();
  workspaceReview.update();
  ui.chatButton.classList.toggle('selected', ['session','screen','monitor'].includes(selection.type));
  ui.chatButton.setAttribute('aria-current', ['session','screen','monitor'].includes(selection.type) ? 'page' : 'false');
  ui.overviewButton.classList.toggle("selected", selection.type === "monitor");
  ui.documentsButton.classList.toggle("selected", selection.type === "documents");
  ui.usageButton.classList.toggle("selected", selection.type === "usage");
  ui.hostingButton.classList.toggle("selected", selection.type === "hosting");
  ui.mobileHostingButton.classList.toggle("active", selection.type === "hosting");
  ui.mobileMonitorButton.classList.toggle("active", selection.type === "monitor");
  ui.mobileSessionsButton.classList.toggle("active", ["screen", "session"].includes(selection.type));
  ui.mobileDocumentsButton.classList.toggle("active", selection.type === "documents");
  ui.mobileUsageButton.classList.toggle("active", selection.type === "usage");
  for (const button of document.querySelectorAll(".mobile-nav button")) {
    if (button.classList.contains("active")) button.setAttribute("aria-current", "page");
    else button.removeAttribute("aria-current");
  }
}

function closeSidebar() {
  ui.navigationPane.classList.remove("open");
  ui.sidebarBackdrop.classList.remove("visible");
  updateSidebarToggleState();
}

function openSidebar(section) {
  ui.navigationPane.classList.add("open");
  ui.sidebarBackdrop.classList.add("visible");
  updateSidebarToggleState();
  requestAnimationFrame(() => section?.scrollIntoView({ block: "start" }));
}

function selectMonitor(filter = activeFilter) {
  setActiveFilter(filter, { updateHistory: false });
  selection = defaultWorkspaceSelection();
  returnScreenId = selection.type === "screen" ? selection.id : null;
  mobilePaneId = null;
  screenRenderKey = "";
  updateUrl({ push: true });
  renderNavigation();
  renderSelection();
  closeSidebar();
}

function selectScreen(id) {
  const screen = screenGroups().find((candidate) => candidate.id === id);
  if (!screen) return;
  if (isChatOnly()) {
    const agentId = preferredSessionId(screen);
    if (agentId) selectSession(agentId);
    return;
  }
  selection = { type: "screen", id };
  returnScreenId = id;
  mobilePaneId = null;
  screenRenderKey = "";
  updateUrl({ push: true });
  renderNavigation();
  renderSelection();
  closeSidebar();
}

function availableSessionTools() {
  const known = new Map([
    ["claude", { id: "claude", label: "Claude Code", supportsDangerous: true }],
    ["codex", { id: "codex", label: "Codex", supportsDangerous: true }],
    ["qwen", { id: "qwen", label: "Qwen", supportsDangerous: true }],
    ["agy", { id: "agy", label: "Antigravity CLI", supportsDangerous: true }],
    ["cline", { id: "cline", label: "Cline", supportsDangerous: false }],
    ["none", { id: "none", label: "Shell only", supportsDangerous: false }],
  ]);
  const configured = remoteState.view?.availableTools;
  if (!Array.isArray(configured)) return [...known.values()];
  return configured.flatMap((candidate) => {
    const tool = known.get(text(candidate?.id));
    if (!tool) return [];
    return [{
      ...tool,
      label: text(candidate?.label) || tool.label,
      supportsDangerous: tool.supportsDangerous && Boolean(candidate?.supportsDangerous),
      dangerousDefault: candidate?.dangerousDefault !== false,
    }];
  });
}

function nextRemoteSessionName(projectId) {
  const count = allAgents().filter((agent) => agent.projectId === projectId).length;
  return `Session ${count + 1}`;
}

function syncSessionEditorDangerous() {
  const tool = availableSessionTools().find((candidate) => candidate.id === ui.sessionEditorTool.value);
  const supported = Boolean(tool?.supportsDangerous);
  ui.sessionEditorDangerousField.hidden = !supported;
  if (!supported) ui.sessionEditorDangerous.checked = false;
}

function sessionEditorDangerousDefault(toolId) {
  const tool = availableSessionTools().find(candidate => candidate.id === toolId);
  return Boolean(tool?.supportsDangerous && tool.dangerousDefault !== false);
}

function syncSessionEditorAccounts() {
  const project = remoteState.view?.projects?.find(item => item.id === ui.sessionEditorProject.value);
  const localCreation = sessionEditorMode === "create" && project && !project.sshHostId;
  ui.sessionEditorPoolField.hidden = !localCreation || ui.sessionEditorTool.value !== "codex"
    || !sessionEditorPoolEnabled || sessionEditorPoolChoices.length === 0;
  ui.sessionEditorClaudeField.hidden = !localCreation || ui.sessionEditorTool.value !== "claude" || !sessionEditorClaudeEnabled;
}

function setSessionEditorBusy(busy) {
  for (const control of ui.sessionEditorForm.elements) control.disabled = busy;
  ui.sessionEditorSubmit.textContent = busy
    ? t("처리 중…")
    : sessionEditorMode === "rename" ? t("저장") : t("생성");
}

function closeSessionEditor() {
  if (ui.sessionEditorOverlay.hidden) return;
  ui.sessionEditorOverlay.hidden = true;
  sessionEditorMode = null;
  sessionEditorAgentId = null;
  ++sessionEditorAccountRequest;
  ui.sessionEditorMessage.hidden = true;
  setSessionEditorBusy(false);
  const previousFocus = sessionEditorPreviousFocus;
  sessionEditorPreviousFocus = null;
  previousFocus?.focus?.();
}

function openCreateSessionEditor() {
  const projects = Array.isArray(remoteState.view?.projects)
    ? remoteState.view.projects.filter((project) => text(project?.id))
    : [];
  const tools = availableSessionTools();
  if (projects.length === 0) {
    showToast(t("세션을 생성할 프로젝트가 없습니다."));
    return;
  }
  if (tools.length === 0) {
    showToast(t("설정에서 사용할 AI 도구를 먼저 활성화해 주세요."));
    return;
  }
  sessionEditorPreviousFocus = document.activeElement;
  sessionEditorMode = "create";
  sessionEditorAgentId = null;
  ui.sessionEditorTitle.textContent = t("새 세션");
  ui.sessionEditorProjectField.hidden = false;
  ui.sessionEditorToolField.hidden = false;
  ui.sessionEditorSubmit.textContent = t("생성");
  ui.sessionEditorMessage.hidden = true;

  const selectedProjectId = selectedAgent()?.projectId
    || text(remoteState.view?.activeProjectId)
    || projects[0].id;
  ui.sessionEditorProject.replaceChildren(...projects.map((project) => {
    const option = make("option", "", text(project.name) || project.id);
    option.value = project.id;
    return option;
  }));
  ui.sessionEditorProject.value = projects.some((project) => project.id === selectedProjectId)
    ? selectedProjectId
    : projects[0].id;
  ui.sessionEditorTool.replaceChildren(...tools.map((tool) => {
    const option = make("option", "", tool.label);
    option.value = tool.id;
    return option;
  }));
  const preferences = launchPreferences();
  ui.sessionEditorTool.value = tools.some(tool => tool.id === preferences.agent) ? preferences.agent : tools[0].id;
  sessionEditorPoolChoices = [];
  sessionEditorPoolEnabled = false;
  sessionEditorClaudeEnabled = false;
  ui.sessionEditorPool.value = "";
  syncSessionEditorAccounts();
  const accountRequest = ++sessionEditorAccountRequest;
  void requestJson("/api/account-pool", { cache: "no-store", credentials: "same-origin" }).then(({ response, data }) => {
    if (!response.ok || accountRequest !== sessionEditorAccountRequest || sessionEditorMode !== "create") return;
    sessionEditorPoolChoices = Array.isArray(data?.accounts) ? data.accounts : [];
    sessionEditorPoolEnabled = data?.enabled === true;
    const automatic = make("option", "", t("자동 배정")); automatic.value = "";
    ui.sessionEditorPool.replaceChildren(automatic, ...sessionEditorPoolChoices.map(account => {
      const option = make("option", "", account.label + (account.available ? "" : ` · ${t("사용 불가")}`));
      option.value = account.id; option.disabled = !account.available;
      return option;
    }));
    syncSessionEditorAccounts();
  }).catch(() => {});
  void requestClaudeAccounts().then(data => {
    if (accountRequest !== sessionEditorAccountRequest || sessionEditorMode !== "create" ||
        !data?.canManage || !data.enabled || !Array.isArray(data.accounts)) return;
    const fallback = make("option", "", t("새 세션 기본 계정"));
    fallback.value = "";
    ui.sessionEditorClaude.replaceChildren(fallback, ...data.accounts.map(account => {
      const ready = account.id === "default" || account.state === "saved";
      const label = account.id === "default" ? t("기존 로그인") : account.label;
      const option = make("option", "", label + (ready ? "" : ` · ${t("로그인 필요")}`));
      option.value = account.id;
      option.disabled = !ready;
      return option;
    }));
    sessionEditorClaudeEnabled = true;
    syncSessionEditorAccounts();
  }).catch(() => {});
  ui.sessionEditorName.value = nextRemoteSessionName(ui.sessionEditorProject.value);
  ui.sessionEditorDangerous.checked = sessionEditorDangerousDefault(ui.sessionEditorTool.value);
  syncSessionEditorDangerous();
  ui.sessionEditorOverlay.hidden = false;
  ui.sessionEditorName.focus();
  ui.sessionEditorName.select();
}

function openRenameSessionEditor() {
  const agent = selectedAgent();
  if (!agent) return;
  sessionEditorPreviousFocus = document.activeElement;
  sessionEditorMode = "rename";
  sessionEditorAgentId = agent.id;
  ui.sessionEditorTitle.textContent = t("세션 이름 변경");
  ui.sessionEditorProjectField.hidden = true;
  ui.sessionEditorToolField.hidden = true;
  ui.sessionEditorPoolField.hidden = true;
  ui.sessionEditorClaudeField.hidden = true;
  ui.sessionEditorDangerousField.hidden = true;
  ui.sessionEditorSubmit.textContent = t("저장");
  ui.sessionEditorMessage.hidden = true;
  ui.sessionEditorName.value = text(agent.name || agent.id);
  ui.sessionEditorOverlay.hidden = false;
  ui.sessionEditorName.focus();
  ui.sessionEditorName.select();
}

async function waitForCreatedSession(id) {
  for (let attempt = 0; attempt < 16; attempt += 1) {
    await new Promise((resolve) => setTimeout(resolve, attempt === 0 ? 120 : 300));
    await fetchState({ quiet: true });
    if (agentMap().has(id)) {
      selectSession(id);
      return true;
    }
  }
  return false;
}

async function submitSessionEditor() {
  if (!sessionEditorMode) return;
  const name = ui.sessionEditorName.value.trim();
  if (!name) {
    ui.sessionEditorMessage.textContent = t("세션 이름을 입력해 주세요.");
    ui.sessionEditorMessage.hidden = false;
    ui.sessionEditorName.focus();
    return;
  }
  setSessionEditorBusy(true);
  ui.sessionEditorMessage.hidden = true;
  try {
    const creating = sessionEditorMode === "create";
    const body = creating
      ? {
          projectId: ui.sessionEditorProject.value,
          name,
          aiToolId: ui.sessionEditorTool.value,
          codexPoolAccountId: ui.sessionEditorPoolField.hidden ? undefined : ui.sessionEditorPool.value || undefined,
          claudeAccountId: ui.sessionEditorClaudeField.hidden ? undefined : ui.sessionEditorClaude.value || undefined,
          dangerous: ui.sessionEditorDangerous.checked,
        }
      : { id: sessionEditorAgentId, name };
    const response = await fetch(
      remotePath(creating ? "/api/session/create" : "/api/session/rename"),
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify(body),
      },
    );
    if (!response.ok) throw new Error(await apiError(response));
    const result = await response.json();
    if (creating) { try { localStorage.setItem(launchPreferenceKey, JSON.stringify({ agent: body.aiToolId })); } catch {} }
    if (!creating) {
      remoteState.agents = remoteState.agents.map((agent) => (
        agent.id === body.id ? { ...agent, name } : agent
      ));
      remoteState.view.agents = remoteState.view.agents.map((agent) => (
        agent.id === body.id ? { ...agent, name } : agent
      ));
      renderNavigation();
      renderSelection();
    }
    closeSessionEditor();
    showToast(creating ? t("새 세션을 생성했습니다.") : t("세션 이름을 변경했습니다."));
    if (creating && result.id) {
      if (!(await waitForCreatedSession(result.id))) {
        showToast(t("세션은 생성됐지만 목록 동기화가 지연되고 있습니다. 새로고침해 주세요."));
      }
    } else {
      setTimeout(() => { void fetchState({ quiet: true }); }, 250);
    }
  } catch (error) {
    setSessionEditorBusy(false);
    ui.sessionEditorMessage.textContent = error.message || String(error);
    ui.sessionEditorMessage.hidden = false;
  }
}

function selectSession(id, fromScreenId = null) {
  if (!agentMap().has(id)) return;
  setSessionToolsOpen(false);
  acknowledgeCompletion(id);
  lastViewedSessionId = id;
  workspaceReview.close();
  selection = { type: "session", id };
  returnScreenId = isChatOnly() ? null : fromScreenId;
  updateUrl({ push: true });
  renderNavigation();
  renderSelection();
  if (isMobile()) closeSidebar();
}

function selectDocuments(projectId = null) {
  const projects = localDocumentProjects();
  projectId ||= selectedAgent()?.projectId || agentMap().get(lastViewedSessionId)?.projectId;
  const id = projects.some((project) => project.id === projectId)
    ? projectId
    : projects[0]?.id;
  if (!id) {
    showToast(t("Remote에서 볼 수 있는 로컬 프로젝트가 없습니다."));
    return;
  }
  const projectChanged = selection.type !== "documents" || selection.id !== id;
  selection = { type: "documents", id };
  returnScreenId = null;
  if (projectChanged) {
    selectedDocumentPath = null;
    documentRaw = false;
    documentContent = null;
    documentContentKey = "";
    documentContentError = "";
    documentSidebarOpen = true;
  }
  updateUrl({ push: true });
  renderNavigation();
  renderSelection();
  closeSidebar();
}

function selectHosting() {
  selection = { type: "hosting", id: null }; returnScreenId = null;
  updateUrl({ push: true }); renderNavigation(); renderSelection(); closeSidebar();
}

function selectUsage() {
  selection = { type: "usage", id: null };
  returnScreenId = null;
  updateUrl({ push: true });
  renderNavigation();
  renderSelection();
  closeSidebar();
  if (!usageLoading && (!usageSummary || Date.now() - usageLoadedAt >= 60_000)) {
    void loadUsage(true);
  }
}

function conversationId(agent) { return agent?.hook?.session_id || agent?.lastSessionId || chatHistoryStore.get(agent?.id)?.sessionId || undefined; }
const queueInputGate = createQueueInputGate({ inspect: async (id, sessionId) => {
  const query = new URLSearchParams({ id, ...(sessionId ? { sessionId } : {}) });
  const { response, data } = await requestJson('/api/session/input-status?' + query, { credentials: 'same-origin', cache: 'no-store' }, 5000);
  if ([404, 501].includes(response.status)) return { supported: false, ready: false };
  if (!response.ok || data.id !== id) throw new Error('Input status unavailable');
  return data;
} });
async function sendInput(agentId, message, { quiet = false, requestId = submissionId(), steering = false, replaceDraft = false, sessionId = conversationId(agentMap().get(agentId)) } = {}) {
  const text = message.trim();
  if (!agentId || !text) return false;
  blockedSubmissions.delete(requestId);
  const previousConversation = { sessionId: chatHistoryStore.get(agentId)?.sessionId,
    rawKey: rawChatKeys.get(agentId) || '0' };
  try {
    const { response, data: result } = await requestJson("/api/session/submit", {
      method: "POST",
      credentials: "same-origin",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ id: agentId, message: text, requestId, steering, sessionId, ...(replaceDraft ? { replaceDraft: true } : {}) }),
    });
    if (!response.ok) {
      if (response.status === 409 && (result.outcome === "unknown" ||
          String(result.error || "").includes("submission outcome unknown"))) {
        uncertainSubmissions.add(requestId);
      }
      if (result.outcome === 'not-sent' && result.reason === 'composer-not-ready') blockedSubmissions.add(requestId);
      throw new Error(result.error || `HTTP ${response.status}`);
    }
    uncertainSubmissions.delete(requestId);
    blockedSubmissions.delete(requestId);
    if (!steering) queueInputGate.sent(agentId, sessionId);
    if (/^\/clear(?:\s|$)/.test(text) || (agentMap().get(agentId)?.aiToolId === 'codex' && /^\/new(?:\s|$)/.test(text))) {
      clearRemoteChatHistory(agentId, previousConversation);
      if (!quiet) showToast(t('새 대화를 시작했습니다.'));
    } else if (!quiet) showToast(t("전송했습니다."));
    setTimeout(() => fetchState({ quiet: true }), 250);
    return true;
  } catch (error) {
    if (!quiet) showToast(blockedSubmissions.has(requestId)
      ? t('터미널 입력란이 비어 있지 않거나 준비되지 않았습니다. 기존 입력을 확인하세요. 새 메시지는 보내지 않았습니다.')
      : uncertainSubmissions.has(requestId)
      ? t("전송 결과를 확인할 수 없습니다. 대화와 터미널을 확인하세요.")
      : t("전송 실패: {0}", [error.message]));
    return false;
  }
}

const ATTACHMENT_EXTENSIONS = new Map([
  ["image/png", "png"],
  ["image/jpeg", "jpg"],
  ["image/gif", "gif"],
  ["image/webp", "webp"],
  ["image/bmp", "bmp"],
  ["application/zip", "zip"],
  ["text/plain", "txt"],
  ["text/markdown", "md"],
  ["text/html", "html"],
]);

function currentAttachments() {
  const agent = selectedAgent();
  if (!agent) return [];
  if (!attachmentDrafts.has(agent.id)) attachmentDrafts.set(agent.id, []);
  return attachmentDrafts.get(agent.id);
}

function updateComposerSendState() {
  taskModeButton.hidden = selection.type !== 'session' || agentMap().get(selection.id)?.aiToolId !== 'codex';
  taskModeButton.textContent = taskModes.has(selection.id) ? '작업 분담 켜짐' : '작업 분담 꺼짐';
  taskModeButton.setAttribute('aria-pressed', String(taskModes.has(selection.id)));
  updateWorking();
  const agent = selectedAgent();
  const attachments = currentAttachments();
  const hasMessage = Boolean(ui.messageInput.value.trim());
  const hasReadyAttachment = attachments.some((attachment) => attachment.path && !attachment.error);
  const attachmentBlocked = attachments.some((attachment) => attachment.uploading || (attachment.retryFile && attachment.error));
  const inactiveTerminal = Boolean(
    agent && ["offline", "recovering", "starting"].includes(statusOf(agent)) && sessionViewMode === "term"
  );
  const initializingTerminal = Boolean(
    agent && ["recovering", "starting"].includes(statusOf(agent)) && sessionViewMode === "term"
  );
  ui.messageInput.disabled = inactiveTerminal;
  const waitingForAnswer = sessionViewMode === 'chat' && blockingPrompt(agent);
  ui.messageInput.placeholder = inactiveTerminal
    ? initializingTerminal
      ? t("세션 초기화가 끝나면 입력할 수 있습니다")
      : t("비활성 세션은 채팅 모드에서 활성화할 수 있습니다")
    : waitingForAnswer ? t('답변 대기 중 · 새 메시지는 예약됩니다')
      : isChatOnly() ? t("메시지 입력") : t("메시지 입력 · Enter 전송 · Shift+Enter 줄바꿈");
  ui.sendButton.textContent = t(waitingForAnswer ? '예약' : '전송');
  voiceButton.disabled = !mic.busy && (inactiveTerminal || !agent);
  ui.sendButton.disabled = mic.busy || sendingAgents.has(agent?.id) || inactiveTerminal || attachmentBlocked || (!hasMessage && !hasReadyAttachment);
  ui.attachmentButton.disabled = inactiveTerminal || !agent || Boolean(agent.sshHostId) || attachments.length >= MAX_ATTACHMENTS;
  ui.attachmentButton.title = agent?.sshHostId
    ? t("SSH 세션은 파일 첨부를 지원하지 않습니다")
    : inactiveTerminal
      ? initializingTerminal
        ? t("세션 초기화가 끝나면 첨부할 수 있습니다")
        : t("비활성 세션은 채팅 모드에서 활성화할 수 있습니다")
    : t("이미지, 텍스트 문서 또는 ZIP 첨부 · 클립보드 붙여넣기 · 드래그 앤 드롭 지원");
}

function resizeComposerInput() {
  const input = ui.messageInput;
  if (!input) return;
  const chatScroll = captureChatScroll();
  input.style.height = "auto";
  const styles = getComputedStyle(input);
  const minHeight = Number.parseFloat(styles.minHeight) || 42;
  const viewportHeight = window.visualViewport?.height || window.innerHeight || 700;
  const fallbackMaxHeight = isMobile()
    ? Math.min(180, viewportHeight * 0.32)
    : Math.min(220, viewportHeight * 0.34);
  const maxHeight = Number.parseFloat(styles.maxHeight) || fallbackMaxHeight;
  const borderHeight = (Number.parseFloat(styles.borderTopWidth) || 0)
    + (Number.parseFloat(styles.borderBottomWidth) || 0);
  const contentHeight = Math.max(input.scrollHeight + borderHeight, minHeight);
  const nextHeight = Math.min(contentHeight, maxHeight);
  input.style.height = `${Math.ceil(nextHeight)}px`;
  input.style.overflowY = contentHeight > maxHeight ? "auto" : "hidden";
  restoreChatScroll(chatScroll);
}

function insertComposerImageTags(numbers, focus = false) {
  if (!numbers.length) return;
  const input = ui.messageInput;
  const caret = input.selectionEnd ?? input.value.length;
  const leftSpace = caret && /\S/.test(input.value[caret - 1]) ? " " : "";
  const rightSpace = /\S/.test(input.value[caret] ?? "") ? " " : "";
  input.setRangeText(leftSpace + numbers.map(remoteImageTag).join(" ") + rightSpace, caret, caret, "end");
  input.dispatchEvent(new Event("input", { bubbles: true }));
  if (focus) input.focus();
}

function renderComposerAttachments() {
  const chatScroll = captureChatScroll();
  const attachments = currentAttachments();
  ui.composerAttachments.replaceChildren();
  ui.composerAttachments.hidden = attachments.length === 0;
  attachments.forEach((attachment) => {
    const item = make("div", `composer-attachment${attachment.error ? " error" : ""}`);
    const extension = remoteTextAttachmentExtension(attachment.name).slice(1);
    const badge = extension && extension.length <= 5 ? extension : ATTACHMENT_EXTENSIONS.get(attachment.type) || "file";
    const icon = attachment.type.startsWith("image/") ? document.createElement("img")
      : make("span", "composer-attachment-file", badge.toUpperCase());
    if (attachment.preview) { icon.src = attachment.preview; icon.alt = ""; }
    else if (icon.tagName === "IMG") icon.hidden = true;
    else icon.setAttribute("aria-hidden", "true");
    const meta = make("span", "composer-attachment-name", attachment.uploading
      ? t("{0} · 업로드 중", [attachment.name])
      : attachment.error
        ? t("{0} · 실패", [attachment.name])
        : attachment.name);
    if (attachment.type === "image/gif") meta.prepend("GIF · ");
    meta.title = attachment.error || attachment.name;
    const remove = make("button", "composer-attachment-remove", "×");
    remove.type = "button";
    remove.title = t("첨부 제거");
    remove.setAttribute("aria-label", t("{0} 첨부 제거", [attachment.name]));
    remove.addEventListener("click", () => {
      const draft = currentAttachments();
      const index = draft.findIndex((candidate) => candidate.token === attachment.token);
      if (index >= 0) {
        if (draft[index].preview) URL.revokeObjectURL(draft[index].preview);
        draft.splice(index, 1);
        if (attachment.imageNumber) {
          const input = ui.messageInput;
          input.value = replaceRemoteImageTags(input.value, (tag, number) => number === attachment.imageNumber ? "" : tag);
          input.dispatchEvent(new Event("input", { bubbles: true }));
        }
      }
      renderComposerAttachments();
    });
    if (attachment.preview && icon.tagName === "IMG") {
      const preview = make("button", "composer-attachment-preview");
      preview.type = "button";
      preview.title = attachment.name;
      preview.setAttribute("aria-label", `${remoteImageTag(attachment.imageNumber)} · ${attachment.name}`);
      preview.append(icon);
      preview.addEventListener("click", () => {
        if (!currentAttachments().includes(attachment)) return;
        document.dispatchEvent(new CustomEvent("chat:image", { detail: {
          src: attachment.preview, name: attachment.name, agentId: selectedAgent()?.id,
        } }));
      });
      item.append(preview);
    } else item.append(icon);
    if (attachment.imageNumber) {
      const tag = make("button", "composer-image-tag", remoteImageTag(attachment.imageNumber));
      tag.type = "button";
      tag.title = t("본문에 {0} 삽입", [tag.textContent]);
      tag.setAttribute("aria-label", tag.title);
      tag.addEventListener("click", () => insertComposerImageTags([attachment.imageNumber], true));
      item.append(tag);
    }
    item.append(meta);
    if (attachment.error && attachment.retryFile) {
      const retry = make("button", "composer-attachment-remove", "↻");
      retry.type = "button";
      retry.title = t("첨부 다시 시도");
      retry.setAttribute("aria-label", retry.title);
      retry.addEventListener("click", () => {
        const agent = selectedAgent();
        if (!agent || !currentAttachments().includes(attachment) || attachment.uploading) return;
        attachment.error = "";
        attachment.uploading = true;
        renderComposerAttachments();
        void uploadAttachment(agent.id, attachment, attachment.retryFile);
      });
      item.appendChild(retry);
    }
    item.appendChild(remove);
    ui.composerAttachments.appendChild(item);
  });
  updateComposerSendState();
  restoreChatScroll(chatScroll);
}

function readFileDataUrl(file, type = file.type) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.addEventListener("load", () => resolve(String(reader.result || "")));
    reader.addEventListener("error", () => reject(reader.error || new Error(t("파일을 읽지 못했습니다."))));
    reader.readAsDataURL(file.type === type ? file : new Blob([file], { type }));
  });
}

async function uploadAttachment(agentId, attachment, file) {
  try {
    const data = await readFileDataUrl(file, attachment.type);
    const response = await fetch(remotePath("/api/attachment"), {
      method: "POST",
      credentials: "same-origin",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ id: agentId, name: attachment.name, type: attachment.type, data }),
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.error || `HTTP ${response.status}`);
    attachment.path = result.path;
    attachment.uploading = false;
    attachment.retryFile = null;
  } catch (error) {
    attachment.uploading = false;
    attachment.error = error.message || t("업로드하지 못했습니다.");
    showToast(t("파일 첨부 실패: {0}", [t(attachment.error)]));
  }
  renderComposerAttachments();
}

function attachmentFileName(file, source, index) {
  const name = String(file?.name || "").trim();
  if (name) return name;
  const extension = ATTACHMENT_EXTENSIONS.get(remoteAttachmentType(file)) || "png";
  const kind = remoteAttachmentType(file).startsWith("image/") ? "image" : "file";
  return source === "clipboard"
    ? `clipboard-${kind}-${Date.now()}-${index + 1}.${extension}`
    : `${kind}-${Date.now()}-${index + 1}.${extension}`;
}

function addAttachments(files, { source = "picker" } = {}) {
  const agent = selectedAgent();
  if (!agent) {
    showToast(t("세션을 먼저 선택하세요."));
    return 0;
  }
  if (agent.sshHostId) {
    showToast(t("SSH 세션에는 로컬 파일을 첨부할 수 없습니다."));
    return 0;
  }
  if (
    sessionViewMode === "term" &&
    ["offline", "recovering", "starting"].includes(statusOf(agent))
  ) {
    showToast(t("세션이 활성화된 뒤 파일을 첨부할 수 있습니다."));
    return 0;
  }
  const draft = currentAttachments();
  const tags = [];
  const referenced = new Set();
  replaceRemoteImageTags(ui.messageInput.value, (tag, number) => { referenced.add(number); return tag; });
  let imageNumber = Math.max(0, ...draft.map(item => item.imageNumber ?? 0));
  let added = 0;
  for (const [index, file] of files.entries()) {
    if (draft.length >= MAX_ATTACHMENTS) {
      showToast(t("파일은 최대 {0}개까지 첨부할 수 있습니다.", [MAX_ATTACHMENTS]));
      break;
    }
    const type = remoteAttachmentType(file);
    if (!type) {
      showToast(t("{0}: 지원되는 이미지, 텍스트 문서 또는 ZIP 파일을 첨부해 주세요.", [file.name]));
      continue;
    }
    if ((!file.size && !remoteAttachmentIsText(type)) || file.size > remoteAttachmentMaxBytes(type)) {
      showToast(`${file.name}: ${t(remoteAttachmentSizeError(type))}`);
      continue;
    }
    const image = type.startsWith("image/");
    const attachment = {
      token: crypto.randomUUID?.() || `${Date.now()}-${Math.random()}`,
      name: attachmentFileName(file, source, index),
      type,
      preview: image ? URL.createObjectURL(file) : "",
      imageNumber: image ? ++imageNumber : null,
      path: "",
      uploading: true,
      error: "",
      retryFile: remoteAttachmentIsText(type) || image ? file : null,
    };
    draft.push(attachment);
    if (image && !referenced.has(imageNumber)) tags.push(imageNumber);
    added += 1;
    void uploadAttachment(agent.id, attachment, file);
  }
  insertComposerImageTags(tags);
  renderComposerAttachments();
  return added;
}

function clipboardAttachmentFiles(event) {
  const clipboard = event.clipboardData;
  if (!clipboard) return [];
  const itemFiles = Array.from(clipboard.items || [])
    .filter((item) => item.kind === "file")
    .map((item) => item.getAsFile())
    .filter((file) => file && remoteAttachmentType(file));
  if (itemFiles.length) return itemFiles;
  return Array.from(clipboard.files || [])
    .filter((file) => remoteAttachmentType(file));
}

function handleComposerPaste(event) {
  const files = clipboardAttachmentFiles(event);
  if (files.length) {
    event.preventDefault();
    const added = addAttachments(files, { source: "clipboard" });
    if (added > 0) showToast(t("클립보드 파일 {0}개를 첨부했습니다.", [added]));
    return;
  }
  const text = event.clipboardData?.getData("text/plain") || "";
  if (!text) return;
  const input = event.currentTarget;
  const selectedLength = input.selectionEnd - input.selectionStart;
  const availableCharacters = input.maxLength >= 0 ? input.maxLength - input.value.length + selectedLength : Infinity;
  if (!shouldAttachPastedText(text, availableCharacters)) return;
  // Keep the draft intact and avoid the browser truncating the original paste.
  event.preventDefault();
  addAttachments([new File([text], "pasted-text.txt", { type: "text/plain" })], { source: "clipboard" });
}

function hasDraggedFiles(event) {
  return Array.from(event.dataTransfer?.types || []).includes("Files");
}

function clearComposerDragState() {
  ui.composerForm.classList.remove("drag-active");
}

function handleComposerImageDragEnter(event) {
  if (!hasDraggedFiles(event)) return;
  event.preventDefault();
  ui.composerForm.classList.add("drag-active");
}

function handleComposerImageDragOver(event) {
  if (!hasDraggedFiles(event)) return;
  event.preventDefault();
  if (event.dataTransfer) event.dataTransfer.dropEffect = "copy";
  ui.composerForm.classList.add("drag-active");
}

function handleComposerImageDragLeave(event) {
  if (!event.currentTarget.contains(event.relatedTarget)) clearComposerDragState();
}

function handleComposerImageDrop(event) {
  const files = Array.from(event.dataTransfer?.files || []);
  if (!files.length) return;
  event.preventDefault();
  event.stopPropagation();
  clearComposerDragState();
  const added = addAttachments(files, { source: "drop" });
  if (added > 0) showToast(t("드롭한 파일 {0}개를 첨부했습니다.", [added]));
}

async function sendRaw(agentId, data) {
  if (!agentId || !data) return false;
  try {
    const response = await fetch(remotePath("/api/input"), {
      method: "POST",
      credentials: "same-origin",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ id: agentId, data }),
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.error || `HTTP ${response.status}`);
    setTimeout(() => fetchState({ quiet: true }), 250);
    return true;
  } catch (error) {
    showToast(t("전송 실패: {0}", [error.message]));
    return false;
  }
}

async function cancelSession(agentId) {
  if (!agentId) return false;
  try {
    const response = await fetch(remotePath("/api/session/cancel"), {
      method: "POST",
      credentials: "same-origin",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ id: agentId }),
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.error || `HTTP ${response.status}`);
    if (result.status === 'cancelling') {
      showToast(t("작업 중지를 요청했습니다."));
      await fetchState({ quiet: true });
      return true;
    }
    // The endpoint also emits a synthetic cancelled hook. Optimistically mark
    // the transcript idle so the composer queue is usable before the next
    // state/chat refresh reaches this client.
    if (selection.type === "session" && selection.id === agentId && lastChatData) {
      lastChatData = { ...lastChatData, lifecycle: "idle", pendingQuestion: null };
      renderChat(lastChatData);
    }
    const storedChat = chatHistoryStore.get(agentId);
    if (storedChat?.data) {
      chatHistoryStore.set(agentId, {
        ...storedChat,
        data: { ...storedChat.data, lifecycle: "idle", pendingQuestion: null },
      });
    }
    const cached = screenChatCache.get(agentId);
    if (cached) {
      screenChatCache.set(agentId, {
        ...cached,
        data: { ...cached.data, lifecycle: "idle", pendingQuestion: null },
      });
    }
    showToast(t("작업을 취소하고 대기 상태로 전환했습니다."));
    await fetchState({ quiet: true });
    return true;
  } catch (error) {
    showToast(t("취소 실패: {0}", [error.message]));
    return false;
  }
}

// ---- Per-session composer and message queues ----
// Draft text and queued messages belong to their session. Switching screens,
// documents, profiles, or agents must never move a draft to another terminal
// or discard work that has already been accepted into a queue.
const QUEUE_COOLDOWN_MS = 1200;
const SESSION_ACTIVATION_TIMEOUT_MS = 30_000;
const sessionActivationDeadlines = new Map();
const sessionRestartRequests = new Set();
let drainingQueues = false;

function queueForAgent(agentId, { create = true } = {}) {
  const id = text(agentId);
  if (!id) return [];
  if (!sessionQueues.has(id) && create) sessionQueues.set(id, []);
  return sessionQueues.get(id) || [];
}

function syncComposerAgent(agent) {
  const nextId = text(agent?.id) || null;
  if (composerAgentId === nextId) return;
  mic.cancel();
  if (composerAgentId) sessionDrafts.set(composerAgentId, ui.messageInput.value);
  composerAgentId = nextId;
  ui.messageInput.value = nextId ? (sessionDrafts.get(nextId) || "") : "";
  resizeComposerInput();
  refreshComposerAc();
}

function clearAcceptedComposer(agentId, snapshot) {
  const chatScroll = captureChatScroll();
  const currentDraft = composerAgentId === agentId ? ui.messageInput.value : sessionDrafts.get(agentId);
  const unchanged = !snapshot || ((composerRevisions.get(agentId) || 0) === snapshot.revision && currentDraft === snapshot.draft);
  if (unchanged) sessionDrafts.delete(agentId);
  if (unchanged && composerAgentId === agentId) {
    ui.messageInput.value = "";
    resizeComposerInput();
    refreshComposerAc();
  }
  const attachments = attachmentDrafts.get(agentId) || [];
  const accepted = snapshot ? snapshot.attachments : attachments;
  if (!unchanged && currentDraft) {
    const sentImages = new Set(accepted.map(attachment => attachment.imageNumber).filter(Boolean));
    const draft = replaceRemoteImageTags(currentDraft, (tag, number) => sentImages.has(number) ? "" : tag);
    if (draft !== currentDraft) {
      sessionDrafts.set(agentId, draft);
      if (composerAgentId === agentId) {
        ui.messageInput.value = draft;
        resizeComposerInput();
        refreshComposerAc();
      }
    }
  }
  accepted.forEach((attachment) => { if (attachment.preview) URL.revokeObjectURL(attachment.preview); });
  attachmentDrafts.set(agentId, attachments.filter(attachment => !accepted.includes(attachment)));
  if (selectedAgent()?.id === agentId) renderComposerAttachments();
  restoreChatScroll(chatScroll);
}

// Never inject a queued instruction into a running turn. Cancellation and
// completion release the working state before this queue drains.
const agentBusy = (agent) => ['working', 'background'].includes(statusOf(agent));
const agentInitializing = (agent) => ["recovering", "starting"].includes(agent?.runtimeStatus)
  || ["recovering", "starting"].includes(statusOf(agent));
// Activation ends when the CLI is running, even if a resumed turn or question
// is still busy. Work completion is a separate condition for draining input.
const agentActivated = (agent) => !agentInitializing(agent) && statusOf(agent) !== "offline"
  && (!agent?.runtimeStatus || agent.runtimeStatus === "running");
const agentReady = (agent) => agentActivated(agent) && !agentBusy(agent) && !blockingPrompt(agent);

let renderedComposerQueue = null;
let composerQueueRefreshPending = false;

function composerQueueHasSelection(el) {
  const selection = document.getSelection();
  if (!selection || selection.isCollapsed) return false;
  for (let i = 0; i < selection.rangeCount; i++) {
    if (selection.getRangeAt(i).intersectsNode(el)) return true;
  }
  return false;
}

function renderComposerQueue({ preserveSelection = true } = {}) {
  const el = ui.composerQueue;
  if (!el) return;
  const agent = selectedAgent();
  const agentId = agent?.id ?? null;
  const queue = queueForAgent(agentId, { create: false });
  const error = queue.length ? sessionQueueErrors.get(agentId) : undefined;
  const language = getLanguage();
  const sameAgent = renderedComposerQueue?.agentId === agentId;
  if (sameAgent && renderedComposerQueue.language === language && renderedComposerQueue.error === error && renderedComposerQueue.sending === !!queue[0]?.sending
    && renderedComposerQueue.entries.length === queue.length
    && queue.every((message, index) => message === renderedComposerQueue.entries[index])) {
    composerQueueRefreshPending = false;
    return;
  }
  if (preserveSelection && sameAgent && composerQueueHasSelection(el)) {
    composerQueueRefreshPending = true;
    return;
  }
  composerQueueRefreshPending = false;
  renderedComposerQueue = { agentId, error, language, sending: !!queue[0]?.sending, entries: queue.slice() };
  const chatScroll = captureChatScroll();
  el.replaceChildren();
  if (!agent || !queue.length) { el.hidden = true; restoreChatScroll(chatScroll); return; }
  el.hidden = false;
  const head = make("div", "composer-queue-head", error === 'conversation-changed'
    ? t('대화가 변경되었습니다. 예약 내용을 확인하고 다시 보내세요.') : error === 'closed'
    ? t('세션을 닫아 예약 전송을 멈췄습니다.') : error === "outcome-unknown"
    ? t("전송 결과를 확인할 수 없습니다. 대화와 터미널을 확인하세요.")
    : error === 'composer-not-ready'
      ? t('터미널 입력 준비를 기다리고 있습니다. 비어 있는 입력란이 확인되면 예약 전송을 계속합니다.')
    : error === "activation-timeout"
      ? t("예약 대기열 {0} · 세션 시작이 지연되고 있습니다. 실행되면 자동 전송합니다.", [queue.length])
      : t("예약 대기열 {0} · 이 세션이 준비되면 순서대로 전송", [queue.length]));
  if (error) {
    const firstMessage = queue[0];
    const retry = make("button", "composer-queue-retry", error === "outcome-unknown"
      ? t("대화 확인 후 다시 보내기") : ['send-failed', 'composer-not-ready'].includes(error) ? t("전송 다시 확인") : t("세션 다시 활성화"));
    retry.type = "button";
    retry.addEventListener("click", () => {
      const currentAgent = selectedAgent();
      if (currentAgent?.id !== agentId || sessionQueues.get(agentId) !== queue
        || queue[0] !== firstMessage || sessionQueueErrors.get(agentId) !== error) return;
      if (error === 'conversation-changed') {
        if (!window.confirm(t('변경된 대화에 예약 메시지를 보내시겠습니까?'))) return;
        queue.forEach(entry => { entry.sessionId = conversationId(currentAgent); });
      }
      if (error === "outcome-unknown") {
        if (!window.confirm(t("대화 기록에 이 메시지가 없고 터미널 입력란이 비어 있는지 확인했나요? 새 요청으로 다시 보내면 중복될 수 있습니다."))) return;
        uncertainSubmissions.delete(queue[0].requestId);
        queue[0].requestId = submissionId();
      }
      sessionQueueErrors.delete(agent.id);
      if (['send-failed', 'outcome-unknown', 'conversation-changed', 'composer-not-ready'].includes(error)) void drainQueues();
      else void requestSessionActivation(agent.id, { queuedMessage: true });
    });
    head.append(" · ", retry);
    if (['outcome-unknown', 'composer-not-ready'].includes(error)) {
      const terminal = make('button', 'composer-queue-retry', t('터미널 확인'));
      terminal.type = 'button'; terminal.addEventListener('click', () => setSessionViewMode('term'));
      head.append(' · ', terminal);
    }
  }
  el.appendChild(head);
  queue.forEach(message => {
    const row = make("div", "composer-queue-item");
    row.appendChild(make("span", "composer-queue-text", message.text));
    const cancel = make("button", "composer-queue-cancel", "×");
    cancel.type = "button";
    cancel.title = t("예약 취소");
    const reuse = make("button", "composer-queue-reuse", t("재사용"));
    reuse.type = "button";
    reuse.disabled = cancel.disabled = !!message.sending;
    const remove = (restore) => {
      if (selectedAgent()?.id !== agentId || message.sending) return;
      const index = queue.indexOf(message);
      if (index < 0 || sessionQueues.get(agent.id) !== queue) return;
      if (restore) {
        if (composerAgentId !== agentId) return;
        if (uncertainSubmissions.has(message.requestId) && !window.confirm(t("대화 기록에 이 메시지가 없고 터미널 입력란이 비어 있는지 확인했나요? 새 요청으로 다시 보내면 중복될 수 있습니다."))) return;
        const input = ui.messageInput;
        input.value = (input.value ? input.value + "\n\n" : "") + (message.editable ?? message.text);
        input.dispatchEvent(new Event("input", { bubbles: true }));
        input.focus();
        input.setSelectionRange(input.value.length, input.value.length);
      }
      uncertainSubmissions.delete(message.requestId);
      blockedSubmissions.delete(message.requestId);
      queue.splice(index, 1);
      if (!queue.length) {
        sessionQueues.delete(agent.id);
        sessionQueueErrors.delete(agent.id);
        queueInputGate.clear(agent.id);
      }
      if (index === 0 && ['outcome-unknown', 'send-failed', 'composer-not-ready'].includes(sessionQueueErrors.get(agentId))) {
        sessionQueueErrors.delete(agentId);
        queueInputGate.clear(agentId);
      }
      renderComposerQueue({ preserveSelection: false });
    };
    reuse.addEventListener("click", () => remove(true));
    cancel.addEventListener("click", () => remove(false));
    row.append(reuse, cancel);
    el.appendChild(row);
  });
  restoreChatScroll(chatScroll);
}

document.addEventListener("selectionchange", () => {
  if (composerQueueRefreshPending) renderComposerQueue();
});

async function drainQueues() {
  if (drainingQueues || !nativePageActive) return;
  drainingQueues = true;
  try {
    for (const [agentId, queue] of sessionQueues) {
      if (!queue.length) { sessionQueues.delete(agentId); continue; }
      const agent = agentMap().get(agentId);
      if (!agent || sendingAgents.has(agentId) || sessionRestartRequests.has(agentId)) continue;
      if (agentActivated(agent)) {
        sessionActivationDeadlines.delete(agentId);
        // A late startup can recover without user input. Failed/uncertain
        // submissions still require explicit retry to prevent duplicate sends.
        if (sessionQueueErrors.get(agentId) === "activation-timeout") {
          sessionQueueErrors.delete(agentId);
          if (selectedAgent()?.id === agentId) renderComposerQueue();
        }
      }
      if (sessionQueueErrors.has(agentId) && sessionQueueErrors.get(agentId) !== 'composer-not-ready') continue;
      const activationDeadline = sessionActivationDeadlines.get(agentId);
      if (activationDeadline && Date.now() >= activationDeadline) {
        sessionActivationDeadlines.delete(agentId);
        sessionQueueErrors.set(agentId, "activation-timeout");
        if (selectedAgent()?.id === agentId) renderComposerQueue();
        continue;
      }
      if (statusOf(agent) === "offline" || agentInitializing(agent) || blockingPrompt(agent)) continue;
      const lastSendAt = sessionLastSendAt.get(agentId) || 0;
      if (Date.now() - lastSendAt < QUEUE_COOLDOWN_MS) continue;
      const head = queue[0];
      if (head.sessionId && conversationId(agent) && head.sessionId !== conversationId(agent)) {
        sessionQueueErrors.set(agentId, 'conversation-changed');
        if (selectedAgent()?.id === agentId) renderComposerQueue();
        continue;
      }
      const localCodex = agent.aiToolId === 'codex' && !agent.sshHostId;
      if (localCodex) {
        const input = await queueInputGate.check(agentId, head.sessionId || conversationId(agent));
        // Cancelling, closing, typing or switching conversations during a slow
        // readiness read must not cause its old queue head to be submitted.
        const latest = agentMap().get(agentId), error = sessionQueueErrors.get(agentId);
        if (queue[0] !== head || !latest || sendingAgents.has(agentId) || sessionRestartRequests.has(agentId)
          || (error && error !== 'composer-not-ready') || statusOf(latest) === 'offline' || agentInitializing(latest) || blockingPrompt(latest)) continue;
        if ((head.sessionId && conversationId(latest) && head.sessionId !== conversationId(latest)) || input.reason === 'conversation-changed') {
          sessionQueueErrors.set(agentId, 'conversation-changed');
          if (selectedAgent()?.id === agentId) renderComposerQueue();
          continue;
        }
        if (input.supported) {
          if (!input.ready) continue;
          if (!head.sessionId && input.conversationId) head.sessionId = input.conversationId;
          blockedSubmissions.delete(head.requestId); sessionQueueErrors.delete(agentId);
        } else if (!agentReady(latest) || sessionQueueErrors.has(agentId)) continue;
      } else if (!agentReady(agent) || sessionQueueErrors.has(agentId)) continue;
      sessionLastSendAt.set(agentId, Date.now());
      head.sending = true;
      if (selectedAgent()?.id === agentId) renderComposerQueue();
      let sent;
      try {
        sent = await sendInput(agentId, head.text, { quiet: selectedAgent()?.id !== agentId, requestId: head.requestId, sessionId: head.sessionId });
      } finally { delete head.sending; }
      if (!sent) {
        sessionQueueErrors.set(agentId, blockedSubmissions.has(head.requestId) ? 'composer-not-ready' : uncertainSubmissions.has(head.requestId) ? "outcome-unknown" : "send-failed");
        if (selectedAgent()?.id === agentId) renderComposerQueue();
        continue;
      }
      const sentIndex = queue.indexOf(head);
      if (sentIndex >= 0) queue.splice(sentIndex, 1);
      sessionQueueErrors.delete(agentId);
      if (activationDeadline) sessionActivationDeadlines.delete(agentId);
      if (!queue.length) sessionQueues.delete(agentId);
      if (selectedAgent()?.id === agentId) renderComposerQueue();
      lastChatFetch = { id: null, at: 0 };
    }
  } finally {
    drainingQueues = false;
  }
}

async function requestSessionActivation(agentId, { queuedMessage = false, restart = false } = {}) {
  if (!agentId) return false;
  if (sessionRestartRequests.has(agentId)) return false;
  const existingDeadline = sessionActivationDeadlines.get(agentId);
  if (existingDeadline && existingDeadline > Date.now() && !restart) return true;
  if (restart) sessionRestartRequests.add(agentId);
  try {
    const response = await fetch(remotePath("/api/session/restart"), {
      method: "POST",
      credentials: "same-origin",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ id: agentId, ...(restart ? { restart: true } : {}) }),
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.error || `HTTP ${response.status}`);
    if (restart && result.restarted !== true) throw new Error(t("호스트의 재시작 결과를 확인하지 못했습니다. 앱을 업데이트한 뒤 다시 시도하세요."));
    sessionActivationDeadlines.set(agentId, Date.now() + SESSION_ACTIVATION_TIMEOUT_MS);
    // Restart is not permission to resend a failed or uncertain submission.
    // Keep those queues paused until the user chooses their explicit retry.
    if (!restart || ['closed', 'activation-timeout'].includes(sessionQueueErrors.get(agentId))) sessionQueueErrors.delete(agentId);
    if (selectedAgent()?.id === agentId) renderComposerQueue();
    showToast(restart ? t("세션을 다시 시작했습니다.") : queuedMessage
      ? t("세션 활성화 중 — 준비되면 메시지를 자동 전송합니다.")
      : t("세션을 활성화하고 있습니다."));
    if (restart) await fetchState({ quiet: true });
    else setTimeout(() => fetchState({ quiet: true }), 500);
    return true;
  } catch (error) {
    showToast(t(restart ? "재시작 실패: {0}" : "세션 활성화 실패: {0}", [error.message]));
    return false;
  } finally {
    if (restart) sessionRestartRequests.delete(agentId);
  }
}

async function waitForSessionReady(agentId) {
  const deadline = sessionActivationDeadlines.get(agentId)
    || Date.now() + SESSION_ACTIVATION_TIMEOUT_MS;
  while (Date.now() < deadline) {
    const agent = agentMap().get(agentId);
    if (agent && agentActivated(agent)) {
      sessionActivationDeadlines.delete(agentId);
      await new Promise((resolve) => setTimeout(resolve, 350));
      return true;
    }
    await fetchState({ quiet: true });
    await new Promise((resolve) => setTimeout(resolve, 400));
  }
  sessionActivationDeadlines.delete(agentId);
  return false;
}

async function closeRemoteSession(id) {
  try { const response = await fetch(remotePath('/api/session/close'), { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id }) });
    if (!response.ok) throw Error(await apiError(response));
    if (sessionQueues.get(id)?.length) sessionQueueErrors.set(id, 'closed');
    renderComposerQueue(); await fetchState(); showToast(t('세션을 닫았습니다.')); }
  catch (error) { showToast(error.message); }
}
function supportsRemoteSteering(agent) {
  return !!agent && !agent.sshHostId && (agent.aiToolId === 'codex' || agent.aiToolId === 'claude');
}
function updateWorking() {
  const agent = selectedAgent(), bar = document.getElementById('chatWorking');
  const background = statusOf(agent) === 'background';
  bar.hidden = sessionViewMode !== 'chat' || !agent || (!background && (statusOf(agent) !== 'working' || lastChatData?.lifecycle === 'idle')) || !!blockingPrompt(agent, lastChatData);
  bar.dataset.status = background ? 'background' : 'working';
  bar.querySelector('strong').textContent = t(background ? '백그라운드 대기' : '작업 중');
  document.getElementById('chatWorkingTool').textContent = lastChatData?.activeTool || '';
  const mode = deliveryModes.get(agent?.id) || 'queued';
  const toggle = document.getElementById('composerDeliveryButton');
  toggle.hidden = !supportsRemoteSteering(agent);
  toggle.textContent = isChatOnly() ? t(mode === 'steer' ? '작업 중 추가' : '완료 후 예약')
    : t(mode === 'steer' ? '작업 중 추가 입력 · Tab' : '완료 후 예약 · Tab');
  toggle.title = t(mode === 'steer' ? '작업 중 추가 입력 · Tab' : '완료 후 예약 · Tab');
  toggle.setAttribute('aria-label', toggle.title);
  toggle.setAttribute('aria-pressed', String(mode === 'steer'));
}
function toggleDelivery() { const agent = selectedAgent(); if (!supportsRemoteSteering(agent)) return; deliveryModes.set(agent.id, deliveryModes.get(agent.id) === 'steer' ? 'queued' : 'steer'); updateWorking(); }
document.getElementById('composerDeliveryButton').addEventListener('click', toggleDelivery);
document.getElementById('chatWorkingStop').addEventListener('click', () => { void cancelSession(selectedAgent()?.id); });
document.getElementById('chatWorkDetails').addEventListener('click', () => { const node = [...ui.chatView.querySelectorAll('.chat-work')].at(-1); if (node) { node.open = true; node.scrollIntoView({ block: 'nearest' }); } });
document.getElementById('chatFilesClose').addEventListener('click', () => document.getElementById('chatFilesDialog').close());
async function sendSelectedMessage() {
  if (mic.busy) return;
  const agent = selectedAgent();
  const message = ui.messageInput.value.trim();
  const attachments = currentAttachments();
  if (!agent || sendingAgents.has(agent.id)
    || attachments.some((attachment) => attachment.uploading || (attachment.retryFile && attachment.error))) return;
  acknowledgeCompletion(agent.id);
  const rawOutgoing = remoteAttachmentMessage(message, attachments);
  const outgoing = rawOutgoing && taskModes.has(agent.id) && agent.aiToolId === 'codex' && !rawOutgoing.startsWith('/') ? taskDelegationRequest(rawOutgoing) : rawOutgoing;
  if (!outgoing) return;
  const snapshot = { revision: composerRevisions.get(agent.id) || 0, draft: ui.messageInput.value, attachments: attachments.slice() };
  const previous = pendingSubmissions.get(agent.id);
  if (previous?.text === outgoing && uncertainSubmissions.has(previous.requestId)) {
    if (!window.confirm(t("대화 기록에 이 메시지가 없고 터미널 입력란이 비어 있는지 확인했나요? 새 요청으로 다시 보내면 중복될 수 있습니다."))) return;
    uncertainSubmissions.delete(previous.requestId);
    pendingSubmissions.delete(agent.id);
  }
  const entry = pendingSubmissions.get(agent.id)?.text === outgoing
    ? pendingSubmissions.get(agent.id) : { text: outgoing, requestId: submissionId(), sessionId: conversationId(agent) };
  pendingSubmissions.set(agent.id, entry);
  sendingAgents.add(agent.id);
  updateComposerSendState();
  try {
    followAgentTerminal(agent.id);
    const inactive = statusOf(agent) === "offline";
    if (inactive && sessionViewMode !== "chat") {
      showToast(t("비활성 세션에는 채팅 모드에서만 메시지를 보낼 수 있습니다."));
      return;
    }
    if (inactive && !(await requestSessionActivation(agent.id, { queuedMessage: true }))) {
      return;
    }
    const queue = queueForAgent(agent.id);
    if (inactive) {
      queue.push({ ...entry, editable: rawOutgoing });
      pendingSubmissions.delete(agent.id);
      clearAcceptedComposer(agent.id, snapshot);
      renderComposerQueue();
      return;
    }
    const cooled = Date.now() - (sessionLastSendAt.get(agent.id) || 0) >= QUEUE_COOLDOWN_MS;
    const claudeCommand = agent.aiToolId === 'claude' && /^[!/]/.test(outgoing);
    const steering = deliveryModes.get(agent.id) === 'steer' && supportsRemoteSteering(agent)
      && !claudeCommand && agentBusy(agent) && !agentInitializing(agent) && !blockingPrompt(agent, lastChatData);
    if (steering || (agentReady(agent) && !agentBusy(agent) && queue.length === 0 && cooled)) {
      ui.sendButton.disabled = true;
      sessionLastSendAt.set(agent.id, Date.now());
      const sent = await sendInput(agent.id, outgoing, { requestId: entry.requestId, steering, sessionId: entry.sessionId,
        ...(sessionViewMode === "chat" && !steering ? { replaceDraft: true } : {}) });
      if (sent) {
        pendingSubmissions.delete(agent.id);
        clearAcceptedComposer(agent.id, snapshot);
        lastChatFetch = { id: null, at: 0 };
        if (snapshot.attachments.some(file => file.imageNumber) && sessionViewMode === "chat"
          && selectedAgent()?.id === agent.id && !lastChatData?.newerWindow) void fetchChat(agent.id);
      }
      updateComposerSendState();
    } else {
      queue.push({ ...entry, editable: rawOutgoing });
      pendingSubmissions.delete(agent.id);
      clearAcceptedComposer(agent.id, snapshot);
      renderComposerQueue();
      showToast(t("작업 중 — 대기열에 예약했습니다."));
    }
  } finally {
    sendingAgents.delete(agent.id);
    updateComposerSendState();
  }
}

function appendConversationTurn(container, fragment, range, blocks, agent, data) {
  const run = blocks.slice(range.start, range.end), files = filesForTurn(data?.artifacts || [], run);
  const key = agent.id + ':' + (data?.sessionId || '') + ':' + (run[0]?.sequence || range.start) + ':' + !!range.user;
  const signature = JSON.stringify([run, files]);
  const previous = [...container.children].find(node => node.dataset.chatKey === key);
  let turn;
  if (previous?.dataset.chatSignature === signature) turn = make('div', '');
  else if (range.user) { turn = make('div', 'chat-turn user'); const message = renderChatUser(run.filter(block => block.kind === 'text').map(block => block.text || '').join('\n'), agent, run[0]);
    run.slice(1).filter(block => block.kind === 'image').forEach(block => message.append(renderStoredImages(block, agent))); turn.append(message); }
  else turn = renderAssistantTurn(run, agent, data?.artifacts || [], data || {});
  turn.dataset.chatKey = key; turn.dataset.chatSignature = signature; fragment.append(turn);
  if (run[0]?.sequence) turn.dataset.chatSequence = String(run[0].sequence);
}
// ---- Live terminals (xterm) ----
// Each visible pane gets its own xterm mirroring the desktop terminal: raw PTY
// output streams in over SSE and every keystroke goes straight back to the PTY.
// The PTY size is authoritative — we never resize it, since the desktop views
// the same session. The single session view has one terminal; desktop Screen
// mode runs one per pane, while mobile streams only its selected pane.
const terminalSupported = typeof window.Terminal === "function";
const mobileMedia = window.matchMedia("(max-width: 800px)");
const touchMedia = window.matchMedia("(any-pointer: coarse)");
const isMobile = () => mobileMedia.matches;
// A tablet, unfolded phone or native APK remains chat-only even when its
// viewport is wide enough to keep the session sidebar visible.
const isChatOnly = () => isMobile() || touchMedia.matches || window.__MULTIAGENT_NATIVE_APP__ === true;
// container element -> { term, stream, agentId, followOutput, unseenOutput,
// connectionState }. Composer submissions do not pass through xterm's own
// keyboard path, so follow state is managed explicitly here.
const terminals = new Map();

// Show the live terminal when xterm is available; otherwise keep the plain text
// fallback so old browsers still see (sanitized) output.
if (ui.outputText) ui.outputText.hidden = terminalSupported;
if (ui.terminalMount) ui.terminalMount.hidden = !terminalSupported;

// ---- Terminal hyperlinks (OSC 8 + visible URLs) ----
// xterm renders OSC 8 hyperlinks natively; linkHandler opens them. But Codex's
// TUI turns on mouse tracking, so plain clicks get reported to the app and the
// link never activates. To match a real terminal we also hit-test the URL under
// the pointer ourselves (reconstructing wrapped logical lines) and open it in a
// capture-phase handler that stops the click before mouse reporting eats it.
const CJK_URL_STOP =
  "\\u1100-\\u11FF\\u2E80-\\uA4CF\\uAC00-\\uD7A3\\uF900-\\uFAFF\\uFE30-\\uFE4F\\uFF00-\\uFFEF\\u3000-\\u303F\\u3040-\\u30FF";
const URL_RE = new RegExp(
  `(https?):\\/\\/[^\\s"'!*(){}|\\\\^<>\`${CJK_URL_STOP}]*[^\\s"':,.!?{}|\\\\^~\\[\\]\`()<>${CJK_URL_STOP}]`,
  "gi"
);

function openExternalUrl(uri) {
  const target = String(uri || "").trim();
  if (!target) return;
  const localUrl = localHostingUrl(target);
  if (localUrl) { void openRemoteHtmlPreview('', localUrl, '', localUrl, selectedAgent()?.name || ''); return; }
  window.open(target, "_blank", "noopener,noreferrer");
}

function logicalLineAt(term, rowIndex) {
  const buffer = term.buffer.active;
  if (!buffer.getLine(rowIndex)) return null;
  let start = rowIndex;
  let guard = 0;
  while (start > 0 && guard < 512 && buffer.getLine(start)?.isWrapped) { start -= 1; guard += 1; }
  const cols = term.cols;
  let text = "";
  const cellMap = [];
  guard = 0;
  for (let r = start; r < buffer.length && guard < 512; r += 1, guard += 1) {
    const line = buffer.getLine(r);
    if (!line) break;
    if (r !== start && !line.isWrapped) break;
    for (let c = 0; c < cols; c += 1) {
      const cell = line.getCell(c);
      if (!cell) continue;
      const width = cell.getWidth();
      if (width === 0) continue;
      const chars = cell.getChars() || " ";
      for (let i = 0; i < chars.length; i += 1) cellMap.push({ row: r, col: c, width });
      text += chars;
    }
  }
  return { text: text.replace(/\s+$/, ""), cellMap };
}

function cellFromEvent(term, event) {
  const screen = term.element?.querySelector(".xterm-screen");
  if (!screen || term.cols < 1 || term.rows < 1) return null;
  const rect = screen.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return null;
  const style = window.getComputedStyle(screen);
  const padL = parseInt(style.paddingLeft, 10) || 0;
  const padT = parseInt(style.paddingTop, 10) || 0;
  const cw = rect.width - padL - (parseInt(style.paddingRight, 10) || 0);
  const ch = rect.height - padT - (parseInt(style.paddingBottom, 10) || 0);
  if (cw <= 0 || ch <= 0) return null;
  const x = event.clientX - rect.left - padL;
  const y = event.clientY - rect.top - padT;
  if (x < 0 || y < 0 || x > cw || y > ch) return null;
  const col = Math.min(term.cols - 1, Math.max(0, Math.ceil(x / (cw / term.cols)) - 1));
  const vrow = Math.min(term.rows - 1, Math.max(0, Math.ceil(y / (ch / term.rows)) - 1));
  return { row: term.buffer.active.viewportY + vrow, col };
}

function urlAtEvent(term, event) {
  const hit = cellFromEvent(term, event);
  if (!hit) return null;
  const logical = logicalLineAt(term, hit.row);
  if (!logical) return null;
  const { text, cellMap } = logical;
  URL_RE.lastIndex = 0;
  let match;
  while ((match = URL_RE.exec(text))) {
    for (let i = match.index; i < match.index + match[0].length; i += 1) {
      const ref = cellMap[i];
      if (ref && ref.row === hit.row && hit.col >= ref.col && hit.col < ref.col + ref.width) {
        return match[0];
      }
    }
  }
  return null;
}

function terminalAtBottom(instance) {
  const buffer = instance?.term?.buffer?.active;
  return Boolean(buffer) && buffer.viewportY >= buffer.baseY;
}

function updateMainTerminalChrome() {
  const instance = terminals.get(ui.terminalMount);
  const visible = Boolean(instance?.agentId);
  if (ui.terminalLive) {
    ui.terminalLive.hidden = !visible;
    if (visible) {
      const states = {
        connecting: [t("● 연결 중"), "connecting"],
        live: ["● LIVE", "live"],
        reconnecting: [t("● 재연결"), "reconnecting"],
        ended: [t("● 종료"), "ended"],
        disconnected: [t("● 연결 끊김"), "disconnected"],
      };
      const [label, className] = states[instance.connectionState] || states.connecting;
      ui.terminalLive.textContent = label;
      ui.terminalLive.className = `terminal-live ${className}`;
    }
  }
  if (ui.terminalFollowButton) {
    ui.terminalFollowButton.hidden = !visible || !instance.unseenOutput;
  }
}

function followTerminalOutput(instance) {
  if (!instance?.term) return;
  instance.followOutput = true;
  instance.unseenOutput = false;
  try { instance.term.scrollToBottom(); } catch { /* terminal disposed */ }
  updateMainTerminalChrome();
}

function followAgentTerminal(agentId) {
  for (const instance of terminals.values()) {
    if (instance.agentId === agentId) followTerminalOutput(instance);
  }
}

function writeTerminalOutput(instance, data, { reset = false } = {}) {
  if (!data) {
    if (reset) followTerminalOutput(instance);
    return;
  }
  const shouldFollow = reset || instance.followOutput || terminalAtBottom(instance);
  if (!shouldFollow) {
    instance.unseenOutput = true;
    updateMainTerminalChrome();
  }
  instance.term.write(data, () => {
    if (shouldFollow) followTerminalOutput(instance);
  });
}

function buildTerminal(container, fontSize) {
  const term = new window.Terminal({
    cursorBlink: true,
    fontFamily: '"Cascadia Mono", "Consolas", ui-monospace, monospace',
    fontSize,
    scrollback: 6000,
    convertEol: false,
    theme: { background: "#050d14", foreground: "#cbd8e2", cursor: "#50dfd0" },
    // Opens OSC 8 hyperlinks (label-style links whose URL is hidden in the
    // escape sequence) that xterm detects natively.
    linkHandler: { activate: (_event, uri) => openExternalUrl(uri), allowNonHttpProtocols: false },
  });
  term.open(container);
  const instance = {
    term,
    stream: null,
    agentId: null,
    followOutput: true,
    unseenOutput: false,
    connectionState: "disconnected",
    disposeTouchScroll: null,
    resizeObserver: null,
    fitFrame: null,
  };
  const scheduleFit = () => {
    if (instance.fitFrame !== null) return;
    instance.fitFrame = requestAnimationFrame(() => {
      instance.fitFrame = null;
      refitTerminal(instance, container);
    });
  };
  if (typeof ResizeObserver === "function") {
    instance.resizeObserver = new ResizeObserver(scheduleFit);
    instance.resizeObserver.observe(container);
  }
  term.onResize(scheduleFit);
  term.onScroll(() => {
    if (terminalAtBottom(instance)) {
      instance.followOutput = true;
      instance.unseenOutput = false;
    } else {
      instance.followOutput = false;
    }
    updateMainTerminalChrome();
  });
  term.onData((data) => {
    if (!instance.agentId) return;
    const agent = agentMap().get(instance.agentId);
    if (!agent || ["offline", "recovering", "starting"].includes(statusOf(agent))) return;
    followTerminalOutput(instance);
    void sendRaw(instance.agentId, data);
  });
  instance.disposeTouchScroll =
    globalThis.MultiAgentTerminalTouch?.install(container, instance, sendRaw) ||
    null;

  // Visible-URL links: intercept before xterm's mouse reporting so a tap/click
  // on a URL opens it even while Codex has mouse tracking on. mousedown/mouseup
  // stop the report; the actual open happens on mouseup (a real click, not a drag).
  const stopEvent = (event) => {
    event.preventDefault();
    event.stopPropagation();
    event.stopImmediatePropagation();
  };
  let pendingUrl = null;
  container.addEventListener("mousedown", (event) => {
    pendingUrl = null;
    if (event.button !== 0 || event.detail > 1 || event.shiftKey) return;
    const url = urlAtEvent(term, event);
    if (!url) return;
    pendingUrl = url;
    stopEvent(event);
  }, { capture: true });
  container.addEventListener("mouseup", (event) => {
    if (!pendingUrl) return;
    const url = pendingUrl;
    pendingUrl = null;
    stopEvent(event);
    if (urlAtEvent(term, event) === url) openExternalUrl(url);
  }, { capture: true });
  container.addEventListener("click", (event) => {
    if (urlAtEvent(term, event)) stopEvent(event);
  }, { capture: true });

  terminals.set(container, instance);
  return instance;
}

function closeStream(instance) {
  if (instance.stream) { instance.stream.close(); instance.stream = null; }
  instance.agentId = null;
  instance.connectionState = "disconnected";
  instance.unseenOutput = false;
  updateMainTerminalChrome();
}

function attachTerminal(container, agentId, fontSize = 15) {
  if (!terminalSupported || !container || !agentId) return null;
  const instance = terminals.get(container) || buildTerminal(container, fontSize);
  if (instance.agentId === agentId && instance.stream && instance.stream.readyState !== EventSource.CLOSED) {
    return instance;
  }
  closeStream(instance);
  instance.agentId = agentId;
  instance.connectionState = "connecting";
  instance.followOutput = true;
  instance.unseenOutput = false;
  const stream = new EventSource(remotePath(`/api/stream?id=${encodeURIComponent(agentId)}`));
  instance.stream = stream;
  updateMainTerminalChrome();
  stream.onopen = () => {
    if (instance.stream !== stream) return;
    instance.connectionState = "live";
    updateMainTerminalChrome();
  };
  stream.onerror = () => {
    if (instance.stream !== stream) return;
    instance.connectionState = stream.readyState === EventSource.CLOSED
      ? "disconnected"
      : "reconnecting";
    updateMainTerminalChrome();
  };
  stream.addEventListener("reset", (event) => {
    if (instance.stream !== stream) return;
    const payload = JSON.parse(event.data);
    instance.term.reset();
    if (payload.cols && payload.rows) {
      try { instance.term.resize(payload.cols, payload.rows); } catch { /* keep default size */ }
    }
    writeTerminalOutput(instance, payload.data, { reset: true });
    requestAnimationFrame(() => refitTerminal(instance, container));
  });
  stream.onmessage = (event) => {
    if (instance.stream !== stream) return;
    const payload = JSON.parse(event.data);
    writeTerminalOutput(instance, payload.data);
  };
  stream.addEventListener("exit", () => {
    if (instance.stream !== stream) return;
    instance.connectionState = "ended";
    writeTerminalOutput(instance, t("\r\n\u001b[2m— 세션이 종료되었습니다 —\u001b[0m\r\n"));
    updateMainTerminalChrome();
  });
  // EventSource auto-reconnects on transient errors; the server replays a fresh
  // reset on each new connection, so the terminal re-syncs without extra code.
  return instance;
}

function releaseTerminal(container) {
  const instance = terminals.get(container);
  if (!instance) return;
  closeStream(instance);
  instance.disposeTouchScroll?.();
  instance.resizeObserver?.disconnect();
  if (instance.fitFrame !== null) cancelAnimationFrame(instance.fitFrame);
  try { instance.term.dispose(); } catch { /* already disposed */ }
  terminals.delete(container);
}

function terminalBufferText(instance) {
  if (!instance?.term) return "";
  const buffer = instance.term.buffer.active;
  const lines = [];
  for (let i = 0; i < buffer.length; i += 1) {
    lines.push(buffer.getLine(i)?.translateToString(true) ?? "");
  }
  return lines.join("\n").replace(/\s+$/, "");
}

// The terminal mirrors the desktop PTY's rows and columns, which are wider and
// taller than a phone viewport. Fit both axes to the content box so the last
// row stays visible without changing the desktop PTY size. PC panes large
// enough for the PTY keep the natural 1:1 render.
function refitTerminal(instance, container) {
  const element = instance?.term?.element;
  if (!element || !container) return;
  element.style.transformOrigin = "top left";
  element.style.transform = "";
  const screen = element.querySelector(".xterm-screen");
  const naturalWidth = screen?.offsetWidth || element.offsetWidth;
  const naturalHeight = screen?.offsetHeight || element.offsetHeight;
  // clientWidth/clientHeight include padding. Scaling to those dimensions
  // overflows the clipped content box and hides the final PTY row.
  const styles = getComputedStyle(container);
  const padding = edge => Number.parseFloat(styles[edge]) || 0;
  const availableWidth = Math.max(0, container.clientWidth - padding("paddingLeft") - padding("paddingRight"));
  const availableHeight = Math.max(0, container.clientHeight - padding("paddingTop") - padding("paddingBottom"));
  if (!naturalWidth || !naturalHeight || !availableWidth || !availableHeight) return;
  const scale = Math.min(
    1,
    availableWidth / naturalWidth,
    availableHeight / naturalHeight
  );
  if (scale < 1) {
    element.style.transform = `scale(${scale})`;
  }
}

function refitAllTerminals() {
  for (const [container, instance] of terminals) {
    requestAnimationFrame(() => refitTerminal(instance, container));
  }
}

// Some Android Chrome/WebView versions leave dvh unchanged while the software
// keyboard overlays the page. Mirror the visual viewport into CSS so the
// terminal/chat flex area yields space to the composer. The bottom navigation
// is hidden only while a text editor is focused and the viewport contracted.
let largestVisualViewportHeight = 0;
let lastVisualViewportWidth = 0;
let viewportLayoutTimer = null;

function syncVisualViewport() {
  const viewport = window.visualViewport;
  const width = Math.round(viewport?.width || window.innerWidth || 0);
  const height = Math.round(viewport?.height || window.innerHeight || 0);
  if (!height) return;

  if (!lastVisualViewportWidth || Math.abs(width - lastVisualViewportWidth) > 80) {
    largestVisualViewportHeight = height;
  } else {
    largestVisualViewportHeight = Math.max(largestVisualViewportHeight, height);
  }
  lastVisualViewportWidth = width;

  const focused = document.activeElement;
  const acceptsText = Boolean(focused?.matches?.('input, textarea, [contenteditable="true"], .xterm-helper-textarea'));
  const keyboardThreshold = Math.max(100, largestVisualViewportHeight * 0.18);
  const keyboardVisible = isChatOnly()
    && acceptsText
    && largestVisualViewportHeight - height > keyboardThreshold;

  document.documentElement.style.setProperty("--visual-viewport-height", `${height}px`);
  document.documentElement.classList.toggle("keyboard-visible", keyboardVisible);

  clearTimeout(viewportLayoutTimer);
  viewportLayoutTimer = setTimeout(() => {
    refitAllTerminals();
    resizeComposerInput();
    if (keyboardVisible && focused === ui.messageInput) {
      ui.messageInput.scrollIntoView({ block: "nearest" });
    }
  }, 60);
}

// Attach terminals to exactly the mounts of the active view; release the rest.
// Called after every render, so switching views or rebuilding a Screen layout
// tears down the terminals (and their SSE streams) that are no longer visible.
function syncTerminal() {
  if (!terminalSupported) return;
  const keep = new Set();
  if (!nativePageActive) {
    for (const container of [...terminals.keys()]) releaseTerminal(container);
    return;
  }
  if (selection.type === "session" && sessionViewMode === "term") {
    const agent = selectedAgent();
    if (agent && ui.terminalMount) {
      attachTerminal(ui.terminalMount, agent.id);
      keep.add(ui.terminalMount);
    }
    updateMainTerminalChrome();
  } else if (selection.type === "screen") {
    for (const mount of ui.screenLayout.querySelectorAll("[data-terminal-mount]")) {
      if (isMobile() && !mount.closest(".screen-leaf")?.classList.contains("mobile-pane-active")) {
        continue;
      }
      const agentId = mount.dataset.terminalMount;
      if (agentId) { attachTerminal(mount, agentId, 14); keep.add(mount); }
    }
  }
  for (const container of [...terminals.keys()]) {
    if (!keep.has(container)) releaseTerminal(container);
  }
}

// ---- Shared desktop browser relay ----
// The desktop owns one persistent Electron browser profile. Remote only receives
// short-lived JPEG frames plus a constrained set of human input events; cookies,
// storage and DOM snapshots never cross this API boundary.
function remoteBrowserTab() {
  return remoteBrowser.tabs.find((tab) => tab.tabId === remoteBrowser.activeTabId) || null;
}

function setRemoteBrowserMessage(message) {
  if (!ui.browserMessage) return;
  ui.browserMessage.textContent = message || "";
  ui.browserMessage.hidden = !message;
}

function renderRemoteBrowserChrome() {
  const tab = remoteBrowserTab();
  const key = remoteBrowser.tabs.map((item) => `${item.tabId}:${item.title}:${item.url}`).join("|");
  if (ui.browserTabSelect && key !== remoteBrowser.tabsKey) {
    remoteBrowser.tabsKey = key;
    const fragment = document.createDocumentFragment();
    for (const item of remoteBrowser.tabs) {
      const option = document.createElement("option");
      option.value = item.tabId;
      option.textContent = item.title || item.url || t("새 탭");
      fragment.appendChild(option);
    }
    ui.browserTabSelect.replaceChildren(fragment);
  }
  if (ui.browserTabSelect) {
    ui.browserTabSelect.disabled = remoteBrowser.tabs.length === 0;
    ui.browserTabSelect.value = remoteBrowser.activeTabId;
  }
  if (ui.browserBackButton) ui.browserBackButton.disabled = !tab?.canGoBack;
  if (ui.browserForwardButton) ui.browserForwardButton.disabled = !tab?.canGoForward;
  if (ui.browserReloadButton) ui.browserReloadButton.disabled = !tab;
  if (ui.browserAddressInput && document.activeElement !== ui.browserAddressInput) {
    ui.browserAddressInput.value = tab?.url === "about:blank" ? "" : (tab?.url || "");
  }
  if (!tab) {
    if (ui.browserFrame) ui.browserFrame.hidden = true;
    setRemoteBrowserMessage(t("사용할 수 있는 내장 브라우저 탭이 없습니다."));
  }
}

function resetRemoteBrowserFrame() {
  clearTimeout(remoteBrowser.frameTimer);
  remoteBrowser.frameTimer = null;
  remoteBrowser.frameAbort?.abort();
  remoteBrowser.frameAbort = null;
  remoteBrowser.frameLoading = false;
  remoteBrowser.pointer = null;
  if (remoteBrowser.frameObjectUrl) URL.revokeObjectURL(remoteBrowser.frameObjectUrl);
  remoteBrowser.frameObjectUrl = "";
  remoteBrowser.frameWidth = 0;
  remoteBrowser.frameHeight = 0;
  remoteBrowser.sourceWidth = 0;
  remoteBrowser.sourceHeight = 0;
  if (ui.browserFrame) {
    ui.browserFrame.removeAttribute("src");
    ui.browserFrame.hidden = true;
  }
}

function stopRemoteBrowser({ reset = false } = {}) {
  clearTimeout(remoteBrowser.frameTimer);
  remoteBrowser.frameTimer = null;
  remoteBrowser.frameAbort?.abort();
  remoteBrowser.frameAbort = null;
  remoteBrowser.frameLoading = false;
  remoteBrowser.pointer = null;
  if (reset) {
    resetRemoteBrowserFrame();
    remoteBrowser.agentId = "";
    remoteBrowser.tabs = [];
    remoteBrowser.activeTabId = "";
    remoteBrowser.tabsKey = "";
    remoteBrowser.statusAt = 0;
    renderRemoteBrowserChrome();
  }
}

async function fetchRemoteBrowserTabs(agentId, { force = false } = {}) {
  if (!agentId || remoteBrowser.statusLoading) return;
  if (!force && Date.now() - remoteBrowser.statusAt < 1_800 && remoteBrowser.tabs.length) return;
  remoteBrowser.statusLoading = true;
  try {
    const query = new URLSearchParams({ agentId });
    const response = await fetch(remotePath(`/api/browser/tabs?${query}`), {
      cache: "no-store",
      credentials: "same-origin",
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok || result?.ok === false) throw new Error(result?.error || `HTTP ${response.status}`);
    if (remoteBrowser.agentId !== agentId) return;
    remoteBrowser.tabs = Array.isArray(result.tabs) ? result.tabs : [];
    remoteBrowser.activeTabId = remoteBrowser.tabs.some((tab) => tab.tabId === result.activeTabId)
      ? result.activeTabId
      : remoteBrowser.tabs[0]?.tabId || "";
    remoteBrowser.statusAt = Date.now();
    renderRemoteBrowserChrome();
  } catch (error) {
    if (remoteBrowser.agentId === agentId) {
      setRemoteBrowserMessage(t("브라우저 연결 실패: {0}", [error.message || error]));
    }
  } finally {
    remoteBrowser.statusLoading = false;
  }
}

function scheduleRemoteBrowserFrame(delay = 0) {
  clearTimeout(remoteBrowser.frameTimer);
  remoteBrowser.frameTimer = null;
  if (
    selection.type !== "session"
    || sessionViewMode !== "browser"
    || !remoteBrowser.agentId
    || !nativePageActive
  ) return;
  remoteBrowser.frameTimer = setTimeout(() => { void loadRemoteBrowserFrame(); }, delay);
}

async function loadRemoteBrowserFrame() {
  if (!nativePageActive || remoteBrowser.frameLoading || selection.type !== "session" || sessionViewMode !== "browser") return;
  const agentId = remoteBrowser.agentId;
  if (document.hidden) {
    scheduleRemoteBrowserFrame(1_500);
    return;
  }
  if (Date.now() - remoteBrowser.statusAt >= 1_800 || !remoteBrowser.activeTabId) {
    await fetchRemoteBrowserTabs(agentId, { force: true });
  }
  const tab = remoteBrowserTab();
  if (!tab || remoteBrowser.agentId !== agentId) {
    scheduleRemoteBrowserFrame(1_000);
    return;
  }
  remoteBrowser.frameLoading = true;
  const controller = new AbortController();
  remoteBrowser.frameAbort = controller;
  try {
    const pixelRatio = Math.min(3, Math.max(1, window.devicePixelRatio || 1));
    const viewportWidth = ui.browserViewport?.clientWidth || window.innerWidth || 720;
    const viewportHeight = ui.browserViewport?.clientHeight || window.innerHeight || 720;
    const query = new URLSearchParams({
      agentId,
      tabId: tab.tabId,
      quality: isMobile() ? "58" : "66",
      maxWidth: String(Math.min(2_048, Math.max(720, Math.round(viewportWidth * pixelRatio)))),
      maxHeight: String(Math.min(2_048, Math.max(720, Math.round(viewportHeight * pixelRatio)))),
    });
    const response = await fetch(remotePath(`/api/browser/frame?${query}`), {
      cache: "no-store",
      credentials: "same-origin",
      signal: controller.signal,
    });
    if (!response.ok) throw new Error(await apiError(response));
    const blob = await response.blob();
    if (remoteBrowser.agentId !== agentId || remoteBrowser.activeTabId !== tab.tabId) return;
    const nextUrl = URL.createObjectURL(blob);
    const previousUrl = remoteBrowser.frameObjectUrl;
    remoteBrowser.frameObjectUrl = nextUrl;
    remoteBrowser.frameWidth = Number(response.headers.get("x-browser-frame-width")) || 0;
    remoteBrowser.frameHeight = Number(response.headers.get("x-browser-frame-height")) || 0;
    remoteBrowser.sourceWidth = Number(response.headers.get("x-browser-source-width")) || remoteBrowser.frameWidth;
    remoteBrowser.sourceHeight = Number(response.headers.get("x-browser-source-height")) || remoteBrowser.frameHeight;
    ui.browserFrame.src = nextUrl;
    ui.browserFrame.hidden = false;
    setRemoteBrowserMessage("");
    if (previousUrl) URL.revokeObjectURL(previousUrl);
  } catch (error) {
    if (error?.name !== "AbortError") {
      setRemoteBrowserMessage(t("화면을 불러오지 못했습니다: {0}", [error.message || error]));
    }
  } finally {
    if (remoteBrowser.frameAbort === controller) remoteBrowser.frameAbort = null;
    remoteBrowser.frameLoading = false;
    const currentTab = remoteBrowserTab();
    scheduleRemoteBrowserFrame(currentTab?.loading ? 300 : 800);
  }
}

async function remoteBrowserAction(action, payload = {}) {
  const agentId = remoteBrowser.agentId || selectedAgent()?.id;
  if (!agentId) return null;
  try {
    const response = await fetch(remotePath("/api/browser/action"), {
      method: "POST",
      credentials: "same-origin",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        agentId,
        action,
        ...(action === "open" ? {} : { tabId: remoteBrowser.activeTabId }),
        ...payload,
      }),
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok || result?.ok === false) throw new Error(result?.error || `HTTP ${response.status}`);
    if (result.tab?.tabId) remoteBrowser.activeTabId = result.tab.tabId;
    const changesChrome = ["open", "navigate", "activate", "back", "forward", "reload"].includes(action);
    if (changesChrome || action === "pointer") remoteBrowser.statusAt = 0;
    if (changesChrome) await fetchRemoteBrowserTabs(agentId, { force: true });
    scheduleRemoteBrowserFrame(0);
    return result;
  } catch (error) {
    showToast(t("브라우저 조작 실패: {0}", [error.message || error]));
    return null;
  }
}

function normalizeRemoteBrowserAddress(value) {
  const input = String(value || "").trim();
  if (!input) return "https://www.google.com/";
  if (/^[a-z][a-z\d+.-]*:\/\//i.test(input)) return input;
  if (/\s/.test(input) || (!/[.:]/.test(input) && input.toLowerCase() !== "localhost")) {
    return `https://www.google.com/search?q=${encodeURIComponent(input)}`;
  }
  return `http://${input}`;
}

function browserFrameMetrics() {
  const rect = ui.browserViewport?.getBoundingClientRect();
  const frameWidth = remoteBrowser.frameWidth;
  const frameHeight = remoteBrowser.frameHeight;
  if (!rect || !frameWidth || !frameHeight || !rect.width || !rect.height) return null;
  const scale = Math.min(rect.width / frameWidth, rect.height / frameHeight);
  const drawWidth = frameWidth * scale;
  const drawHeight = frameHeight * scale;
  return {
    rect,
    scale,
    drawWidth,
    drawHeight,
    offsetX: (rect.width - drawWidth) / 2,
    offsetY: 0,
  };
}

function remoteBrowserPoint(clientX, clientY) {
  const metrics = browserFrameMetrics();
  if (!metrics) return null;
  const localX = clientX - metrics.rect.left - metrics.offsetX;
  const localY = clientY - metrics.rect.top - metrics.offsetY;
  if (localX < 0 || localY < 0 || localX > metrics.drawWidth || localY > metrics.drawHeight) return null;
  const frameX = localX / metrics.scale;
  const frameY = localY / metrics.scale;
  return {
    x: Math.round(frameX * remoteBrowser.sourceWidth / remoteBrowser.frameWidth),
    y: Math.round(frameY * remoteBrowser.sourceHeight / remoteBrowser.frameHeight),
    metrics,
  };
}

function startRemoteBrowser(agent) {
  if (!agent) return;
  if (remoteBrowser.agentId !== agent.id) {
    stopRemoteBrowser({ reset: true });
    remoteBrowser.agentId = agent.id;
    setRemoteBrowserMessage(t("PC 내장 브라우저를 연결하는 중…"));
  }
  void fetchRemoteBrowserTabs(agent.id).then(() => scheduleRemoteBrowserFrame(0));
}

// ---- Conversation (chat) view ----
// Renders an agent's own transcript (via /api/chat) as a chat instead of the
// width-constrained terminal. Default on; the session view toggles chat/term.
const storedSessionViewMode = localStorage.getItem("multiagent.remote.sessionMode");
let preferredSessionViewMode = ["chat", "term", "browser"].includes(storedSessionViewMode)
  ? storedSessionViewMode
  : "chat";
if (initialUrl.searchParams.get('view') === 'chat') preferredSessionViewMode = 'chat';
let sessionViewMode = isChatOnly() ? 'chat' : preferredSessionViewMode;
let chatRequestSeq = 0;
let chatOlderRequestSeq = 0;

const CHAT_PAGE = 10;
let chatVisible = CHAT_PAGE;
let lastChatData = null;
let chatHiddenCount = 0;
let chatAutoLoading = false;
let chatOlderLoading = false;
let chatOlderError = false;
// This is a rendering cache only. Durable history lives in Electron's
// conversation store and older pages are fetched by sequence cursor.
const chatHistoryStore = new Map();
const rawChatKeys = new Map();
const pendingChatClears = new Map();

function elToBottom() { ui.chatView.scrollTop = ui.chatView.scrollHeight; updateChatJump(); }
function updateChatJump() {
  const button = document.getElementById('chatJumpLatest');
  if (!button || !ui.chatView) return;
  button.hidden = sessionViewMode !== 'chat' || selection.type !== 'session'
    || (!lastChatData?.newerWindow && ui.chatView.scrollHeight - ui.chatView.scrollTop - ui.chatView.clientHeight < 160);
}
document.getElementById('chatJumpLatest').addEventListener('click', () => {
  if (lastChatData?.newerWindow) void fetchChat(chatAgent, { latest: true }); else elToBottom();
});
async function loadEarlierChat() {
  if (chatOlderLoading || !chatAgent) return;
  const agent = chatAgent, el = ui.chatView, height = el.scrollHeight;
  const sessionId = lastChatData?.sessionId, conversationId = lastChatData?.conversationId;
  const node = [...el.querySelectorAll('[data-chat-sequence]')].find(node => node.getBoundingClientRect().bottom > el.getBoundingClientRect().top);
  const anchor = node ? { sequence: node.dataset.chatSequence, offset: node.getBoundingClientRect().top - el.getBoundingClientRect().top } : null;
  await fetchChat(agent, { beforeSequence: lastChatData?.firstSequence, prepend: true });
  if (chatAgent !== agent || lastChatData?.sessionId !== sessionId || lastChatData?.conversationId !== conversationId) return;
  const current = anchor && [...el.querySelectorAll('[data-chat-sequence]')].find(node => node.dataset.chatSequence === anchor.sequence);
  el.scrollTop += current ? current.getBoundingClientRect().top - el.getBoundingClientRect().top - anchor.offset : el.scrollHeight - height;
}

function clearRemoteChatHistory(agentId, previousConversation) {
  pendingChatClears.set(agentId, previousConversation);
  chatHistoryStore.delete(agentId);
  if (chatAgent === agentId) {
    lastChatData = { blocks: [], missing: true };
    lastChatKey = "";
    chatRequestSeq++; // Discard a transcript fetch that started before reset.
    chatOlderRequestSeq++;
    chatOlderLoading = false; chatOlderError = false;
    lastChatFetch = { id: null, at: 0 };
    renderChat(lastChatData);
  }
}

// Auto-reveal older turns when the user scrolls to the top of the chat (the
// "이전 대화 더 보기" button stays as an explicit affordance). Prepending grows
// content above, so shift scrollTop by the added height to avoid a jump.
function bindChatAutoLoad() {
  const el = ui.chatView;
  if (!el || el.dataset.autoload === "1") return;
  el.dataset.autoload = "1";
  el.addEventListener("scroll", () => {
    updateChatJump();
    if (chatAutoLoading || chatOlderError || el.scrollTop >= 160) return;
    chatAutoLoading = true;
    const prevHeight = el.scrollHeight;
    if (chatHiddenCount > 0) {
      chatVisible += CHAT_PAGE * 2;
      if (lastChatData) renderChat(lastChatData);
      el.scrollTop += el.scrollHeight - prevHeight;
      chatAutoLoading = false;
      return;
    }
    if (lastChatData?.hasOlder && chatAgent) {
      void loadEarlierChat().finally(() => {
        chatAutoLoading = false;
      });
      return;
    }
    chatAutoLoading = false;
  });
}

function captureChatScroll() {
  const el = ui.chatView;
  if (!el || !el.clientHeight) return null;
  return { agentId: selectedAgent()?.id, top: el.scrollTop,
    bottom: el.scrollHeight - el.scrollTop - el.clientHeight < 80 };
}

function restoreChatScroll(position) {
  const el = ui.chatView;
  if (!position || !el || selectedAgent()?.id !== position.agentId) return;
  // Restore in the same layout update. A deferred scroll lets another render
  // observe the intermediate position and mistakenly stop following the tail.
  el.scrollTop = position.bottom ? el.scrollHeight : position.top;
}

function renderChat(data) {
  const el = ui.chatView;
  if (!el) return;
  bindChatAutoLoad();
  lastChatData = data;
  const chatScroll = captureChatScroll();
  const blocks = Array.isArray(data?.blocks) ? data.blocks : [];
  const frag = document.createDocumentFragment();
  if (data?.unsupported) {
    frag.appendChild(make("div", "chat-empty", t("이 세션은 대화 보기를 지원하지 않습니다.")));
  } else if (data?.error) {
    const error = make("div", "chat-error");
    error.append(
      make("strong", "", t("대화를 불러오지 못했습니다")),
      make("span", "", t("터미널은 계속 사용할 수 있습니다. 잠시 후 다시 시도해 주세요.")),
    );
    const actions = make("div", "chat-error-actions");
    const retry = make("button", "", t("다시 시도"));
    retry.type = "button";
    retry.addEventListener("click", () => {
      const agent = selectedAgent();
      if (!agent) return;
      lastChatFetch = { id: null, at: 0 };
      void fetchChat(agent.id);
    });
    const terminal = make("button", "", t("터미널 보기"));
    terminal.type = "button";
    terminal.addEventListener("click", () => setSessionViewMode("term"));
    actions.append(retry, terminal);
    error.appendChild(actions);
    frag.appendChild(error);
  } else if (!blocks.length) {
    frag.appendChild(make("div", "chat-empty", data?.missing ? t("아직 대화 기록이 없습니다.") : t("대화를 불러오는 중…")));
  } else {
    // Group blocks into turns as [start, end) ranges. A new turn begins at a
    // user *text* block; everything else — assistant text/reasoning/tools, and
    // user images (role:"user", kind:"image") — folds into the preceding run.
    // The `do…while` always advances `i`: a user block whose kind isn't "text"
    // MUST be consumed here or the loop spins forever, building turns without
    // bound (this was the runaway-memory freeze).
    const ranges = [];
    let i = 0;
    while (i < blocks.length) {
      const b = blocks[i];
      if (b.role === "user" && ["text", "image"].includes(b.kind)) {
        const start = i; do { i += 1; } while (i < blocks.length && blocks[i].role === "user" && blocks[i].kind === 'image');
        ranges.push({ user: true, start, end: i });
      } else {
        const start = i;
        do { i += 1; }
        while (i < blocks.length && !(blocks[i].role === "user" && ["text", "image"].includes(blocks[i].kind)));
        ranges.push({ user: false, start, end: i });
      }
    }
    // Build DOM only for the most recent `chatVisible` turns so a long session
    // paints fast; the button reveals older turns on demand.
    const hidden = data?.pageMode && data.pageMode !== 'tail' ? 0 : Math.max(0, ranges.length - chatVisible);
    chatHiddenCount = hidden; // drives scroll-to-top auto-load
    if (hidden > 0) {
      const more = make("button", "chat-more", t("▲ 이전 대화 더 보기 ({0})", [hidden]));
      more.type = "button";
      more.addEventListener("click", () => {
        const prevHeight = el.scrollHeight;
        chatVisible += CHAT_PAGE * 2;
        if (lastChatData) renderChat(lastChatData);
        el.scrollTop += el.scrollHeight - prevHeight;
      });
      frag.appendChild(more);
    } else if (data?.hasOlder) {
      const more = make(
        "button",
        "chat-more",
        chatOlderLoading ? t("이전 대화 불러오는 중…") : chatOlderError ? t('이전 대화를 불러오지 못했습니다 · 다시 시도') : t("▲ 저장소에서 이전 대화 불러오기"),
      );
      more.type = "button";
      more.disabled = chatOlderLoading;
      more.addEventListener("click", async () => {
        if (chatOlderLoading || !chatAgent) return;
        await loadEarlierChat();
      });
      frag.appendChild(more);
    }
    const agent = selectedAgent();
    for (const range of ranges.slice(hidden)) {
      appendConversationTurn(el, frag, range, blocks, agent, data);
    }
  }
  // "작업 중…" indicator while the selected agent is working (like Codex's 생각 중).
  // Suppress it when the transcript says the turn finished (stale hook status).
  if (!data?.unsupported) {
    const agent = selectedAgent();
    const retryCard = agent && capacityRetryCard(agent);
    if (retryCard) frag.appendChild(retryCard);
    const chatStatus = agent ? statusOf(agent) : "offline";
    if (agent && ["recovering", "starting"].includes(chatStatus)) {
      const think = make("div", "chat-thinking");
      const dots = make("span", "chat-thinking-dots");
      dots.append(make("i", ""), make("i", ""), make("i", ""));
      think.append(
        dots,
        document.createTextNode(chatStatus === "recovering" ? t("세션 복구 중…") : t("세션 시작 중…")),
      );
      frag.appendChild(think);
    }
  }

  reconcileChat(el, frag);
  updateWorking();
  restoreChatScroll(chatScroll);
  renderWaitingPrompt(selectedAgent(), data);
  updateChatJump();
}

let lastChatKey = "";
let lastChatFetch = { id: null, at: 0 };
let chatAgent = null;
const chatRequests = createChatRequests();
const chatFileRefreshes = new Map();
function refreshDeferredChatFiles(agentId, data) {
  const previous = chatFileRefreshes.get(agentId);
  if (!data.artifactsPending) {
    if (data.blocks?.length && previous) { clearTimeout(previous.timer); chatFileRefreshes.delete(agentId); }
    return;
  }
  const key = `${data.sessionId}:${data.lastSequence}`;
  let job = previous;
  if (job?.key !== key) { clearTimeout(job?.timer); job = { key, attempts: 0, timer: null }; chatFileRefreshes.set(agentId, job); }
  if (job.timer || job.attempts >= 5) return;
  job.timer = setTimeout(() => {
    job.timer = null;
    if (chatAgent !== agentId || lastChatData?.sessionId !== data.sessionId || lastChatData?.newerWindow) return;
    job.attempts++; void fetchChat(agentId, { refreshFiles: true });
  }, 750);
  while (chatFileRefreshes.size > CHAT_CACHED_SESSIONS) { const id = chatFileRefreshes.keys().next().value; clearTimeout(chatFileRefreshes.get(id).timer); chatFileRefreshes.delete(id); }
}
function fetchChat(agentId, options = {}) {
  if (!agentId || !nativePageActive) return Promise.resolve();
  return chatRequests.run(agentId, options, (request, signal) => fetchChatPage(agentId, { ...request, signal }));
}
async function fetchChatPage(agentId, { beforeSequence = null, prepend = false, latest = false, refreshFiles = false, signal } = {}) {
  if (!agentId || !nativePageActive) return;
  if (!prepend && agentId !== chatAgent) {
    latest ||= chatHistoryStore.get(agentId)?.data?.newerWindow === true;
    chatOlderRequestSeq++; chatOlderLoading = false; chatOlderError = false;
    chatAgent = agentId;
    chatVisible = CHAT_PAGE; // reset pagination when switching sessions
    lastChatKey = "";
    lastChatData = chatHistoryStore.get(agentId)?.data || null;
    if (lastChatData) renderChat(lastChatData);
  }
  if (prepend && chatOlderLoading) return;
  const seq = prepend ? ++chatOlderRequestSeq : ++chatRequestSeq;
  const requestSession = lastChatData?.sessionId;
  const beforeData = chatHistoryStore.get(agentId)?.data;
  if (prepend) { chatOlderLoading = true; chatOlderError = false; }
  try {
    const query = new URLSearchParams({ id: agentId, limit: '400', turns: String(CHAT_TURNS_PER_PAGE) });
    if (!prepend) query.set('files', 'defer');
    if (beforeData?.conversationId) query.set('conversation', beforeData.conversationId);
    if (!prepend && !latest && !refreshFiles && beforeData?.lastSequence && beforeData?.conversationId)
      query.set('after', String(beforeData.lastSequence));
    if (Number.isSafeInteger(Number(beforeSequence)) && Number(beforeSequence) > 0) {
      query.set("before", String(beforeSequence));
    }
    const response = await fetch(remotePath(`/api/chat?${query}`), { credentials: "same-origin", signal });
    let data = await response.json().catch(() => ({ blocks: [] }));
    if (!response.ok) data = { blocks: [], error: true };
    if (chatAgent !== agentId || seq !== (prepend ? chatOlderRequestSeq : chatRequestSeq)
      || (prepend && requestSession !== lastChatData?.sessionId)) return;
    const cached = chatHistoryStore.get(agentId);
    if (data?.error && cached?.data) {
      // An HTTP failure is transient just like a network exception: keep the
      // last conversation visible instead of replacing it with an error card.
      lastChatData = cached.data;
      if (prepend) chatOlderError = true;
      return;
    }
    const incoming = Array.isArray(data?.blocks) ? data.blocks : [];
    const incomingKey = rawChatKey(incoming);
    const pendingClear = pendingChatClears.get(agentId);
    if (pendingClear) {
      if (pendingClear.sessionId ? !data.sessionId || data.sessionId === pendingClear.sessionId
        : incomingKey === pendingClear.rawKey) return;
      pendingChatClears.delete(agentId);
    }
    rawChatKeys.set(agentId, incomingKey);
    const sessionChanged = Boolean((data?.sessionId && cached?.sessionId && data.sessionId !== cached.sessionId)
      || (data.conversationId && cached?.data?.conversationId && data.conversationId !== cached.data.conversationId));
    if (prepend && sessionChanged) { chatOlderError = true; return; }
    if (sessionChanged) chatHistoryStore.delete(agentId);
    const persistent = incoming.some(block => block.sequence != null) && cached?.data?.blocks?.some(block => block.sequence == null);
    const reset = sessionChanged || latest || persistent;
    const previous = reset ? [] : (cached?.data?.blocks || []);
    const merged = data?.unsupported || data?.error
      ? incoming
      : mergeChatPages(previous, incoming, { prepend });
    const keepOlder = prepend || cached?.data?.newerWindow || !captureChatScroll()?.bottom;
    const window = selectChatTurns(merged, CHAT_CACHED_TURNS, keepOlder ? 'older' : 'latest');
    const blocks = window.blocks;
    if (!data?.unsupported && !data?.error && blocks.length) {
      const added = Math.max(0, blocks.length - previous.length);
      if (prepend) chatVisible = Math.min(CHAT_CACHED_TURNS * 2, chatVisible + CHAT_PAGE);
      if (reset) chatVisible = CHAT_PAGE;
      const sequences = new Set(blocks.map(block => block.sequence));
      const incomingSequences = new Set(incoming.map(block => block.sequence));
      const artifacts = [...new Map([...(reset ? [] : cached?.data?.artifacts || []).filter(file => !incomingSequences.has(file.sourceSequence)), ...(data.artifacts || [])]
        .map(file => [`${file.sourceSequence}:${searchText(file.path)}:${file.usage}`, file])).values()].filter(file => sequences.has(file.sourceSequence));
      data = prepend
        ? {
            ...cached?.data,
            ...data,
            blocks, artifacts,
            missing: false,
            lifecycle: cached?.data?.lifecycle ?? data.lifecycle,
            lifecycleAt: cached?.data?.lifecycleAt, activeTool: cached?.data?.activeTool,
            pendingQuestion: cached?.data && Object.hasOwn(cached.data, 'pendingQuestion') ? cached.data.pendingQuestion : data.pendingQuestion,
          }
        : { ...data, blocks, artifacts, missing: false };
      data.firstSequence = blocks[0]?.sequence ?? data.firstSequence;
      data.hasOlder = prepend || reset || !cached?.data ? data.hasOlder : cached.data.hasOlder;
      if (window.trimmed && !keepOlder) data.hasOlder = true;
      data.newerWindow = reset ? false : cached?.data?.newerWindow || (window.trimmed && keepOlder);
      data.lastSequence = prepend ? cached?.data?.lastSequence : data.lastSequence ?? cached?.data?.lastSequence;
      data.contentKey = incoming.length || reset ? JSON.stringify([blocks, artifacts]) : cached?.data?.contentKey;
      touchChatCache(chatHistoryStore, agentId, { sessionId: data.sessionId || cached?.sessionId, data });
    } else if (data?.missing && previous.length) {
      data = { ...cached.data, lifecycle: data.lifecycle ?? cached.data.lifecycle, pendingQuestion: data.pendingQuestion ?? null };
    }
    if (!data?.error && !data?.unsupported && data?.sessionId && !blocks.length) {
      touchChatCache(chatHistoryStore, agentId, { sessionId: data.sessionId, data });
    }
    const last = blocks[blocks.length - 1];
    if (!prepend) refreshDeferredChatFiles(agentId, data);
    // Skip re-render when nothing changed so opened tool/▸ details stay open.
    const key = `${data.contentKey || JSON.stringify([blocks, data?.artifacts])}|${JSON.stringify(data?.pendingQuestion ?? null)}|${agentId}|${data?.sessionId || ""}|${blocks.length}|${String(last?.text ?? last?.output ?? "").length}|${data?.firstSequence || ""}|${data?.hasOlder ? 1 : 0}|${data?.lifecycle || ""}|${data?.unsupported ? 1 : 0}|${data?.missing ? 1 : 0}|${data?.error ? 1 : 0}|${data?.artifactsPending ? 1 : 0}`;
    if (key === lastChatKey) { updateWorking(); return; }
    lastChatKey = key;
    renderChat(data);
    if (latest) elToBottom();
    if (data.hasNewer) setTimeout(() => { if (chatAgent === agentId) void fetchChat(agentId); }, 250);
  } catch {
    // Keep the last rendered conversation on a transient error.
    if (prepend && chatAgent === agentId) chatOlderError = true;
  } finally {
    if (prepend && chatAgent === agentId && seq === chatOlderRequestSeq) {
      chatOlderLoading = false;
      if (lastChatData) renderChat(lastChatData);
    }
  }
}

// Show chat or terminal for the session view; refresh the active one.
function syncSessionView() {
  sessionViewMode = isChatOnly() ? 'chat' : preferredSessionViewMode;
  if (selection.type !== "session") {
    syncComposerAgent(null);
    renderComposerQueue();
    stopRemoteBrowser();
    return;
  }
  const agent = selectedAgent();
  syncComposerAgent(agent);
  renderComposerQueue();
  renderComposerAttachments();
  const chat = sessionViewMode === "chat";
  const browser = sessionViewMode === "browser";
  if (!chat) chatRequests.cancel();
  ui.appShell.dataset.sessionMode = sessionViewMode;
  if (ui.chatView) ui.chatView.hidden = !chat;
  if (ui.outputPanel) ui.outputPanel.hidden = sessionViewMode !== "term";
  if (ui.browserPanel) ui.browserPanel.hidden = !browser;
  if (ui.composerForm) ui.composerForm.hidden = browser;
  if (ui.sessionMode) {
    for (const button of ui.sessionMode.children) {
      const selected = button.dataset.mode === sessionViewMode;
      button.classList.toggle("on", selected);
      button.setAttribute("aria-selected", String(selected));
    }
  }
  // Throttle: renderSelection runs on every state poll, but a chat fetch scans
  // and parses the transcript server-side — refetch immediately on session/mode
  // change, otherwise at most every few seconds.
  if (chat && agent) {
    const now = Date.now();
    if (agent.id !== lastChatFetch.id || now - lastChatFetch.at > 3000) {
      lastChatFetch = { id: agent.id, at: now };
      fetchChat(agent.id);
    }
    // Re-render promptly when the busy state or the inline prompt changes, even
    // if the transcript itself didn't change this poll.
    const prompt = promptFor(agent);
    const sig = `${getLanguage()}|${agent.id}|${statusOf(agent)}|${promptKey(agent, prompt)}`;
    if (sig !== lastChatStatusSig) {
      lastChatStatusSig = sig;
      if (lastChatData) renderChat(lastChatData);
    }
  }
  renderWaitingPrompt(agent, chatAgent === agent?.id ? lastChatData : null);
  if (browser && agent) startRemoteBrowser(agent);
  else stopRemoteBrowser();
}
let lastChatStatusSig = "";

function setSessionViewMode(mode) {
  sessionViewMode = isChatOnly() ? "chat" : ["chat", "term", "browser"].includes(mode) ? mode : "chat";
  if (!isChatOnly()) {
    preferredSessionViewMode = sessionViewMode;
    localStorage.setItem("multiagent.remote.sessionMode", preferredSessionViewMode);
  }
  lastChatFetch = { id: null, at: 0 };
  syncTerminal();
  syncSessionView();
  updateComposerSendState();
}

function applyScreenAvailability() {
  const mobile = isChatOnly();
  ui.appShell.classList.toggle('touch-workspace', mobile);
  ui.sessionMode.hidden = mobile;
  sessionViewMode = mobile ? 'chat' : preferredSessionViewMode;
  const settingsHost = mobile ? ui.sessionTools : ui.composerSettingsSlot;
  if (ui.composerSettings.parentElement !== settingsHost) settingsHost.append(ui.composerSettings);
  if (ui.screensSection) ui.screensSection.hidden = mobile;
  ui.searchInput.placeholder = mobile
    ? t("프로젝트 · 세션 검색")
    : t("Screen · 프로젝트 · 세션 검색");
}

async function showNotification(title, body, tag, agentId) {
  if (!("Notification" in window)
    || notificationPreference() !== "on"
    || window.Notification.permission !== "granted"
    || (backgroundPushEnabled && /^(?:done|question):/.test(String(tag)))) return;
  const options = { body, tag, renotify: true, icon: "/icons/icon-192.png", badge: "/icons/icon-192.png", data: { agentId } };
  try {
    const registration = await navigator.serviceWorker?.ready;
    if (notificationPreference() !== "on") return;
    if (registration) await registration.showNotification(title, options);
    else new window.Notification(title, options);
  } catch {}
}

function processActivityNotifications(agents) {
  const next = new Map();
  for (const agent of agents) {
    const status = statusOf(agent);
    if (status === 'working' || status === 'starting' || status === 'recovering') { if (completedUnread.delete(agent.id)) rememberCompletion(); }
    if (status === 'done' || (agent.hook?.event === 'done' && !['working', 'starting', 'recovering'].includes(status))) {
      const token = String(agent.hook?.lastTs || agent.hook?.received_at || agent.hook?.timestamp || (previousActivity.get(agent.id)?.status === 'working' ? Date.now() : null) || completedUnread.get(agent.id) || completionSeen.get(agent.id) || Date.now());
      if (completionSeen.get(agent.id) !== token && completedUnread.get(agent.id) !== token) { completedUnread.set(agent.id, token); rememberCompletion(); }
    }
    const question = questionOf(agent);
    const questionId = agent.hook?.question_id;
    const questionKey = question ? `${questionId || agent.hook?.received_at || ""}:${question}` : "";
    const previous = previousActivity.get(agent.id);
    const sameUnidentifiedQuestion = question && previous?.question === question && previous?.sessionId === agent.hook?.session_id
      && (!questionId || !previous.questionId) && ['question', 'attention'].includes(previous.status);
    next.set(agent.id, { status, questionKey, questionId, question, sessionId: agent.hook?.session_id });
    if (firstSnapshot || !previous || agent.notifications?.enabled === false) continue;
    const title = `${projectName(agent)} / ${text(agent.name || agent.id)}`;
    if (questionKey && questionKey !== previous.questionKey && !sameUnidentifiedQuestion && agent.notificationPolicy?.question !== false) {
      void showNotification(title, question.split("\n")[0], `question:${agent.id}`, agent.id);
    } else if (status === "done" && ["working", "attention", "question"].includes(previous.status) && agent.notificationPolicy?.completion !== false) {
      void showNotification(title, t("작업이 완료되었습니다."), `done:${agent.id}`, agent.id);
    }
  }
  previousActivity = next;
  firstSnapshot = false;
}

function preferredSessionId(screen = null) {
  const ids = screen?.memberIds?.length
    ? screen.memberIds
    : allAgents().map((agent) => agent.id);
  const agents = ids.map((id) => agentMap().get(id)).filter(Boolean);
  return agents.find((agent) => statusOf(agent) !== "offline")?.id
    || agents[0]?.id
    || null;
}

function defaultWorkspaceSelection() {
  if (!isChatOnly()) {
    const screen = screenGroups()[0];
    if (screen) return { type: "screen", id: screen.id };
  }
  const agents = allAgents();
  const agent = agents.find((candidate) => statusOf(candidate) !== "offline") || agents[0];
  if (agent) return { type: "session", id: agent.id };
  const project = localDocumentProjects()[0];
  if (project) return { type: "documents", id: project.id };
  return { type: "usage", id: null };
}

function validateSelection() {
  if (selection.type === "monitor") selection = defaultWorkspaceSelection();
  if (selection.type === "session" && !agentMap().has(selection.id)) selection = defaultWorkspaceSelection();
  if (selection.type === "screen") {
    const screen = screenGroups().find((candidate) => candidate.id === selection.id);
    if (isChatOnly()) {
      const agentId = preferredSessionId(screen);
      selection = agentId ? { type: "session", id: agentId } : defaultWorkspaceSelection();
      returnScreenId = null;
      mobilePaneId = null;
      screenRenderKey = "";
    } else if (!screen) {
      selection = defaultWorkspaceSelection();
    }
  }
  if (selection.type === "documents" && !localDocumentProjects().some((project) => project.id === selection.id)) {
    const fallback = localDocumentProjects()[0];
    selection = fallback ? { type: "documents", id: fallback.id } : defaultWorkspaceSelection();
    selectedDocumentPath = null;
  }
  returnScreenId = !isChatOnly() && selection.type === "screen" ? selection.id : returnScreenId;
}

function syncMobileAppDownload(info) {
  if (!ui.androidDownloadButton) return;
  if (ui.apkCompatibilityNote) {
    const incompatible = info?.reason === 'service-path-incompatible';
    const message = incompatible
      ? t('이 PC에 포함된 Android APK는 {0}입니다. 여기서 다운로드하려면 APK {1} 이상이 포함된 데스크톱 업데이트가 필요합니다. 브라우저에서는 계속 접속할 수 있습니다.', [info.version, info.minimumVersion || '1.8.2.30']) : '';
    if (ui.apkCompatibilityNote.textContent !== message) ui.apkCompatibilityNote.textContent = message;
    if (ui.apkCompatibilityNote.hidden === incompatible) ui.apkCompatibilityNote.hidden = !incompatible;
  }
  const downloadUrl = text(info?.downloadUrl);
  const available = Boolean(info?.available && remoteLocalPath(downloadUrl)?.startsWith('/downloads/'));
  ui.androidDownloadButton.hidden = !available;
  if (!available) return;
  ui.androidDownloadButton.href = downloadUrl;
  const size = Number(info?.size);
  const sizeLabel = Number.isFinite(size) && size > 0
    ? ` · ${(size / (1024 * 1024)).toFixed(1)} MB`
    : "";
  ui.androidDownloadButton.title = t("Android APK 다운로드{0}", [sizeLabel]);
  ui.androidDownloadButton.setAttribute(
    "aria-label",
    t("Android APK 다운로드{0}", [sizeLabel]),
  );
}

const stateRequests = new LatestRequest();
async function fetchState({ quiet = false } = {}) {
  await stateRequests.run(
    () => requestJson("/api/state", { cache: "no-store", credentials: "same-origin" }),
    ({ response, data: state }) => {
      if (response.status === 401 || response.status === 403) {
        if (state?.reason === "lan-session-required") {
          setConnection("offline", t("연결 끊김"));
          ui.updated.textContent = t("이 주소의 쿠키를 허용한 뒤 새로고침하세요.");
          return;
        }
        location.reload();
        return;
      }
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      if (setLanguage(state.language ?? state.view?.language)) {
        screenRenderKey = "";
        documentProjectsRenderKey = "";
        documentListRenderKey = "";
        usageQuickRenderKey = "";
        applyScreenAvailability();
        updateSidebarToggleState();
        syncDocumentSidebar();
        updateMainTerminalChrome();
        if (!ui.sessionEditorOverlay.hidden) {
          ui.sessionEditorTitle.textContent = sessionEditorMode === "rename" ? t("세션 이름 변경") : t("새 세션");
          ui.sessionEditorSubmit.textContent = ui.sessionEditorSubmit.disabled
            ? t("처리 중…") : sessionEditorMode === "rename" ? t("저장") : t("생성");
        }
        if (!window.__MULTIAGENT_NATIVE_APP__) syncWebNotificationButton();
        else if (ui.notifyButton.classList.contains("enabled")) {
          ui.notifyButton.title = t(backgroundPushEnabled ? "휴대폰 백그라운드 모니터링 켜짐" : "알림 켜짐");
        }
      }
      remoteState = {
        ...state,
        agents: Array.isArray(state.agents) ? state.agents : [],
        view: state.view && typeof state.view === "object"
          ? {
              ...state.view,
              projects: Array.isArray(state.view.projects) ? state.view.projects : [],
              agents: Array.isArray(state.view.agents) ? state.view.agents : [],
              groups: Array.isArray(state.view.groups) ? state.view.groups : [],
            }
          : { projects: [], agents: [], groups: [] },
      };
      applyFavorites(state.favorites);
      syncMobileAppDownload(remoteState.mobileApp);
      ui.logoutButton.hidden = remoteState.lanDirectAccess === true;
      validateSelection();
      processActivityNotifications(allAgents());
      renderSummary();
      renderNavigation();
      renderSelection();
      updateUrl();
      setConnection("online", t("연결됨"));
      ui.updated.textContent = t("마지막 동기화 {0}", [new Date().toLocaleTimeString(getLanguage(), { hour: "2-digit", minute: "2-digit", second: "2-digit" })]);
    }, (error) => {
      setConnection("offline", t("연결 끊김"));
      ui.updated.textContent = navigator.onLine ? t("PC에 연결할 수 없습니다") : t("네트워크가 오프라인입니다");
      if (!quiet) showToast(t("Remote 서버에 연결할 수 없습니다."));
  });
}

function schedulePoll(delay = 1600) {
  if (pollTimer) clearTimeout(pollTimer);
  pollTimer = null;
  if (!nativePageActive) return;
  pollTimer = setTimeout(async () => {
    if (!nativePageActive) return;
    await fetchState({ quiet: true });
    schedulePoll(document.hidden ? 5000 : 1600);
  }, delay);
}

function pushKeyBytes(value) {
  const padding = "=".repeat((4 - (value.length % 4)) % 4);
  const raw = atob((value + padding).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(raw, (character) => character.charCodeAt(0));
}

function samePushKey(subscription, expected) {
  const current = subscription?.options?.applicationServerKey;
  if (!current) return true;
  const bytes = new Uint8Array(current);
  return bytes.length === expected.length && bytes.every((value, index) => value === expected[index]);
}

const WEB_NOTIFICATION_KEY = `multiagent.remote.notifications:${REMOTE_BASE_PATH}`;
let webNotificationOperation = Promise.resolve();

function notificationPreference() {
  return (window.__MULTIAGENT_NATIVE_APP__ ? null : localStorage.getItem(WEB_NOTIFICATION_KEY))
    ?? localStorage.getItem("multiagent.remote.notifications");
}

function syncWebNotificationButton() {
  const enabled = notificationPreference() === "on" && window.Notification?.permission === "granted";
  ui.notifyButton.classList.toggle("enabled", enabled);
  ui.notifyButton.setAttribute("aria-pressed", String(enabled));
  ui.notifyButton.title = enabled ? t("알림 끄기") : t("알림 켜기");
  ui.notifyButton.setAttribute("aria-label", ui.notifyButton.title);
}

function runWebNotificationOperation(task) {
  const operation = webNotificationOperation.then(() => (navigator.locks
    ? navigator.locks.request(WEB_NOTIFICATION_KEY, task) : task()));
  webNotificationOperation = operation.catch(() => {});
  return operation;
}

async function removeBackgroundPush() {
  const registration = await navigator.serviceWorker?.getRegistration(REMOTE_BASE_PATH);
  if (!registration || new URL(registration.scope).pathname !== REMOTE_BASE_PATH) return;
  const subscription = await registration.pushManager?.getSubscription();
  if (!subscription) return;
  const response = await fetch(remotePath("/api/push/subscription"), {
    method: "DELETE",
    credentials: "same-origin",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ endpoint: subscription.endpoint }),
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  await subscription.unsubscribe();
}

async function ensureBackgroundPush(registration) {
  if (!registration?.pushManager) return false;
  try {
    const keyResponse = await fetch(remotePath("/api/push/public-key"), {
      cache: "no-store",
      credentials: "same-origin",
    });
    if (!keyResponse.ok) return false;
    const key = pushKeyBytes(text((await keyResponse.json()).publicKey));
    if (key.length === 0) return false;
    let subscription = await registration.pushManager.getSubscription();
    if (subscription && !samePushKey(subscription, key)) {
      await subscription.unsubscribe();
      subscription = null;
    }
    subscription ??= await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: key,
    });
    const response = await fetch(remotePath("/api/push/subscription"), {
      method: "POST",
      credentials: "same-origin",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(subscription.toJSON()),
    });
    backgroundPushEnabled = response.ok;
    return backgroundPushEnabled;
  } catch {
    backgroundPushEnabled = false;
    return false;
  }
}

let nativeSessionAccessPending = false;
async function ensureNativeSessionAccess(detail) {
  if (
    detail?.active ||
    nativeSessionAccessPending ||
    !window.__MULTIAGENT_NATIVE_APP__ ||
    !window.ReactNativeWebView?.postMessage
  ) return;
  nativeSessionAccessPending = true;
  try {
    const response = await fetch(remotePath("/api/mobile/device"), {
      method: "POST",
      credentials: "same-origin",
      headers: { "content-type": "application/json" },
      body: "{}",
    });
    if (!response.ok) return;
    const registration = await response.json();
    window.ReactNativeWebView.postMessage(JSON.stringify({
      type: "multiagent:register-native-session-access",
      token: text(registration.token),
    }));
  } catch {
    // The native hub will report this profile as login-required/offline and can
    // retry the next time the authenticated Remote page is opened.
  } finally {
    nativeSessionAccessPending = false;
  }
}

async function enableNotifications() {
  if (window.__MULTIAGENT_NATIVE_APP__ && window.ReactNativeWebView?.postMessage) {
    if (backgroundPushEnabled) {
      stopNativeMonitor();
      ui.notifyButton.classList.remove("enabled");
      ui.notifyButton.title = t("휴대폰 모니터링 꺼짐");
      showToast(t("백그라운드 모니터링을 중지했습니다."));
      return;
    }
    try {
      const response = await fetch(remotePath("/api/monitor/device"), {
        method: "POST",
        credentials: "same-origin",
        headers: { "content-type": "application/json" },
        body: "{}",
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const registration = await response.json();
      window.ReactNativeWebView.postMessage(JSON.stringify({
        type: "multiagent:start-native-monitor",
        token: text(registration.token),
        cursor: Number(registration.cursor) || 0,
      }));
      showToast(t("백그라운드 모니터링을 시작하는 중입니다."));
    } catch {
      showToast(t("알림 전용 기기 토큰을 발급하지 못했습니다."));
    }
    return;
  }
  if (ui.notifyButton.disabled) return;
  const turnOff = notificationPreference() === "on";
  if (!turnOff && !("Notification" in window)) {
    showToast(t("이 브라우저는 알림을 지원하지 않습니다."));
    return;
  }
  if (!turnOff && Notification.permission === "denied") {
    showToast(t("브라우저 사이트 설정에서 알림 권한을 허용해 주세요."));
    return;
  }
  ui.notifyButton.disabled = true;
  try {
    if (!turnOff && Notification.permission !== "granted" && await Notification.requestPermission() !== "granted") return;
    await runWebNotificationOperation(async () => {
      if (turnOff) {
        await removeBackgroundPush();
        localStorage.setItem(WEB_NOTIFICATION_KEY, "off");
        backgroundPushEnabled = false;
        showToast(t("웹 알림을 껐습니다."));
        return;
      }
      localStorage.setItem(WEB_NOTIFICATION_KEY, "on");
      const background = await ensureBackgroundPush(await registerServiceWorker());
      showToast(background
        ? t("앱을 닫아도 작업 완료 알림을 받습니다.")
        : t("PWA 실행 중 완료와 질문 알림을 받습니다."));
    });
  } catch {
    showToast(t(turnOff ? "웹 알림을 끄지 못했습니다. 다시 시도해 주세요." : "웹 알림을 켜지 못했습니다. 다시 시도해 주세요."));
  } finally {
    ui.notifyButton.disabled = false;
    syncWebNotificationButton();
  }
}

function applyNativeMonitorState(detail) {
  if (!detail?.ok) {
    backgroundPushEnabled = false;
    ui.notifyButton.classList.remove("enabled");
    ui.notifyButton.setAttribute("aria-pressed", "false");
    ui.notifyButton.title = t("휴대폰 모니터링 꺼짐");
    if (detail?.userInitiated) showToast(text(detail?.error) || t("백그라운드 모니터링을 시작하지 못했습니다."));
    return;
  }
  backgroundPushEnabled = Boolean(detail.active);
  ui.notifyButton.classList.toggle("enabled", backgroundPushEnabled);
  ui.notifyButton.setAttribute("aria-pressed", String(backgroundPushEnabled));
  ui.notifyButton.title = backgroundPushEnabled
    ? t("휴대폰 백그라운드 모니터링 켜짐")
    : t("휴대폰 모니터링 꺼짐");
  if (backgroundPushEnabled) {
    localStorage.setItem("multiagent.remote.notifications", "on");
    if (detail?.userInitiated) showToast(t("고정 알림이 표시되는 동안 완료와 응답 필요 알림을 받습니다."));
  } else {
    localStorage.removeItem("multiagent.remote.notifications");
  }
}

function stopNativeMonitor() {
  if (!window.__MULTIAGENT_NATIVE_APP__ || !window.ReactNativeWebView?.postMessage) return;
  window.ReactNativeWebView.postMessage(JSON.stringify({
    type: "multiagent:stop-native-monitor",
    revoke: true,
  }));
  backgroundPushEnabled = false;
  localStorage.removeItem("multiagent.remote.notifications");
}

async function installPwa() {
  if (deferredInstallPrompt) {
    deferredInstallPrompt.prompt();
    await deferredInstallPrompt.userChoice.catch(() => null);
    deferredInstallPrompt = null;
    ui.installButton.hidden = true;
    return;
  }
  showToast(t("브라우저 메뉴에서 ‘홈 화면에 추가’ 또는 ‘앱 설치’를 선택해 주세요."));
}

async function registerServiceWorker() {
  if (!("serviceWorker" in navigator)) return null;
  try {
    const registration = await navigator.serviceWorker.register(remotePath('/sw.js'), { scope: REMOTE_BASE_PATH });
    if (registration.active) return registration;
    const active = await navigator.serviceWorker.ready;
    return active.scope === registration.scope ? active : registration;
  } catch {
    return null;
  }
}

async function initializeNotifications() {
  const pendingRegistration = registerServiceWorker();
  if (window.__MULTIAGENT_NATIVE_APP__) return;
  await runWebNotificationOperation(async () => {
    backgroundPushEnabled = notificationPreference() === "on" && window.Notification?.permission === "granted"
      ? await ensureBackgroundPush(await pendingRegistration) : false;
    syncWebNotificationButton();
  });
}

document.addEventListener('click', async event => {
  const trigger = event.target.closest('[data-markdown-copy]');
  if (!trigger) return;
  const code = trigger.closest('.markdown-code-block')?.querySelector('pre code');
  if (!code) return;
  try { await copyText(code.textContent); showToast(t('복사했습니다.')); }
  catch { showToast(t('복사하지 못했습니다.')); }
});
ui.chatButton.addEventListener('click', () => {
  const id = agentMap().has(lastViewedSessionId) ? lastViewedSessionId : visibleAgents()[0]?.id;
  if (id) selectSession(id); else { selectMonitor(); closeSidebar(); }
});
ui.sessionDocumentsButton.addEventListener('click', () => selectDocuments(selectedAgent()?.projectId));
ui.documentRawButton.addEventListener('click', () => { documentRaw = !documentRaw; renderDocumentPreview(); });
ui.overviewButton.addEventListener("click", () => selectMonitor("all"));
ui.documentsButton.addEventListener("click", () => selectDocuments(selection.type === "documents" ? selection.id : null));
ui.usageButton.addEventListener("click", selectUsage);
ui.hostingButton.addEventListener("click", selectHosting);
ui.mobileHostingButton.addEventListener("click", selectHosting);
ui.refreshUsageButton.addEventListener("click", () => { void loadUsage(true); });
ui.usageHistoryMode.addEventListener("click", (event) => {
  const mode = event.target.closest("button")?.dataset.usagePeriod;
  if (!["week", "month", "year"].includes(mode) || mode === usageSelection.mode) return;
  const current = usageSummary?.history?.current || {
    year: usageNow.getFullYear(),
    month: usageNow.getMonth() + 1,
    week: usageSelection.week || 1,
  };
  usageSelection = { ...usageSelection, mode };
  if (mode === "week") {
    const currentWeekYear = Number(current.weekYear ?? current.year);
    usageSelection.year = Math.min(usageSelection.year, currentWeekYear);
    usageSelection.week = usageSelection.year === currentWeekYear
      ? Number(current.week)
      : Math.min(Number(usageSelection.week) || 1, usageWeeksInYear(usageSelection.year));
  }
  if (mode !== "week") usageSelection.year = Math.min(usageSelection.year, Number(current.year));
  if (mode === "month" && usageSelection.year === Number(current.year)) usageSelection.month = Math.min(usageSelection.month, Number(current.month));
  void loadUsage();
});
ui.usageYearSelect.addEventListener("change", () => {
  const current = usageSummary?.history?.current || {};
  usageSelection.year = Number(ui.usageYearSelect.value);
  usageSelection.week = Math.min(Number(usageSelection.week) || 1, usageWeeksInYear(usageSelection.year));
  if (usageSelection.year === Number(current.year)) {
    usageSelection.month = Math.min(usageSelection.month, Number(current.month));
  }
  if (usageSelection.mode === "week" && usageSelection.year === Number(current.weekYear ?? current.year)) {
    usageSelection.week = Math.min(usageSelection.week || Number(current.week), Number(current.week));
  }
  void loadUsage();
});
ui.usageMonthSelect.addEventListener("change", () => {
  usageSelection.month = Number(ui.usageMonthSelect.value);
  void loadUsage();
});
ui.usageWeekSelect.addEventListener("change", () => {
  usageSelection.week = Number(ui.usageWeekSelect.value);
  void loadUsage();
});
ui.usagePreviousPeriod.addEventListener("click", () => {
  usageSelection = adjacentUsageSelection(-1);
  void loadUsage();
});
ui.usageNextPeriod.addEventListener("click", () => {
  const next = adjacentUsageSelection(1);
  if (!canSelectUsagePeriod(next)) return;
  usageSelection = next;
  void loadUsage();
});
ui.usageCurrentPeriod.addEventListener("click", () => {
  const current = usageSummary?.history?.current || {};
  usageSelection = {
    ...usageSelection,
    year: usageSelection.mode === "week"
      ? Number(current.weekYear ?? current.year) || usageNow.getFullYear()
      : Number(current.year) || usageNow.getFullYear(),
    month: Number(current.month) || usageNow.getMonth() + 1,
    week: Number(current.week) || usageSelection.week,
  };
  void loadUsage();
});
ui.usageHistoryQuick.addEventListener("click", (event) => {
  const button = event.target.closest("button[data-value]");
  if (!button || button.disabled) return;
  const value = Number(button.dataset.value);
  if (usageSelection.mode === "week") usageSelection.week = value;
  else {
    usageSelection.mode = "month";
    usageSelection.month = value;
  }
  void loadUsage();
});
ui.summaryGrid.addEventListener("click", (event) => {
  const card = event.target.closest("[data-summary-filter]");
  if (card) selectMonitor(card.dataset.summaryFilter);
});
bindChildSessionVisibility();
ui.filters.addEventListener("click", (event) => {
  const button = event.target.closest("[data-filter]");
  if (!button) return;
  setActiveFilter(button.dataset.filter, { push: true });
  renderNavigation();
  if (selection.type === "monitor") renderMonitor();
});
ui.searchInput.addEventListener("input", () => {
  renderNavigation();
  if (selection.type === "monitor") renderMonitor();
});
ui.resetSessionFilter.addEventListener("click", () => {
  ui.searchInput.value = "";
  childSessionVisibility = normalizeChildSessionVisibility(null);
  try { localStorage.setItem(CHILD_SESSION_VISIBILITY_KEY, JSON.stringify(childSessionVisibility)); } catch {}
  setActiveFilter("all", { push: true });
  renderNavigation();
  if (selection.type === "monitor") renderMonitor();
  ui.filters.querySelector('[data-filter="all"]').focus({ preventScroll: true });
});
ui.documentProjectSelect.addEventListener("change", () => selectDocuments(ui.documentProjectSelect.value));
ui.documentSearchInput.addEventListener("input", () => {
  if (selection.type === "documents") renderDocuments();
});
ui.documentContextMenu.addEventListener("click", (event) => {
  const action = event.target.closest("[data-document-action]")?.dataset.documentAction;
  const file = documentMenuFile;
  const trigger = documentMenuTrigger;
  if (!action || !file) return;
  closeDocumentMenu({ restoreFocus: true });
  if (action === "download") void downloadRemoteFile(file);
  if (action === "path") void showDocumentPath(file, trigger);
  if (action === "copy-relative") void copyDocumentPath(file.path);
  if (action === "delete") void deleteRemoteDocument(file);
});
ui.documentContextMenu.addEventListener("keydown", (event) => {
  if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
  event.preventDefault();
  const items = [...ui.documentContextMenu.querySelectorAll("button")];
  const index = items.indexOf(document.activeElement);
  items[(index + (event.key === "ArrowDown" ? 1 : -1) + items.length) % items.length]?.focus();
});
document.addEventListener("pointerdown", (event) => {
  if (!ui.documentContextMenu.hidden && !ui.documentContextMenu.contains(event.target) &&
      !event.target.closest(".document-file-actions")) closeDocumentMenu();
}, true);
window.addEventListener("scroll", () => { if (!ui.documentContextMenu.hidden) closeDocumentMenu(); }, true);
window.addEventListener("resize", () => { if (!ui.documentContextMenu.hidden) closeDocumentMenu(); });
ui.documentPathClose.addEventListener("click", () => ui.documentPathDialog.close());
ui.documentPathDialog.addEventListener("close", () => {
  if (documentPathTrigger?.isConnected) documentPathTrigger.focus({ preventScroll: true });
  documentPathTrigger = null;
});
ui.documentCopyRelative.addEventListener("click", () => { void copyDocumentPath(ui.documentRelativePath.textContent); });
ui.documentCopyAbsolute.addEventListener("click", () => { void copyDocumentPath(ui.documentAbsolutePath.textContent); });
ui.refreshDocumentsButton.addEventListener("click", async () => {
  if (selection.type !== "documents") return;
  const projectId = selection.id;
  const previousPath = selectedDocumentPath;
  ui.refreshDocumentsButton.disabled = true;
  try {
    await loadDocumentList(projectId, { force: true });
    const documents = documentLists.get(projectId)?.documents || [];
    const nextPath = documents.some((document) => document.path === previousPath)
      ? previousPath
      : documents[0]?.path;
    selectedDocumentPath = nextPath || null;
    if (selectedDocumentPath) await loadDocument(projectId, selectedDocumentPath, { force: true });
    else renderDocuments();
    updateUrl();
  } finally {
    ui.refreshDocumentsButton.disabled = false;
  }
});
ui.documentOpenHtmlButton.addEventListener("click", () => {
  if (selection.type !== "documents" || !selectedDocumentPath) return;
  void openRemoteHtmlPreview(selection.id, selectedDocumentPath);
});
ui.documentMarkdown.addEventListener("click", (event) => {
  const link = event.target.closest("[data-document-link]");
  if (!link || selection.type !== "documents" || !selectedDocumentPath) return;
  event.preventDefault();
  let target = String(link.dataset.documentLink || "").replaceAll("\\", "/").split(/[?#]/)[0];
  try { target = decodeURIComponent(target); } catch {}
  const targetKind = chatFileKind(target);
  if (!targetKind) return;
  if (!target || target.startsWith("/") || /^[a-z]:/i.test(target)) {
    showToast(t("프로젝트 안의 상대 문서 링크만 열 수 있습니다."));
    return;
  }
  const parts = selectedDocumentPath.split("/");
  parts.pop();
  for (const part of target.split("/")) {
    if (!part || part === ".") continue;
    if (part === "..") {
      if (!parts.length) {
        showToast(t("프로젝트 밖의 문서는 열 수 없습니다."));
        return;
      }
      parts.pop();
    } else {
      parts.push(part);
    }
  }
  const resolved = parts.join("/");
  if (["image", "archive", "download"].includes(targetKind)) {
    void openChatFilePreview("", selection.id, resolved, targetKind);
    return;
  }
  if (targetKind === "html") {
    void openRemoteHtmlPreview(selection.id, resolved);
    return;
  }
  const match = (documentLists.get(selection.id)?.documents || [])
    .find((document) => document.path.toLowerCase() === resolved.toLowerCase());
  if (!match) {
    showToast(t("링크된 문서를 목록에서 찾을 수 없습니다."));
    return;
  }
    selectedDocumentPath = match.path;
    expandDocumentParents(selection.id, match.path);
  documentContent = null;
  documentContentKey = "";
  documentContentError = "";
  renderDocuments();
  updateUrl({ push: true });
  void loadDocument(selection.id, match.path);
  if (isMobile()) setDocumentSidebarOpen(false);
});
ui.documentSidebarToggle.addEventListener("click", () => {
  setDocumentSidebarOpen(!documentSidebarOpen);
});
ui.documentSidebarClose.addEventListener("click", () => setDocumentSidebarOpen(false));
ui.documentSidebarBackdrop.addEventListener("click", () => setDocumentSidebarOpen(false));
ui.appShell.addEventListener("click", (event) => {
  const link = event.target.closest(".chat-file-link");
  if (!link) return;
  if (link.closest('#chatFilesDialog')) document.getElementById('chatFilesDialog').close();
  event.preventDefault();
  const hostedUrl = localHostingUrl(link.dataset.chatHostingUrl);
  if (hostedUrl) {
    const path = new URL(hostedUrl).pathname;
    const name = [link.dataset.chatHostingName, path.split('/').pop() || path].filter(Boolean).join(' · ');
    void openRemoteHtmlPreview('', hostedUrl, '', hostedUrl, name);
    return;
  }
  void openChatFilePreview(
    String(link.dataset.chatFileAgent || ""),
    String(link.dataset.chatFileProject || ""),
    String(link.dataset.chatFilePath || ""),
    String(link.dataset.chatFileKind || ""),
  );
});
ui.filePreviewMarkdown.addEventListener("click", (event) => {
  const link = event.target.closest("[data-document-link]");
  if (!link || !filePreviewContext) return;
  event.preventDefault();
  const rawTarget = String(link.dataset.documentLink || "");
  const kind = chatFileKind(rawTarget);
  const resolved = resolveRelativePreviewPath(filePreviewContext.path, rawTarget);
  if (!kind || !resolved) {
    showToast(t("프로젝트 안의 Markdown, HTML 또는 이미지 링크만 열 수 있습니다."));
    return;
  }
  void openChatFilePreview(
    filePreviewContext.agentId,
    filePreviewContext.projectId,
    resolved,
    kind,
  );
});
ui.documentDownloadButton.addEventListener("click", () => void downloadRemoteFile(currentDocumentDownload()));
ui.filePreviewDownload.addEventListener("click", () => void downloadRemoteFile(filePreviewContext && { ...filePreviewContext }));
ui.filePreviewClose.addEventListener("click", closeFilePreview);
ui.filePreviewOverlay.addEventListener("click", (event) => {
  if (event.target === ui.filePreviewOverlay) closeFilePreview();
});
ui.newSessionButton.addEventListener("click", openCreateSessionEditor);
ui.renameSessionButton.addEventListener("click", openRenameSessionEditor);
ui.sessionEditorProject.addEventListener("change", () => {
  ui.sessionEditorName.value = nextRemoteSessionName(ui.sessionEditorProject.value);
  syncSessionEditorAccounts();
});
ui.sessionEditorTool.addEventListener("change", () => { ui.sessionEditorDangerous.checked = sessionEditorDangerousDefault(ui.sessionEditorTool.value); syncSessionEditorDangerous(); syncSessionEditorAccounts(); });
ui.sessionEditorForm.addEventListener("submit", (event) => {
  event.preventDefault();
  void submitSessionEditor();
});
ui.sessionEditorClose.addEventListener("click", closeSessionEditor);
ui.sessionEditorCancel.addEventListener("click", closeSessionEditor);
window.addEventListener("keydown", (event) => {
  if (event.key !== "Escape") return;
  if (!ui.documentContextMenu.hidden) {
    event.preventDefault();
    event.stopPropagation();
    closeDocumentMenu({ restoreFocus: true });
    return;
  }
  if (ui.documentPathDialog.open) return;
  if (!ui.sessionEditorOverlay.hidden) {
    event.preventDefault();
    event.stopPropagation();
    closeSessionEditor();
    return;
  }
  if (selection.type === "documents" && documentSidebarOpen && isMobile()) {
    event.preventDefault();
    setDocumentSidebarOpen(false);
    return;
  }
  if (ui.filePreviewOverlay.hidden) return;
  event.preventDefault();
  event.stopPropagation();
  closeFilePreview();
}, true);
ui.sidebarToggle.addEventListener("click", () => {
  // Mobile: open/close the drawer. Tablet/desktop: collapse the fixed sidebar.
  if (isMobile()) {
    if (ui.navigationPane.classList.contains("open")) closeSidebar();
    else openSidebar();
  } else {
    toggleNavCollapsed();
  }
});
ui.sessionNavButton.addEventListener("click", () => {
  if (isMobile()) {
    if (ui.navigationPane.classList.contains("open")) closeSidebar();
    else openSidebar(ui.filters);
  } else {
    toggleNavCollapsed();
  }
});
function setSessionToolsOpen(open) {
  ui.sessionTools.hidden = !open;
  ui.sessionToolsToggle.setAttribute('aria-expanded', String(open));
}
ui.sessionToolsToggle.addEventListener('click', () => {
  setSessionToolsOpen(ui.sessionToolsToggle.getAttribute('aria-expanded') !== 'true');
});
ui.sessionTools.addEventListener('click', event => {
  const button = event.target.closest('button');
  if (button && !button.hasAttribute('aria-pressed')) setSessionToolsOpen(false);
});
document.addEventListener('click', event => {
  if (!ui.sessionTools.contains(event.target) && !ui.sessionToolsToggle.contains(event.target)) setSessionToolsOpen(false);
});
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && ui.sessionToolsToggle.getAttribute('aria-expanded') === 'true') {
    event.preventDefault(); setSessionToolsOpen(false); ui.sessionToolsToggle.focus();
  }
});
ui.sidebarBackdrop.addEventListener("click", closeSidebar);
ui.screenOpenSession.addEventListener("click", () => {
  const id = ui.screenOpenSession.dataset.agentId;
  if (id && selectedScreen()) selectSession(id, selectedScreen().id);
});
ui.backToScreenButton.addEventListener("click", () => {
  if (returnScreenId) selectScreen(returnScreenId);
});
ui.refreshButton.addEventListener("click", () => fetchState());
ui.focusAnswerButton.addEventListener("click", () => ui.messageInput.focus());
ui.restartSessionButton?.addEventListener("click", async () => {
  const agent = selectedAgent();
  if (!agent) return;
  ui.restartSessionButton.disabled = true;
  await requestSessionActivation(agent.id);
  ui.restartSessionButton.disabled = false;
});
ui.sessionMode?.addEventListener("click", (event) => {
  const button = event.target.closest("button[data-mode]");
  if (!button) return;
  setSessionViewMode(button.dataset.mode);
});
ui.browserBackButton?.addEventListener("click", () => { void remoteBrowserAction("back"); });
ui.browserForwardButton?.addEventListener("click", () => { void remoteBrowserAction("forward"); });
ui.browserReloadButton?.addEventListener("click", () => { void remoteBrowserAction("reload"); });
ui.browserNewTabButton?.addEventListener("click", () => {
  const url = normalizeRemoteBrowserAddress(ui.browserAddressInput?.value);
  void remoteBrowserAction("open", { url });
});
ui.browserTabSelect?.addEventListener("change", () => {
  const tabId = ui.browserTabSelect.value;
  if (!tabId) return;
  remoteBrowser.activeTabId = tabId;
  resetRemoteBrowserFrame();
  void remoteBrowserAction("activate", { tabId });
});
ui.browserAddressForm?.addEventListener("submit", (event) => {
  event.preventDefault();
  const url = normalizeRemoteBrowserAddress(ui.browserAddressInput?.value);
  void remoteBrowserAction(remoteBrowser.activeTabId ? "navigate" : "open", { url });
  ui.browserAddressInput?.blur();
});
ui.browserInputForm?.addEventListener("submit", async (event) => {
  event.preventDefault();
  const value = ui.browserTextInput?.value || "";
  if (!value) return;
  if (await remoteBrowserAction("text", { text: value })) ui.browserTextInput.value = "";
});
ui.browserInputForm?.addEventListener("click", (event) => {
  const button = event.target.closest("button[data-browser-key]");
  if (button) void remoteBrowserAction("key", { key: button.dataset.browserKey });
});
ui.browserViewport?.addEventListener("pointerdown", (event) => {
  if (!event.isPrimary || (event.pointerType === "mouse" && event.button !== 0)) return;
  const point = remoteBrowserPoint(event.clientX, event.clientY);
  if (!point) return;
  event.preventDefault();
  ui.browserViewport.setPointerCapture?.(event.pointerId);
  remoteBrowser.pointer = {
    id: event.pointerId,
    startX: event.clientX,
    startY: event.clientY,
    lastX: event.clientX,
    lastY: event.clientY,
    lastWheelAt: 0,
    moved: false,
  };
});
ui.browserViewport?.addEventListener("pointermove", (event) => {
  const pointer = remoteBrowser.pointer;
  if (!pointer || pointer.id !== event.pointerId) return;
  event.preventDefault();
  if (Math.hypot(event.clientX - pointer.startX, event.clientY - pointer.startY) >= 7) pointer.moved = true;
  if (!pointer.moved || event.timeStamp - pointer.lastWheelAt < 65) return;
  const point = remoteBrowserPoint(event.clientX, event.clientY);
  if (!point) return;
  const sourcePerClientX = remoteBrowser.sourceWidth / Math.max(1, point.metrics.drawWidth);
  const sourcePerClientY = remoteBrowser.sourceHeight / Math.max(1, point.metrics.drawHeight);
  const deltaX = Math.round((pointer.lastX - event.clientX) * sourcePerClientX * 1.25);
  const deltaY = Math.round((pointer.lastY - event.clientY) * sourcePerClientY * 1.25);
  pointer.lastX = event.clientX;
  pointer.lastY = event.clientY;
  pointer.lastWheelAt = event.timeStamp;
  if (deltaX || deltaY) void remoteBrowserAction("wheel", { x: point.x, y: point.y, deltaX, deltaY });
});
function finishRemoteBrowserPointer(event, cancelled = false) {
  const pointer = remoteBrowser.pointer;
  if (!pointer || pointer.id !== event.pointerId) return;
  remoteBrowser.pointer = null;
  ui.browserViewport.releasePointerCapture?.(event.pointerId);
  if (cancelled || pointer.moved) return;
  const point = remoteBrowserPoint(event.clientX, event.clientY);
  if (point) void remoteBrowserAction("pointer", { x: point.x, y: point.y });
}
ui.browserViewport?.addEventListener("pointerup", (event) => finishRemoteBrowserPointer(event));
ui.browserViewport?.addEventListener("pointercancel", (event) => finishRemoteBrowserPointer(event, true));
ui.browserViewport?.addEventListener("wheel", (event) => {
  const point = remoteBrowserPoint(event.clientX, event.clientY);
  if (!point) return;
  event.preventDefault();
  void remoteBrowserAction("wheel", {
    x: point.x,
    y: point.y,
    deltaX: Math.round(event.deltaX),
    deltaY: Math.round(event.deltaY),
  });
}, { passive: false });
ui.composerForm.addEventListener("submit", (event) => { event.preventDefault(); void sendSelectedMessage(); });
ui.attachmentInput.accept = REMOTE_ATTACHMENT_ACCEPT;
ui.attachmentButton.addEventListener("click", () => ui.attachmentInput.click());
ui.attachmentInput.addEventListener("change", () => {
  addAttachments([...ui.attachmentInput.files]);
  ui.attachmentInput.value = "";
});
ui.messageInput.addEventListener("paste", handleComposerPaste);
for (const zone of [ui.composerForm, ui.chatView, ui.terminalMount]) {
  zone.addEventListener("dragenter", handleComposerImageDragEnter);
  zone.addEventListener("dragover", handleComposerImageDragOver);
  zone.addEventListener("dragleave", handleComposerImageDragLeave);
  zone.addEventListener("drop", handleComposerImageDrop);
}
window.addEventListener("dragend", clearComposerDragState);
setInterval(() => { void drainQueues(); }, 500);
// ---- Slash-command autocomplete (composer) ----
const SLASH_CLAUDE = () => [["clear",t("대화 컨텍스트 지우기")],["compact",t("대화 요약·압축")],["model",t("모델 변경")],["review",t("코드 리뷰")],["init",t("CLAUDE.md 생성")],["agents",t("서브에이전트")],["cost",t("토큰/비용")],["config",t("설정")],["memory",t("메모리")],["status",t("상태")],["resume",t("세션 재개")],["export",t("내보내기")],["help",t("도움말")]];
const SLASH_CODEX = () => [["clear",t("대화 지우기")],["compact",t("요약·압축")],["model",t("모델 변경")],["approvals",t("승인 정책")],["new",t("새 대화")],["diff",t("변경 diff")],["status",t("상태")],["init",t("AGENTS.md 생성")],["quit",t("종료")],["help",t("도움말")]];
let acItems = [];
let acIndex = 0;
let acTrigger = null;

function slashCatalog() {
  return selectedAgent()?.aiToolId === "codex" ? SLASH_CODEX() : SLASH_CLAUDE();
}
function renderComposerAc() {
  const el = ui.composerAc;
  if (!el) return;
  el.replaceChildren();
  if (!acItems.length) { el.hidden = true; return; }
  el.hidden = false;
  acItems.forEach(([name, desc], i) => {
    const item = make("button", `composer-ac-item ${i === acIndex ? "on" : ""}`);
    item.type = "button";
    item.append(make("span", "composer-ac-label", `/${name}`), make("span", "composer-ac-desc", desc || ""));
    item.addEventListener("mousedown", (e) => { e.preventDefault(); acceptComposerAc(i); });
    el.appendChild(item);
  });
}
function refreshComposerAc() {
  const value = ui.messageInput.value;
  const caret = ui.messageInput.selectionStart ?? value.length;
  const m = value.slice(0, caret).match(/(?:^|\n)\/([^\s/]*)$/);
  if (!m) { acTrigger = null; acItems = []; renderComposerAc(); return; }
  const q = m[1].toLowerCase();
  acTrigger = { start: caret - m[1].length - 1, end: caret };
  acItems = slashCatalog().filter(([n]) => n.toLowerCase().startsWith(q)).slice(0, 10);
  acIndex = 0;
  renderComposerAc();
}
function acceptComposerAc(i) {
  const pick = acItems[i];
  if (!pick || !acTrigger) return;
  const value = ui.messageInput.value;
  const insert = `/${pick[0]} `;
  ui.messageInput.value = value.slice(0, acTrigger.start) + insert + value.slice(acTrigger.end);
  const caret = acTrigger.start + insert.length;
  ui.messageInput.setSelectionRange(caret, caret);
  acTrigger = null; acItems = [];
  renderComposerAc();
  resizeComposerInput();
  ui.messageInput.focus();
}
ui.messageInput.addEventListener("input", () => {
  if (composerAgentId) composerRevisions.set(composerAgentId, (composerRevisions.get(composerAgentId) || 0) + 1);
  if (composerAgentId) sessionDrafts.set(composerAgentId, ui.messageInput.value);
  resizeComposerInput();
  refreshComposerAc();
  updateComposerSendState();
});
ui.messageInput.addEventListener("blur", () => setTimeout(() => { acItems = []; renderComposerAc(); }, 120));
ui.messageInput.addEventListener("keydown", (event) => {
  if (event.isComposing || event.keyCode === 229) return;
  if (event.key === 'Tab' && !event.shiftKey && !acItems.length && supportsRemoteSteering(selectedAgent())) { event.preventDefault(); toggleDelivery(); return; }
  if (event.key === "Enter" && (event.ctrlKey || event.metaKey || event.shiftKey)) {
    event.preventDefault();
    const input = ui.messageInput;
    input.setRangeText("\n", input.selectionStart, input.selectionEnd, "end");
    input.dispatchEvent(new Event("input", { bubbles: true }));
    return;
  }
  // Autocomplete popup takes priority.
  if (acItems.length) {
    if (event.key === "ArrowDown") { event.preventDefault(); acIndex = (acIndex + 1) % acItems.length; renderComposerAc(); return; }
    if (event.key === "ArrowUp") { event.preventDefault(); acIndex = (acIndex - 1 + acItems.length) % acItems.length; renderComposerAc(); return; }
    if (event.key === "Enter" && ui.messageInput.value.trim() === `/${acItems[acIndex][0]}`) {
      event.preventDefault(); acItems = []; acTrigger = null; renderComposerAc(); void sendSelectedMessage(); return;
    }
    if (event.key === "Enter" || event.key === "Tab") { event.preventDefault(); acceptComposerAc(acIndex); return; }
    if (event.key === "Escape") { event.preventDefault(); acItems = []; renderComposerAc(); return; }
  }
  if (event.key === "Enter") {
    event.preventDefault();
    void sendSelectedMessage();
    return;
  }
  // Esc cancels the in-progress turn while the agent is working.
  if (event.key === "Escape") {
    const agent = selectedAgent();
    if (agent && statusOf(agent) === "working") {
      event.preventDefault();
      void cancelSession(agent.id);
    }
  }
});
ui.copyOutputButton.addEventListener("click", async () => {
  const instance = terminals.get(ui.terminalMount);
  const content = terminalSupported && instance
    ? (instance.term.getSelection() || terminalBufferText(instance))
    : (ui.outputText.textContent || "");
  try {
    await copyText(content);
    showToast(t("터미널 내용을 복사했습니다."));
  } catch { showToast(t("복사하지 못했습니다.")); }
});
ui.terminalFollowButton?.addEventListener("click", () => {
  followTerminalOutput(terminals.get(ui.terminalMount));
});
ui.notifyButton.addEventListener("click", enableNotifications);
addEventListener("storage", ({ key }) => {
  if (!window.__MULTIAGENT_NATIVE_APP__ && key === WEB_NOTIFICATION_KEY) void initializeNotifications();
});
ui.installButton.addEventListener("click", installPwa);
ui.logoutButton.addEventListener("click", async () => {
  stopNativeMonitor();
  await fetch(remotePath("/auth/logout"), { method: "POST", credentials: "same-origin" }).catch(() => {});
  location.reload();
});
ui.mobileMonitorButton.addEventListener("click", () => selectMonitor("all"));
ui.mobileSessionsButton.addEventListener("click", () => openSidebar());
ui.mobileDocumentsButton.addEventListener("click", () => selectDocuments(selection.type === "documents" ? selection.id : null));
ui.mobileUsageButton.addEventListener("click", selectUsage);

addEventListener("beforeinstallprompt", (event) => {
  event.preventDefault();
  deferredInstallPrompt = event;
  ui.installButton.hidden = false;
});
addEventListener("appinstalled", () => { ui.installButton.hidden = true; showToast(t("Acedia Remote를 설치했습니다.")); });
addEventListener("online", () => { if (nativePageActive) void fetchState(); });
addEventListener("offline", () => { setConnection("offline", t("오프라인")); });
addEventListener("popstate", (event) => {
  routeDepth = Number.isSafeInteger(Number(event.state?.multiagentDepth))
    ? Math.max(0, Number(event.state.multiagentDepth))
    : Math.max(0, routeDepth - 1);
  const url = new URL(location.href);
  const previousDocumentKey = `${selection.type}:${selection.id || ""}:${selectedDocumentPath || ""}`;
  activeFilter = normalizeSessionFilter(url.searchParams.get("filter"));
  selection = selectionFromUrl(url);
  selectedDocumentPath = selection.type === "documents" ? (url.searchParams.get("file") || null) : null;
  const nextDocumentKey = `${selection.type}:${selection.id || ""}:${selectedDocumentPath || ""}`;
  if (previousDocumentKey !== nextDocumentKey) {
    documentContent = null;
    documentContentKey = "";
    documentContentError = "";
  }
  setActiveFilter(activeFilter, { updateHistory: false });
  validateSelection();
  renderNavigation();
  renderSelection();
  if (selection.type === "documents") {
    void loadDocumentList(selection.id).then(() => {
      if (selectedDocumentPath) void loadDocument(selection.id, selectedDocumentPath);
    });
  }
  if (window.ReactNativeWebView?.postMessage) {
    window.ReactNativeWebView.postMessage(JSON.stringify({
      type: "multiagent:route-state",
      canGoBack: routeDepth > 0,
    }));
  }
});
document.addEventListener("visibilitychange", () => {
  sessionUsageView.activityChanged();
  scheduleUsageRefresh();
  if (!document.hidden && nativePageActive) {
    void fetchState({ quiet: true });
    if (selection.type === "usage" && !usageLoading) void loadUsage(false);
    if (selection.type === "session" && sessionViewMode === "browser") scheduleRemoteBrowserFrame(0);
  }
});
navigator.serviceWorker?.addEventListener("message", (event) => {
  if (event.data?.type === "open-agent" && event.data.agentId) { selectSession(event.data.agentId); setSessionViewMode('chat'); }
});
addEventListener("multiagent:native-monitor-state", (event) => {
  applyNativeMonitorState(event.detail);
});
addEventListener("multiagent:native-session-access-state", (event) => {
  void ensureNativeSessionAccess(event.detail);
});
addEventListener("multiagent:native-notification-open", (event) => {
  const agentId = text(event.detail?.agentId);
  if (agentId && agentMap().has(agentId)) selectSession(agentId);
});
addEventListener("multiagent:native-visibility", (event) => {
  const active = event.detail?.active !== false;
  if (nativePageActive === active) return;
  nativePageActive = active;
  sessionUsageView.activityChanged();
  scheduleUsageRefresh();
  document.documentElement.dataset.nativeActive = active ? "true" : "false";
  if (!active) {
    if (pollTimer) clearTimeout(pollTimer);
    pollTimer = null;
    chatRequestSeq += 1;
    chatRequests.cancel();
    stopRemoteBrowser();
    syncTerminal();
    return;
  }
  if (selection.type === "usage" && !usageLoading) void loadUsage(false);
  void fetchState({ quiet: true }).finally(() => {
    renderSelection();
    schedulePoll(1600);
  });
});

// Collapsible sidebar (tablet/desktop) — persisted across sessions.
const NAV_COLLAPSE_KEY = "multiagent.remote.navCollapsed";
const appShell = document.querySelector(".app-shell");
function updateSidebarToggleState() {
  const expanded = isMobile()
    ? ui.navigationPane.classList.contains("open")
    : !appShell?.classList.contains("nav-collapsed");
  ui.sidebarToggle.setAttribute("aria-expanded", String(expanded));
  ui.sidebarToggle.setAttribute("aria-label", expanded ? t("탐색 메뉴 접기") : t("탐색 메뉴 열기"));
  ui.sidebarToggle.title = expanded ? t("좌측 목록 접기") : t("좌측 목록 열기");
  ui.sessionNavButton.setAttribute("aria-expanded", String(expanded));
  ui.sessionNavButton.setAttribute("aria-label", expanded ? t("세션 목록 접기") : t("세션 목록 열기"));
  ui.sessionNavButton.title = expanded ? t("좌측 세션 목록 접기") : t("좌측 세션 목록 열기");
  ui.sessionNavButton.textContent = isMobile() && expanded ? "×" : expanded ? "‹" : "☰";
}
function applyNavCollapsed(collapsed) {
  appShell?.classList.toggle("nav-collapsed", collapsed);
  updateSidebarToggleState();
  requestAnimationFrame(refitAllTerminals);
}
function toggleNavCollapsed() {
  const collapsed = !appShell?.classList.contains("nav-collapsed");
  localStorage.setItem(NAV_COLLAPSE_KEY, collapsed ? "1" : "0");
  applyNavCollapsed(collapsed);
}

// Screen mode is desktop-only. Crossing into the mobile breakpoint moves an
// open Screen to one of its sessions and rewrites the URL to ?agent=... .
function syncResponsiveWorkspace() {
  applyScreenAvailability();
  validateSelection();
  renderNavigation();
  renderSelection();
  updateUrl();
  syncDocumentSidebar();
  syncTerminal();
  updateSidebarToggleState();
  refitAllTerminals();
}
mobileMedia.addEventListener("change", syncResponsiveWorkspace);
touchMedia.addEventListener("change", syncResponsiveWorkspace);
let resizeTimer = null;
addEventListener("resize", () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => {
    if (ui.appShell.classList.contains('touch-workspace') !== isChatOnly()) syncResponsiveWorkspace();
    syncVisualViewport();
    refitAllTerminals();
  }, 150);
});
window.visualViewport?.addEventListener("resize", syncVisualViewport);
window.visualViewport?.addEventListener("scroll", syncVisualViewport);
document.addEventListener("focusin", () => setTimeout(syncVisualViewport, 0));
document.addEventListener("focusout", () => setTimeout(syncVisualViewport, 80));

if (!window.__MULTIAGENT_NATIVE_APP__) syncWebNotificationButton();
else if (notificationPreference() === "on") {
  ui.notifyButton.classList.add("enabled");
  ui.notifyButton.title = t("휴대폰 모니터링 상태 확인 중");
}
applyNavCollapsed(localStorage.getItem(NAV_COLLAPSE_KEY) === "1");
syncVisualViewport();
resizeComposerInput();
applyScreenAvailability();
updateComposerSendState();
setActiveFilter(activeFilter);
void initializeNotifications();
void fetchState();
schedulePoll();
