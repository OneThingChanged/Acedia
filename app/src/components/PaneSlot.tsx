import { gifReference } from "../../electron/shared/gif-reference.mjs";
import { canAutoFocusTerminal } from "../lib/workspaceFocus";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { invoke } from "../platform/runtime";
import { electronBridge, isElectronRuntime } from "../platform/electronBridge";
import type {
  SpawnTerminalResult,
  TerminalReplay,
} from "../platform/ipcContract";
import { toolForId, toolSupportsChat } from "../types";
import { readTerminalScreen } from "../lib/terminalStartupPrompt";
import { buildSpawnArgs } from "../lib/spawn";
import { resolveSessionSettings } from "../lib/sessionHierarchy";
import { subscribeTerminalSettings } from "../lib/terminalSettings";
import type {
  Agent,
  AgentStatus,
  DragState,
  DropTargetState,
  DropZone,
  LeafNode,
  Path,
  Project,
  SessionResumeContext,
  TerminalEntry,
} from "../types";
import type { AppThemeId } from "../lib/appTheme";
import { activeAgentInLeaf, pathEq } from "../lib/layout";
import { SessionServerButton } from "./SessionServerButton";
import { ChatModelPicker } from "./ChatModelPicker";
import { SessionAccountIndicator } from "./SessionAccountIndicator";
import { SessionNotificationButton } from "./SessionNotificationButton";
import { SessionToolbarIcon } from "./SessionToolbarIcon";
import { SessionNoteButton, SessionNotePanel } from './SessionNotes';
import { registerSessionNotesOpener } from '../lib/sessionNotes';
import {
  docFileExtension,
  docTabBasename,
  isBrowserTabId,
  isDocTabId,
  parseBrowserTabId,
  parseDocTabId,
} from "../lib/docTabs";
import {
  isGitHistoryTabId,
  parseGitHistoryTabId,
  gitHistoryTabTitle,
} from "../lib/gitHistoryTabs";
import { DocViewer } from "./DocViewer";
import { EmbeddedDocumentBrowser } from "./EmbeddedDocumentBrowser";
import { GitHistoryView } from "./GitHistoryView";
import { SubagentMonitor } from "./SubagentMonitor";
import { ChatView } from "./ChatView";
import { CapacityRetryNotice } from "./CapacityRetryNotice";
import { SessionDeliveryNotice } from './SessionDeliveryNotice';
import { TerminalContextMenu } from "./Menus";
import { ImageContextMenu } from "./ImageContextMenu";
import { copyImagePath } from "../lib/imageActions";
import { isChatImagePath } from "../lib/chatPaths";
import {
  clampTerminalFontSize,
  computeDropZone,
  createEntry,
  findTerminalLinkAtMouseEvent,
  installImeCompositionPreview,
  openTerminalUrl,
  saveTerminalFontSize,
  scrollTerminalLinesImmediately,
  type TerminalMouseLink,
} from "../lib/terminal";
import { loadScrollback } from "../lib/scrollback";
import {
  extractDroppedFilePaths,
  formatDroppedPathForTerminal,
  hasExternalFiles,
} from "../lib/fileDrop";
import {
  beginTerminalSync,
  completeTerminalSync,
} from "../lib/terminalDelivery";
import { useAppLanguage } from "../lib/appLanguage";

function sameTerminalLink(a: TerminalMouseLink | null, b: TerminalMouseLink | null) {
  return !!a && !!b && a.kind === b.kind && a.text === b.text;
}

type PendingTabDrag = {
  agentId: string;
  pointerId: number;
  x: number;
  y: number;
  dragging: boolean;
};

export type RenderCtx = {
  agents: Agent[];
  projects: Project[];
  theme: AppThemeId;
  sessionPins: Record<string, string> | null;
  activePath: Path | null;
  dragState: DragState | null;
  dropTarget: DropTargetState | null;
  termsRef: React.MutableRefObject<Map<string, TerminalEntry>>;
  setAgentStatus: (id: string, status: AgentStatus) => void;
  setAgentSessionId: import("../lib/claudeRouting").SetSessionIdentity;
  onSessionLaunch?: (id: string, folder: string | null, remoteFolder?: string | null, resumeContext?: SessionResumeContext) => void;
  setActivePath: (path: Path | null) => void;
  onCloseTab: (path: Path, agentId: string) => void;
  onSelectTab: (path: Path, agentId: string) => void;
  onResizeAt: (path: Path, sizes: number[]) => void;
  onDragStart: (fromAgentId: string) => void;
  onDragEnd: () => void;
  onDropTargetChange: (t: DropTargetState | null) => void;
  onDrop: (from: string, target: string, zone: DropZone) => void;
  onTabContextMenu: (path: Path, agentId: string, x: number, y: number) => void;
  chatModeAgents: Set<string>;
  onToggleChat: (agentId: string) => void;
  onRecoverSession?: (agentId: string) => Promise<void>;
  getDocumentOwner: (docId: string) => string | null;
  fallbackDocumentAgentId: string | null;
  onOpenBrowser: (path: Path, ownerAgentId: string | null) => void;
  onOpenMarkdownPath: (
    agentId: string,
    path: string,
    external?: boolean
  ) => void;
  onOpenImagePath: (agentId: string, path: string, reveal?: boolean) => void;
  onOpenFolderPath: (agentId: string, path: string) => void;
  onOpenTerminalPath: (agentId: string, path: string, reveal?: boolean) => void;
};

export function PaneSlot({
  leaf,
  path,
  ctx,
}: {
  leaf: LeafNode;
  path: Path;
  ctx: RenderCtx;
}) {
  const { text } = useAppLanguage();
  const bodyRef = useRef<HTMLDivElement>(null);
  const pendingTabDragRef = useRef<PendingTabDrag | null>(null);
  const suppressNextTabClickRef = useRef(false);
  const [workersOpen, setWorkersOpen] = useState(false);
  const [noteOwnerId, setNoteOwnerId] = useState<string | null>(null);
  const [recoveryOpen, setRecoveryOpen] = useState(false);
  const [recovering, setRecovering] = useState(false);
  const [recoveryError, setRecoveryError] = useState("");
  const [termMenu, setTermMenu] = useState<{
    x: number;
    y: number;
    hasSelection: boolean;
  } | null>(null);
  const [imageMenu, setImageMenu] = useState<{ x: number; y: number; path: string } | null>(null);
  const active = pathEq(path, ctx.activePath);
  const activePaneRef = useRef(active);
  activePaneRef.current = active;
  useEffect(() => registerSessionNotesOpener(id => {
    if (!activePaneRef.current) return false;
    setWorkersOpen(false); setNoteOwnerId(id); return true;
  }), []);
  const activeTabId = activeAgentInLeaf(leaf);
  const activeBrowserTabId =
    activeTabId && isBrowserTabId(activeTabId) ? activeTabId : null;
  const activeDocId =
    activeTabId && isDocTabId(activeTabId) && !activeBrowserTabId
      ? activeTabId
      : null;
  const activeGitHistoryId =
    activeTabId && isGitHistoryTabId(activeTabId) ? activeTabId : null;
  const activeAgentId =
    activeDocId || activeGitHistoryId || activeBrowserTabId
      ? null
      : activeTabId;
  const paneSessionAgentId =
    activeAgentId ??
    leaf.tabs.find(
      (tabId) => !isDocTabId(tabId) && !isGitHistoryTabId(tabId)
    ) ??
    ctx.fallbackDocumentAgentId;
  // A document tab can coexist with one or more session tabs in the same
  // leaf. Use the first real session as the browser/MCP owner so an HTML tab
  // opened from a terminal remains associated with that agent.
  const documentBrowserAgentId = activeDocId
    ? ctx.getDocumentOwner(activeDocId) ??
      leaf.tabs.find((tabId) => !isDocTabId(tabId) && !isGitHistoryTabId(tabId)) ??
      ctx.fallbackDocumentAgentId
    : null;
  const activeAgent = activeAgentId
    ? ctx.agents.find((a) => a.id === activeAgentId) ?? null
    : null;
  useEffect(() => { setRecoveryOpen(false); setRecoveryError(""); setImageMenu(null); setTermMenu(null); }, [activeAgentId]);
  // Chat vs terminal view is a per-session preference held in App, so the
  // toggle, tab context menu, and re-opening a session all stay in sync.
  const chatMode = activeAgentId ? ctx.chatModeAgents.has(activeAgentId) : false;
  const noteOwner = ctx.agents.find(agent => agent.id === noteOwnerId) ?? null;
  useEffect(() => { setNoteOwnerId(previous => previous ? activeAgentId : null); }, [activeAgentId]);
  const { termsRef, setAgentStatus, setAgentSessionId } = ctx;
  const readChatTerminalScreen = useCallback(() => {
    const entry = activeAgentId ? termsRef.current.get(activeAgentId) : null;
    return entry?.opened ? readTerminalScreen(entry.term) : "";
  }, [activeAgentId, termsRef]);

  // When the terminal becomes visible again (chat/doc → terminal), xterm's
  // viewport can end up at the top after the re-show/refit — snap it back to
  // the bottom (latest output), which is what a terminal should show.
  useEffect(() => {
    if (chatMode || activeDocId || !activeAgentId) return;
    const entry = termsRef.current.get(activeAgentId);
    if (!entry) return;
    const scroll = () => {
      try {
        entry.term.scrollToBottom();
      } catch {
        /* terminal disposed */
      }
    };
    const raf = requestAnimationFrame(scroll);
    const timer = window.setTimeout(scroll, 60);
    return () => {
      cancelAnimationFrame(raf);
      window.clearTimeout(timer);
    };
  }, [chatMode, activeDocId, activeAgentId, termsRef]);

  // Latest-agent ref read inside the spawn effect; lets that effect depend
  // only on agent.id (not on status, which flips often).
  const activeAgentRef = useRef<Agent | null>(activeAgent);
  const latestContextRef = useRef(ctx);
  latestContextRef.current = ctx;
  useEffect(() => {
    activeAgentRef.current = activeAgent;
  }, [activeAgent]);

  useEffect(() => {
    const container = bodyRef.current;
    if (!container || !activeAgent || activeAgent.deferredStart) return;
    const agentId = activeAgent.id;

    let entry = termsRef.current.get(agentId);
    let freshlyCreated = false;
    if (!entry) {
      entry = createEntry(
        agentId,
        ctx.onOpenMarkdownPath,
        ctx.onOpenImagePath,
        ctx.onOpenFolderPath,
        ctx.onOpenTerminalPath,
        {
          normalizeSshCursorKeys: !!activeAgent.sshHostId,
        }
      );
      termsRef.current.set(agentId, entry);
      freshlyCreated = true;
    }

    if (
      container.firstChild !== entry.el ||
      container.childNodes.length !== 1
    ) {
      container.replaceChildren(entry.el);
    }
    if (!entry.opened) {
      entry.term.open(entry.el);
      entry.opened = true;
      if (freshlyCreated && !isElectronRuntime()) {
        const saved = loadScrollback(agentId);
        if (saved) {
          entry.term.write(saved);
          entry.term.write(
            "\r\n\x1b[2m--- restored from previous session ---\x1b[0m\r\n"
          );
        }
      }
    }
    installImeCompositionPreview(entry);

    let lastCols = 0;
    let lastRows = 0;
    let debounceTimer: number | undefined;
    let disposed = false;
    let attachStarted = false;

    const restoreSavedScrollback = (target: TerminalEntry) => {
      if (
        target.restoredScrollback ||
        !target.restoreScrollbackOnAttach
      ) return;
      const saved = loadScrollback(agentId);
      if (saved) {
        target.term.write(saved);
        target.term.write(
          "\r\n\x1b[2m--- restored from previous session ---\x1b[0m\r\n"
        );
      }
      target.restoredScrollback = true;
      target.restoreScrollbackOnAttach = false;
    };

    const attachElectronView = async (
      target: TerminalEntry,
      cols: number,
      rows: number
    ) => {
      beginTerminalSync(target);
      let spawnResult: SpawnTerminalResult = { reattached: true };
      if (!target.spawned) {
        target.spawned = true;
        const cur = activeAgentRef.current;
        if (!cur || cur.id !== agentId) return;
        target.spawnPromise = (async () => {
          const { initCommand, ssh, cwd, launchOptions, initialPrompt, modelSettings, sessionInstructions, sessionReferenceFolders, resumeContext, codexPoolDefaultAccountId, claudeAccountId } = await buildSpawnArgs(
            cur,
            ctx.sessionPins,
            setAgentSessionId,
            { agents: latestContextRef.current.agents, projects: latestContextRef.current.projects }
          );
          const result = await invoke<SpawnTerminalResult>("spawn_pty", {
            id: agentId,
            shell: null,
            cwd,
            initCommand,
            launchOptions,
            modelSettings,
            sessionInstructions,
            sessionReferenceFolders,
            resumeContext,
            initialPrompt,
            aiToolId: cur.aiToolId,
            codexAccountId: cur.codexAccountId,
            codexPoolAccountId: cur.codexPoolAccountId,
            codexPoolDefaultAccountId,
            claudeAccountId,
            claudeAutoRoute: !ssh && cur.aiToolId === "claude" ? cur.claudeAutoRoute : undefined,
            ssh,
            cols,
            rows,
          });
          if (!result.reattached && !result.cancelled) latestContextRef.current.onSessionLaunch?.(agentId, cwd, ssh?.remoteFolder, resumeContext);
          return result;
        })();
      }
      if (target.spawnPromise) {
        const pendingSpawn = target.spawnPromise;
        spawnResult = await pendingSpawn;
        if (target.spawnPromise === pendingSpawn) target.spawnPromise = null;
        if (spawnResult.cancelled) {
          target.spawned = false;
          target.syncing = false;
          return;
        }
        target.restoreScrollbackOnAttach = !spawnResult.reattached;
      }
      if (disposed) return;

      restoreSavedScrollback(target);
      for (let attempt = 0; attempt < 3; attempt += 1) {
        const replay = await invoke<TerminalReplay>("attach_terminal", {
          id: agentId,
          afterSequence: target.lastSequence,
        });
        if (disposed) {
          await invoke("detach_terminal", { id: agentId }).catch(() => {});
          return;
        }
        target.attached = true;
        const result = completeTerminalSync(
          target,
          replay,
          (data) => target.term.write(data)
        );
        if (result !== "gap") {
          await invoke("resize_pty", { id: agentId, cols, rows }).catch(() => {});
          return;
        }
      }
      throw new Error(text("터미널 출력 동기화를 완료하지 못했습니다.", "Could not finish synchronizing terminal output."));
    };

    const apply = () => {
      const e = termsRef.current.get(agentId);
      if (!e) return;
      if (e.el.clientWidth === 0 || e.el.clientHeight === 0) return;
      try {
        e.fit.fit();
      } catch {
        return;
      }
      const { cols, rows } = e.term;
      if (cols < 2 || rows < 2) return;

      if (isElectronRuntime()) {
        if (!attachStarted) {
          attachStarted = true;
          lastCols = cols;
          lastRows = rows;
          void attachElectronView(e, cols, rows).catch((err) => {
            if (disposed) return;
            e.spawned = false;
            e.spawnPromise = null;
            e.attached = false;
            e.syncing = false;
            e.term.write(`\r\n\x1b[31mspawn/attach failed: ${err}\x1b[0m\r\n`);
            setAgentStatus(agentId, "exited");
          });
        } else if (
          e.attached &&
          (cols !== lastCols || rows !== lastRows)
        ) {
          lastCols = cols;
          lastRows = rows;
          invoke("resize_pty", { id: agentId, cols, rows }).catch(() => {});
        }
      } else if (!e.spawned) {
        e.spawned = true;
        lastCols = cols;
        lastRows = rows;
        const cur = activeAgentRef.current;
        if (!cur || cur.id !== agentId) return;
        if (cur.status === "idle") {
          setAgentStatus(agentId, "starting");
        }
        const spawn = async () => {
          const { initCommand, ssh, cwd, launchOptions, initialPrompt, modelSettings, sessionInstructions, sessionReferenceFolders, resumeContext, codexPoolDefaultAccountId, claudeAccountId } = await buildSpawnArgs(
            cur,
            ctx.sessionPins,
            setAgentSessionId,
            { agents: latestContextRef.current.agents, projects: latestContextRef.current.projects }
          );
          const result = await invoke<SpawnTerminalResult>("spawn_pty", {
            id: agentId,
            shell: null,
            cwd,
            initCommand,
            launchOptions,
            modelSettings,
            sessionInstructions,
            sessionReferenceFolders,
            resumeContext,
            initialPrompt,
            aiToolId: cur.aiToolId,
            codexAccountId: cur.codexAccountId,
            codexPoolAccountId: cur.codexPoolAccountId,
            codexPoolDefaultAccountId,
            claudeAccountId,
            claudeAutoRoute: !ssh && cur.aiToolId === "claude" ? cur.claudeAutoRoute : undefined,
            ssh,
            cols,
            rows,
          });
          if (!result.reattached && !result.cancelled) latestContextRef.current.onSessionLaunch?.(agentId, cwd, ssh?.remoteFolder, resumeContext);
        };
        void spawn().catch((err) => {
          e.term.write(`\r\n\x1b[31mspawn failed: ${err}\x1b[0m\r\n`);
          setAgentStatus(agentId, "exited");
        });
      } else if (cols !== lastCols || rows !== lastRows) {
        lastCols = cols;
        lastRows = rows;
        invoke("resize_pty", { id: agentId, cols, rows }).catch(() => {});
      }
    };

    const scheduleApply = () => {
      window.clearTimeout(debounceTimer);
      debounceTimer = window.setTimeout(apply, entry!.spawned ? 200 : 30);
    };

    const ro = new ResizeObserver(scheduleApply);
    ro.observe(entry.el);
    const stopSettingsSubscription = subscribeTerminalSettings(scheduleApply);
    scheduleApply();

    let pendingLinkClick: TerminalMouseLink | null = null;

    const stopTerminalMouseEvent = (event: MouseEvent) => {
      event.preventDefault();
      event.stopPropagation();
      event.stopImmediatePropagation();
    };

    const terminalLinkAt = (event: MouseEvent) => {
      const targetEntry = termsRef.current.get(agentId);
      if (!targetEntry) return null;
      return findTerminalLinkAtMouseEvent(targetEntry.term, event);
    };

    // Modified clicks can reveal HTML and images or open Markdown externally.
    const openTerminalLink = (link: TerminalMouseLink, external: boolean) => {
      const targetEntry = termsRef.current.get(agentId);
      targetEntry?.term.clearSelection();
      switch (link.kind) {
        case "url":
          openTerminalUrl(link.text);
          break;
        case "markdown":
          ctx.onOpenMarkdownPath(agentId, link.text, external);
          break;
        case "image":
          ctx.onOpenImagePath(agentId, link.text, external);
          break;
        case "folder":
          ctx.onOpenFolderPath(agentId, link.text);
          break;
        case "terminal":
          ctx.onOpenTerminalPath(agentId, link.text, external);
          break;
      }
    };

    const linkMouseDownHandler = (event: MouseEvent) => {
      if (event.button !== 0 || event.detail > 1 || event.shiftKey) {
        pendingLinkClick = null;
        return;
      }
      const link = terminalLinkAt(event);
      if (!link) {
        pendingLinkClick = null;
        return;
      }
      pendingLinkClick = link;
      termsRef.current.get(agentId)?.term.clearSelection();
      stopTerminalMouseEvent(event);
    };

    const linkMouseUpHandler = (event: MouseEvent) => {
      if (!pendingLinkClick) return;
      const pending = pendingLinkClick;
      pendingLinkClick = null;
      stopTerminalMouseEvent(event);
      if (sameTerminalLink(terminalLinkAt(event), pending)) {
        openTerminalLink(pending, event.ctrlKey || event.metaKey);
      }
    };

    const linkClickHandler = (event: MouseEvent) => {
      if (terminalLinkAt(event)) {
        stopTerminalMouseEvent(event);
      }
    };

    container.addEventListener("mousedown", linkMouseDownHandler, {
      capture: true,
    });
    container.addEventListener("mouseup", linkMouseUpHandler, {
      capture: true,
    });
    container.addEventListener("click", linkClickHandler, {
      capture: true,
    });

    const wheelHandler = (e: WheelEvent) => {
      const targetEntry = termsRef.current.get(agentId);
      if (!targetEntry) return;
      if (e.ctrlKey) {
        e.preventDefault();
        e.stopPropagation();
        const current = clampTerminalFontSize(
          targetEntry.term.options.fontSize ?? 13
        );
        const next = clampTerminalFontSize(current + (e.deltaY < 0 ? 1 : -1));
        if (next === current) return;
        saveTerminalFontSize(next);
        return;
      }
      if (targetEntry.term.buffer.active.type === "alternate") {
        // Fullscreen TUIs (claude/codex) draw into xterm's alternate buffer,
        // which has no real terminal scrollback. Running xterm's own wheel path
        // here can expose blank rows that snap back on the next repaint, so we
        // never scroll the viewport; we drive the TUI's own scroll instead.
        e.preventDefault();
        e.stopPropagation();
        const repeats = e.shiftKey ? 3 : 1;
        let data: string;
        if (targetEntry.term.modes.mouseTrackingMode !== "none") {
          // The TUI is reporting mouse events — forward native wheel events so
          // it scrolls its own transcript exactly like a standard terminal
          // (Windows Terminal, iTerm, …). Some TUIs bind scroll to the wheel
          // rather than the PageUp/PageDown keys, so this is more reliable.
          const rect = container.getBoundingClientRect();
          const cols = Math.max(1, targetEntry.term.cols);
          const rows = Math.max(1, targetEntry.term.rows);
          const col = Math.min(
            cols,
            Math.max(
              1,
              Math.ceil(((e.clientX - rect.left) / rect.width) * cols)
            )
          );
          const row = Math.min(
            rows,
            Math.max(
              1,
              Math.ceil(((e.clientY - rect.top) / rect.height) * rows)
            )
          );
          const button = e.deltaY < 0 ? 64 : 65; // SGR wheel up / down
          data = `\x1b[<${button};${col};${row}M`.repeat(repeats);
        } else {
          // No mouse reporting — fall back to paging the transcript/list via
          // PageUp/PageDown keys.
          data = (e.deltaY < 0 ? "\x1b[5~" : "\x1b[6~").repeat(repeats);
        }
        invoke("write_pty", { id: agentId, data }).catch(() => {});
        return;
      }
      e.preventDefault();
      e.stopPropagation();
      const dir = e.deltaY > 0 ? 1 : -1;
      const magnitude = e.shiftKey ? 10 : 3;
      scrollTerminalLinesImmediately(targetEntry.term, dir * magnitude);
    };
    container.addEventListener("wheel", wheelHandler, {
      passive: false,
      capture: true,
    });

    return () => {
      disposed = true;
      entry!.attached = false;
      if (isElectronRuntime() && attachStarted) {
        beginTerminalSync(entry!);
        invoke("detach_terminal", { id: agentId }).catch(() => {});
      }
      ro.disconnect();
      stopSettingsSubscription();
      window.clearTimeout(debounceTimer);
      container.removeEventListener("mousedown", linkMouseDownHandler, {
        capture: true,
      } as EventListenerOptions);
      container.removeEventListener("mouseup", linkMouseUpHandler, {
        capture: true,
      } as EventListenerOptions);
      container.removeEventListener("click", linkClickHandler, {
        capture: true,
      } as EventListenerOptions);
      container.removeEventListener("wheel", wheelHandler, {
        capture: true,
      } as EventListenerOptions);
    };
  }, [
    activeAgent?.id,
    activeAgent?.deferredStart,
    activeAgent?.terminalEpoch,
    activeAgent?.status === "idle",
    termsRef,
    setAgentStatus,
    setAgentSessionId,
    ctx.onOpenMarkdownPath,
    ctx.onOpenImagePath,
    ctx.onOpenFolderPath,
    ctx.onOpenTerminalPath,
    ctx.sessionPins,
    text,
  ]);

  useEffect(() => {
    if (!active || !activeAgent || chatMode) return;
    const entry = termsRef.current.get(activeAgent.id);
    if (!entry) return;
    const raf = requestAnimationFrame(() => {
      if (canAutoFocusTerminal()) entry.term.focus();
    });
    return () => cancelAnimationFrame(raf);
  }, [active, activeAgent?.id, chatMode, termsRef]);

  // Right-click on the terminal → copy/paste menu. Text selection still uses
  // Shift+drag (xterm forces local selection while a mouse-tracking TUI like
  // Claude is capturing plain drags); this menu just makes copy/paste
  // discoverable once something is selected.
  const onTerminalContextMenu = (event: ReactMouseEvent<HTMLDivElement>, imageOnly = false) => {
    if (!activeAgentId) return;
    const entry = termsRef.current.get(activeAgentId);
    if (!entry) return;
    const link = findTerminalLinkAtMouseEvent(entry.term, event.nativeEvent);
    if (link && (link.kind === "image" || (link.kind === "terminal" && isChatImagePath(link.text)))) {
      event.preventDefault(); event.stopPropagation(); setTermMenu(null);
      setImageMenu({ x: event.clientX, y: event.clientY, path: link.text });
      return;
    }
    // Intercept image links before xterm, but retain right-click-to-paste and
    // the normal selection menu everywhere else.
    if (imageOnly || link) return;
    event.preventDefault();
    event.stopPropagation();
    setTermMenu({
      x: event.clientX,
      y: event.clientY,
      hasSelection: entry.term.hasSelection(),
    });
  };

  const dragFrom = ctx.dragState?.fromAgentId ?? null;
  const overlayZone =
    ctx.dropTarget && ctx.dropTarget.leafId === leaf.id
      ? ctx.dropTarget.zone
      : null;

  const dragAgentIdFromEvent = (e: React.DragEvent) =>
    ctx.dragState?.fromAgentId ||
    e.dataTransfer.getData("application/x-multiagent-agent") ||
    e.dataTransfer.getData("text/plain");

  const pasteDroppedFiles = (dataTransfer: DataTransfer) => {
    if (!activeAgentId) return false;
    const entry = ctx.termsRef.current.get(activeAgentId);
    if (!entry) return false;
    const bridge = electronBridge();
    const text = extractDroppedFilePaths(
      dataTransfer,
      bridge ? (file) => bridge.getPathForFile(file) : undefined
    )
      .map(file => activeAgent && !activeAgent.sshHostId && ["codex", "claude"].includes(activeAgent.aiToolId)
        ? gifReference(file) ?? formatDroppedPathForTerminal(file) : formatDroppedPathForTerminal(file))
      .filter(Boolean)
      .join(" ");
    if (!text) return false;
    ctx.setActivePath(path);
    entry.term.focus();
    entry.term.clearSelection();
    entry.term.paste(text);
    return true;
  };

  const canDropAgent = (agentId: string | null) => {
    if (!agentId) return false;
    return !(leaf.tabs.includes(agentId) && leaf.tabs.length === 1);
  };

  const onTabPointerDown = (
    e: ReactPointerEvent<HTMLDivElement>,
    tabAgentId: string
  ) => {
    if (e.button === 1) {
      // Middle-click closes the tab (browser-style). preventDefault stops the
      // Windows middle-click autoscroll cursor.
      e.preventDefault();
      e.stopPropagation();
      ctx.onCloseTab(path, tabAgentId);
      return;
    }
    if (e.button !== 0) return;
    if ((e.target as HTMLElement).closest("button")) return;
    e.stopPropagation();
    e.preventDefault();
    const pending: PendingTabDrag = {
      agentId: tabAgentId,
      pointerId: e.pointerId,
      x: e.clientX,
      y: e.clientY,
      dragging: false,
    };
    pendingTabDragRef.current = pending;

    const cleanup = () => {
      window.removeEventListener("pointermove", handleMove, true);
      window.removeEventListener("pointerup", handleUp, true);
      window.removeEventListener("pointercancel", handleCancel, true);
    };

    const handleMove = (moveEvent: PointerEvent) => {
      if (moveEvent.pointerId !== pending.pointerId) return;
      if (
        !pending.dragging &&
        Math.hypot(moveEvent.clientX - pending.x, moveEvent.clientY - pending.y) >
          4
      ) {
        pending.dragging = true;
        moveEvent.preventDefault();
        ctx.onDragStart(tabAgentId);
      }
      if (pending.dragging) {
        moveEvent.preventDefault();
      }
    };

    const handleUp = (upEvent: PointerEvent) => {
      if (upEvent.pointerId !== pending.pointerId) return;
      cleanup();
      pendingTabDragRef.current = null;
      if (pending.dragging) {
        suppressNextTabClickRef.current = true;
        upEvent.preventDefault();
      }
    };

    const handleCancel = (cancelEvent: PointerEvent) => {
      if (cancelEvent.pointerId !== pending.pointerId) return;
      cleanup();
      pendingTabDragRef.current = null;
      if (pending.dragging) {
        suppressNextTabClickRef.current = true;
        ctx.onDragEnd();
      }
    };

    window.addEventListener("pointermove", handleMove, true);
    window.addEventListener("pointerup", handleUp, true);
    window.addEventListener("pointercancel", handleCancel, true);
  };
  const onPaneDragOver = (e: React.DragEvent) => {
    if (hasExternalFiles(e.dataTransfer)) {
      e.preventDefault();
      e.stopPropagation();
      e.dataTransfer.dropEffect = activeAgentId ? "copy" : "none";
      if (ctx.dropTarget?.leafId === leaf.id) {
        ctx.onDropTargetChange(null);
      }
      return;
    }
    const agentId = dragAgentIdFromEvent(e);
    if (!canDropAgent(agentId)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
    const rect = (e.currentTarget as HTMLDivElement).getBoundingClientRect();
    const zone = computeDropZone(rect, e.clientX, e.clientY);
    if (
      !ctx.dropTarget ||
      ctx.dropTarget.leafId !== leaf.id ||
      ctx.dropTarget.zone !== zone
    ) {
      ctx.onDropTargetChange({ leafId: leaf.id, zone });
    }
  };
  const onPaneDragLeave = (e: React.DragEvent) => {
    const nextTarget = e.relatedTarget;
    if (
      nextTarget instanceof Node &&
      e.currentTarget.contains(nextTarget)
    ) {
      return;
    }
    if (ctx.dropTarget?.leafId === leaf.id) {
      ctx.onDropTargetChange(null);
    }
  };
  const onPaneDrop = (e: React.DragEvent) => {
    if (hasExternalFiles(e.dataTransfer)) {
      e.preventDefault();
      e.stopPropagation();
      if (activeAgentId) {
        pasteDroppedFiles(e.dataTransfer);
      }
      if (ctx.dropTarget?.leafId === leaf.id) {
        ctx.onDropTargetChange(null);
      }
      return;
    }
    const agentId = dragAgentIdFromEvent(e);
    if (!canDropAgent(agentId)) return;
    e.preventDefault();
    const rect = (e.currentTarget as HTMLDivElement).getBoundingClientRect();
    const zone = computeDropZone(rect, e.clientX, e.clientY);
    ctx.onDrop(agentId, leaf.id, zone);
    ctx.onDragEnd();
  };

  return (
    <div
      className={`pane-slot ${active ? "pane-active" : ""}`}
      data-pane-leaf-id={leaf.id}
      data-pane-active-agent-id={activeAgentId ?? ""}
      data-pane-agent-ids={leaf.tabs.join(",")}
      data-pane-path={path.join(",")}
      onClick={() => ctx.setActivePath(path)}
      onDragOver={onPaneDragOver}
      onDragLeave={onPaneDragLeave}
      onDrop={onPaneDrop}
    >
      <div className="pane-tabs">
        {leaf.tabs.map((tabAgentId) => {
          if (isBrowserTabId(tabAgentId)) {
            const isActive = tabAgentId === activeTabId;
            const isDragging = dragFrom === tabAgentId;
            return (
              <div
                key={tabAgentId}
                className={`pane-tab pane-tab-doc ${isActive ? "tab-active" : ""} ${isDragging ? "tab-dragging" : ""}`}
                draggable={false}
                onPointerDown={(e) => onTabPointerDown(e, tabAgentId)}
                onClick={(e) => {
                  e.stopPropagation();
                  if (suppressNextTabClickRef.current) {
                    suppressNextTabClickRef.current = false;
                    e.preventDefault();
                    return;
                  }
                  ctx.onSelectTab(path, tabAgentId);
                }}
                onContextMenu={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  ctx.onTabContextMenu(path, tabAgentId, e.clientX, e.clientY);
                }}
                title={text("Google · 내장 브라우저", "Google · Embedded browser")}
              >
                <span className="tab-doc-icon tab-doc-icon-browser">WEB</span>
                <span className="tab-name">Google</span>
                <button
                  className="tab-close"
                  onClick={(e) => {
                    e.stopPropagation();
                    ctx.onCloseTab(path, tabAgentId);
                  }}
                  title="Close tab"
                >
                  ×
                </button>
              </div>
            );
          }
          if (isDocTabId(tabAgentId)) {
            const isActive = tabAgentId === activeTabId;
            const isDragging = dragFrom === tabAgentId;
            const relativePath =
              parseDocTabId(tabAgentId)?.relativePath ?? tabAgentId;
            const ext = docFileExtension(tabAgentId);
            return (
              <div
                key={tabAgentId}
                className={`pane-tab pane-tab-doc ${isActive ? "tab-active" : ""} ${isDragging ? "tab-dragging" : ""}`}
                draggable={false}
                onPointerDown={(e) => onTabPointerDown(e, tabAgentId)}
                onClick={(e) => {
                  e.stopPropagation();
                  if (suppressNextTabClickRef.current) {
                    suppressNextTabClickRef.current = false;
                    e.preventDefault();
                    return;
                  }
                  ctx.onSelectTab(path, tabAgentId);
                }}
                onContextMenu={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  ctx.onTabContextMenu(path, tabAgentId, e.clientX, e.clientY);
                }}
                title={relativePath}
              >
                <span className={`tab-doc-icon tab-doc-icon-${ext || "file"}`}>
                  {ext ? ext.toUpperCase().slice(0, 4) : "FILE"}
                </span>
                <span className="tab-name">{docTabBasename(tabAgentId)}</span>
                <button
                  className="tab-close"
                  onClick={(e) => {
                    e.stopPropagation();
                    ctx.onCloseTab(path, tabAgentId);
                  }}
                  title="Close tab"
                >
                  ×
                </button>
              </div>
            );
          }
          if (isGitHistoryTabId(tabAgentId)) {
            const isActive = tabAgentId === activeTabId;
            const isDragging = dragFrom === tabAgentId;
            return (
              <div
                key={tabAgentId}
                className={`pane-tab pane-tab-doc ${isActive ? "tab-active" : ""} ${isDragging ? "tab-dragging" : ""}`}
                draggable={false}
                onPointerDown={(e) => onTabPointerDown(e, tabAgentId)}
                onClick={(e) => {
                  e.stopPropagation();
                  if (suppressNextTabClickRef.current) {
                    suppressNextTabClickRef.current = false;
                    e.preventDefault();
                    return;
                  }
                  ctx.onSelectTab(path, tabAgentId);
                }}
                onContextMenu={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  ctx.onTabContextMenu(path, tabAgentId, e.clientX, e.clientY);
                }}
                title={gitHistoryTabTitle(tabAgentId)}
              >
                <span className="tab-doc-icon tab-doc-icon-git">GIT</span>
                <span className="tab-name">{gitHistoryTabTitle(tabAgentId)}</span>
                <button
                  className="tab-close"
                  onClick={(e) => {
                    e.stopPropagation();
                    ctx.onCloseTab(path, tabAgentId);
                  }}
                  title="Close tab"
                >
                  ×
                </button>
              </div>
            );
          }
          const tabAgent = ctx.agents.find((a) => a.id === tabAgentId);
          if (!tabAgent) return null;
          const isActive = tabAgentId === activeAgentId;
          const isDragging = dragFrom === tabAgentId;
          const tool = toolForId(tabAgent.aiToolId);
          return (
            <div
              key={tabAgentId}
              className={`pane-tab ${isActive ? "tab-active" : ""} ${isDragging ? "tab-dragging" : ""}`}
              draggable={false}
              style={
                tabAgent.tabColor
                  ? ({
                      ["--tab-color" as string]: tabAgent.tabColor,
                    } as React.CSSProperties)
                  : undefined
              }
              data-tab-colored={tabAgent.tabColor ? "" : undefined}
              onPointerDown={(e) => onTabPointerDown(e, tabAgentId)}
              onClick={(e) => {
                e.stopPropagation();
                if (suppressNextTabClickRef.current) {
                  suppressNextTabClickRef.current = false;
                  e.preventDefault();
                  return;
                }
                ctx.onSelectTab(path, tabAgentId);
              }}
              onContextMenu={(e) => {
                e.preventDefault();
                e.stopPropagation();
                ctx.onTabContextMenu(path, tabAgentId, e.clientX, e.clientY);
              }}
              title={tabAgent.name}
            >
              {tabAgent.pinned && (
                <span className="tab-pin" title={text("고정된 탭", "Pinned tab")}>
                  📌
                </span>
              )}
              <span
                className="tab-tool-icon"
                style={{ color: tool.iconColor }}
              >
                {tool.icon}
              </span>
              <span className="tab-name">{tabAgent.name}</span>
              {tabAgent.status === "question" && <span className="status status-question" role="img" aria-label={text("질문 · 답변 대기", "Question · answer needed")} title={text("질문 · 답변 대기", "Question · answer needed")}/>}
              {tabAgent.deferredStart && tabAgent.resumeEligible && <span className="status status-standby"
                title={text("대기 · 클릭하면 시작", "Standby · click to start")} />}
              {tabAgent.dangerous && (
                <span className="tab-danger" title="Dangerous mode">
                  ⚠
                </span>
              )}
              <button
                className="tab-close"
                onClick={(e) => {
                  e.stopPropagation();
                  ctx.onCloseTab(path, tabAgentId);
                }}
                title="Close tab"
              >
                ×
              </button>
            </div>
          );
        })}
        <button
          className="pane-browser-add"
          onClick={(e) => {
            e.stopPropagation();
            ctx.setActivePath(path);
            ctx.onOpenBrowser(path, paneSessionAgentId);
          }}
          title={text("Google을 새 내장 브라우저 탭으로 열기", "Open Google in a new embedded browser tab")}
          aria-label={text("브라우저 탭 열기", "Open browser tab")}
        >
          +
        </button>
      </div>
      {activeAgentId && <div className="pane-session-toolbar" role="toolbar" aria-label={text("세션 도구", "Session tools")}>
        {activeAgent && !activeAgent.sshHostId && !ctx.projects.find(project => project.id === activeAgent.projectId)?.sshHostId && ["codex", "claude"].includes(activeAgent.aiToolId) && isElectronRuntime() && <>
          <SessionAccountIndicator agent={activeAgent} />
          {!chatMode && !activeDocId && !activeAgent.deferredStart && activeAgentId &&
            <ChatModelPicker key={activeAgentId} agentId={activeAgentId} provider={activeAgent.aiToolId} active={active}
              busy={activeAgent.status === "working" || !!activeAgent.activity?.interactiveQuestion}
              sessionId={activeAgent.activity?.providerSessionId ?? activeAgent.lastSessionId ?? undefined}
              settingsKey={JSON.stringify(resolveSessionSettings(activeAgent, ctx.agents, ctx.projects).modelSettings ?? null)} />}
        </>}
        {activeAgent && isElectronRuntime() && <SessionServerButton agent={activeAgent} projects={ctx.projects} />}
        {activeAgentId && ctx.onRecoverSession && !activeAgent?.deferredStart && (
          <button className="pane-chat-toggle session-icon-button" onClick={() => {
            setRecoveryError(""); setRecoveryOpen(!recoveryOpen);
          }} data-tooltip={text("세션 복구", "Recover session")} aria-label={text("세션 복구", "Recover session")} aria-expanded={recoveryOpen}>
            <SessionToolbarIcon name="recover"/>
          </button>
        )}
        {isElectronRuntime() && <SessionNotificationButton key={activeAgentId} agentId={activeAgentId}/>}
        {activeAgentId && isElectronRuntime() && <SessionNoteButton id={activeAgentId} open={!!noteOwner} onClick={() => { setWorkersOpen(false); setNoteOwnerId(previous => previous === activeAgentId ? null : activeAgentId); }} />}
        {activeAgentId && activeAgent?.aiToolId === "codex" && isElectronRuntime() && <button className="pane-chat-toggle session-icon-button" onClick={()=>setWorkersOpen(v=>!v)} aria-pressed={workersOpen} aria-label={text("작업자", "Workers")} data-tooltip={text("작업자", "Workers")}><SessionToolbarIcon name="workers"/></button>}
        {activeAgentId && toolSupportsChat(activeAgent?.aiToolId) && (
          <button
            className={`pane-chat-toggle session-icon-button ${chatMode ? "on" : ""}`}
            onClick={(e) => {
              e.stopPropagation();
              // Focus this pane too — otherwise an inactive pane's chat view
              // never polls (it gates on `active`) and stays "loading".
              ctx.setActivePath(path);
              // Releasing the toggle lets the visible terminal take keyboard focus.
              if (chatMode && termsRef.current.get(activeAgentId)?.opened) e.currentTarget.blur();
              ctx.onToggleChat(activeAgentId);
            }}
            data-tooltip={chatMode ? text("터미널 뷰로 전환", "Switch to terminal view") : text("대화(채팅) 뷰로 전환", "Switch to conversation view")}
            aria-label={chatMode ? text("터미널 뷰로 전환", "Switch to terminal view") : text("대화(채팅) 뷰로 전환", "Switch to conversation view")}
          >
            <SessionToolbarIcon name={chatMode ? "terminal" : "chat"}/>
          </button>
        )}
      </div>}
      {activeAgentId && ctx.onRecoverSession && (recoveryOpen || activeAgent?.status === "exited") && (
        <div className="session-recovery" role="status">
          <span>{activeAgent?.status === "exited"
            ? text("세션이 종료되었습니다. 기록을 보존한 채 다시 시작할 수 있습니다.", "Session ended. Restart while keeping its history.")
            : text("이 세션의 실행 중인 프로세스를 종료하고 다시 시작합니다. 진행 중인 작업은 중단됩니다.", "Stop this session's processes and restart. Work in progress will be interrupted.")}</span>
          <button disabled={recovering} onClick={async () => {
            if (recovering) return;
            setRecovering(true); setRecoveryError("");
            try { await ctx.onRecoverSession!(activeAgentId); setRecoveryOpen(false); }
            catch { setRecoveryError(text("복구하지 못했습니다. 다시 시도해 주세요.", "Recovery failed. Please retry.")); }
            finally { setRecovering(false); }
          }}>{recovering ? text("복구 중…", "Recovering…") : text("이 세션 다시 시작", "Restart this session")}</button>
          {recoveryOpen && <button disabled={recovering} onClick={() => setRecoveryOpen(false)}>{text("닫기", "Close")}</button>}
          {recoveryError && <span role="alert">{recoveryError}</span>}
        </div>
      )}
      {activeAgentId && activeAgent?.aiToolId === 'codex' && isElectronRuntime() && <CapacityRetryNotice key={activeAgentId} agentId={activeAgentId} />}
      {activeAgentId && isElectronRuntime() && <SessionDeliveryNotice key={'delivery-' + activeAgentId} agentId={activeAgentId} />}
      <div className="pane-workspace-content"><div className="pane-workspace-main">
      {/* Chat needs a fitted, attached xterm even on the first launch. Preserve
          its geometry while hiding it so startup questions remain readable. */}
      <div
        ref={bodyRef}
        className="pane-body"
        style={
          activeAgent?.deferredStart || activeDocId || activeGitHistoryId || activeBrowserTabId
            ? { display: "none" }
            : chatMode && activeAgentId
              ? { position: "absolute", inset: 0, visibility: "hidden", pointerEvents: "none" }
              : undefined
        }
        aria-hidden={chatMode && !!activeAgentId ? true : undefined}
        onContextMenuCapture={event => onTerminalContextMenu(event, true)}
        onContextMenu={onTerminalContextMenu}
      />
      {activeAgent?.deferredStart && (
        <div className="session-standby">
          <span className={`status status-${activeAgent.resumeEligible ? "standby" : "idle"}`} />
          <strong>{activeAgent.name}</strong>
          <p>{activeAgent.idleResumeSessionId
            ? text("유휴 상태로 자동 중지했습니다. 클릭하면 원래 계정과 대화로 복원합니다.", "Automatically suspended while idle. Click to resume the original account and conversation.")
            : activeAgent.resumeEligible
            ? text("대기 중 · 클릭하면 이전 세션을 이어서 시작합니다.", "Standby · click to resume this session.")
            : text("비활성 세션 · 클릭하면 시작합니다.", "Inactive session · click to start.")}</p>
          <button className="btn-primary" onClick={(event) => {
            event.stopPropagation();
            ctx.onSelectTab(path, activeAgent.id);
          }}>{text("세션 시작", "Start session")}</button>
        </div>
      )}
      {activeDocId && (
        <DocViewer
          docId={activeDocId}
          agentId={documentBrowserAgentId}
          project={
            ctx.projects.find(
              (p) => p.id === parseDocTabId(activeDocId)?.projectId
            ) ?? null
          }
          theme={ctx.theme}
        />
      )}
      {activeGitHistoryId && (
        <GitHistoryView
          tabId={activeGitHistoryId}
          project={
            ctx.projects.find(
              (p) => p.id === parseGitHistoryTabId(activeGitHistoryId)?.projectId
            ) ?? null
          }
        />
      )}
      {leaf.tabs.filter(isBrowserTabId).map((browserTabId) => {
        const browserId = parseBrowserTabId(browserTabId);
        if (!browserId) return null;
        const browserActive = browserTabId === activeBrowserTabId;
        return (
          <div
            key={browserTabId}
            className="pane-browser-view"
            style={browserActive ? undefined : { display: "none" }}
          >
            <EmbeddedDocumentBrowser
              browserId={browserId}
              documentPath="https://www.google.com/"
              active={browserActive}
            />
          </div>
        );
      })}
      {chatMode && activeAgentId && !activeAgent?.deferredStart && !activeDocId && toolSupportsChat(activeAgent?.aiToolId) && (
        <ChatView
          agentId={activeAgentId}
          active={active}
          theme={ctx.theme}
          agentStatus={activeAgent?.status ?? "running"}
          sessionId={
            activeAgent?.activity?.providerSessionId ?? activeAgent?.lastSessionId ?? undefined
          }
          question={activeAgent?.activity?.interactiveQuestion ?? null}
          assistantMessage={activeAgent?.activity?.lastAssistantMessage ?? null}
          provider={activeAgent?.aiToolId}
          modelEditingSupported={!activeAgent?.sshHostId}
          canAttachLocalText={!activeAgent?.sshHostId}
          modelSettingsKey={activeAgent ? JSON.stringify(resolveSessionSettings(activeAgent, ctx.agents, ctx.projects).modelSettings ?? null) : undefined}
          folder={activeAgent?.sshHostId ? undefined : activeAgent?.folder}
          projectName={ctx.projects.find(project => project.id === activeAgent?.projectId)?.name}
          connectionLabel={activeAgent?.sshHostId ? text("원격 · SSH", "Remote · SSH") : text("이 컴퓨터", "This computer")}
          questionToken={activeAgent?.activity?.stateStartedAt}
          workStartedAt={activeAgent?.activity?.workStatus === "working" ? activeAgent.activity.stateStartedAt : undefined}
          activeTool={activeAgent?.activity?.workStatus === "working" ? activeAgent.activity.toolName : undefined}
          readTerminalScreen={readChatTerminalScreen}
          onOpenTerminal={() => { ctx.setActivePath(path); ctx.onToggleChat(activeAgentId); }}
          onOpenPath={(filePath, reveal) => { void ctx.onOpenTerminalPath(activeAgentId, filePath, reveal); }}
        />
      )}
      </div>
      {noteOwner && <SessionNotePanel key={noteOwner.id} agent={noteOwner} onClose={() => setNoteOwnerId(null)} />}
      {workersOpen && activeAgentId && activeAgent?.aiToolId === "codex" && !activeDocId && !activeBrowserTabId && <SubagentMonitor key={activeAgentId} agentId={activeAgentId} sessionId={activeAgent?.activity?.providerSessionId ?? activeAgent?.lastSessionId ?? undefined} onClose={()=>setWorkersOpen(false)}/>}
      </div>
      {overlayZone && (
        <div className={`drop-overlay drop-overlay-${overlayZone}`} />
      )}
      {termMenu && (
        <TerminalContextMenu
          x={termMenu.x}
          y={termMenu.y}
          hasSelection={termMenu.hasSelection}
          onClose={() => setTermMenu(null)}
          onCopy={() => {
            const entry = activeAgentId
              ? termsRef.current.get(activeAgentId)
              : null;
            const text = entry?.term.hasSelection()
              ? entry.term.getSelection()
              : "";
            setTermMenu(null);
            if (!text) return;
            const write = isElectronRuntime()
              ? invoke("clipboard_write_text", { text })
              : navigator.clipboard.writeText(text);
            write.then(() => entry?.term.clearSelection()).catch(() => {});
          }}
          onPaste={() => {
            const entry = activeAgentId
              ? termsRef.current.get(activeAgentId)
              : null;
            setTermMenu(null);
            if (!entry) return;
            const read = isElectronRuntime()
              ? invoke<string>("clipboard_read_text", { terminalId: activeAgentId })
              : navigator.clipboard.readText();
            read
              .then((text) => {
                if (text) {
                  entry.term.focus();
                  entry.term.paste(text);
                }
              })
              .catch(() => {});
          }}
          onSelectAll={() => {
            const entry = activeAgentId
              ? termsRef.current.get(activeAgentId)
              : null;
            setTermMenu(null);
            entry?.term.selectAll();
          }}
        />
      )}
      {imageMenu && activeAgent && <ImageContextMenu x={imageMenu.x} y={imageMenu.y} onClose={() => setImageMenu(null)}
        onCopy={() => copyImagePath(imageMenu.path, resolveSessionSettings(activeAgent, ctx.agents, ctx.projects).folder)}
        onOpen={() => ctx.onOpenImagePath(activeAgent.id, imageMenu.path)}
        onReveal={() => ctx.onOpenImagePath(activeAgent.id, imageMenu.path, true)} />}
    </div>
  );
}
