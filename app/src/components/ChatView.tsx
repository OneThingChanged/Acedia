import { mountVoicePanel } from "../../electron/remote-pwa/voice-panel.js";
import "../../electron/remote-pwa/voice.css";
import { pastedGifFiles, readGifFile } from "../lib/clipboardGif";
import { hasSubmissionReceipt, sameSubmission, type ChatFailure } from "../lib/chatSubmission";
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type ClipboardEvent, useImperativeHandle, type Ref, type KeyboardEvent, type ReactNode } from "react";
import { ChatMarkdown } from "./ChatMarkdown";
import { ChatCopyButton } from "./ChatCopyButton";
import { ChatSessionMessage } from './ChatSessionMessage';
import { ChatIcon } from "./ChatIcon";
import { ChatModelPicker } from "./ChatModelPicker";
import { TaskFlowButton } from './TaskFlow';
import { taskDelegationRequest } from '../../electron/remote-pwa/task-flow.js';
import { ChatImage } from "./ChatImage";
import type { ImagePathOpener } from "../lib/imageActions";
import { ChatFiles } from "./ChatFiles";
import { ChatDiff } from "./ChatDiff";
import { chatFilesForTurn, mergeChatFiles, sameChatFiles } from "../lib/chatFiles";
import { splitChatImagePaths } from "../lib/chatPaths";
import { isChatWorking } from "../lib/chatWorkState";
import { isChatSessionModelChanging, useChatSessionModelChanging } from "../lib/chatSessionModel";
import { openDialog } from "../platform/plugins";
import "./ChatView.css";
import { invoke, listen } from "../platform/runtime";
import { electronBridge } from "../platform/electronBridge";
import { extractDroppedFilePaths, formatDroppedPathForTerminal, hasExternalFiles } from "../lib/fileDrop";
import { parseChatPrompt, promptSignature, type ChatPromptOption } from "../lib/chatPrompt";
import { answerTerminalStartupPrompt, parseTerminalStartupPrompt, type TerminalStartupPrompt } from "../lib/terminalStartupPrompt";
import {
  applyAutocomplete,
  detectAutocomplete,
  filterSlashCommands,
  slashCommandsForTool,
  type AutocompleteTrigger,
} from "../lib/composerAutocomplete";
import type { AppThemeId } from "../lib/appTheme";
import { mergeChatHistory } from "../lib/chatHistory";
import type { ChatBlock, ChatBlocksResult, ChatDiffLine, ConversationArtifact, ChatImageSource } from "../platform/ipcContract";
import type { AgentStatus } from "../types";
import { useAppLanguage } from "../lib/appLanguage";
import { QuestionForm } from './QuestionForm';
import type { ChatAnswer } from '../../electron/shared/chat-prompt.mjs';
import { questionDetails } from '../../electron/shared/chat-prompt.mjs';
import { CHAT_TURNS_PER_PAGE, CHAT_CACHED_TURNS, selectChatTurns } from '../../electron/shared/chat-pagination.mjs';
import { insertChatSnippet, lastImageNumber } from "../lib/chatImageTags";
import { remoteImageTag, replaceRemoteImageTags, remoteAttachmentMessage, shouldAttachPastedText } from "../../electron/shared/remote-attachments.mjs";

// Follow-ups can steer the current turn or wait for completion. Queued sends
// drain once ready, with a cooldown for the lag before "working" registers.
const DEAD_STATUSES: AgentStatus[] = ["exited", "unreachable"];
const QUEUE_COOLDOWN_MS = 1200;

// Reserved (queued) messages, kept per session outside the component so they
// survive the ChatView unmount/remount when toggling terminal ↔ chat.
type SendMode = "now" | "queue";
type QueuedMessage = { text: string; editable?: string; mode: SendMode };
const queueStore = new Map<string, QueuedMessage[]>();
const sendModeStore = new Map<string, SendMode>();
const failedSubmissionStore = new Map<string, ChatFailure>();
// The in-progress composer draft + image attachments, likewise kept per session
// so switching to the terminal and back doesn't lose them.
const draftStore = new Map<string, string>();
const voiceDrafts = new Map<string, string>();
type PastedTextFile = { kind: "pasted-file"; characters: number } & (
  | { state: "saving" | "failed"; text: string }
  | { state: "ready"; path: string }
);
type ImageAttachment = { kind: "image"; path: string; dataUrl: string; imageNumber: number; failed?: boolean };
type Attachment =
  | ImageAttachment
  | { kind: "text"; text: string }
  | PastedTextFile;
const attachStore = new Map<string, Attachment[]>();
const emptyAttachments: Attachment[] = [];
const attachmentListeners = new Set<() => void>();
const subscribeAttachments = (listener: () => void) => {
  attachmentListeners.add(listener);
  return () => { attachmentListeners.delete(listener); };
};
function publishAttachments() {
  for (const listener of attachmentListeners) listener();
}
function setComposerAttachments(key: string, update: (attachments: Attachment[]) => Attachment[]) {
  const next = update(attachStore.get(key) ?? emptyAttachments);
  if (next.length) attachStore.set(key, next);
  else attachStore.delete(key);
  publishAttachments();
}
function storePastedTextFile(key: string, text: string, replace?: PastedTextFile) {
  const pending = { kind: "pasted-file", state: "saving", text, characters: text.length } as const;
  setComposerAttachments(key, attachments => replace
    ? attachments.map(attachment => attachment === replace ? pending : attachment)
    : [...attachments, pending]);
  const finish = (result: PastedTextFile) => {
    // The first native conversation ID may bind while the write is in flight.
    for (const [currentKey, attachments] of attachStore) {
      if (!attachments.includes(pending)) continue;
      setComposerAttachments(currentKey, items => items.map(item => item === pending ? result : item));
      break;
    }
  };
  void invoke("save_pasted_text", { text }).then(path => {
    finish({ kind: "pasted-file", state: "ready", path, characters: text.length });
  }, () => finish({ ...pending, state: "failed" }));
}
type ComposerContext = { mode: "reuse" | "quote"; value: string };
type ComposerIntent = (ComposerContext | { mode: "dequeue"; value: string }) & { storageKey: string };
const composerContextStore = new Map<string, ComposerContext>();
// A new terminal has no provider session ID until SessionStart. Its first
// binding belongs to the same conversation, including unsent composer state.
const initialSessionBindings = new Set<string>();
function moveChatStorage<T>(store: Map<string, T>, from: string, to: string) {
  if (store.has(from) && !store.has(to)) store.set(to, store.get(from)!);
  store.delete(from);
}
const appliedComposerIntents = new WeakSet<ComposerIntent>();
const directBlockKeys = new WeakMap<ChatBlock, number>();
let nextDirectBlockKey = 0;
function blockRenderKey(block: ChatBlock) {
  if (block.sequence != null) return `sequence-${block.sequence}`;
  let key = directBlockKeys.get(block);
  if (key === undefined) { key = ++nextDirectBlockKey; directBlockKeys.set(block, key); }
  return `direct-${key}`;
}
// A text paste at/above this size collapses into a chip instead of filling the
// input inline.
const PASTE_COLLAPSE_CHARS = 300;
const PASTE_COLLAPSE_LINES = 5;

// Desktop conversation view: renders the session-specific conversation kept in
// MultiAgent's SQLite store. Provider JSONL is incrementally ingested by the
// Electron backend, so unmounting this renderer never loses or mixes history.

type Status = "loading" | "unsupported" | "empty" | "ready";

// Render only the most recent N turns so a long transcript paints fast;
// older turns are revealed on demand.
const CHAT_PAGE = 10;
const CHAT_DB_PAGE = 400; // Delta backlog cap; initial/older pages use whole turns.

const UserMessage = memo(function UserMessage({ text: message, agentId, sequence, folder, onOpenPath, onReuse, imageOnly = false }: {
  text: string; agentId?: string; sequence?: number; folder?: string; imageOnly?: boolean; onOpenPath?: ImagePathOpener; onReuse?: (message: string) => void;
}) {
  const { text } = useAppLanguage();
  const { rest, images } = splitChatImagePaths(message);
  const [nativeImages, setNativeImages] = useState<ChatImageSource[]>([]);
  const [loadingImages, setLoadingImages] = useState(false);
  const imageRoot = useRef<HTMLDivElement>(null);
  const hasPaths = images.length > 0;
  useEffect(() => {
    let cancelled = false;
    setNativeImages([]);
    setLoadingImages(false);
    if (hasPaths || !agentId || !sequence) return;
    setLoadingImages(true);
    const load = () => { void invoke<ChatImageSource[]>("read_chat_images", { id: agentId, sequence }).then(result => {
      if (!cancelled && Array.isArray(result)) setNativeImages(result);
    }).catch(() => {}).finally(() => { if (!cancelled) setLoadingImages(false); }); };
    const observer = typeof IntersectionObserver !== 'undefined' && imageRoot.current
      ? new IntersectionObserver(entries => { if (entries.some(entry => entry.isIntersecting)) { observer!.disconnect(); load(); } }, { rootMargin: '240px' }) : null;
    if (observer) observer.observe(imageRoot.current!); else load();
    return () => { cancelled = true; observer?.disconnect(); };
  }, [agentId, sequence, hasPaths]);
  const visibleText = nativeImages.length ? rest.replace(/\[Image\s+#?\d+\]/gi, "").trim() : rest;
  return (
    <>
    <div className="chat-user" ref={imageRoot}>
      {visibleText && <div className="chat-user-text">{visibleText}</div>}
      <div className="chat-user-images">
      {images.map((p, i) => (
        <ChatImage key={`${p}-${i}`} path={p} folder={folder} onOpenPath={onOpenPath} />
      ))}
      {nativeImages.map((source, i) => <ChatImage key={`native-${i}`} {...source} alt={text(`첨부 이미지 ${i + 1}`, `Attached image ${i + 1}`)} folder={folder} onOpenPath={onOpenPath} />)}
      </div>
      {imageOnly && !nativeImages.length && <span className="chat-image-note">{loadingImages ? text("이미지 불러오는 중…", "Loading image…") : text("이미지 · 원본을 불러올 수 없습니다", "Image · original unavailable")}</span>}
    </div>
    <div className="chat-user-footer"><span>{text("나", "You")}</span>{message && <div className="chat-user-actions"><ChatCopyButton value={message} label={text("메시지 복사", "Copy message")} />{onReuse && <button type="button" className="chat-copy-button chat-user-reuse" onClick={() => onReuse(message)} title={text("수정해서 다시 요청", "Edit and send again")} aria-label={text("수정해서 다시 요청", "Edit and send again")}><ChatIcon name="edit" /></button>}</div>}</div>
    </>
  );
});

function toolLabel(block: { name?: string; summary?: string; input?: unknown }): string {
  // Prefer the server-computed summary; fall back to deriving from input.
  let arg = block.summary ?? "";
  if (!arg) {
    const input = block.input;
    if (typeof input === "string") arg = input;
    else if (input && typeof input === "object") {
      const o = input as Record<string, unknown>;
      arg = String(o.command ?? o.cmd ?? o.file_path ?? o.path ?? o.pattern ?? JSON.stringify(o));
    }
  }
  arg = arg.replace(/\s+/g, " ").slice(0, 120);
  return arg ? `${block.name ?? "tool"} · ${arg}` : block.name ?? "tool";
}

function workLabel(name: string, text: (ko: string, en: string) => string): string {
  const tool = name.split(/[.:/]/).pop() || name;
  if (/^(?:exec_command|run_command|bash|shell|local_shell_call|write_stdin)$/i.test(tool)) return text("명령 실행", "Running command");
  if (/^(?:web|browse|fetch)/i.test(tool)) return text("웹 확인", "Browsing");
  if (/^(?:read|view|open)/i.test(tool)) return text("파일 확인", "Reading files");
  if (/^(?:apply_patch|write|edit)/i.test(tool)) return text("파일 수정", "Editing files");
  if (/^(?:search|find|grep|glob)/i.test(tool)) return text("검색", "Searching");
  return text("도구 실행", "Using tools");
}

type ToolOwner = { agentId?: string; sessionId?: string; conversationId?: string };
const toolDetailCache = new Map<string, Promise<ChatBlock[]>>();
function ToolDetails({ tool, owner }: { tool: ToolPair; owner?: ToolOwner }) {
  const { text } = useAppLanguage();
  const [open, setOpen] = useState(false);
  const [details, setDetails] = useState<ChatBlock[] | null>(null);
  const [error, setError] = useState(false);
  const [retry, setRetry] = useState(0);
  const detailKey = JSON.stringify([owner, tool.deferredSequences]);
  useEffect(() => {
    if (!open || !tool.deferredSequences?.length) return;
    let cancelled = false; setError(false);
    let pending = toolDetailCache.get(detailKey);
    if (!pending) {
      pending = invoke('chat_block_details', { id: owner?.agentId || '', sessionId: owner?.sessionId || '',
        conversationId: owner?.conversationId || '', sequences: tool.deferredSequences }).then(result => {
          if (!result.blocks?.length) throw Error('Details unavailable'); return result.blocks;
        });
      toolDetailCache.set(detailKey, pending);
      if (toolDetailCache.size > 80) toolDetailCache.delete(toolDetailCache.keys().next().value!);
      void pending.catch(() => toolDetailCache.delete(detailKey));
    }
    void pending.then(blocks => { if (!cancelled) setDetails(blocks); }).catch(() => { if (!cancelled) setError(true); });
    return () => { cancelled = true; };
  }, [open, detailKey, retry]);
  const call = details?.find(block => block.kind === 'tool-call'), result = details?.find(block => block.kind === 'tool-result');
  const display = details ? { ...tool, diff: call?.diff || result?.diff, output: result?.output, isError: result?.isError } : tool;
  const state = tool.isError ? "error" : tool.completed ? "done" : "pending";
  return <details className="chat-tool" onToggle={event => { if (event.target === event.currentTarget) setOpen(event.currentTarget.open); }}>
    <summary><span className={`chat-tool-state ${state}`} aria-label={state} /><span className="chat-tool-label"><span className="chat-tool-k">$</span> {toolLabel(tool)}</span></summary>
    {open && (tool.preparing ? <div className="chat-tool-loading">{text('작업 내역을 준비하고 있습니다…', 'Preparing work details…')}</div> : tool.deferredSequences?.length && !details
      ? <div className="chat-tool-loading">{error ? <button type="button" onClick={() => setRetry(value => value + 1)}>{text('상세 내역 불러오기 실패 · 다시 시도', 'Could not load details · Retry')}</button> : text('상세 내역 불러오는 중…', 'Loading details…')}</div>
      : <>{display.diff && <ChatDiff diff={display.diff} />}{(display.output !== undefined || !display.diff) && <pre className={display.isError ? "err" : ""}>{display.output ?? text("(출력 없음)", "(no output)")}</pre>}</>)}
  </details>;
}

type ToolPair = {
  name?: string;
  input?: unknown;
  summary?: string;
  diff?: ChatDiffLine[];
  output?: string;
  isError?: boolean;
  completed?: boolean;
  deferredSequences?: number[];
  preparing?: boolean;
};

type AssistantSegment =
  | { kind: "block"; block: ChatBlock; sourceIndex: number }
  | { kind: "tools"; tools: ToolPair[] };

export function groupAssistantBlocks(run: ChatBlock[]): AssistantSegment[] {
  const segments: AssistantSegment[] = [];
  let currentTools: ToolPair[] | null = null;
  let awaitingResults: ToolPair[] = [];

  const toolsForCurrentPosition = () => {
    if (currentTools) return currentTools;
    currentTools = [];
    segments.push({ kind: "tools", tools: currentTools });
    return currentTools;
  };

  run.forEach((block, index) => {
    if (block.kind === "tool-call") {
      const tool: ToolPair = { name: block.name, input: block.input, summary: block.summary, diff: block.diff,
        deferredSequences: block.deferred && block.sequence ? [block.sequence] : undefined, preparing: !!block.deferred && !block.sequence };
      toolsForCurrentPosition().push(tool);
      awaitingResults.push(tool);
    } else if (block.kind === "tool-result") {
      const pending = awaitingResults.shift();
      if (pending) {
        pending.output = block.output;
        pending.completed = true; pending.preparing ||= !!block.deferred && !block.sequence;
        if (block.deferred && block.sequence) (pending.deferredSequences ||= []).push(block.sequence);
        pending.isError = block.isError;
        if (!pending.diff && block.diff) pending.diff = block.diff;
      } else {
        toolsForCurrentPosition().push({
          name: "result",
          completed: true,
          output: block.output,
          isError: block.isError,
          diff: block.diff,
          deferredSequences: block.deferred && block.sequence ? [block.sequence] : undefined, preparing: !!block.deferred && !block.sequence,
        });
      }
    } else {
      currentTools = null;
      awaitingResults = [];
      segments.push({ kind: "block", block, sourceIndex: index });
    }
  });

  return segments.filter((segment) => segment.kind !== "tools" || segment.tools.length > 0);
}

function AssistantWork({ segments, owner }: { segments: AssistantSegment[]; owner?: ToolOwner }) {
  const { text } = useAppLanguage();
  const [open, setOpen] = useState(false);
  const failed = segments.reduce((total, segment) => segment.kind === "tools"
    ? total + segment.tools.filter(tool => tool.isError).length
    : total, 0);
  return (
    <details className="chat-work chat-work-tools" onToggle={event => { if (event.target === event.currentTarget) setOpen(event.currentTarget.open); }}>
      <summary>
        <span>{text("작업 내역", "Work details")}</span>
        {failed > 0 && <span className="chat-work-meta err">{text(`오류 ${failed}`, `Errors ${failed}`)}</span>}
      </summary>
      {open && <div className="chat-tools">
        {segments.map((segment, index) => segment.kind === "tools"
          ? segment.tools.map((tool, toolIndex) => <ToolDetails key={`tool-${index}-${toolIndex}`} tool={tool} owner={owner} />)
          : <details key={`reasoning-${segment.sourceIndex}`} className="chat-tool">
              <summary>{text("추론", "Reasoning")}</summary>
              <pre className="chat-reason">{segment.block.text}</pre>
            </details>)}
      </div>}
    </details>
  );
}

function assistantLabel(tool?: string) {
  const normalized = tool?.toLowerCase() ?? "";
  if (normalized.includes("codex")) return "Codex";
  if (normalized.includes("claude")) return "Claude";
  if (normalized.includes("qwen")) return "Qwen";
  return "Assistant";
}

export const AssistantTurn = memo(function AssistantTurn({ run, files, tool, owner, onOpenPath, onQuote, onSendReview, folder }: { run: ChatBlock[]; files: ConversationArtifact[]; tool?: string; owner?: ToolOwner; folder?: string; onOpenPath?: ImagePathOpener; onQuote?: (message: string) => void; onSendReview?: (message: string) => boolean }) {
  const { text } = useAppLanguage();
  const segments = groupAssistantBlocks(run);
  const work = segments.filter(segment => segment.kind === "tools" || (segment.block.kind === "reasoning" && segment.block.text?.trim()));
  const answer = run.filter(block => block.kind === "text").map(block => block.text || "").filter(Boolean).join("\n\n");
  const root = useRef<HTMLDivElement>(null);
  return (
    <div className="chat-turn assistant" ref={root} data-chat-sequence={run[0]?.sequence}>
      <div className="chat-role">
        <span className="chat-av" aria-hidden="true"><img src="app-icon.png" alt="" /></span> {assistantLabel(tool)}<span className="chat-role-meta">· Acedia</span>
      </div>
      {segments.map(segment => {
        if (segment.kind === "tools") return null;
        const { block, sourceIndex } = segment;
        if (block.kind === "text") {
          return (
            <div key={`t${sourceIndex}`} className="chat-md">
              <ChatMarkdown onOpenPath={onOpenPath} folder={folder}>
                {block.text ?? ""}
              </ChatMarkdown>
            </div>
          );
        }
        if (block.kind === "image") {
          return <div key={`i${sourceIndex}`} className="chat-md chat-image-note">🖼 {text("이미지", "Image")}</div>;
        }
        return null;
      })}
      <ChatFiles files={files} folder={folder} onOpenPath={onOpenPath} onSendReview={onSendReview} />
      {work.length > 0 && <AssistantWork segments={work} owner={owner} />}
      {answer && <div className="chat-message-actions"><ChatCopyButton value={answer} label={text("답변 복사", "Copy response")} />{onQuote && <button type="button" className="chat-copy-button chat-quote-button" title={text("답변 인용", "Quote response")} aria-label={text("답변 인용", "Quote response")} onClick={() => { const selection = window.getSelection(); onQuote(selection?.toString().trim() && root.current?.contains(selection.anchorNode) && root.current?.contains(selection.focusNode) ? selection.toString().trim() : answer); }}><ChatIcon name="quote" /></button>}</div>}
    </div>
  );
}, (previous, next) => previous.tool === next.tool && previous.folder === next.folder && previous.onOpenPath === next.onOpenPath && previous.onQuote === next.onQuote && previous.onSendReview === next.onSendReview && sameChatFiles(previous.files, next.files) && previous.run.length === next.run.length && previous.run.every((block, index) => block === next.run[index]));

export function ChatView({
  agentId,
  active,
  agentStatus,
  sessionId,
  question,
  assistantMessage,
  folder,
  projectName,
  connectionLabel,
  provider,
  modelEditingSupported = true,
  canAttachLocalText = true,
  modelSettingsKey,
  workStartedAt,
  activeTool,
  questionToken,
  readTerminalScreen,
  onOpenTerminal,
  onOpenPath,
}: {
  agentId: string;
  active: boolean;
  theme: AppThemeId;
  agentStatus: AgentStatus;
  sessionId?: string;
  question?: string | null;
  assistantMessage?: string | null;
  folder?: string;
  projectName?: string;
  connectionLabel?: string;
  provider?: string;
  modelEditingSupported?: boolean;
  canAttachLocalText?: boolean;
  modelSettingsKey?: string;
  workStartedAt?: number;
  activeTool?: string;
  questionToken?: number;
  readTerminalScreen?: () => string;
  onOpenTerminal: () => void;
  onOpenPath?: ImagePathOpener;
}) {
  const { text } = useAppLanguage();
  const modelChanging = useChatSessionModelChanging(agentId);
  const storeKey = `${agentId}:${sessionId || "unbound"}`;
  const currentStoreKey = useRef(storeKey);
  currentStoreKey.current = storeKey;
  const openPathRef = useRef(onOpenPath);
  openPathRef.current = onOpenPath;
  const openPath = useCallback((path: string) => openPathRef.current?.(path), []);
  const stableOpenPath = onOpenPath ? openPath : undefined;
  const [composerIntent, setComposerIntent] = useState<ComposerIntent | null>(null);
  const reuseMessage = useCallback((value: string) => setComposerIntent({ storageKey: storeKey, mode: "reuse", value }), [storeKey]);
  const quoteMessage = useCallback((value: string) => setComposerIntent({ storageKey: storeKey, mode: "quote", value: value.slice(0, 2000) }), [storeKey]);
  const [blocks, setBlocks] = useState<ChatBlock[]>([]);
  const blocksRef = useRef<ChatBlock[]>([]);
  const [status, setStatus] = useState<Status>("loading");
  const [hasOlder, setHasOlder] = useState(false);
  const [pagedHistory, setPagedHistory] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const loadingOlderRef = useRef(false);
  const historyEpochRef = useRef(0);
  const newestCursorRef = useRef<number | undefined>(undefined);
  const conversationIdRef = useRef<string | undefined>(undefined);
  const [conversationMeta, setConversationMeta] = useState<ToolOwner>({ agentId, sessionId });
  const reloadLatestRef = useRef(false);
  const newerWindowRef = useRef(false);
  const anchorRef = useRef<{ sequence: string; offset: number } | null>(null);
  const [historyError, setHistoryError] = useState(false);
  const [indexing, setIndexing] = useState(false);
  const [artifacts, setArtifacts] = useState<ConversationArtifact[]>([]);
  const [tool, setTool] = useState<string | undefined>(undefined);
  // Turn lifecycle from the transcript — overrides a stale hook "working".
  const [lifecycle, setLifecycle] = useState<"working" | "idle" | undefined>(undefined);
  const [lifecycleAt, setLifecycleAt] = useState<number | undefined>();
  const [transcriptTool, setTranscriptTool] = useState<string | undefined>();
  const [dispatchAt, setDispatchAt] = useState(0);
  const [workClock, setWorkClock] = useState(Date.now());
  const [busySince, setBusySince] = useState(0);
  const [pendingQuestion, setPendingQuestion] = useState<ChatBlocksResult["pendingQuestion"]>(null);
  // Transcript signature + the value at the moment the user hit 중단/Esc, so an
  // interrupt immediately unsticks a stuck "working" until genuinely new content
  // arrives (msgKey changes).
  const [msgKey, setMsgKey] = useState("");
  const msgKeyRef = useRef("");
  const [stoppedKey, setStoppedKey] = useState<string | null>(null);
  // Block duplicate answers while keeping the wait visible until work resumes.
  const [answeredPromptSig, setAnsweredPromptSig] = useState("");
  const [respondingPromptSig, setRespondingPromptSig] = useState("");
  const [promptError, setPromptError] = useState("");
  const promptSigRef = useRef("");
  const respondingRef = useRef(false);
  const [terminalPromptState, setTerminalPromptState] = useState<{ agentId: string; prompt: TerminalStartupPrompt | null }>({ agentId, prompt: null });
  const [visible, setVisible] = useState(CHAT_PAGE);
  const [showJumpToLatest, setShowJumpToLatest] = useState(false);
  // Reserved (queued) messages waiting to be sent while the agent is working.
  // Restored from the module store so switching to the terminal and back keeps
  // them; every mutation writes back through mutateQueue.
  const [queueState, setQueueState] = useState(() => ({ key: storeKey, items: queueStore.get(storeKey) ?? [] }));
  // Mirror the queue so it survives a terminal ↔ chat switch.
  const mutateQueue = useCallback((fn: (items: QueuedMessage[]) => QueuedMessage[]) => {
    setQueueState(previous => {
      const next = fn(previous.key === storeKey ? previous.items : queueStore.get(storeKey) ?? []);
      if (next.length) queueStore.set(storeKey, next);
      else queueStore.delete(storeKey);
      return { key: storeKey, items: next };
    });
  }, [storeKey]);
  const queueReview = useCallback((value: string) => {
    if (DEAD_STATUSES.includes(agentStatus) || !sessionId || currentStoreKey.current !== storeKey) return false;
    mutateQueue(items => [...items, { text: value, mode: "queue" }]);
    return true;
  }, [agentStatus, sessionId, storeKey, mutateQueue]);
  // Never drain the previous conversation's state during the render before
  // its reset effect runs.
  const queue = queueState.key === storeKey ? queueState.items : [];
  const lastDispatchRef = useRef(0);
  const submissionInFlight = useRef<{ key: string; sessionId?: string; text: string } | null>(null);
  const [submittingMessage, setSubmittingMessage] = useState(false);
  const [failedSubmission, setFailedSubmission] = useState(() => failedSubmissionStore.get(storeKey));
  // Messages just sent from the composer, echoed instantly so the chat updates
  // without waiting for the next poll; dropped once the transcript includes them.
  const [pending, setPending] = useState<string[]>([]);
  const keyRef = useRef("");
  const dropFiles = useRef<((data: DataTransfer) => void) | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const threadRef = useRef<HTMLDivElement | null>(null);
  const followBottomRef = useRef(true);
  const fetchRef = useRef<() => void>(() => {});
  // First paint (session open / terminal→chat switch) should land at the
  // bottom (most recent), not the top.
  const firstLoadRef = useRef(true);
  // When we reveal older turns, remember the scroll height taken just before so
  // the layout effect can restore the viewport position (content grows above).
  const anchorHeightRef = useRef<number | null>(null);
  // Set to the transcript signature at the moment "/clear" is sent. While the
  // transcript still matches it (the agent hasn't cut over to a fresh
  // conversation yet), the view stays empty instead of flashing the old messages
  // back. Released once the transcript signature changes.
  const clearedSigRef = useRef<string | null>(null);
  const clearedConversationRef = useRef<{ id?: string; session?: string; sequence?: number } | null>(null);

  useLayoutEffect(() => {
    if (!sessionId || initialSessionBindings.has(agentId)) return;
    initialSessionBindings.add(agentId);
    const unboundKey = `${agentId}:unbound`;
    moveChatStorage(queueStore, unboundKey, storeKey);
    moveChatStorage(draftStore, unboundKey, storeKey);
    moveChatStorage(attachStore, unboundKey, storeKey);
    publishAttachments();
    moveChatStorage(sendModeStore, unboundKey, storeKey);
    moveChatStorage(composerContextStore, unboundKey, storeKey);
    moveChatStorage(failedSubmissionStore, unboundKey, storeKey);
    const submission = submissionInFlight.current;
    if (submission?.key === unboundKey) {
      submission.key = storeKey;
      submission.sessionId = sessionId;
    }
  }, [agentId, sessionId, storeKey]);

  useEffect(() => {
    const submittingHere = submissionInFlight.current?.key === storeKey;
    keyRef.current = "";
    blocksRef.current = [];
    historyEpochRef.current++;
    loadingOlderRef.current = false; newestCursorRef.current = undefined; conversationIdRef.current = undefined;
    reloadLatestRef.current = false; newerWindowRef.current = false; anchorRef.current = null; anchorHeightRef.current = null;
    setHistoryError(false);
    setConversationMeta({ agentId, sessionId });
    setStatus("loading");
    setBlocks([]);
    setHasOlder(false);
    setPagedHistory(false);
    setLoadingOlder(false);
    setIndexing(false);
    setArtifacts([]);
    setVisible(CHAT_PAGE);
    setShowJumpToLatest(false);
    if (!submittingHere) setPending([]);
    setSubmittingMessage(submittingHere);
    setFailedSubmission(failedSubmissionStore.get(storeKey));
    setQueueState({ key: storeKey, items: queueStore.get(storeKey) ?? [] });
    setAnsweredPromptSig("");
    setPendingQuestion(null);
    setPromptError("");
    setStoppedKey(null);
    setLifecycle(undefined); setLifecycleAt(undefined); setTranscriptTool(undefined);
    if (!submittingHere) setDispatchAt(0);
    firstLoadRef.current = true;
    followBottomRef.current = true;
    clearedSigRef.current = null;
    clearedConversationRef.current = null;
  }, [agentId, sessionId, storeKey]);

  useEffect(() => {
    let cancelled = false;
    let inFlight = false, refreshAgain = false;
    let followup: number | undefined;
    const fetchBlocks = async () => {
      if (cancelled) return;
      if (inFlight) { refreshAgain = true; return; }
      inFlight = true;
      try {
        const result = await invoke("chat_blocks", {
          id: agentId,
          sessionId,
          limit: CHAT_DB_PAGE,
          turnLimit: CHAT_TURNS_PER_PAGE,
          ...(newestCursorRef.current && conversationIdRef.current && !reloadLatestRef.current
            ? { afterSequence: newestCursorRef.current, conversationId: conversationIdRef.current } : {}),
        });
        if (cancelled) return;
        const cleared = clearedConversationRef.current;
        if (cleared?.id && result.conversationId === cleared.id && result.sessionId === cleared.session
          && (result.lastSequence ?? (result.blocks?.[result.blocks.length - 1]?.sequence || 0)) <= (cleared.sequence || 0)) return;
        if (cleared?.id && (result.conversationId !== cleared.id || result.sessionId !== cleared.session)) clearedConversationRef.current = null;
        if (result.unsupported) {
          setPendingQuestion(null);
          setStatus("unsupported");
          return;
        }
        const incoming = result.blocks ?? [];
        const switchingToPersistentHistory =
          incoming.some((block) => block.sequence != null) &&
          blocksRef.current.some((block) => block.sequence == null);
        const reset = reloadLatestRef.current || Boolean(result.conversationId && conversationIdRef.current && result.conversationId !== conversationIdRef.current);
        const merged = reset || switchingToPersistentHistory
          ? incoming
          : mergeChatHistory(blocksRef.current, incoming);
        const window = selectChatTurns(merged, CHAT_CACHED_TURNS, followBottomRef.current ? 'latest' : 'older');
        const next = window.blocks;
        if (window.trimmed && !followBottomRef.current) newerWindowRef.current = true;
        if (result.pageMode !== 'delta' && (reset || !newestCursorRef.current)) setHasOlder(result.hasOlder === true);
        if (window.trimmed && followBottomRef.current) setHasOlder(true);
        if (reset) { setVisible(CHAT_PAGE); newerWindowRef.current = false; firstLoadRef.current = true; }
        reloadLatestRef.current = false;
        if (result.pageMode !== 'tail' && result.conversationId) {
          setConversationMeta(previous => previous.conversationId === result.conversationId && previous.sessionId === result.sessionId
            ? previous : { agentId, sessionId: result.sessionId || sessionId, conversationId: result.conversationId! });
          conversationIdRef.current = result.conversationId;
          newestCursorRef.current = result.lastSequence ?? incoming[incoming.length - 1]?.sequence ?? newestCursorRef.current;
        }
        if (result.hasNewer) refreshAgain = true;
        setIndexing(result.indexing === true);
        setPagedHistory(Boolean(result.pageMode && result.pageMode !== 'tail'));
        if (result.artifacts) setArtifacts(previous => {
          const files = mergeChatFiles(reset ? [] : previous, result.artifacts!, incoming);
          const sequences = new Set(next.map(block => block.sequence));
          return window.trimmed ? files.filter(file => sequences.has(file.sourceSequence)) : files;
        });
        if (result.tool) setTool(result.tool);
        setLifecycle(result.lifecycle);
        setLifecycleAt(result.lifecycleAt);
        setTranscriptTool(result.activeTool);
        setPendingQuestion(result.pendingQuestion ?? null);
        // Drop optimistic echoes now present in the transcript (exact match on
        // a user text block) so we don't show them twice.
        const userTexts = new Set(
          next.filter((b) => b.role === "user" && b.kind === "text").map((b) => b.text ?? "")
        );
        setPending((prev) => { const next = prev.filter((t) => !userTexts.has(t)); return next.length === prev.length ? prev : next; });
        const last = next[next.length - 1];
        const key = `${next.length}:${last?.sequence ?? "direct"}:${JSON.stringify(last ?? {}).slice(-160)}`;
        // After "/clear", keep the view empty until the transcript actually
        // changes (agent emptied it or cut over to a new session). Restoring the
        // pre-clear content on the next poll would undo the clear visually.
        if (clearedSigRef.current !== null) {
          if (key === clearedSigRef.current) return;
          clearedSigRef.current = null;
        }
        if (key === keyRef.current && next === blocksRef.current) return;
        keyRef.current = key;
        msgKeyRef.current = key;
        setMsgKey(key);
        const el = scrollRef.current;
        const firstLoad = firstLoadRef.current;
        const nearBottom = el
          ? el.scrollHeight - el.scrollTop - el.clientHeight < 80
          : true;
        blocksRef.current = next;
        setBlocks(next);
        setStatus(next.length ? "ready" : "empty");
        // Follow live updates only when the user was already near the bottom.
        // The first-paint bottom-pin is handled by the layout effect below (it
        // runs after the new blocks commit to the DOM); doing it here with a rAF
        // could fire before the commit, leaving scrollHeight stale so the view
        // sticks at the top when re-entering the chat from another session.
        if (nearBottom && !firstLoad) {
          requestAnimationFrame(() => {
            if (scrollRef.current) {
              scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
              setShowJumpToLatest(false);
            }
          });
        } else if (!nearBottom && !firstLoad) {
          setShowJumpToLatest(true);
        }
      } catch {
        // Keep the last conversation on a transient IPC error.
      } finally {
        inFlight = false;
        if (refreshAgain && !cancelled) { refreshAgain = false; followup = window.setTimeout(fetchBlocks, 250); }
      }
    };
    fetchRef.current = fetchBlocks;
    // Load once whenever the view is shown (even for an inactive pane in a
    // Screen split); only the focused pane keeps polling to limit work.
    void fetchBlocks();
    if (!active) return () => { cancelled = true; window.clearTimeout(followup); };
    const timer = window.setInterval(fetchBlocks, 3000);
    return () => {
      cancelled = true;
      window.clearTimeout(followup);
      window.clearInterval(timer);
    };
  }, [agentId, active, sessionId]);

  // Receipt changes don't necessarily touch the transcript. Update only the matching card.
  useEffect(() => {
    if (!active) return;
    let disposed = false;
    const stop = listen<import('../lib/sessionDelivery').SessionDelivery>('agent:session-delivery', ({ payload }) => {
      if (disposed || payload.targetId !== agentId || !payload.messageId || !(payload.readAt || payload.startedAt)) return;
      const current = blocksRef.current;
      const index = current.findIndex(b => b.sessionMessage?.messageId === payload.messageId);
      if (index < 0) return;
      const card = current[index].sessionMessage!;
      const readAt = card.readAt || payload.readAt, startedAt = card.startedAt || payload.startedAt;
      if (readAt === card.readAt && startedAt === card.startedAt) return;
      const next = current.slice();
      next[index] = { ...current[index], sessionMessage: { ...card, readAt, startedAt } };
      blocksRef.current = next;
      setBlocks(next);
    });
    return () => { disposed = true; void stop.then(fn => fn()).catch(() => {}); };
  }, [active, agentId]);

  // Instant refresh when the transcript file changes on disk (fs.watch push),
  // instead of waiting for the 3s poll. Only the focused pane subscribes.
  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    let unlisten = () => {};
    let timer: number | undefined;
    void listen<{ agentId?: string; path?: string }>("chat:changed", ({ payload }) => {
      if (payload.agentId && payload.agentId !== agentId) return;
      if (!payload.agentId && payload.path && sessionId && !payload.path.toLowerCase().includes(sessionId.toLowerCase())) return;
      window.clearTimeout(timer);
      timer = window.setTimeout(() => fetchRef.current(), 180);
    }).then((fn) => {
      if (cancelled) fn();
      else unlisten = fn;
    });
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      unlisten();
    };
  }, [active, agentId, sessionId]);

  // User images belong to the user, including an image-only message. Always
  // advance the cursor so an unknown block cannot trap the grouping loop.
  const ranges = useMemo(() => {
    const isUserBlock = (block: ChatBlock) => block.role === "user" && (block.kind === "text" || block.kind === "image");
    const ranges: { user: boolean; start: number; end: number }[] = [];
    let i = 0;
    while (i < blocks.length) {
      const b = blocks[i];
      if (isUserBlock(b)) {
        ranges.push({ user: true, start: i, end: i + 1 });
        i += 1;
      } else {
        const start = i;
        do {
          i += 1;
        } while (i < blocks.length && !isUserBlock(blocks[i]));
        ranges.push({ user: false, start, end: i });
      }
    }
    return ranges;
  }, [blocks]);

  // A server page already contains complete turns. Keep every loaded turn in
  // place while reading older history, including when new answers arrive.
  const hidden = pagedHistory ? 0 : Math.max(0, ranges.length - visible);
  const historyAvailable = hidden > 0 || hasOlder;

  const loadOlder = async () => {
    if (loadingOlderRef.current) return;
    const epoch = historyEpochRef.current;
    setHistoryError(false);
    followBottomRef.current = false;
    const el = scrollRef.current;
    anchorHeightRef.current = el ? el.scrollHeight : null;
    const anchor = el && [...el.querySelectorAll<HTMLElement>('[data-chat-sequence]')]
      .find(node => node.getBoundingClientRect().bottom > el.getBoundingClientRect().top);
    anchorRef.current = anchor ? { sequence: anchor.dataset.chatSequence!, offset: anchor.getBoundingClientRect().top - el!.getBoundingClientRect().top } : null;
    if (hidden > 0) {
      setVisible((v) => v + CHAT_PAGE * 2);
      return;
    }
    const beforeSequence = blocksRef.current[0]?.sequence;
    if (!beforeSequence) {
      anchorHeightRef.current = null;
      setHasOlder(false);
      return;
    }
    loadingOlderRef.current = true; setLoadingOlder(true);
    try {
      const result: ChatBlocksResult = await invoke("chat_blocks", {
        id: agentId,
        sessionId,
        beforeSequence,
        limit: CHAT_DB_PAGE,
        turnLimit: CHAT_TURNS_PER_PAGE,
        conversationId: conversationIdRef.current,
      });
      if (currentStoreKey.current !== storeKey || historyEpochRef.current !== epoch) return;
      if (result.pageMode === 'initial' && result.conversationId !== conversationIdRef.current) {
        reloadLatestRef.current = true; fetchRef.current(); return;
      }
      const known = new Set(
        blocksRef.current.map((block) => block.sequence).filter((value) => value != null)
      );
      const older = (result.blocks ?? []).filter(
        (block) => block.sequence == null || !known.has(block.sequence)
      );
      if (older.length > 0) {
        const window = selectChatTurns(older.concat(blocksRef.current), CHAT_CACHED_TURNS, 'older');
        const next = window.blocks;
        if (window.trimmed) { newerWindowRef.current = true; setShowJumpToLatest(true); }
        blocksRef.current = next;
        setBlocks(next);
        setVisible((value) => Math.min(CHAT_CACHED_TURNS * 2, value + CHAT_PAGE));
      } else {
        anchorHeightRef.current = null;
      }
      setHasOlder(result.hasOlder === true);
      if (result.artifacts) setArtifacts(previous => {
        const sequences = new Set(blocksRef.current.map(block => block.sequence));
        return mergeChatFiles(previous, result.artifacts!, result.blocks ?? []).filter(file => sequences.has(file.sourceSequence));
      });
    } catch {
      if (currentStoreKey.current === storeKey && historyEpochRef.current === epoch) { anchorHeightRef.current = null; anchorRef.current = null; setHistoryError(true); }
    } finally {
      if (currentStoreKey.current === storeKey && historyEpochRef.current === epoch) { loadingOlderRef.current = false; setLoadingOlder(false); }
    }
  };

  // Auto-reveal older turns when the user scrolls to the top (button remains
  // as an explicit affordance). The anchor guard blocks re-entry until the
  // layout effect below has restored position for the pending load.
  const onScroll = () => {
    const el = scrollRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    followBottomRef.current = distanceFromBottom < 80;
    setShowJumpToLatest(newerWindowRef.current || distanceFromBottom > 160);
    if (status === "ready" && historyAvailable && !historyError && el.scrollTop < 160 && anchorHeightRef.current === null) {
      void loadOlder();
    }
  };

  const jumpToLatest = () => {
    if (newerWindowRef.current) {
      reloadLatestRef.current = true; newestCursorRef.current = undefined; firstLoadRef.current = true;
      followBottomRef.current = true; fetchRef.current(); return;
    }
    const el = scrollRef.current;
    if (!el) return;
    el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
    followBottomRef.current = true;
    setShowJumpToLatest(false);
  };

  // Prepending older turns grows content above the viewport; shift scrollTop by
  // the added height so the previously-visible messages stay put (no jump).
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (el && anchorHeightRef.current !== null && !loadingOlderRef.current) {
      const node = anchorRef.current && [...el.querySelectorAll<HTMLElement>('[data-chat-sequence]')]
        .find(node => node.dataset.chatSequence === anchorRef.current!.sequence);
      el.scrollTop += node ? node.getBoundingClientRect().top - el.getBoundingClientRect().top - anchorRef.current!.offset
        : el.scrollHeight - anchorHeightRef.current;
      anchorRef.current = null;
      anchorHeightRef.current = null;
    }
  }, [visible, blocks]);

  // First paint after a fresh mount (opening the chat, or re-entering it from
  // another session) pins to the bottom once the blocks have actually committed
  // to the DOM — a layout effect sees the final scrollHeight, unlike a rAF fired
  // from inside the async fetch, so the view no longer sticks at the top.
  useLayoutEffect(() => {
    if (!firstLoadRef.current || status !== "ready") return;
    if (anchorHeightRef.current !== null) return; // loadOlder prepend in flight
    const el = scrollRef.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
    followBottomRef.current = true;
    setShowJumpToLatest(false);
    firstLoadRef.current = false;
  }, [status, blocks, visible]);

  // A lazy image can grow after the first transcript paint. Keep the latest
  // message visible only while following the bottom; never pull someone away
  // from earlier history when an image finishes loading.
  useEffect(() => {
    const thread = threadRef.current;
    if (!thread || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => {
      const el = scrollRef.current;
      if (el && followBottomRef.current && !firstLoadRef.current && anchorHeightRef.current === null) {
        el.scrollTop = el.scrollHeight;
        setShowJumpToLatest(false);
      }
    });
    observer.observe(thread);
    return () => observer.disconnect();
  }, [storeKey]);

  const visibleTurns: ReactNode[] = useMemo(() => ranges.slice(hidden).map((range) =>
    range.user ? (
      <div key={`u-${blockRenderKey(blocks[range.start])}`} className="chat-turn user" data-chat-sequence={blocks[range.start].sequence}>
        {blocks[range.start].sessionMessage
          ? <ChatSessionMessage block={blocks[range.start]} folder={folder} onOpenPath={stableOpenPath} />
          : <UserMessage text={blocks[range.start].text ?? ""} agentId={agentId} sequence={blocks[range.start].sequence} imageOnly={blocks[range.start].kind === "image"} folder={folder} onOpenPath={stableOpenPath} onReuse={reuseMessage} />}
      </div>
    ) : (
      <AssistantTurn key={`${storeKey}:a-${blockRenderKey(blocks[range.start])}`} run={blocks.slice(range.start, range.end)} files={chatFilesForTurn(artifacts, blocks.slice(range.start, range.end))} tool={provider || tool} owner={conversationMeta} folder={folder} onOpenPath={stableOpenPath} onQuote={quoteMessage} onSendReview={queueReview} />
    )
  ), [ranges, hidden, blocks, agentId, folder, stableOpenPath, reuseMessage, artifacts, provider, tool, conversationMeta, quoteMessage, queueReview, storeKey]);

  // Combine current transcript work with fresh hooks. Completion timestamps
  // end stale work without concealing a turn that started after that completion.
  const stoppedHere = stoppedKey !== null && stoppedKey === msgKey;
  const initializing = agentStatus === "starting" || agentStatus === "recovering";
  const alive = !DEAD_STATUSES.includes(agentStatus);
  const canReadStartupPrompt = alive && agentStatus !== "idle" && (provider || tool) === "codex" && !!readTerminalScreen;
  useEffect(() => {
    const refresh = () => {
      const next = canReadStartupPrompt ? parseTerminalStartupPrompt(readTerminalScreen!(), "codex") : null;
      setTerminalPromptState(previous => previous.agentId === agentId && JSON.stringify(previous.prompt) === JSON.stringify(next)
        ? previous : { agentId, prompt: next });
    };
    refresh();
    if (!canReadStartupPrompt) return;
    const timer = window.setInterval(refresh, 200);
    return () => window.clearInterval(timer);
  }, [agentId, canReadStartupPrompt, readTerminalScreen]);
  const startupPrompt = canReadStartupPrompt && terminalPromptState.agentId === agentId ? terminalPromptState.prompt : null;
  const nativeQuestion = alive && !initializing && agentStatus !== "idle" && !stoppedHere ? pendingQuestion : null;
  const questionRaw = nativeQuestion?.answeredIndices?.length ? JSON.stringify({ questions: questionDetails(nativeQuestion.question).questions.filter((_, i) => !nativeQuestion.answeredIndices!.includes(i)).map(q => ({ id: q.id, question: q.text, options: q.options })) }) : nativeQuestion?.question || question;
  const prompt = startupPrompt || parseChatPrompt(nativeQuestion ? "waiting" : agentStatus, questionRaw, assistantMessage, provider || tool);
  const promptSig = prompt ? startupPrompt
    ? `${agentId}|startup|${promptSignature(startupPrompt)}`
    : `${storeKey}|${nativeQuestion?.id || questionToken || ""}|${promptSignature(prompt)}` : "";
  promptSigRef.current = promptSig;
  useEffect(() => { setAnsweredPromptSig(""); setPromptError(""); }, [promptSig]);
  const busy = isChatWorking({ status: agentStatus, lifecycle, lifecycleAt, workStartedAt,
    dispatchAt, now: Math.max(workClock, Date.now()), stopped: stoppedHere, waiting: !!prompt && !nativeQuestion?.async && !initializing });
  useEffect(() => {
    if (!busy) { setBusySince(0); return; }
    setBusySince(Math.max(workStartedAt || 0, dispatchAt || 0) || Date.now());
    setWorkClock(Date.now());
    const timer = window.setInterval(() => setWorkClock(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [busy, workStartedAt, dispatchAt]);
  const elapsed = busySince ? Math.max(0, Math.floor((workClock - busySince) / 1000)) : 0;
  const runningTool = transcriptTool || (agentStatus === "working" ? activeTool : undefined);

  // Cancel the in-progress turn by sending Esc to the PTY — same as pressing
  // Esc in the Codex/Claude TUI. Re-poll so the transcript updates promptly.
  const interrupt = useCallback(() => {
    void invoke("write_pty", { id: agentId, data: "\x1b" }).catch(() => {});
    // Unstick the UI immediately: treat the session as idle until new content
    // (a changed transcript signature) arrives, so a stuck "working" after an
    // interrupt doesn't trap sends in the queue.
    setStoppedKey(msgKeyRef.current);
    window.setTimeout(() => fetchRef.current(), 500);
  }, [agentId]);

  // Keep waiting visible until the CLI resumes. Failed writes must not hide
  // the question or send the remaining keys into a different prompt.
  const respondPrompt = async (option: ChatPromptOption) => {
    if (!prompt || respondingRef.current || answeredPromptSig === promptSig) return;
    respondingRef.current = true;
    setRespondingPromptSig(promptSig);
    setPromptError("");
    const keys = prompt.answerStyle === "arrow"
      ? [...Array(Math.max(0, Number(option.send) - 1)).fill("\x1b[B"), "\r"]
      : [option.send, "\r"];
    try {
      if (prompt.answerStyle === 'codex-approval') {
        if (!nativeQuestion?.id || !sessionId) throw new Error('Command approval identity unavailable');
        await invoke('answer_question', { id: agentId, sessionId, questionId: nativeQuestion.id,
          approvalChoice: Number(option.send) - 1 });
        lastDispatchRef.current = Date.now();
      } else if (startupPrompt) {
        await answerTerminalStartupPrompt(startupPrompt, Number(option.send) - 1,
          () => promptSigRef.current === promptSig ? parseTerminalStartupPrompt(readTerminalScreen!(), "codex") : null,
          key => invoke("write_pty", { id: agentId, data: key }),
          () => new Promise(resolve => window.setTimeout(resolve, 60)));
        lastDispatchRef.current = Date.now();
        // The hook review opens a full-screen details view; keep it visible.
        if (startupPrompt.startupKind === "hook-review" && option.send === "1") onOpenTerminal();
      } else {
        for (const key of keys) {
          if (promptSigRef.current !== promptSig) return;
          await invoke("write_pty", { id: agentId, data: key });
          await new Promise(resolve => window.setTimeout(resolve, 60));
        }
      }
      if (promptSigRef.current === promptSig) setAnsweredPromptSig(promptSig);
      window.setTimeout(() => fetchRef.current(), 400);
    } catch {
      if (promptSigRef.current === promptSig) setPromptError(text("답변을 보내지 못했습니다. 터미널에서 질문을 확인해 주세요.", "Could not send the answer. Check the question in the terminal."));
    } finally {
      respondingRef.current = false;
      setRespondingPromptSig("");
    }
  };

  const respondQuestions = async (answers: ChatAnswer[]) => {
    if (!nativeQuestion || respondingRef.current || answeredPromptSig === promptSig) return;
    respondingRef.current = true; setRespondingPromptSig(promptSig); setPromptError('');
    try {
      await invoke('answer_question', { id: agentId, sessionId, questionId: nativeQuestion.id, answers });
      if (promptSigRef.current === promptSig) setAnsweredPromptSig(promptSig);
      window.setTimeout(() => fetchRef.current(), 400);
    } catch {
      if (promptSigRef.current === promptSig) setPromptError(text('답변을 보내지 못했습니다. 터미널에서 질문을 확인해 주세요.', 'Could not send the answer. Check the question in the terminal.'));
    } finally { respondingRef.current = false; setRespondingPromptSig(''); }
  };

  // Esc cancels the in-progress turn from anywhere in the focused chat pane
  // (not just when the composer has focus) while the agent is working.
  useEffect(() => {
    if (!active || !busy || initializing || startupPrompt) return;
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented && !document.querySelector(".image-viewer-backdrop")) {
        e.preventDefault();
        interrupt();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [active, busy, initializing, startupPrompt, interrupt]);

  // Reconcile late transcript updates even if the IPC reply was lost or
  // the user switched to the terminal and back while checking the draft.
  useEffect(() => {
    if (!failedSubmission || failedSubmissionStore.get(storeKey) !== failedSubmission ||
        !hasSubmissionReceipt(failedSubmission, conversationIdRef.current, blocks)) return;
    failedSubmissionStore.delete(storeKey);
    setFailedSubmission(undefined);
  }, [blocks, failedSubmission, storeKey]);

  // The host serializes paste + Enter after the TUI has settled. An optimistic
  // echo is not a persisted user message until that submission succeeds.
  const dispatch = useCallback(
    async (value: string, continuing: boolean, editable = value) => {
      if (submissionInFlight.current?.key === storeKey) return;
      const submission = { key: storeKey, sessionId, text: value };
      const failure: ChatFailure = { text: value, editable, notSent: false,
        conversationId: conversationIdRef.current, after: newestCursorRef.current };
      submissionInFlight.current = submission;
      setSubmittingMessage(true);
      lastDispatchRef.current = Date.now();
      if (!continuing) setDispatchAt(lastDispatchRef.current);
      setWorkClock(lastDispatchRef.current);
      setStoppedKey(null);
      if (value.trim() !== "/clear") setPending((p) => [...p, value]);
      try {
        const sent = await invoke("submit_chat_message", { id: agentId, sessionId, message: value, steering: continuing, ...(!continuing ? { replaceDraft: true } : {}) });
        if (!sent) {
          failure.notSent = sent === false;
          throw new Error("The session did not accept this message.");
        }
        if (currentStoreKey.current !== submission.key) return;
        if (value.trim() === "/clear") {
          // Suppress pre-clear history only after the CLI accepts the reset.
          clearedSigRef.current = keyRef.current || "empty";
          clearedConversationRef.current = { id: conversationIdRef.current, session: conversationMeta.sessionId, sequence: newestCursorRef.current };
          historyEpochRef.current++; loadingOlderRef.current = false; anchorRef.current = null; anchorHeightRef.current = null;
          setLoadingOlder(false); setHasOlder(false); setArtifacts([]);
          keyRef.current = "";
          blocksRef.current = [];
          newestCursorRef.current = undefined; conversationIdRef.current = undefined; reloadLatestRef.current = false; newerWindowRef.current = false;
          setBlocks([]);
          setPending([]);
          setVisible(CHAT_PAGE);
          setStatus("empty");
          setStoppedKey(null);
          firstLoadRef.current = true;
        } else {
          void invoke("conversation_record_user_message", {
            id: agentId,
            sessionId: submission.sessionId,
            text: value,
          }).catch(() => {});
        }
        requestAnimationFrame(() => {
          if (scrollRef.current) scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
        });
        // Re-poll soon so the real transcript (and reply) lands promptly.
        window.setTimeout(() => fetchRef.current(), 700);
        window.setTimeout(() => fetchRef.current(), 1600);
      } catch {
        // Text may already be in the terminal. Preserve it for review, stop
        // draining, and never replay an uncertain paste automatically.
        failedSubmissionStore.set(submission.key, failure);
        if (currentStoreKey.current !== submission.key) return;
        setFailedSubmission(failure);
        setPending(p => { const next = [...p]; const index = next.lastIndexOf(value); if (index >= 0) next.splice(index, 1); return next; });
        if (!continuing) setDispatchAt(0);
      } finally {
        if (submissionInFlight.current === submission) submissionInFlight.current = null;
        if (currentStoreKey.current === submission.key) setSubmittingMessage(false);
      }
    },
    [agentId, sessionId, storeKey]
  );

  // Explicit steering can bypass future reservations, but never a question,
  // startup prompt, model change, dead session or unsettled preceding write.
  const supportsSteering = (provider || tool) === "codex" || (provider || tool) === "claude";
  const sendMessage = (raw: string, mode: SendMode, editable: string) => {
    if (isChatSessionModelChanging(agentId)) return false;
    const value = raw.trim();
    if (!value) return false;
    const sending = submissionInFlight.current;
    if ((sending?.key === storeKey && sameSubmission(sending.text, value)) ||
        (failedSubmission && sameSubmission(failedSubmission.text, value))) return false;
    const cooled = Date.now() - lastDispatchRef.current >= QUEUE_COOLDOWN_MS;
    const liveStartup = canReadStartupPrompt && parseTerminalStartupPrompt(readTerminalScreen!(), "codex");
    const ready = alive && !initializing && !prompt && !liveStartup && !failedSubmission;
    const delivery: SendMode = ready && supportsSteering && mode === "now" ? "now" : "queue";
    if (ready && cooled && submissionInFlight.current?.key !== storeKey && ((delivery === "now" && !queue.some(item => item.mode === "now")) || (!busy && queue.length === 0))) void dispatch(value, busy, editable);
    else mutateQueue(q => {
      const item = { text: value, mode: delivery, editable };
      // A short input cooldown must not change a requested steer into a
      // completion reservation. Pending steers precede future reservations.
      const before = delivery === "now" ? q.findIndex(candidate => candidate.mode === "queue") : -1;
      return before < 0 ? [...q, item] : [...q.slice(0, before), item, ...q.slice(before)];
    });
    return true;
  };

  // Drain the queue one message per cooldown while the agent is ready.
  useEffect(() => {
    if (prompt || modelChanging || !alive || initializing || submittingMessage || failedSubmission || queue.length === 0) return;
    if (busy && (queue[0].mode !== "now" || !supportsSteering)) return;
    const wait = Math.max(0, QUEUE_COOLDOWN_MS - (Date.now() - lastDispatchRef.current));
    const timer = window.setTimeout(() => {
      if (isChatSessionModelChanging(agentId)) return;
      if (submissionInFlight.current?.key === storeKey) return;
      if (canReadStartupPrompt && parseTerminalStartupPrompt(readTerminalScreen!(), "codex")) return;
      if (queueStore.get(storeKey)?.[0] !== queue[0]) return;
      dispatch(queue[0].text, busy, queue[0].editable);
      mutateQueue((q) => q.slice(1));
    }, wait);
    return () => window.clearTimeout(timer);
  }, [busy, promptSig, modelChanging, agentId, alive, initializing, submittingMessage, failedSubmission, supportsSteering, storeKey, queue, dispatch, mutateQueue, canReadStartupPrompt, readTerminalScreen]);

  const removeQueued = (item: QueuedMessage, reuse = false) => {
    if (!queueStore.get(storeKey)?.includes(item)) return;
    mutateQueue(items => items.filter(candidate => candidate !== item));
    if (reuse) setComposerIntent({ storageKey: storeKey, mode: "dequeue", value: item.editable ?? item.text });
  };

  return (
    <div className="chat-view chat-view-modern"
      onDragOver={event => {
        if (!hasExternalFiles(event.dataTransfer)) return;
        event.preventDefault();
        event.stopPropagation();
        event.dataTransfer.dropEffect = dropFiles.current ? "copy" : "none";
      }}
      onDrop={event => {
        if (!hasExternalFiles(event.dataTransfer)) return;
        event.preventDefault();
        // This view lives inside the terminal pane. Only the visible composer
        // should receive the files, never the hidden PTY as a second paste.
        event.stopPropagation();
        dropFiles.current?.(event.dataTransfer);
      }}>
      <div className="chat-scroll" ref={scrollRef} onScroll={onScroll}>
        {status === "unsupported" && (
          <div className="chat-empty">{text("대화 보기를 지원하지 않는 세션입니다.", "This session does not support conversation view.")}</div>
        )}
        {status === "loading" && <div className="chat-empty">{text("대화를 불러오는 중…", "Loading conversation…")}</div>}
        {status === "empty" && !pending.length && (
          <div className="chat-empty">{text("아직 대화 기록이 없습니다.", "There is no conversation history yet.")}</div>
        )}
        {status === "ready" && historyAvailable && (
          <button type="button" className="chat-more" onClick={loadOlder} disabled={loadingOlder}>
            {loadingOlder
              ? text("이전 대화를 불러오는 중…", "Loading earlier conversation…")
              : historyError ? text('이전 대화를 불러오지 못했습니다 · 다시 시도', 'Could not load earlier conversation · Retry')
              : hidden > 0
                ? text(`▲ 이전 대화 더 보기 (${hidden})`, `▲ Show earlier conversation (${hidden})`)
                : text("▲ 저장된 이전 대화 더 보기", "▲ Show saved earlier conversation")}
          </button>
        )}
        {indexing && (
          <div className="chat-indexing">{text("이전 대화를 저장소에 정리하는 중… 최근 대화는 바로 볼 수 있습니다.", "Indexing earlier conversation in storage… Recent conversation is available immediately.")}</div>
        )}
        <div className="chat-thread" ref={threadRef}>
          {status === "ready" && visibleTurns}
          {pending.map((t, i) => (
            <div key={`pending-${i}`} className="chat-turn user pending">
              <UserMessage text={t} folder={folder} onOpenPath={stableOpenPath} onReuse={reuseMessage} />
            </div>
          ))}
        </div>
      </div>
      {showJumpToLatest && (
        <button type="button" className="chat-jump-latest" onClick={jumpToLatest}>
          ↓ {text("최신 대화로 이동", "Jump to latest")}
        </button>
      )}
      {prompt && (
        <div className={`chat-prompt ${prompt.kind}${startupPrompt ? " chat-prompt-startup" : ""}${prompt.answerStyle === 'codex-approval' ? ' chat-prompt-command' : ''}`} role="status" aria-live="polite">
          <strong className="chat-prompt-heading">{startupPrompt?.startupKind === "cli-update" ? text("Codex CLI 업데이트 확인", "Codex CLI update available") : startupPrompt?.startupKind === "folder-trust" ? text("프로젝트 폴더 신뢰 확인", "Trust this project folder") : startupPrompt?.startupKind === "hook-review" ? text("시작 훅 확인", "Review startup hooks") : prompt.kind === "authentication" ? text("Claude 로그인 필요", "Claude sign-in required") : prompt.kind === 'permission' ? text('승인 필요', 'Approval needed') : nativeQuestion?.async ? text("작업 중 질문 · 답변을 선택해 주세요", "Question while working · choose your answer") : text("답변 대기 중", "Answer needed")}</strong>
          {['codex-form','claude-form'].includes(prompt.answerStyle) && prompt.questions ? <QuestionForm key={promptSig} questions={prompt.questions}
            disabled={!nativeQuestion || respondingPromptSig === promptSig || answeredPromptSig === promptSig || !!promptError} onSubmit={answers => { void respondQuestions(answers); }}/>
          : <div className="chat-prompt-text">
            {prompt.kind === "permission" || prompt.kind === "authentication" ? "🔒 " : "❓ "}
            {prompt.text || text("에이전트가 질문 또는 승인을 기다리고 있습니다. 터미널에서 내용을 확인하고 답변해 주세요.", "The agent is waiting for a question or approval. Open the terminal to review and answer it.")}
            {prompt.answerStyle === 'codex-approval' && <div className="chat-prompt-approval-scope">
              <strong>{text('반복 승인 범위', 'Recurring approval scope')}</strong>{'\n'}{prompt.options[1].label}
            </div>}
          </div>}
          <div className="chat-prompt-hint">{prompt.kind === "authentication"
            ? text("이 세션의 터미널에서 /login을 실행하고 브라우저에서 로그인해 주세요. 로그인 후 요청을 다시 보내세요.", "Run /login in this session's terminal and sign in through the browser. Then resend your request.")
            : startupPrompt?.startupKind === "cli-update" ? text("터미널에서 업데이트하거나 Esc를 눌러 이번 안내를 넘기세요.", "Open the terminal to update or press Esc to continue with the installed version.")
            : answeredPromptSig === promptSig
            ? text("답변을 보냈습니다. 계속 대기하면 터미널에서 확인해 주세요.", "Answer sent. If waiting continues, check the terminal.")
            : (startupPrompt || prompt.answerStyle === 'codex-approval') && prompt.options.length ? text("내용을 확인한 뒤 아래에서 선택해 주세요. 선택한 답변만 터미널에 전달합니다.", "Review the details and choose below. Your selected answer will be sent to the terminal.")
            : nativeQuestion?.async ? text('작업은 계속 진행됩니다. 보내기를 누르면 Codex 질문에 답합니다.', 'Work continues. Send your answers to the queued Codex question.')
            : ['codex-form','claude-form'].includes(prompt.answerStyle) ? text('답변을 선택한 뒤 보내기를 누르면 작업이 이어집니다.', 'Choose your answers and send them to continue.')
            : text("답변을 기다리는 상태입니다. 터미널에서 질문에 답하면 작업이 이어집니다.", "Waiting for your answer. Respond in the terminal to continue.")}</div>
          {promptError && <div className="chat-prompt-error" role="alert">{promptError}</div>}
          <div className="chat-prompt-options">
            {prompt.options.map((option, i) => (
              <button
                key={i}
                type="button"
                className="chat-prompt-option"
                title={prompt.answerStyle === 'codex-approval' ? option.label : undefined}
                disabled={respondingPromptSig === promptSig || answeredPromptSig === promptSig || Boolean(promptError)}
                onClick={() => { void respondPrompt(option); }}
              >
                {prompt.answerStyle === 'codex-approval'
                  ? [text('이번만 허용', 'Allow once'), text('이 접두어는 다시 묻지 않기', "Don't ask again for this prefix"), text('거절', 'Deny')][i]
                  : option.label}
              </button>
            ))}
            <button type="button" className="chat-prompt-option" onClick={onOpenTerminal}>{prompt.kind === "authentication" ? text("로그인할 터미널 열기", "Open terminal to sign in") : ['codex-form','claude-form'].includes(prompt.answerStyle) ? text('터미널 보기','View terminal') : text("터미널에서 답변", "Answer in terminal")}</button>
          </div>
        </div>
      )}
      <div className="chat-footer">
      {status !== "unsupported" && busy && !startupPrompt && <div className="chat-work-status" role="status">
        <span className="chat-thinking-dots" aria-hidden="true"><i /><i /><i /></span>
        <strong>{agentStatus === "recovering" ? text("복구 중", "Recovering") : initializing ? text("세션 시작 중", "Starting session") : text("작업 중", "Working")}</strong>
        {runningTool && <span className="chat-work-current" title={runningTool}>{workLabel(runningTool, text)}</span>}
        <span className="chat-work-elapsed" aria-hidden="true">{Math.floor(elapsed / 60)}:{String(elapsed % 60).padStart(2, "0")}</span>
        <button type="button" className="chat-work-details" onClick={() => { const details = scrollRef.current?.querySelectorAll<HTMLDetailsElement>(".chat-work-tools"); const latest = details?.[details.length - 1]; if (latest) { latest.open = true; latest.scrollIntoView({ block: "center", behavior: "smooth" }); } else jumpToLatest(); }}>{text("작업 내역", "Work details")}</button>
      </div>}
      {failedSubmission && <div className="chat-submission-error" role="alert">
        <span>{failedSubmission.notSent
          ? text("터미널이 입력을 받을 수 없어 전송하지 않았습니다.", "Terminal not ready. Message not sent.")
          : text("제출 확인 대기 중입니다. 중복 전송을 막기 위해 대기열을 일시 정지했습니다.", "Submission unconfirmed. Queue paused to prevent duplicate sends.")}</span>
        <pre>{failedSubmission.text}</pre>
        <button type="button" onClick={onOpenTerminal}>{text("터미널 확인", "Check terminal")}</button>
        {failedSubmission.notSent && <button type="button" onClick={() => {
          setComposerIntent({ storageKey: storeKey, mode: "dequeue", value: failedSubmission.editable });
          failedSubmissionStore.delete(storeKey);
          setFailedSubmission(undefined);
        }}>{text("입력창으로 복원", "Restore to composer")}</button>}
        <button type="button" onClick={() => { failedSubmissionStore.delete(storeKey); setFailedSubmission(undefined); }}>{text("확인 후 대기열 재개", "Reviewed · resume queue")}</button>
      </div>}
      {queue.length > 0 && (
        <div className="chat-queue" role="region" aria-label={text("메시지 대기열", "Message queue")}>
          <div className="chat-queue-head">
            {queue.some(item => item.mode === "now") ? text(`전달 대기 ${queue.length}`, `Pending ${queue.length}`) : text(`예약 대기열 ${queue.length}`, `Queued ${queue.length}`)}
            {busy && <span className="chat-queue-hint">{queue.some(item => item.mode === "now") ? text("· 중간 지시는 먼저 전달 · 예약은 완료 후 전송", "· steer first · reservations after completion") : text("· 대기 상태가 되면 순서대로 전송", "· sent in order when ready")}</span>}
          </div>
          {queue.map((item, i) => (
            <div key={`q${i}`} className="chat-queue-item">
              {item.mode === "now" && <span className="chat-queue-mode">{text("중간 지시", "Steer")}</span>}
              <span className="chat-queue-text">{item.text}</span>
              <button type="button" className="chat-queue-reuse" disabled={status === "unsupported"}
                onClick={() => removeQueued(item, true)}>{text("재사용", "Reuse")}</button>
              <button
                type="button"
                className="chat-queue-cancel"
                title={text("예약 취소", "Cancel queued message")}
                onClick={() => removeQueued(item)}
              >
                ×
              </button>
            </div>
          ))}
        </div>
      )}
      {status !== "unsupported" && (
        <ChatComposer dropFiles={dropFiles} storageKey={storeKey} onSend={sendMessage} busy={busy || !!prompt} waitingForAnswer={!!prompt} authenticationRequired={prompt?.kind === "authentication"} tool={provider || tool} folder={folder}
          forceQueue={!alive || initializing || !!prompt}
          agentId={agentId} active={active} sessionId={sessionId} modelEditingSupported={modelEditingSupported} canAttachLocalText={canAttachLocalText} modelSettingsKey={modelSettingsKey}
          modelBusy={busy || !!prompt || initializing || submittingMessage || !!failedSubmission || queue.length > 0}
          projectName={projectName} connectionLabel={connectionLabel} intent={composerIntent} onInterrupt={busy && !initializing && !prompt ? interrupt : undefined} />
      )}
      </div>
    </div>
  );
}

// Composer for sending additional instructions to the session from the chat
// view. The draft text and image attachments are persisted per session (module
// stores) so switching to the terminal and back keeps them. On send, attachment
// paths are appended to the message so Codex/Claude can read the images.
type AcItem = { value: string; label: string; desc?: string };

function ChatComposer({
  dropFiles,
  agentId,
  active,
  sessionId,
  modelEditingSupported,
  canAttachLocalText,
  modelSettingsKey,
  modelBusy,
  storageKey,
  onSend,
  busy,
  waitingForAnswer,
  authenticationRequired,
  forceQueue,
  tool,
  folder,
  projectName,
  connectionLabel,
  onInterrupt,
  intent,
}: {
  dropFiles: Ref<(data: DataTransfer) => void>;
  agentId: string;
  active: boolean;
  sessionId?: string;
  modelEditingSupported: boolean;
  canAttachLocalText: boolean;
  modelSettingsKey?: string;
  modelBusy: boolean;
  storageKey: string;
  onSend: (text: string, mode: SendMode, editable: string) => boolean;
  busy: boolean;
  waitingForAnswer: boolean;
  authenticationRequired: boolean;
  forceQueue: boolean;
  tool?: string;
  folder?: string;
  projectName?: string;
  connectionLabel?: string;
  onInterrupt?: () => void;
  intent?: ComposerIntent | null;
}) {
  const { text: localize } = useAppLanguage();
  const modelChanging = useChatSessionModelChanging(agentId);
  const [text, setText] = useState(() => draftStore.get(storageKey) ?? "");
  const [taskMode, setTaskMode] = useState(false);
  const attachmentSnapshot = () => attachStore.get(storageKey) ?? emptyAttachments;
  const attachments = useSyncExternalStore(subscribeAttachments, attachmentSnapshot, attachmentSnapshot);
  const attachmentPending = attachments.some(attachment => attachment.kind === "image" ? !attachment.path
    : attachment.kind === "pasted-file" && attachment.state !== "ready");
  const [context, setContext] = useState<ComposerContext | null>(() => composerContextStore.get(storageKey) ?? null);
  const [sendMode, setSendMode] = useState<SendMode>(() => sendModeStore.get(storageKey) ?? "queue");
  const taRef = useRef<HTMLTextAreaElement | null>(null);
  const [attaching, setAttaching] = useState(false);
  const [attachmentError, setAttachmentError] = useState("");
  // Autocomplete popup (/slash or @file).
  const [ac, setAc] = useState<{ items: AcItem[]; index: number; trigger: AutocompleteTrigger } | null>(null);
  const acTriggerRef = useRef<AutocompleteTrigger | null>(null);
  const fileSeqRef = useRef(0);
  const fileTimerRef = useRef<number | undefined>(undefined);

  const refreshAutocomplete = (value: string, caret: number) => {
    const trigger = detectAutocomplete(value, caret);
    acTriggerRef.current = trigger;
    if (!trigger) {
      setAc(null);
      return;
    }
    if (trigger.kind === "slash") {
      const items = filterSlashCommands(slashCommandsForTool(tool), trigger.query).map((c) => ({
        value: c.name,
        label: `/${c.name}`,
        desc: c.desc,
      }));
      setAc(items.length ? { items, index: 0, trigger } : null);
      return;
    }
    // @file — debounced backend search under the session folder.
    window.clearTimeout(fileTimerRef.current);
    const seq = ++fileSeqRef.current;
    if (!folder) {
      setAc(null);
      return;
    }
    fileTimerRef.current = window.setTimeout(() => {
      void invoke("search_files", { folder, query: trigger.query, limit: 20 })
        .then((paths) => {
          const current = acTriggerRef.current;
          if (seq !== fileSeqRef.current || !current || current.kind !== "file") return;
          const list = Array.isArray(paths) ? (paths as string[]) : [];
          const items = list.map((p) => ({ value: p, label: p }));
          setAc(items.length ? { items, index: 0, trigger: current } : null);
        })
        .catch(() => {});
    }, 140);
  };

  const acceptAutocomplete = (item: AcItem) => {
    const trigger = ac?.trigger;
    if (!trigger) return;
    const result = applyAutocomplete(text, trigger, item.value);
    updateText(result.text);
    setAc(null);
    requestAnimationFrame(() => {
      const el = taRef.current;
      if (el) {
        el.focus();
        el.selectionStart = el.selectionEnd = result.caret;
      }
    });
  };

  // Auto-grow the textarea to fit its content up to a max height, then scroll —
  // so a long message is fully visible instead of trapped in one scrolling row.
  useEffect(() => {
    const el = taRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 220)}px`;
  }, [text]);

  // Restore the persisted draft/attachments when the session changes.
  useEffect(() => {
    setText(draftStore.get(storageKey) ?? "");
    setContext(composerContextStore.get(storageKey) ?? null);
    setSendMode(sendModeStore.get(storageKey) ?? "queue");
  }, [storageKey]);

  useEffect(() => {
    if (!intent || intent.storageKey !== storageKey || appliedComposerIntents.has(intent)) return;
    appliedComposerIntents.add(intent);
    if (intent.mode === "dequeue") {
      const draft = draftStore.get(storageKey) ?? "";
      updateText(draft ? draft + "\n\n" + intent.value : intent.value);
      requestAnimationFrame(() => {
        const input = taRef.current;
        input?.focus();
        if (input) input.setSelectionRange(input.value.length, input.value.length);
      });
      return;
    }
    const next = { mode: intent.mode, value: intent.value };
    composerContextStore.set(storageKey, next);
    setContext(next);
    if (intent.mode === "reuse") {
      const existing = draftStore.get(storageKey)?.trim();
      updateText(existing ? `${existing}\n\n${intent.value}` : intent.value);
    }
    requestAnimationFrame(() => taRef.current?.focus());
  }, [intent, storageKey]);

  const updateText = (value: string) => {
    setText(value);
    if (value) draftStore.set(storageKey, value);
    else draftStore.delete(storageKey);
  };
  const updateAttachments = (fn: (attachments: Attachment[]) => Attachment[]) => setComposerAttachments(storageKey, fn);

  const [voiceActive,setVoiceActive] = useState(false);
  const mic = useRef<ReturnType<typeof mountVoicePanel> | null>(null);
  const voicePanel = useRef<HTMLDivElement>(null);
  const voiceButton = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => { if (!active) mic.current?.cancel(); }, [active]);
  const send = () => {
    if (mic.current?.busy) return;
    if (authenticationRequired || attachmentPending || isChatSessionModelChanging(agentId)) return;
    const texts = attachments.filter((a) => a.kind === "text").map((a) => a.text);
    const images = attachments.flatMap(a => a.kind === "image"
      ? [{ type: "image/*", imageNumber: a.imageNumber, path: a.path }] : []);
    const pastedFiles = attachments.flatMap(attachment => attachment.kind === "pasted-file" && attachment.state === "ready"
      ? [formatDroppedPathForTerminal(attachment.path)] : []);
    const pastedText = pastedFiles.length
      ? `${localize("아래 UTF-8 파일에서 붙여넣은 원문을 읽어 주세요.", "Read the original pasted text in the UTF-8 file(s) below.")}\n${pastedFiles.join("\n")}`
      : "";
    const request = [remoteAttachmentMessage(text.trim(), images), ...texts, pastedText].filter(Boolean).join("\n").trim();
    if (!request) return;
    const value = context?.mode === "quote" ? `${context.value.split(/\r?\n/).map(line => `> ${line}`).join("\n")}\n\n${request}` : request;
    if (!onSend(taskMode && tool === 'codex' && !value.startsWith('/') ? taskDelegationRequest(value) : value, effectiveSendMode, value)) return;
    updateText("");
    updateAttachments(() => []);
    setContext(null); composerContextStore.delete(storageKey);
  };

  const insertAtCursor = (snippet: string) => {
    const input = taRef.current;
    if (!input || !snippet) return;
    const next = insertChatSnippet(input.value, input.selectionEnd, snippet);
    input.value = next.text;
    updateText(next.text);
    input.focus();
    input.setSelectionRange(next.caret, next.caret);
    setAc(null);
  };

  // Reserve tags synchronously. Image saves and thumbnails may finish out of order,
  // after a removal or after the draft has moved to a bound conversation.
  const attachPaths = (paths: (string | Promise<string | null>)[]) => {
    let number = lastImageNumber(draftStore.get(storageKey) ?? "", attachmentSnapshot());
    const snippets = paths.map(source => {
      if (typeof source === "string" && !/\.(?:png|jpe?g|gif|webp|bmp)$/i.test(source)) return formatDroppedPathForTerminal(source);
      const pending: ImageAttachment = { kind: "image", imageNumber: ++number, path: "", dataUrl: "" };
      updateAttachments(items => [...items, pending]);
      const replace = (item: ImageAttachment, next: ImageAttachment) => {
        for (const [key, items] of attachStore) {
          if (!items.includes(item)) continue;
          setComposerAttachments(key, current => current.map(value => value === item ? next : value));
          return true;
        }
        return false;
      };
      void Promise.resolve(source).then(async path => {
        if (!path) throw new Error("No clipboard image");
        const ready = { ...pending, path };
        if (!replace(pending, ready)) return;
        const result = await invoke<{ dataUrl?: string } | string | null>("read_image_data_url", { path }).catch(() => null);
        const dataUrl = typeof result === "string" ? result : result?.dataUrl;
        if (dataUrl) replace(ready, { ...ready, dataUrl });
      }).catch(() => replace(pending, { ...pending, failed: true }));
      return remoteImageTag(pending.imageNumber);
    });
    insertAtCursor(snippets.filter(Boolean).join(" "));
  };

  const attachFiles = async () => {
    setAttaching(true); setAttachmentError("");
    try {
      const selection = await openDialog({ multiple: true });
      const paths = typeof selection === "string" ? [selection] : selection || [];
      attachPaths(paths);
    } catch { setAttachmentError(localize("파일을 선택하지 못했습니다. 다시 시도해 주세요.", "Could not select files. Please try again.")); }
    finally { setAttaching(false); }
  };

  // Keep short text inline and save large clipboard strings before PTY submission.
  const onPaste = (e: ClipboardEvent<HTMLTextAreaElement>) => {
    const gifs = pastedGifFiles(e.clipboardData);
    if (gifs.length) {
      e.preventDefault();
      setAttachmentError("");
      const bridge = electronBridge();
      attachPaths(gifs.map(file => {
        // Files copied from Explorer have a real path. Keep it even when
        // the WebView also offers a flattened PNG representation.
        try {
          const path = bridge?.getPathForFile(file);
          if (path && /\.gif$/i.test(path)) return path;
        } catch { /* Browser-provided GIF bytes are still available. */ }
        return readGifFile(file).then(gifBytes => invoke<string | null>("save_clipboard_image", { gifBytes }));
      }));
      return;
    }
    const items = e.clipboardData?.items;
    const hasImage = items && Array.from(items).some((it) => it.type.startsWith("image/"));
    if (hasImage) {
      e.preventDefault();
      setAttachmentError("");
      const expectsGif = /<img\b[^>]*\bsrc=["'][^"']*\.gif(?:[?#"'])/i.test(e.clipboardData.getData("text/html"));
      attachPaths([invoke<string | null>("save_clipboard_image").then(path => {
        if (expectsGif && path?.endsWith(".png")) setAttachmentError(localize(
          "정지 PNG만 복사됐습니다. 애니메이션을 보내려면 원본 GIF를 끌어 놓거나 +로 첨부하세요.",
          "Only a still PNG was copied. Drop the original GIF or attach it with + to send the animation."));
        return path;
      })]);
      return;
    }
    const pasted = e.clipboardData?.getData("text") ?? "";
    if (canAttachLocalText && shouldAttachPastedText(pasted)) {
      e.preventDefault();
      storePastedTextFile(storageKey, pasted);
      return;
    }
    const lines = pasted.split(/\r?\n/).length;
    if (pasted.length > PASTE_COLLAPSE_CHARS || lines > PASTE_COLLAPSE_LINES) {
      e.preventDefault();
      updateAttachments((a) => [...a, { kind: "text", text: pasted }]);
    }
    // else: let the small paste insert inline.
  };

  useImperativeHandle(dropFiles, () => (data: DataTransfer) => {
    const bridge = electronBridge();
    const paths = extractDroppedFilePaths(data, bridge ? file => bridge.getPathForFile(file) : undefined);
    if (paths.length) attachPaths(paths);
    else attachPaths(pastedGifFiles(data).map(file => readGifFile(file).then(gifBytes =>
      invoke<string | null>("save_clipboard_image", { gifBytes }))));
  });

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.nativeEvent.isComposing || e.nativeEvent.keyCode === 229) return;
    // Autocomplete popup takes priority over the send/newline keys.
    if (ac) {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        setAc({ ...ac, index: (ac.index + 1) % ac.items.length });
        return;
      }
      if (e.key === "ArrowUp") {
        e.preventDefault();
        setAc({ ...ac, index: (ac.index - 1 + ac.items.length) % ac.items.length });
        return;
      }
      if (!e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey && (e.key === "Enter" || e.key === "Tab")) {
        e.preventDefault();
        acceptAutocomplete(ac.items[ac.index]);
        return;
      }
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        setAc(null);
        return;
      }
    }
    // Tab changes follow-up delivery without submitting or moving the caret.
    // Shift+Tab remains ordinary focus navigation; autocomplete has priority.
    if (e.key === "Tab" && !e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey && canChooseSendMode && (text.trim() || attachments.length)) {
      e.preventDefault();
      toggleSendMode();
      return;
    }
    // Esc-to-cancel is handled by a window listener in ChatView.
    if (e.key !== "Enter" || e.nativeEvent.isComposing || e.shiftKey) return;
    if (e.ctrlKey || e.metaKey) {
      // Ctrl/Cmd+Enter inserts a newline at the cursor (a textarea has no
      // default newline for this combo, so do it manually).
      e.preventDefault();
      const el = e.currentTarget;
      const start = el.selectionStart ?? text.length;
      const end = el.selectionEnd ?? text.length;
      const next = `${text.slice(0, start)}\n${text.slice(end)}`;
      updateText(next);
      requestAnimationFrame(() => {
        el.selectionStart = el.selectionEnd = start + 1;
      });
      return;
    }
    // Plain Enter sends.
    e.preventDefault();
    send();
  };

  const canSend = !voiceActive && !authenticationRequired && !modelChanging && !attachmentPending && Boolean(text.trim() || attachments.length);
  const supportsSteering = tool === "codex" || tool === "claude";
  const canChooseSendMode = supportsSteering && !forceQueue && !modelChanging;
  const effectiveSendMode = canChooseSendMode ? sendMode : "queue";
  const modeLabel = effectiveSendMode === "now"
    ? busy ? localize("중간 지시", "Steer current work") : localize("지금 전송", "Send now")
    : busy ? localize("완료 후 예약", "After completion") : localize("순서대로 전송", "Send in order");
  const sendLabel = effectiveSendMode === "now" && busy ? localize("진행 중인 작업에 지시 전달", "Send instructions to current work")
    : busy ? localize("대기열에 예약", "Queue message") : localize("메시지 전송", "Send message");
  const toggleSendMode = () => {
    if (!canChooseSendMode) return;
    const next = sendMode === "now" ? "queue" : "now";
    sendModeStore.set(storageKey, next);
    setSendMode(next);
  };
  useEffect(() => {
    function takeDraft() {
      const message = voiceDrafts.get(agentId);
      if (!active || !message) return;
      voiceDrafts.delete(agentId);
      const draft = draftStore.get(storageKey);
      updateText(draft ? draft + '\n\n' + message : message);
      taRef.current?.focus();
    }
    takeDraft();
    window.addEventListener('acedia:voice-pending', takeDraft);
    return () => window.removeEventListener('acedia:voice-pending', takeDraft);
  }, [storageKey, agentId, active]);
  useLayoutEffect(() => {
    const input = taRef.current;
    if (!input || !voicePanel.current || !voiceButton.current) return;
    const control = mountVoicePanel({
      input, root: voicePanel.current, button: voiceButton.current,
      workerUrl:new URL("./voice/dictation-worker.js", document.baseURI).href,
      insert:insertAtCursor, changed:setVoiceActive,
      transcribe: payload => invoke('voice_transcribe',{id:agentId,...payload}),
      peers: () => invoke('voice_sessions',{id:agentId}),
      draft: async (id, message, current) => {
        const detail = { id, source:agentId, open:undefined as undefined | ((commit: () => boolean) => Promise<void>) };
        window.dispatchEvent(new CustomEvent('acedia:voice-target',{detail}));
        let staged = false;
        await detail.open?.(() => {
          if (!current()) return false;
          const previous = voiceDrafts.get(id);
          voiceDrafts.set(id, previous ? previous + '\n\n' + message : message);
          window.dispatchEvent(new Event('acedia:voice-pending'));
          staged = true;
          return true;
        });
        return staged;
      },
    });
    mic.current = control;
    const observer = new ResizeObserver(() => {
      if (control.busy && !input.getClientRects().length) control.cancel();
    });
    observer.observe(input);
    return () => { observer.disconnect(); control.destroy(); mic.current = null; };
  }, [storageKey, authenticationRequired, agentId]);
  const contextName = projectName || folder?.split(/[\\/]/).filter(Boolean).pop();

  return (
    <div className="chat-composer-area">
      {contextName && <div className="chat-composer-context"><span title={folder}><ChatIcon name="folder" />{contextName}</span>{connectionLabel && <><span aria-hidden="true">·</span><span><ChatIcon name="computer" />{connectionLabel}</span></>}</div>}
      <div ref={voicePanel} hidden />
      <div className="chat-composer">
      {context && <div className="chat-composer-reference">
        <ChatIcon name={context.mode === "quote" ? "quote" : "edit"} />
        <span><strong>{context.mode === "quote" ? localize("답변 인용", "Quoted response") : localize("수정해서 다시 요청 · 새 메시지로 전송", "Edit and send again · sends a new message")}</strong><span className="chat-composer-reference-text" title={context.value}>{context.value}</span></span>
        <button type="button" className="chat-copy-button chat-reference-clear" onClick={() => { setContext(null); composerContextStore.delete(storageKey); }} title={localize("인용·다시 요청 취소", "Remove quote or reused request")} aria-label={localize("인용·다시 요청 취소", "Remove quote or reused request")}><ChatIcon name="close" /></button>
      </div>}
      {attachments.length > 0 && (
        <div className="chat-attachments">
          {attachments.map((a, i) =>
            a.kind === "image" ? (
              <div key={`img-${a.imageNumber}`} className="chat-attachment" title={a.path}>
                {/\.(gif|png)$/i.test(a.path) && <span className="chat-image-format">{a.path.slice(-3).toUpperCase()}</span>}
                {a.dataUrl ? (
                  <img src={a.dataUrl} alt={localize("첨부 이미지", "Attached image")} />
                ) : (
                  <span className="chat-attachment-file">{a.failed ? "⚠" : a.path ? "🖼" : "…"}</span>
                )}
                <button type="button" className="chat-image-tag" title={localize("커서 위치에 이미지 태그 삽입", "Insert image tag at cursor")}
                  onMouseDown={event => event.preventDefault()} onClick={() => insertAtCursor(remoteImageTag(a.imageNumber))}>
                  {remoteImageTag(a.imageNumber)}
                </button>
                <button
                  type="button"
                  className="chat-attachment-remove"
                  title={localize("첨부 제거", "Remove attachment")}
                  onClick={() => {
                    updateText(replaceRemoteImageTags(text, (tag, number) => number === a.imageNumber ? "" : tag));
                    updateAttachments(arr => arr.filter(item => item !== a));
                  }}
                >
                  ×
                </button>
              </div>
            ) : a.kind === "pasted-file" ? (
              <div key={`file-${i}`} className="chat-attachment-textchip" title={a.state === "ready" ? a.path : undefined}>
                <span className="chat-attachment-texticon">📄</span>
                {a.state === "saving" ? localize("TXT 저장 중", "Saving TXT")
                  : a.state === "failed" ? localize("TXT 저장 실패 (최대 8MB)", "Could not save TXT (8 MB limit)")
                  : localize(`TXT 첨부 · ${a.characters.toLocaleString()}자`, `TXT attached · ${a.characters.toLocaleString()} characters`)}
                {a.state === "failed" && <button type="button" className="chat-attachment-textremove" title={localize("다시 저장", "Retry saving")}
                  aria-label={localize("다시 저장", "Retry saving")} onClick={() => storePastedTextFile(storageKey, a.text, a)}>↻</button>}
                <button type="button" className="chat-attachment-textremove" title={localize("첨부 제거", "Remove attachment")}
                  onClick={() => updateAttachments(arr => arr.filter(item => item !== a))}>×</button>
              </div>
            ) : (
              <div
                key={`txt-${i}`}
                className="chat-attachment-textchip"
                title={a.text.slice(0, 2000)}
              >
                <span className="chat-attachment-texticon">📄</span>
                {localize(`붙여넣은 텍스트 · ${a.text.length.toLocaleString()}자`, `Pasted text · ${a.text.length.toLocaleString()} characters`)}
                <button
                  type="button"
                  className="chat-attachment-textremove"
                  title={localize("첨부 제거", "Remove attachment")}
                  onClick={() => updateAttachments((arr) => arr.filter((_, j) => j !== i))}
                >
                  ×
                </button>
              </div>
            )
          )}
        </div>
      )}
      {ac && (
        <div className="chat-ac">
          {ac.items.map((item, i) => (
            <button
              type="button"
              key={item.value}
              className={`chat-ac-item ${i === ac.index ? "on" : ""}`}
              onMouseDown={(e) => {
                e.preventDefault();
                acceptAutocomplete(item);
              }}
            >
              <span className="chat-ac-label">{item.label}</span>
              {item.desc && <span className="chat-ac-desc">{item.desc}</span>}
            </button>
          ))}
        </div>
      )}
      <div className="chat-composer-row">
        <textarea
          ref={taRef}
          className="chat-composer-input"
          aria-label={localize("메시지 입력", "Message input")}
          value={text}
          onChange={(e) => {
            updateText(e.target.value);
            refreshAutocomplete(e.target.value, e.target.selectionStart ?? e.target.value.length);
          }}
          onKeyDown={onKeyDown}
          onBlur={() => window.setTimeout(() => setAc(null), 120)}
          onPaste={onPaste}
          placeholder={
            authenticationRequired ? localize('로그인 필요 · 터미널에서 /login을 실행하세요', 'Sign-in required · run /login in the terminal') : waitingForAnswer ? localize('답변 대기 중 · 새 메시지는 예약됩니다', 'Waiting for an answer · new messages will be queued') : busy
              ? effectiveSendMode === "now" ? localize("진행 중인 작업에 추가 지시를 보내세요", "Add instructions to the current work") : localize("작업이 끝난 후 보낼 메시지를 작성하세요", "Write a message to send after completion")
              : localize("이어서 이야기해 보세요…", "Continue the conversation…")
          }
          rows={1}
        />
      </div>
      <div className="chat-composer-toolbar">
        {tool === 'codex' && modelEditingSupported && <><button type="button" className="chat-task-control" aria-pressed={taskMode} onClick={() => setTaskMode(value => !value)} title="A가 계획하고 독립된 하위 세션이 실행합니다">작업 분담 {taskMode ? '켜짐' : '꺼짐'}</button><TaskFlowButton ownerId={agentId}/></>}
        <button type="button" className="chat-composer-attach" title={localize("파일 또는 이미지 첨부", "Attach files or images")} aria-label={localize("파일 또는 이미지 첨부", "Attach files or images")} disabled={attaching} onClick={() => { void attachFiles(); }}><ChatIcon name="plus" /></button>
        {modelEditingSupported && (tool === "codex" || tool === "claude")
          ? <ChatModelPicker agentId={agentId} provider={tool} active={active} busy={modelBusy} sessionId={sessionId} settingsKey={modelSettingsKey} />
          : <span className="chat-composer-provider">{assistantLabel(tool)}</span>}
        <div className="chat-composer-controls">
        {supportsSteering && <button type="button" className="chat-send-mode" data-send-mode={effectiveSendMode}
          disabled={!canChooseSendMode} onClick={toggleSendMode}
          title={canChooseSendMode ? localize("Tab 또는 클릭으로 전송 방식 변경", "Press Tab or click to change delivery") : localize("현재 상태에서는 메시지를 대기열에 예약합니다", "Messages will be queued in the current state")}
          aria-label={localize(`전송 방식: ${modeLabel}`, `Delivery: ${modeLabel}`)}>
          <ChatIcon name={effectiveSendMode === "queue" ? "queue" : "send"} /><span aria-live="polite">{modeLabel}</span><kbd>Tab</kbd>
        </button>}
        <button type="button" ref={voiceButton} className="chat-composer-attach voice-mic"
          aria-pressed={voiceActive} disabled={authenticationRequired} onMouseDown={e => e.preventDefault()} onClick={() => void mic.current?.toggle()}>
          <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><rect x="9" y="2" width="6" height="13" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v4M8 22h8"/></svg>
        </button>
        <button type="button" className="av-options" disabled={voiceActive || authenticationRequired} title="음성 입력 설정" aria-label="음성 입력 설정" onClick={() => mic.current?.configure()}>⌄</button>
        {onInterrupt && <button type="button" className="chat-composer-stop" onClick={onInterrupt} title={localize("진행 중단 (Esc)", "Stop progress (Esc)")} aria-label={localize("진행 중단", "Stop progress")}><ChatIcon name="stop" /></button>}
        <button
          type="button"
          className="chat-composer-send"
          onClick={send}
          disabled={!canSend}
          aria-label={sendLabel} title={sendLabel}
        >
          <ChatIcon name={busy && effectiveSendMode === "queue" ? "queue" : "send"} />
        </button>
        </div>
      </div>
      {attachments.some(a => a.kind === "image" && a.failed) && <div className="chat-composer-error" role="alert">
        {localize("이미지를 저장하지 못했습니다. 해당 첨부를 제거하고 다시 붙여넣어 주세요.", "Could not save the image. Remove it and paste again.")}
      </div>}
      {attachmentError && <div className="chat-composer-error" role="alert">{attachmentError}</div>}
      {modelChanging && <div className="chat-model-notice" role="status">{localize("모델을 적용하고 있습니다. 작성한 메시지는 유지됩니다.", "Applying model settings. Your draft is kept.")}</div>}
      </div>
      <div className="chat-composer-hint">{busy && effectiveSendMode === "queue" ? localize("Enter 예약", "Enter to queue") : localize("Enter 전송", "Enter to send")}<span aria-hidden="true">·</span>{localize("Shift + Enter 줄바꿈", "Shift + Enter for a new line")}{supportsSteering && <><span aria-hidden="true">·</span><span>{localize("Tab 방식 변경 · Shift+Tab 도구 이동", "Tab delivery · Shift+Tab focus")}</span></>}<span aria-hidden="true">·</span>{localize("/명령  @파일", "/commands  @files")}</div>
    </div>
  );
}
