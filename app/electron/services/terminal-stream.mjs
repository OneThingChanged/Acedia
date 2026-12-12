import { Terminal } from "@xterm/xterm/lib/xterm.mjs";

const ESC = "\u001b";
const ERASE_VIEWPORT = `${ESC}[2J`;
const ERASE_SCROLLBACK = `${ESC}[3J`;
const SYNC_OUTPUT_START = `${ESC}[?2026h`;
const SYNC_OUTPUT_END = `${ESC}[?2026l`;
const RESIZE_REPAINT_TIMEOUT_MS = 250;
const DEFAULT_ROWS = 30;
const DEFAULT_COLS = 120;
const SHADOW_SCROLLBACK = 5000;

function asDimension(value, fallback) {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0
    ? Math.max(1, Math.trunc(parsed))
    : fallback;
}

function createShadowTerminal(cols, rows) {
  return new Terminal({
    cols,
    rows,
    scrollback: SHADOW_SCROLLBACK,
    allowProposedApi: true,
  });
}

function writeShadowSync(terminal, data) {
  if (!data) return;
  const writeSync = terminal?._core?.writeSync;
  if (typeof writeSync !== "function") {
    throw new Error(
      "현재 @xterm/xterm 버전은 Codex scrollback shadow 동기 쓰기를 지원하지 않습니다.",
    );
  }
  writeSync.call(terminal._core, data);
}

function isStringTerminator(input, index) {
  return input[index] === ESC && input[index + 1] === "\\";
}

function readEscapeSequence(input, index) {
  if (input[index] !== ESC) return null;
  if (index + 1 >= input.length) return { complete: false };

  const kind = input[index + 1];
  if (kind === "[") {
    for (let cursor = index + 2; cursor < input.length; cursor += 1) {
      const code = input.charCodeAt(cursor);
      if (code >= 0x40 && code <= 0x7e) {
        return {
          complete: true,
          end: cursor + 1,
          value: input.slice(index, cursor + 1),
        };
      }
    }
    return { complete: false };
  }

  if (kind === "]" || kind === "P" || kind === "X" || kind === "^" || kind === "_") {
    for (let cursor = index + 2; cursor < input.length; cursor += 1) {
      if (kind === "]" && input.charCodeAt(cursor) === 0x07) {
        return {
          complete: true,
          end: cursor + 1,
          value: input.slice(index, cursor + 1),
        };
      }
      if (isStringTerminator(input, cursor)) {
        return {
          complete: true,
          end: cursor + 2,
          value: input.slice(index, cursor + 2),
        };
      }
    }
    return { complete: false };
  }

  if (" #%()*+-./".includes(kind)) {
    if (index + 2 >= input.length) return { complete: false };
    return {
      complete: true,
      end: index + 3,
      value: input.slice(index, index + 3),
    };
  }

  return {
    complete: true,
    end: index + 2,
    value: input.slice(index, index + 2),
  };
}

function captureViewport(terminal) {
  const buffer = terminal.buffer.active;
  const rows = [];
  for (let row = 0; row < terminal.rows; row += 1) {
    const line = buffer.getLine(buffer.baseY + row);
    rows.push({
      text: line?.translateToString(true) ?? "",
      wrapped: line?.isWrapped === true,
    });
  }
  return {
    type: buffer.type,
    baseY: buffer.baseY,
    cursorX: buffer.cursorX,
    cursorY: buffer.cursorY,
    rows,
  };
}

function lineKey(line) {
  return `${line.wrapped ? "1" : "0"}:${line.text}`;
}

function isBlankLine(line) {
  return !line.wrapped && line.text.length === 0;
}

function effectiveRowCount(viewport) {
  if (viewport.type !== "normal") return 0;
  for (let index = viewport.rows.length - 1; index >= 0; index -= 1) {
    if (!isBlankLine(viewport.rows[index])) return index + 1;
  }
  return 0;
}

function detectUpwardShift(before, after) {
  if (before.type !== "normal" || after.type !== "normal") return 0;
  if (
    before.rows.length === after.rows.length &&
    before.rows.every(
      (line, index) => lineKey(line) === lineKey(after.rows[index]),
    )
  ) {
    return 0;
  }

  const beforeCount = effectiveRowCount(before);
  const afterCount = effectiveRowCount(after);
  if (beforeCount < 2 || afterCount === 0) return 0;

  for (let shift = 1; shift < beforeCount; shift += 1) {
    const overlapCount = beforeCount - shift;
    if (overlapCount < 2 || afterCount < overlapCount) continue;

    let matches = true;
    for (let index = 0; index < overlapCount; index += 1) {
      if (
        lineKey(before.rows[index + shift]) !== lineKey(after.rows[index])
      ) {
        matches = false;
        break;
      }
    }
    if (matches) return shift;
  }
  return 0;
}

function viewportMatches(left, right) {
  if (
    left.type !== right.type ||
    left.cursorX !== right.cursorX ||
    left.cursorY !== right.cursorY ||
    left.rows.length !== right.rows.length
  ) {
    return false;
  }
  return left.rows.every(
    (line, index) => lineKey(line) === lineKey(right.rows[index]),
  );
}

function createScrollbackAdvance(rows, count) {
  const safeCount = Math.min(rows, Math.max(0, Math.trunc(count)));
  if (safeCount === 0) return "";
  return `${ESC}7${ESC}[${rows};1H${"\r\n".repeat(safeCount)}${ESC}8`;
}

function insertAfterSyncStart(frame, insertion) {
  if (!insertion) return frame;
  return frame.startsWith(SYNC_OUTPUT_START)
    ? `${SYNC_OUTPUT_START}${insertion}${frame.slice(SYNC_OUTPUT_START.length)}`
    : `${insertion}${frame}`;
}

/**
 * Codex runs on the normal buffer with --no-alt-screen, but redraws the
 * conversation with CSI 2 J/CSI 3 J and synchronized-output frames. Those
 * controls overwrite xterm's viewport instead of growing native scrollback.
 *
 * Keep an xterm shadow of the exact data sent to the renderer. Before a clear,
 * advance the viewport into scrollback. For synchronized repaint frames, use a
 * second shadow as a probe and preserve only rows that the repaint shifted off
 * the top. Claude tracks its viewport without rewriting output; plain shells
 * use PassThroughTerminalFilter.
 */
export class CodexScrollbackFilter {
  constructor(rows = DEFAULT_ROWS, cols = DEFAULT_COLS) {
    this.rows = asDimension(rows, DEFAULT_ROWS);
    this.cols = asDimension(cols, DEFAULT_COLS);
    this.pending = "";
    this.syncParts = null;
    this.directParts = [];
    this.shadow = createShadowTerminal(this.cols, this.rows);
    this.probe = createShadowTerminal(this.cols, this.rows);
    this.disposed = false;
  }

  push(chunk) {
    if (this.disposed) return String(chunk ?? "");

    const input = this.pending + String(chunk ?? "");
    this.pending = "";
    const output = [];
    let textStart = 0;
    let cursor = 0;

    try {
      while (cursor < input.length) {
        const escapeIndex = input.indexOf(ESC, cursor);
        if (escapeIndex < 0) {
          this.#acceptPart(input.slice(textStart), false, output);
          return output.join("");
        }

        if (escapeIndex > textStart) {
          this.#acceptPart(input.slice(textStart, escapeIndex), false, output);
        }
        const sequence = readEscapeSequence(input, escapeIndex);
        if (!sequence?.complete) {
          this.pending = input.slice(escapeIndex);
          return output.join("");
        }
        this.#acceptPart(sequence.value, true, output);
        cursor = sequence.end;
        textStart = cursor;
      }
      if (textStart < input.length) {
        this.#acceptPart(input.slice(textStart), false, output);
      }
      return output.join("");
    } finally {
      // Parse adjacent ANSI/text parts together, but always publish a current
      // viewport before returning to readiness and question consumers.
      this.#flushDirectParts();
    }
  }

  finish() {
    if (this.disposed) return "";
    const output = [];
    if (this.pending) {
      if (this.syncParts) {
        this.syncParts.push({ value: this.pending, isEscape: false });
      } else {
        this.#writeBoth(this.pending);
        output.push(this.pending);
      }
    }
    this.pending = "";
    if (this.syncParts) {
      output.push(this.#flushSyncFrame(false));
    }
    this.#flushDirectParts();
    return output.join("");
  }

  resize(cols, rows) {
    if (this.disposed) return;
    this.cols = asDimension(cols, this.cols);
    this.rows = asDimension(rows, this.rows);
    this.shadow.resize(this.cols, this.rows);
    this.probe.resize(this.cols, this.rows);
  }

  viewportText() {
    return this.disposed ? '' : captureViewport(this.shadow).rows.map(row => row.text).join('\n');
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.pending = "";
    this.syncParts = null;
    this.directParts = [];
    this.shadow.dispose();
    this.probe.dispose();
  }

  #acceptPart(value, isEscape, output) {
    if (!value) return;
    if (this.syncParts) {
      this.syncParts.push({ value, isEscape });
      if (isEscape && value === SYNC_OUTPUT_END) {
        output.push(this.#flushSyncFrame(true));
      }
      return;
    }

    if (isEscape && value === SYNC_OUTPUT_START) {
      this.syncParts = [{ value, isEscape }];
      return;
    }
    output.push(this.#processDirectPart(value, isEscape));
  }

  #processDirectPart(value, isEscape) {
    if (isEscape && value === ERASE_SCROLLBACK) return "";

    let transformed = value;
    if (isEscape && value === ERASE_VIEWPORT) {
      this.#flushDirectParts();
      transformed = `${createScrollbackAdvance(
        this.rows,
        effectiveRowCount(captureViewport(this.shadow)),
      )}${value}`;
    }
    this.directParts.push(transformed);
    return transformed;
  }

  #flushSyncFrame(complete) {
    this.#flushDirectParts();
    const parts = this.syncParts ?? [];
    this.syncParts = null;
    const sanitized = parts.filter(
      ({ value, isEscape }) => !(isEscape && value === ERASE_SCROLLBACK),
    );
    const hasViewportErase = sanitized.some(
      ({ value, isEscape }) => isEscape && value === ERASE_VIEWPORT,
    );

    if (hasViewportErase || !complete) {
      const output = [];
      for (const { value, isEscape } of sanitized) {
        output.push(this.#processDirectPart(value, isEscape));
      }
      return output.join("");
    }

    const frame = sanitized.map(({ value }) => value).join("");
    const before = captureViewport(this.shadow);
    const probeBaseY = this.probe.buffer.active.baseY;
    writeShadowSync(this.probe, frame);
    const after = captureViewport(this.probe);
    const shift =
      after.baseY > probeBaseY ? 0 : detectUpwardShift(before, after);
    const advance = createScrollbackAdvance(this.rows, shift);
    const transformed = insertAfterSyncStart(frame, advance);
    writeShadowSync(this.shadow, transformed);
    this.#alignProbe();
    return transformed;
  }

  #flushDirectParts() {
    if (!this.directParts.length) return;
    const data = this.directParts.join('');
    this.directParts = [];
    this.#writeBoth(data);
  }

  #writeBoth(data) {
    writeShadowSync(this.shadow, data);
    writeShadowSync(this.probe, data);
  }

  #alignProbe() {
    const target = captureViewport(this.shadow);
    const current = captureViewport(this.probe);
    if (viewportMatches(target, current)) return;

    const output = [`${ESC}[2J${ESC}[H`];
    target.rows.forEach((line, index) => {
      if (!line.text) return;
      output.push(`${ESC}[${index + 1};1H${line.text}`);
    });
    output.push(
      `${ESC}[${target.cursorY + 1};${target.cursorX + 1}H`,
    );
    writeShadowSync(this.probe, output.join(""));
  }
}

/** Forward complete Qwen redraws in one segment, without altering scrollback.
 * Qwen's outer write wrapper and Ink can nest DEC 2026 markers. Collect the
 * outer frame so the inner reset cannot expose a partially repainted viewport.
 * A bounded watchdog releases malformed frames instead of freezing a session.
 */
export class SynchronizedTerminalFilter {
  constructor({ maxCharacters = 512 * 1024, timeoutMs = 100, track = null, resizeDimensions = null } = {}) {
    this.maxCharacters = maxCharacters;
    this.timeoutMs = timeoutMs;
    this.pending = '';
    this.frame = [];
    this.frameLength = 0;
    this.depth = 0;
    this.timer = null;
    this.sink = null;
    this.disposed = false;
    this.tracker = track && new TrackedTerminalFilter(track.rows, track.cols);
    this.resizeDimensions = resizeDimensions;
    this.alternateScreen = false;
    this.resizeStart = null;
  }

  viewportText() { return this.tracker?.viewportText() || ''; }
  setOutputSink(sink) { this.sink = sink; }

  push(chunk) {
    if (this.disposed) return String(chunk ?? '');
    this.tracker?.push(chunk);
    const input = this.pending + String(chunk ?? '');
    this.pending = '';
    const output = [];
    let cursor = 0;
    const accept = value => {
      if (this.depth || this.resizeStart !== null) { this.frame.push(value); this.frameLength += value.length; }
      else output.push(value);
    };
    while (cursor < input.length) {
      const escape = input.indexOf(ESC, cursor);
      if (escape < 0) { accept(input.slice(cursor)); break; }
      accept(input.slice(cursor, escape));
      const sequence = readEscapeSequence(input, escape);
      if (!sequence?.complete) { this.pending = input.slice(escape); break; }
      if (sequence.value === `${ESC}[?1049h`) this.alternateScreen = true;
      if (sequence.value === `${ESC}[?1049l`) this.alternateScreen = false;
      if (sequence.value === SYNC_OUTPUT_START) {
        this.depth += 1;
        accept(sequence.value);
      } else if (sequence.value === SYNC_OUTPUT_END && this.depth) {
        accept(sequence.value);
        this.depth -= 1;
        if (!this.depth) {
          if (this.resizeStart === null) output.push(this.#drain(false));
          else if (this.frame.includes(ERASE_VIEWPORT, this.resizeStart)) output.push(this.#drain(false, true));
        }
      } else accept(sequence.value);
      cursor = sequence.end;
    }
    if (this.frameLength + this.pending.length > this.maxCharacters) output.push(this.finish());
    if (this.depth || this.pending || this.resizeStart !== null) this.#scheduleTimer();
    else this.#clearTimer();
    return output.join('');
  }

  #scheduleTimer() {
    if (!this.timer && this.sink) {
      this.timer = setTimeout(() => {
        this.timer = null;
        if (!this.disposed) this.sink?.(this.finish());
      }, this.resizeStart === null ? this.timeoutMs : RESIZE_REPAINT_TIMEOUT_MS);
      this.timer.unref?.();
    }
  }

  #clearTimer() { if (this.timer) clearTimeout(this.timer); this.timer = null; }
  #drain(recover, wrapResize = false) {
    const parts = wrapResize
      ? this.frame.filter(part => part !== SYNC_OUTPUT_START && part !== SYNC_OUTPUT_END)
      : this.frame;
    const value = parts.join('') + this.pending + (recover && this.depth ? SYNC_OUTPUT_END : '');
    this.frame = []; this.frameLength = 0; this.pending = ''; this.depth = 0;
    this.resizeStart = null;
    this.#clearTimer();
    return wrapResize ? SYNC_OUTPUT_START + value + SYNC_OUTPUT_END : value;
  }
  finish() { return this.#drain(true); }
  resize(cols, rows) {
    this.tracker?.resize(cols, rows);
    if (!this.resizeDimensions || (cols === this.resizeDimensions.cols && rows === this.resizeDimensions.rows)) return;
    this.resizeDimensions = { cols, rows };
    if (!this.alternateScreen || this.resizeStart !== null) return;
    // ConPTY can publish an unbracketed transitional viewport after a resize.
    // Keep it in the same paint as Qwen's next synchronized full-screen erase.
    this.resizeStart = this.frame.length;
    this.#clearTimer();
    this.#scheduleTimer();
  }
  dispose() { this.tracker?.dispose(); this.#clearTimer(); this.disposed = true; this.frame = []; this.pending = ''; this.sink = null; }
}

export class PassThroughTerminalFilter {
  push(chunk) {
    return String(chunk ?? "");
  }

  finish() {
    return "";
  }

  resize() {}

  dispose() {}
}

/** Track Claude's live native form without applying Codex scrollback rewrites. */
export class TrackedTerminalFilter extends PassThroughTerminalFilter {
  constructor(rows = DEFAULT_ROWS, cols = DEFAULT_COLS) {
    super(); this.shadow = createShadowTerminal(cols, rows); this.disposed = false;
  }
  push(chunk) { const data = super.push(chunk); if (!this.disposed) writeShadowSync(this.shadow, data); return data; }
  resize(cols, rows) { if (!this.disposed) this.shadow.resize(cols, rows); }
  viewportText() { return this.disposed ? '' : captureViewport(this.shadow).rows.map(row => row.text).join('\n'); }
  dispose() { if (!this.disposed) { this.disposed = true; this.shadow.dispose(); } }
}

export class SequencedTerminalBuffer {
  constructor(maxCharacters = 512 * 1024) {
    this.maxCharacters = Math.max(1024, maxCharacters);
    this.chunks = [];
    this.length = 0;
    this.baseSequence = 0;
    this.nextSequence = 0;
  }

  append(chunk) {
    const value = String(chunk ?? "");
    const sequenceStart = this.nextSequence;
    if (!value) {
      return {
        sequenceStart,
        sequenceEnd: sequenceStart,
        data: "",
      };
    }
    this.chunks.push(value);
    this.length += value.length;
    this.nextSequence += value.length;
    while (this.length > this.maxCharacters && this.chunks.length > 0) {
      const overflow = this.length - this.maxCharacters;
      const first = this.chunks[0];
      if (first.length <= overflow) {
        this.chunks.shift();
        this.length -= first.length;
        this.baseSequence += first.length;
      } else {
        this.chunks[0] = first.slice(overflow);
        this.length -= overflow;
        this.baseSequence += overflow;
      }
    }
    return {
      sequenceStart,
      sequenceEnd: this.nextSequence,
      data: value,
    };
  }

  snapshot() {
    return this.chunks.join("");
  }

  readSince(rawSequence = this.baseSequence) {
    const requested = Number.isFinite(rawSequence)
      ? Math.max(0, Math.trunc(rawSequence))
      : this.baseSequence;
    const resetRequired =
      requested < this.baseSequence || requested > this.nextSequence;
    const sequenceStart = resetRequired ? this.baseSequence : requested;
    const offset = sequenceStart - this.baseSequence;
    return {
      sequenceStart,
      sequenceEnd: this.nextSequence,
      data: sequenceStart === this.nextSequence ? '' : this.snapshot().slice(offset),
      resetRequired,
      truncated: requested < this.baseSequence,
    };
  }
}

// Kept as a compatibility export for older service tests and imports. New PTY
// ownership uses SequencedTerminalBuffer directly.
export class BoundedTerminalBuffer extends SequencedTerminalBuffer {}
