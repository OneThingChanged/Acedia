import fs from "node:fs/promises";
import { normalizeSessionModel, sameSessionModel } from "../shared/session-model.mjs";
import { deliveryComposerReady } from "./session-delivery.mjs";
import { selectedAccountId } from "./provider-accounts.mjs";

const fail = (message, statusCode = 400) => Object.assign(new Error(message), { statusCode });
const modelSessionIdentity = agent => JSON.stringify([agent.aiToolId, selectedAccountId(agent), agent.codexPoolAccountId || null,
  agent.folder || null, normalizeSessionModel(agent.modelSettings) || null]);

// Hook delivery can be absent when a Codex session is resumed. Only an empty
// native composer is positive fallback evidence; a transcript from an older
// turn or a merely live process cannot establish that it is safe to restart.
export function codexModelInputReady(entry, { blocked = false, now = Date.now() } = {}) {
  return !!entry && entry.aiToolId === "codex" && !blocked
    && now - Math.max(entry.startedAt || 0, entry.lastInputAt || 0) >= 500
    && deliveryComposerReady(entry);
}

export function modelRestartAllowed(agent, active, inputReady = false) {
  if (!active) return true;
  if (["starting", "recovering", "working", "tool-start", "tool-end", "attention", "waiting", "question", "blocked"].includes(agent?.status)
    || ["working", "tool-start", "tool-end", "waiting", "blocked"].includes(agent?.hook?.event)) return false;
  return ["done", "idle", "session-start"].includes(agent?.hook?.event)
    || (agent?.aiToolId === "codex" && inputReady);
}

export async function verifyModelSessionStart({ id, settings, entryFor, hookFor, inputReady = () => false, timeoutMs = 25000, now = Date.now }) {
  const expected = normalizeSessionModel(settings) ?? null;
  const entry = entryFor(id);
  const launched = normalizeSessionModel(entry?.modelSettings);
  const comparable = launched && expected && !Object.hasOwn(expected, "serviceTier")
    ? { model: launched.model, ...(launched.effort ? { effort: launched.effort } : {}) } : launched;
  if (!entry || !sameSessionModel(comparable, expected)) {
    throw fail("새 CLI의 모델 설정을 확인하지 못했습니다. 설정은 저장되었습니다.", 409);
  }
  const deadline = now() + timeoutMs;
  while (now() < deadline) {
    if (entryFor(id) !== entry) throw fail("새 CLI가 시작 중 종료되었습니다. 터미널 오류를 확인하세요. 설정은 저장되었습니다.", 409);
    const hook = hookFor(id);
    if (hook?.lastTs >= entry.startedAt && ["session-start", "working", "done", "tool-start", "tool-end"].includes(hook.event)) return;
    if (inputReady(entry)) return;
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  throw fail("새 CLI의 시작 hook을 확인하지 못했습니다. 세션 상태를 확인하세요. 설정은 저장되었습니다.", 409);
}

const modelReads = new Map();
const MODEL_CHUNK = 256 * 1024;
const MAX_MODEL_LINE = 1024 * 1024;
const MAX_SETTINGS_LOOKBACK = 4 * MAX_MODEL_LINE;

function codexSettingsRecord(row) {
  const event = row.type === "event_msg" && row.payload?.type === "thread_settings_applied" ? row.payload : null;
  const settings = event?.thread_settings;
  if (!settings || !Object.hasOwn(settings, "service_tier")) return undefined;
  return normalizeSessionModel({ model: settings.model, effort: settings.reasoning_effort, serviceTier: settings.service_tier });
}

function modelRecord(row, provider) {
  const payload = row.payload;
  const value = provider === "claude" && row.type === "assistant"
    ? { model: row.message?.model, effort: row.effort ?? row.message?.effort }
    : row.type === "turn_context" ? { model: payload?.model ?? payload?.collaboration_mode?.settings?.model,
      effort: payload?.effort ?? payload?.reasoning_effort ?? payload?.collaboration_mode?.settings?.reasoning_effort,
      ...(Object.hasOwn(payload || {}, "service_tier") ? { serviceTier: payload.service_tier } : {}) } : null;
  return normalizeSessionModel(value);
}

async function readModelRecord(file, match, parse, previous, since, maxLookback) {
  const handle = await fs.open(file, "r");
  try {
    const stat = await handle.stat();
    if (previous?.size === stat.size && previous.mtimeMs === stat.mtimeMs && previous.ino === stat.ino) return previous;
    const appended = previous && previous.ino === stat.ino && stat.size > previous.size;
    // A new record can straddle the old end. Re-read that boundary but retain
    // the last known model when appended tools/images contain no model record.
    const floor = Math.max(appended ? previous.size - MAX_MODEL_LINE : 0, stat.size - maxLookback, 0);
    const readRecord = row => {
      const model = parse(row), timestamp = Date.parse(row.timestamp);
      return model && (since == null || timestamp >= since) ? { model, timestamp } : null;
    };
    let end = stat.size, carry = Buffer.alloc(0), oversized = false, found = null;
    while (end > floor && !found) {
      const start = Math.max(floor, end - MODEL_CHUNK);
      const buffer = Buffer.alloc(end - start);
      await handle.read(buffer, 0, buffer.length, start);
      let lineEnd = buffer.length;
      for (let index = buffer.length - 1; index >= 0; index--) {
        if (buffer[index] !== 10) continue;
        const part = buffer.subarray(index + 1, lineEnd);
        const line = !oversized && part.length + carry.length <= MAX_MODEL_LINE ? Buffer.concat([part, carry]).toString("utf8") : "";
        if (match.test(line)) {
          try {
            found = readRecord(JSON.parse(line));
            if (found) break;
          } catch { /* A concurrently written final record may be incomplete. */ }
        }
        carry = Buffer.alloc(0); oversized = false; lineEnd = index;
      }
      const first = buffer.subarray(0, lineEnd);
      if (first.length + carry.length > MAX_MODEL_LINE) { oversized = true; carry = Buffer.alloc(0); }
      else if (!oversized) carry = Buffer.concat([first, carry]);
      end = start;
    }
    // The very first JSONL line need not have a leading newline.
    if (!found && floor === 0 && !oversized && carry.length) {
      try {
        found = readRecord(JSON.parse(carry.toString("utf8")));
      } catch { /* Not a model record. */ }
    }
    return { size: stat.size, mtimeMs: stat.mtimeMs, ino: stat.ino, record: found || (appended ? previous.record : null) };
  } finally { await handle.close(); }
}

// Backward, bounded-memory reads find the last model even after large images
// or long tool runs. Cache only metadata/model, never conversation contents.
async function lastModelRecord(file, kind, match, parse, since, maxLookback = Infinity) {
  if (!file) return null;
  const key = `${kind}:${file}:${since ?? "all"}`;
  let entry = modelReads.get(key);
  if (!entry) {
    entry = {}; modelReads.set(key, entry);
    if (modelReads.size > 64) modelReads.delete(modelReads.keys().next().value);
  }
  try {
    entry.pending ??= readModelRecord(file, match, parse, entry.value, since, maxLookback).then(value => { entry.value = value; return value; }).finally(() => { entry.pending = null; });
    const { record } = await entry.pending;
    return record;
  } catch { /* the CLI may not have emitted its first turn yet */ }
  return null;
}

export async function lastTurnModel(file, provider = "codex", since) {
  const match = provider === "codex" ? /"type"\s*:\s*"turn_context"/ : /"type"\s*:\s*"assistant"/;
  const record = await lastModelRecord(file, provider, match, row => modelRecord(row, provider), since);
  return record?.model ?? null;
}

export function lastCodexThreadModel(file, since) {
  return lastModelRecord(file, "codex-settings", /"type"\s*:\s*"thread_settings_applied"/, codexSettingsRecord, since, MAX_SETTINGS_LOOKBACK);
}

export class SessionModelService {
  constructor({ agentFor, active, catalog, update, inputReady = () => false, defaultSettings = () => null,
    liveReady = () => false, applyLive = null }) {
    this.agentFor = agentFor; this.active = active; this.catalog = catalog; this.update = update;
    this.inputReady = inputReady; this.defaultSettings = defaultSettings;
    this.liveReady = liveReady; this.applyLive = applyLive; this.liveChanging = new Set();
  }
  agent(id) {
    if (typeof id !== "string" || !id || id.length > 200) throw fail("세션을 찾을 수 없습니다.", 404);
    const agent = this.agentFor(id);
    if (!agent) throw fail("세션을 찾을 수 없습니다.", 404);
    if (!["codex", "claude"].includes(agent.aiToolId) || agent.sshHostId) throw fail("로컬 Codex 또는 Claude 세션을 선택하세요.", 409);
    return agent;
  }
  canRestart(id) {
    return modelRestartAllowed(this.agent(id), this.active(id), this.inputReady(id));
  }
  async read(id) {
    const agent = this.agent(id);
    const result = await this.catalog(agent);
    const liveApply = this.applyLive && this.active(id)
      ? (!this.liveChanging.has(id) && this.liveReady(id) ? "ready" : "waiting") : undefined;
    return { ...result, saved: normalizeSessionModel(agent.modelSettings) ?? null,
      canRestart: this.canRestart(id), ...(liveApply ? { liveApply } : {}) };
  }
  async save(body) {
    if (!body || !Object.hasOwn(body, "settings")) throw fail("Model settings are required.");
    const id = body?.id, agent = this.agent(id);
    const identity = modelSessionIdentity(agent);
    if (body.restart != null && typeof body.restart !== "boolean") throw fail("Invalid restart option.");
    if ((body.live != null && typeof body.live !== "boolean") || (body.live && body.restart)) throw fail("Invalid live apply option.");
    if (this.liveChanging.has(id)) throw fail("세션 모델 설정을 변경 중입니다.", 409);
    // Freeze the app fallback for a reset before restarting so launch
    // verification checks the same concrete choice, even if defaults change.
    const settings = normalizeSessionModel(body.settings == null ? this.defaultSettings(agent) : body.settings) ?? null;
    if (body.settings != null && !settings) throw fail("Invalid model/effort settings.");
    if (agent.aiToolId !== "codex" && settings && Object.hasOwn(settings, "serviceTier")) throw fail("Fast 설정은 Codex 세션에서만 지원합니다.");
    const catalog = settings ? await this.catalog(agent) : null;
    if (catalog) {
      const { models } = catalog;
      const selected = models.find(model => model.model === settings.model);
      if (!selected || (settings.effort && !selected.efforts.some(item => item.effort === settings.effort))) {
        throw fail("선택한 계정에서 지원하지 않는 모델 또는 effort입니다. 목록을 새로 확인하세요.");
      }
    }
    if (modelSessionIdentity(this.agent(id)) !== identity) throw fail("세션의 도구·계정 또는 설정이 바뀌었습니다. 모델 목록을 다시 확인하세요.", 409);
    if (this.liveChanging.has(id)) throw fail("세션 모델 설정을 변경 중입니다.", 409);
    if (body.live) {
      if (!settings || !this.active(id) || !this.applyLive || !this.liveReady(id)) {
        throw fail("입력창이 비어 있고 작업이 끝난 상태에서 다시 시도하세요.", 409);
      }
      if (agent.aiToolId === "codex") {
        if (Object.hasOwn(settings, "serviceTier")) throw fail("속도 변경은 재시작이 필요합니다.");
        const model = catalog.models.find(item => item.model === settings.model);
        settings.effort ??= model.efforts.some(item => item.effort === catalog.current?.effort)
          ? catalog.current.effort : model.defaultEffort;
        if (!settings.effort) throw fail("추론 강도를 선택하세요.");
      }
      this.liveChanging.add(id);
      try {
        const current = await this.applyLive(id, catalog.current, settings);
        return { id, applied: true, restarted: false, current };
      } finally { this.liveChanging.delete(id); }
    }
    if (body.restart && !this.canRestart(id)) throw fail("작업이 끝난 뒤 재시작하세요. 다음 시작에 적용할 설정은 저장할 수 있습니다.", 409);
    return this.update({ id, settings, restart: body.restart === true });
  }
}
