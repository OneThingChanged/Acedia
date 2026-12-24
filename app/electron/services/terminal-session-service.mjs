import { TerminalBellParser } from './notification-policy.mjs';
import { SequencedTerminalBuffer } from "./terminal-stream.mjs";

const TERMINATING_ACTIONS = new Set(["sleep", "close", "restart"]);
const OUTPUT_PER_TURN = 64 * 1024;
const BACKGROUND_SLICE = 16 * 1024;
const BACKGROUND_MS = 3;

/**
 * Owns PTY processes and their bounded output models independently from any
 * xterm renderer. Views subscribe while visible and replay from a sequence
 * cursor when they attach again.
 */
export class TerminalSessionService {
  constructor({
    onBell = () => {},
    onInput = () => {},
    onOutput = () => {},
    sendDataToView,
    broadcastExit,
    onSessionsChanged = () => {},
    onBeforeClose = () => {},
    sessions,
  } = {}) {
    this.onBell = onBell;
    this.onInput = onInput;
    this.onOutput = onOutput;
    this.sessions = sessions ?? new Map();
    this.generations = new Map();
    this.pendingOutput = new Set();
    this.backgroundMs = 0;
    this.sendDataToView = sendDataToView ?? (() => {});
    this.broadcastExit = broadcastExit ?? (() => {});
    this.onSessionsChanged = onSessionsChanged;
    this.onBeforeClose = onBeforeClose;
  }

  beginSpawn(id) {
    const generation = (this.generations.get(id) ?? 0) + 1;
    this.generations.set(id, generation);
    return generation;
  }

  isSpawnCurrent(id, generation) {
    return this.generations.get(id) === generation;
  }

  has(id) {
    return this.sessions.has(id);
  }

  get(id) {
    return this.sessions.get(id);
  }

  values() {
    return this.sessions.values();
  }

  keys() {
    return this.sessions.keys();
  }

  // One shared budget for hidden terminal parsing, regardless of PTY count.
  // A single immediate yields to input IPC between batches. Requeue large
  // writers at the tail so a continuous producer cannot starve another PTY.
  #scheduleBackground() {
    if (this.backgroundTimer) return;
    this.backgroundTimer = setImmediate(() => {
      this.backgroundTimer = null;
      this.backgroundMs = 0;
      while (this.pendingOutput.size && this.backgroundMs < BACKGROUND_MS) {
        const entry = this.pendingOutput.values().next().value;
        this.pendingOutput.delete(entry);
        entry.continueOutput();
      }
      if (this.pendingOutput.size || this.backgroundMs) this.#scheduleBackground();
    });
    this.backgroundTimer.unref?.();
  }

  #prioritize(entry) {
    if (entry.outputChunks?.length && this.pendingOutput.delete(entry)) {
      entry.outputTimer = setImmediate(entry.continueOutput);
      entry.outputTimer.unref?.();
    }
  }

  register(rawEntry, generation) {
    const id = rawEntry.id;
    const entry = rawEntry;
    entry.buffer = rawEntry.buffer ?? new SequencedTerminalBuffer();
    entry.subscribers = new Set();
    entry.dataListeners = new Set();
    entry.released = false;
    entry.startedAt = Date.now();
    entry.lastInputAt = entry.lastOutputAt = entry.lastViewedAt = entry.startedAt;
    entry.inputRevision = 0;
    entry.firstMessageInput = entry.firstMessageSubmitted = false;
    const bellParser = new TerminalBellParser();
    entry.outputChunks = [];
    entry.outputRemaining = OUTPUT_PER_TURN;
    const foreground = () => entry.subscribers.size > 0 || entry.dataListeners.size > 0 ||
      (entry.inputRevision > 0 && Date.now() - entry.lastInputAt < 500);
    const drainOutput = (exiting = false) => {
      const background = !exiting && !foreground();
      if (background) {
        this.#scheduleBackground();
        if (this.backgroundMs >= BACKGROUND_MS) return;
      }
      while (entry.outputRemaining > 0 && entry.outputChunks.length) {
        const next = entry.outputChunks[0];
        const start = background ? performance.now() : 0;
        let end = Math.min(next.length, entry.outputRemaining,
          background && !entry.ssh ? BACKGROUND_SLICE : Infinity);
        // Keep a UTF-16 surrogate pair in the same delivery segment.
        if (end < next.length && /[\uD800-\uDBFF]/.test(next[end - 1])) end--;
        if (!end) break;
        const data = end === next.length ? entry.outputChunks.shift() : next.slice(0, end);
        if (end < next.length) entry.outputChunks[0] = next.slice(end);
        entry.outputRemaining -= data.length;
        entry.onRawData?.(data);
        if (bellParser.push(data)) this.onBell(id);
        this.#publish(entry, entry.filter.push(data));
        if (background) {
          this.backgroundMs += performance.now() - start;
          if (this.backgroundMs >= BACKGROUND_MS) break;
        }
        if (this.sessions.get(id) !== entry) break;
      }
    };
    entry.continueOutput = () => {
      entry.outputTimer = null;
      if (this.sessions.get(id) !== entry) return;
      entry.outputRemaining = OUTPUT_PER_TURN;
      drainOutput();
      if (this.sessions.get(id) !== entry) return;
      if (entry.outputChunks.length) scheduleOutput();
      else if (entry.outputPaused) {
        entry.outputPaused = false;
        entry.process.resume();
      }
    };
    const scheduleOutput = () => {
      if (entry.outputTimer) return;
      if (!foreground()) {
        // Even a fully drained burst must reset the per-session allowance.
        this.pendingOutput.add(entry);
        this.#scheduleBackground();
        return;
      }
      this.pendingOutput.delete(entry);
      entry.outputTimer = setImmediate(entry.continueOutput);
      entry.outputTimer.unref?.();
    };

    if (!this.isSpawnCurrent(id, generation) || this.sessions.has(id)) {
      this.#release(entry, true);
      return false;
    }

    this.sessions.set(id, entry);
    entry.filter.setOutputSink?.(data => {
      if (this.sessions.get(id) === entry) this.#publish(entry, data);
    });
    this.#notifySessionsChanged("spawn");
    entry.process.onData((data) => {
      if (this.sessions.get(id) !== entry || !data) return;
      entry.lastOutputAt = Date.now();
      entry.outputChunks.push(data);
      drainOutput();
      if (this.sessions.get(id) !== entry) return;
      if (entry.outputChunks.length && !entry.outputPaused && typeof entry.process.pause === 'function' && typeof entry.process.resume === 'function') {
        entry.outputPaused = true;
        entry.process.pause();
      }
      scheduleOutput();
    });
    entry.process.onExit(({ exitCode }) => {
      if (this.sessions.get(id) !== entry) return;
      entry.outputRemaining = Infinity;
      drainOutput(true);
      if (this.sessions.get(id) !== entry) return;
      this.#publish(entry, entry.filter.finish());
      this.#remember(entry, "natural");
      this.sessions.delete(id);
      this.#notifySessionsChanged("natural");
      for (const listener of entry.dataListeners) {
        try { listener.onExit?.({ id, exitCode }); } catch { /* listener errors must not break teardown */ }
      }
      this.#release(entry, false);
      this.broadcastExit({ id, exitCode, reason: "natural" });
    });
    return true;
  }

  /**
   * Subscribe a non-view consumer (e.g. the Remote SSE stream) to raw filtered
   * output segments. Returns an unsubscribe function. Callers should read the
   * current snapshot immediately BEFORE calling this (with no await between) so
   * the backfill and the live stream meet exactly with no gap or overlap.
   */
  subscribeData(id, listener) {
    const entry = this.sessions.get(id);
    if (!entry) return null;
    entry.dataListeners.add(listener);
    this.#prioritize(entry);
    return () => entry.dataListeners.delete(listener);
  }

  snapshotSince(id, afterSequence = 0) {
    const entry = this.sessions.get(id);
    return entry ? entry.buffer.readSince(afterSequence) : null;
  }

  attach(id, viewId, afterSequence = 0) {
    const entry = this.sessions.get(id);
    if (!entry) throw new Error("활성 PTY를 찾을 수 없습니다.");
    entry.lastViewedAt = Date.now();
    entry.subscribers.add(viewId);
    this.#prioritize(entry);
    return entry.buffer.readSince(afterSequence);
  }

  detach(id, viewId) {
    const entry = this.sessions.get(id);
    if (entry) { entry.lastViewedAt = Date.now(); entry.subscribers.delete(viewId); }
  }

  detachView(viewId) {
    for (const entry of this.sessions.values()) {
      if (entry.subscribers.delete(viewId)) entry.lastViewedAt = Date.now();
    }
  }

  write(id, data) {
    const entry = this.sessions.get(id);
    if (!entry) throw new Error("활성 PTY를 찾을 수 없습니다.");
    const value = String(data ?? "");
    this.onInput(id, value);
    entry.lastInputAt = Date.now();
    entry.inputRevision = (entry.inputRevision || 0) + 1;
    entry.process.write(value);
    this.#prioritize(entry);
  }

  resize(id, cols, rows) {
    const entry = this.sessions.get(id);
    if (!entry) return false;
    entry.filter.resize?.(cols, rows);
    entry.process.resize(cols, rows);
    return true;
  }

  action(id, action) {
    if (action === "quit") {
      const entry = this.sessions.get(id);
      if (!entry) return false;
      this.#remember(entry, "quit");
      this.write(id, entry.quitCommand ?? "/quit\r");
      return true;
    }
    if (!TERMINATING_ACTIONS.has(action)) {
      throw new Error(`지원하지 않는 터미널 세션 동작: ${action}`);
    }
    return this.close(id, action);
  }

  close(id, reason = "close") {
    this.generations.set(id, (this.generations.get(id) ?? 0) + 1);
    const entry = this.sessions.get(id);
    if (!entry) return false;
    this.#remember(entry, reason);
    this.sessions.delete(id);
    this.#notifySessionsChanged(reason);
    entry.closeReason = reason;
    this.#release(entry, true);
    return true;
  }

  closeAll(reason = "app-quit") {
    // Pending launches also own a generation, even before their PTY exists.
    const ids = new Set([...this.generations.keys(), ...this.sessions.keys()]);
    for (const id of ids) this.close(id, reason);
  }

  #publish(entry, data) {
    if (!data) return;
    try { this.onOutput(entry); } catch { /* observation must not interrupt PTY output */ }
    const segment = entry.buffer.append(data);
    for (const viewId of entry.subscribers) {
      this.sendDataToView(viewId, { id: entry.id, ...segment });
    }
    for (const listener of entry.dataListeners) {
      try { listener.onData?.({ id: entry.id, ...segment }); } catch { /* keep publishing */ }
    }
  }

  #release(entry, killProcess) {
    if (entry.released) return;
    entry.released = true;
    this.pendingOutput.delete(entry);
    clearImmediate(entry.outputTimer);
    entry.outputChunks.length = 0;
    if (entry.initTimer) {
      clearTimeout(entry.initTimer);
      entry.initTimer = null;
    }
    entry.filter.dispose?.();
    entry.release?.();
    if (!killProcess) return;
    try {
      if (entry.terminate?.() === true) return;
    } catch {
      // Fall through to the PTY kill when tree termination is unavailable.
    }
    try {
      entry.process.kill();
    } catch {
      // The child may already have exited.
    }
  }

  #notifySessionsChanged(reason) {
    try {
      this.onSessionsChanged({
        reason,
        ids: [...this.sessions.keys()],
      });
    } catch {
      // Recovery journaling must never break terminal lifecycle operations.
    }
  }

  #remember(entry, reason) {
    try { this.onBeforeClose(entry, reason); }
    catch (error) { console.warn("[electron] session settings could not be saved before close", error.message); }
  }
}
