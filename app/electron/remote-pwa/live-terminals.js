import { localHostingUrl } from './chat-markup.js';
import { remotePath } from './base-path.js';
import { t } from './i18n.js';
import { copyText } from './dom.js';

export function createLiveTerminals({
  ui, terminalSupported, isMobile, isChatOnly, isActive, selectionType, viewMode,
  agentMap, selectedAgent, statusOf, sendRaw, openRemoteHtmlPreview, resizeComposerInput, showToast,
}) {
  // ---- Live terminals (xterm) ----
  // Each visible pane gets its own xterm mirroring the desktop terminal: raw PTY
  // output streams in over SSE and every keystroke goes straight back to the PTY.
  // The PTY size is authoritative — we never resize it, since the desktop views
  // the same session. The single session view has one terminal; desktop Screen
  // mode runs one per pane, while mobile streams only its selected pane.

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
    if (!isActive()) {
      for (const container of [...terminals.keys()]) releaseTerminal(container);
      return;
    }
    if (selectionType() === "session" && viewMode() === "term") {
      const agent = selectedAgent();
      if (agent && ui.terminalMount) {
        attachTerminal(ui.terminalMount, agent.id);
        keep.add(ui.terminalMount);
      }
      updateMainTerminalChrome();
    } else if (selectionType() === "screen") {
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

  return { syncTerminal, followAgentTerminal, updateMainTerminalChrome, refitAllTerminals, syncVisualViewport };
}
