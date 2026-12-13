import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { normalizeSessionModel, sessionModelArgs, readCodexModels, claudeModelCatalog } from "../shared/session-model.mjs";
import { SessionModelService, lastCodexThreadModel, lastTurnModel, modelRestartAllowed, codexModelInputReady, verifyModelSessionStart } from "./session-model-service.mjs";
import { CodexScrollbackFilter } from "./terminal-stream.mjs";
import { RemoteSessionModelBroker } from "./remote-session-model-broker.mjs";
import { LocalDashboardService, RemoteDashboardService } from "./web-services.mjs";

const raw = (model, efforts = ["low", "high"]) => ({ id: model, model, displayName: model,
  defaultReasoningEffort: "high", supportedReasoningEfforts: efforts.map(reasoningEffort => ({ reasoningEffort, description: reasoningEffort })) });
const resources = [];
afterEach(async () => { vi.useRealTimers(); for (const close of resources.splice(0)) await close(); });

describe("session model controls", () => {
  it("resolves an app-default reset to a validated concrete model before restart verification", async () => {
    const { service, agent, update } = fixture();
    agent.status = "done"; agent.hook = { event: "done" };
    const settings = { model: "account-only", effort: "high", serviceTier: "default" };
    service.defaultSettings = () => settings;
    await expect(service.save({ id: "session", settings: null, restart: true })).resolves.toMatchObject({ restarted: true });
    expect(update).toHaveBeenCalledWith({ id: "session", settings, restart: true });
  });
  it("rejects a reset when the app default is unavailable for this session's account", async () => {
    const { service, update } = fixture();
    service.defaultSettings = () => ({ model: "unavailable", effort: "high", serviceTier: "default" });
    await expect(service.save({ id: "session", settings: null, restart: false })).rejects.toThrow("지원하지 않는 모델");
    expect(update).not.toHaveBeenCalled();
  });
  it.each([{ aiToolId: "claude" }, { codexAccountId: "another" }, { folder: "new-project" }, { modelSettings: { model: "newer-choice" } }])("rejects a changed session after catalog discovery (%j)", async change => {
    const { service, agent, update } = fixture();
    service.catalog = async () => { Object.assign(agent, change); return { models: [{ model: "account-only", efforts: [{ effort: "high" }] }] }; };
    await expect(service.save({ id: "session", settings: { model: "account-only", effort: "high" }, restart: false }))
      .rejects.toMatchObject({ statusCode: 409 });
    expect(update).not.toHaveBeenCalled();
  });
  it("rejects a Codex-only speed setting on Claude before saving or restarting", async () => {
    const { service, agent, update } = fixture(); agent.aiToolId = "claude";
    await expect(service.save({ id: "session", settings: { model: "account-only", effort: "high", serviceTier: "fast" }, restart: true }))
      .rejects.toMatchObject({ statusCode: 400 });
    expect(update).not.toHaveBeenCalled();
  });
  it("encodes Fast and explicit standard speed and rejects competing native options", () => {
    const settings = { model: "account-only", effort: "high", serviceTier: "fast" };
    expect(sessionModelArgs(settings)).toEqual(["--model", "account-only", "-c", 'model_reasoning_effort="high"', "-c", 'service_tier="fast"', "-c", "features.fast_mode=true"]);
    expect(sessionModelArgs({ ...settings, serviceTier: null })).toContain('service_tier="default"');
    for (const args of [["-c", 'service_tier="default"'], ["--config=service_tier=\"fast\""], ["-cfeatures.fast_mode=false"], ["--disable", "fast_mode"]]) {
      expect(() => sessionModelArgs(settings, { args })).toThrow("Fast");
    }
    expect(() => sessionModelArgs(settings, undefined, "claude")).toThrow("Codex");
  });
  it("reads nested native model/effort and preserves explicit tier data", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "acedia-model-nested-"));
    resources.push(() => fs.rm(root, { recursive: true })); const file = path.join(root, "turn.jsonl");
    await fs.writeFile(file, JSON.stringify({ type: "turn_context", payload: {
      collaboration_mode: { settings: { model: "gpt-6-astra", reasoning_effort: "max" } }, service_tier: "fast",
    } }) + '\n');
    expect(await lastTurnModel(file)).toEqual({ model: "gpt-6-astra", effort: "max", serviceTier: "fast" });
  });
  it("verifies an inherited speed but rejects a mismatch when speed was explicitly requested", async () => {
    const entry = { startedAt: 10, modelSettings: { model: "safe", effort: "high", serviceTier: "fast" } };
    const probe = { id: "s", entryFor: () => entry, hookFor: () => ({ lastTs: 11, event: "session-start" }) };
    await expect(verifyModelSessionStart({ ...probe, settings: { model: "safe", effort: "high" } })).resolves.toBeUndefined();
    await expect(verifyModelSessionStart({ ...probe, settings: { model: "safe", effort: "high", serviceTier: null } })).rejects.toThrow("설정");
  });
  it("uses the installed Claude aliases and effort levels without treating them as account entitlements", () => {
    const help = "  --model <model> Model for this session. An alias (e.g. 'fable', 'opus', or 'sonnet') or a model's full name (e.g. 'claude-fable-5').\n  --effort <level> Effort for this session\n    (low, medium, high, xhigh, max)\n  --help display help";
    const models = claudeModelCatalog(help);
    expect(models.map(model => model.model)).toEqual(["fable", "opus", "sonnet"]);
    expect(models[0].efforts.map(item => item.effort)).toEqual(["low", "medium", "high", "xhigh", "max"]);
    expect(sessionModelArgs({ model: "opus", effort: "max" }, undefined, "claude")).toEqual(["--model", "opus", "--effort", "max"]);
    expect(() => claudeModelCatalog("old CLI without flags")).toThrow("모델 옵션");
  });
  it("does not acknowledge a CLI that exits before its new start hook", async () => {
    const entry = { startedAt: 10, modelSettings: { model: "safe", effort: "high" } };
    await expect(verifyModelSessionStart({ id: "s", settings: entry.modelSettings, entryFor: () => entry,
      hookFor: () => ({ lastTs: 11, event: "session-start" }) })).resolves.toBeUndefined();
    let calls = 0;
    await expect(verifyModelSessionStart({ id: "s", settings: entry.modelSettings, entryFor: () => ++calls === 1 ? entry : null,
      hookFor: () => ({ lastTs: 9, event: "session-start" }) })).rejects.toThrow("종료");
  });
  it("paginates the account catalog, deduplicates entries, and omits hidden/unsafe IDs", async () => {
    const call = vi.fn().mockResolvedValueOnce({ data: [raw("account-only"), { ...raw("hidden"), hidden: true }, raw("$(unsafe)")], nextCursor: "next" })
      .mockResolvedValueOnce({ data: [raw("account-only"), raw("other", ["medium"])], nextCursor: null });
    const result = await readCodexModels({ call });
    expect(result.map(item => item.model)).toEqual(["account-only", "other"]);
    expect(result[0].efforts.map(item => item.effort)).toEqual(["low", "high"]);
    expect(call.mock.calls[1][1]).toMatchObject({ cursor: "next", includeHidden: false });
  });
  it("rejects cycling cursors", async () => {
    await expect(readCodexModels({ call: async () => ({ data: [], nextCursor: "cycle" }) })).rejects.toThrow("pagination");
  });
  it("encodes native model arguments and rejects injection or competing overrides", () => {
    expect(sessionModelArgs({ model: "account-only", effort: "high" })).toEqual(["--model", "account-only", "-c", 'model_reasoning_effort="high"']);
    expect(sessionModelArgs(null)).toEqual([]);
    expect(normalizeSessionModel({ model: "foo;bar", effort: "high" })).toBeUndefined();
    expect(() => sessionModelArgs({ model: "safe", effort: "$(bad)" })).toThrow();
    for (const args of [["--model=other"], ["-m", "other"], ["-c", 'model_reasoning_effort="low"'], ["--config=model=other"]]) {
      expect(() => sessionModelArgs({ model: "safe" }, { args })).toThrow("고급 실행");
    }
  });
  function fixture() {
    const agent = { id: "session", aiToolId: "codex", status: "working", hook: { event: "working" } };
    const update = vi.fn(async payload => ({ id: payload.id, restarted: payload.restart }));
    const service = new SessionModelService({ agentFor: id => id === agent.id ? agent : null,
      active: () => true, catalog: async () => ({ models: [{ model: "account-only", efforts: [{ effort: "high" }] }], accountLabel: "Account A" }), update });
    return { service, agent, update };
  }
  it("applies Codex to the current session without restarting or saving launch settings", async () => {
    const { service, update } = fixture();
    const settings = { model: "account-only", effort: "high" };
    const request = { id: "session", live: true, settings };
    service.applyLive = vi.fn(async () => settings);
    service.liveReady = () => false;
    expect((await service.read("session")).liveApply).toBe("waiting");
    await expect(service.save(request)).rejects.toMatchObject({ statusCode: 409 });
    service.liveReady = () => true;
    expect((await service.read("session")).liveApply).toBe("ready");
    await expect(service.save({ ...request, settings: { ...settings, serviceTier: "fast" } })).rejects.toThrow();
    await expect(service.save(request)).resolves.toMatchObject({ applied: true, restarted: false, current: settings });
    expect(service.applyLive).toHaveBeenCalledOnce();
    expect(update).not.toHaveBeenCalled();
  });
  it("leaves a Codex draft untouched and stops on concurrent terminal input", async () => {
    const { applyCodexLiveModel } = await import("./codex-live-model.mjs");
    const { entry, screen } = readyTerminal();
    entry.process = { write: vi.fn() };
    const change = () => applyCodexLiveModel({ entry, settings: { model: "gpt-test", effort: "high" },
      ready: () => true, isCurrent: () => true, sleep: async () => { entry.inputRevision = 1; } });
    screen("› unfinished");
    await expect(change()).rejects.toMatchObject({ statusCode: 409 });
    expect(entry.process.write).not.toHaveBeenCalled();
    screen('› \x1b[90mAsk Codex to do anything\x1b[0m\x1b[1;3H');
    await expect(change()).rejects.toMatchObject({ statusCode: 409 });
    expect(entry.process.write.mock.calls).toEqual([["/model"]]);
  });
  function readyTerminal() {
    const filter = new CodexScrollbackFilter(8, 80);
    resources.push(() => filter.dispose());
    const entry = { aiToolId: "codex", filter, startedAt: 100, lastInputAt: 100 };
    const screen = text => filter.push('\x1b[0m\x1b[2J\x1b[1;1H' + text);
    screen('› \x1b[90mAsk Codex to do anything\x1b[0m\x1b[1;3H');
    return { entry, screen, ready: () => codexModelInputReady(entry, { now: 1000 }) };
  }
  it("allows a resumed Codex session with an empty native composer even when hooks are missing", async () => {
    const { service, agent, update } = fixture(), { ready } = readyTerminal();
    agent.status = "running"; agent.hook = null;
    expect((await service.read("session")).canRestart).toBe(false);
    service.inputReady = ready;
    expect((await service.read("session")).canRestart).toBe(true);
    await expect(service.save({ id: "session", settings: { model: "account-only", effort: "high" }, restart: true })).resolves.toMatchObject({ restarted: true });
    expect(update).toHaveBeenCalledOnce();
  });
  it("keeps work, questions, startup, drafts and just-submitted inputs protected without hooks", async () => {
    const { service, agent, update } = fixture(), { entry, screen, ready } = readyTerminal();
    service.inputReady = ready; agent.hook = null;
    for (const status of ["starting", "recovering", "working", "question", "waiting", "attention", "blocked"]) {
      agent.status = status; expect(service.canRestart("session")).toBe(false);
    }
    agent.status = "running";
    for (const event of ["working", "tool-start", "tool-end", "waiting", "blocked"]) {
      agent.hook = { event }; expect(service.canRestart("session")).toBe(false);
    }
    agent.hook = null;
    for (const text of ['› existing draft\x1b[1;3H', 'Trust this folder?', '› \x1b[2;1Hesc to interrupt\x1b[1;3H', '› \x1b[2;1HQueued follow-up inputs\x1b[1;3H']) {
      screen(text); expect(service.canRestart("session")).toBe(false);
    }
    screen('› \x1b[1;3H');
    expect(codexModelInputReady(entry, { now: 1000, blocked: true })).toBe(false);
    entry.lastInputAt = 990;
    expect(service.canRestart("session")).toBe(false);
    entry.lastInputAt = 100;
    service.catalog = async () => { screen('› new draft\x1b[1;3H'); return { models: [{ model: "account-only", efforts: [] }] }; };
    await expect(service.save({ id: "session", settings: { model: "account-only" }, restart: true })).rejects.toMatchObject({ statusCode: 409 });
    expect(update).not.toHaveBeenCalled();
    expect(codexModelInputReady({ ...entry, aiToolId: "claude" }, { now: 1000 })).toBe(false);
  });
  it("acknowledges a replacement Codex CLI without hooks only after its empty native composer is ready", async () => {
    const { entry, ready } = readyTerminal();
    entry.modelSettings = { model: "account-only", effort: "high" };
    const options = { id: "session", settings: entry.modelSettings, entryFor: () => entry, hookFor: () => null, inputReady: ready };
    await expect(verifyModelSessionStart(options)).resolves.toBeUndefined();
    await expect(verifyModelSessionStart({ ...options, settings: { model: "different" } })).rejects.toThrow("모델 설정");
    let calls = 0;
    await expect(verifyModelSessionStart({ ...options, entryFor: () => ++calls === 1 ? entry : null })).rejects.toThrow("종료");
  });
  it("saves for next start while working but refuses to restart an active turn", async () => {
    const { service, update } = fixture();
    await service.save({ id: "session", settings: { model: "account-only", effort: "high" }, restart: false });
    expect(update).toHaveBeenCalledOnce();
    await expect(service.save({ id: "session", settings: null, restart: true })).rejects.toMatchObject({ statusCode: 409 });
    expect(update).toHaveBeenCalledOnce();
    expect((await service.read("session")).canRestart).toBe(false);
  });
  it("permits restart after completion and verifies account-specific model/effort pairs", async () => {
    const { service, agent, update } = fixture(); agent.status = "done"; agent.hook.event = "done";
    await expect(service.save({ id: "session", settings: { model: "account-only", effort: "high" }, restart: true })).resolves.toMatchObject({ restarted: true });
    await expect(service.save({ id: "session", settings: { model: "different-account-model" } })).rejects.toMatchObject({ statusCode: 400 });
    await expect(service.save({ id: "session", settings: { model: "account-only", effort: "low" } })).rejects.toMatchObject({ statusCode: 400 });
    await expect(service.save({ id: "session" })).rejects.toMatchObject({ statusCode: 400 });
    expect(update).toHaveBeenCalledOnce();
  });
  it("rejects unknown sessions, unsupported providers and SSH", async () => {
    const { service, agent } = fixture();
    await expect(service.read("missing")).rejects.toMatchObject({ statusCode: 404 });
    agent.aiToolId = "qwen"; await expect(service.read("session")).rejects.toMatchObject({ statusCode: 409 });
    agent.aiToolId = "codex"; agent.sshHostId = "remote"; await expect(service.read("session")).rejects.toMatchObject({ statusCode: 409 });
    expect(modelRestartAllowed({ status: "running" }, true)).toBe(false);
    expect(modelRestartAllowed({ status: "starting", hook: { event: "session-start" } }, true)).toBe(false);
  });
  it("revalidates activity after asynchronous discovery", async () => {
    const { service, agent, update } = fixture(); agent.status = "done"; agent.hook.event = "done";
    service.catalog = async () => { agent.status = "working"; agent.hook.event = "working"; return { models: [{ model: "account-only", efforts: [] }] }; };
    await expect(service.save({ id: "session", settings: { model: "account-only" }, restart: true })).rejects.toMatchObject({ statusCode: 409 });
    expect(update).not.toHaveBeenCalled();
  });
  it("reads the last valid turn without disclosing or loading the full transcript", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "acedia-model-test-"));
    resources.push(() => fs.rm(root, { recursive: true }));
    const file = path.join(root, "turn.jsonl");
    await fs.writeFile(file, 'x'.repeat(600000) + '\n' + JSON.stringify({ type: "turn_context", payload: { model: "account-only", effort: "high" } }) + '\n{"partial":');
    expect(await lastTurnModel(file)).toEqual({ model: "account-only", effort: "high" });
  });
  it("reads Codex speed changes before another turn and keeps them separate from turn evidence", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "acedia-thread-settings-"));
    resources.push(() => fs.rm(root, { recursive: true }));
    const file = path.join(root, "thread.jsonl");
    const since = Date.parse("2026-11-23T10:00:00Z");
    const model = { model: "gpt-6.2-sol", effort: "xhigh" };
    const event = (service_tier, timestamp) => JSON.stringify({ type: "event_msg", timestamp, payload: {
      type: "thread_settings_applied", thread_settings: { model: model.model, reasoning_effort: model.effort, service_tier },
    } }) + "\n";
    await fs.writeFile(file, event("default", "2026-11-23T09:59:00Z"));
    expect(await lastCodexThreadModel(file, since)).toBeNull();
    await fs.appendFile(file, event("priority", "2026-11-23T10:00:01Z"));
    expect(await lastCodexThreadModel(file, since)).toEqual({ model: { ...model, serviceTier: "priority" }, timestamp: since + 1000 });
    await fs.appendFile(file, event(undefined, "2026-11-23T10:00:02Z"));
    expect((await lastCodexThreadModel(file, since)).model.serviceTier).toBe("priority");
    await fs.appendFile(file, event(null, "2026-11-23T10:00:03Z"));
    expect(await lastCodexThreadModel(file, since)).toEqual({ model: { ...model, serviceTier: null }, timestamp: since + 3000 });
    expect(await lastTurnModel(file, "codex", since)).toBeNull();
  });
  it.each(["codex", "claude"])("retains a model behind large images, partial records and later tool output (%s)", async provider => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "acedia-model-large-"));
    resources.push(() => fs.rm(root, { recursive: true }));
    const file = path.join(root, "turn.jsonl");
    const row = model => JSON.stringify(provider === "codex"
      ? { type: "turn_context", timestamp: "2026-10-08T10:00:00Z", payload: { model, effort: "max" } }
      : { type: "assistant", timestamp: "2026-10-08T10:00:00Z", message: { model }, effort: "max" });
    await fs.writeFile(file, row("actual-model") + '\n' + JSON.stringify({ image: "x".repeat(4 * 1024 * 1024) }) + '\n');
    expect(await lastTurnModel(file, provider)).toEqual({ model: "actual-model", effort: "max" });
    await fs.appendFile(file, JSON.stringify({ output: "y".repeat(700000) }) + '\n');
    expect(await lastTurnModel(file, provider)).toEqual({ model: "actual-model", effort: "max" });
    const changed = row("changed-in-terminal");
    await fs.appendFile(file, changed.slice(0, 60));
    expect(await lastTurnModel(file, provider)).toEqual({ model: "actual-model", effort: "max" });
    await fs.appendFile(file, changed.slice(60) + '\n');
    expect(await lastTurnModel(file, provider)).toEqual({ model: "changed-in-terminal", effort: "max" });
    await fs.writeFile(file, row("replacement") + '\n');
    expect(await lastTurnModel(file, provider)).toEqual({ model: "replacement", effort: "max" });
  });
  it.each(["codex", "claude"])("does not replace new launch settings with an older resumed turn (%s)", async provider => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "acedia-model-age-"));
    resources.push(() => fs.rm(root, { recursive: true }));
    const file = path.join(root, "turn.jsonl"), since = Date.parse("2026-10-08T08:00:00Z");
    const row = (model, timestamp) => provider === "codex"
      ? { type: "turn_context", timestamp, payload: { model, effort: "high" } }
      : { type: "assistant", timestamp, message: { model }, effort: "high" };
    await fs.writeFile(file, JSON.stringify(row("previous", "2026-10-08T07:00:00Z")) + "\n");
    expect(await lastTurnModel(file, provider)).toEqual({ model: "previous", effort: "high" });
    expect(await lastTurnModel(file, provider, since)).toBeNull();
    await fs.appendFile(file, JSON.stringify(row("new-or-manually-changed", "2026-10-08T08:01:00Z")) + "\n");
    expect(await lastTurnModel(file, provider, since)).toEqual({ model: "new-or-manually-changed", effort: "high" });
    await fs.appendFile(file, JSON.stringify(row("undated", undefined)) + "\n");
    expect(await lastTurnModel(file, provider, since)).toEqual({ model: "new-or-manually-changed", effort: "high" });
  });
  it("acknowledges the matching renderer result, serializes updates, and rejects shutdown", async () => {
    const dispatch = vi.fn(() => true), broker = new RemoteSessionModelBroker({ dispatch });
    resources.push(() => broker.close());
    const pending = broker.update({ id: "session", settings: null });
    await expect(broker.update({ id: "session", settings: null })).rejects.toMatchObject({ statusCode: 409 });
    const { requestId } = dispatch.mock.calls[0][0];
    expect(broker.complete({ requestId, id: "other", ok: true })).toBe(false);
    broker.complete({ requestId, id: "session", ok: true, restarted: true });
    await expect(pending).resolves.toEqual({ id: "session", restarted: true });
    const final = broker.update({ id: "session", settings: null }); broker.close();
    await expect(final).rejects.toMatchObject({ statusCode: 503 });
  });
  it.each(["remote", "dashboard"])("provides authenticated model routes with same-origin mutation protection (%s)", async surface => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "acedia-model-web-"));
    const { service: sessionModels, agent } = fixture(); agent.status = "done"; agent.hook.event = "done";
    const web = surface === "remote" ? new RemoteDashboardService({ baseDir: root, sessionModels })
      : new LocalDashboardService({ title: "Model test", defaultPort: 0, configName: "test.json", stateProvider: () => ({}), baseDir: root, providers: { sessionModels } });
    resources.push(async () => { await web.stop(); await fs.rm(root, { recursive: true }); });
    if (surface === "remote") web.config.server_port = 0;
    const state = await web.start();
    const response = await fetch(`${state.url}/api/session/model?id=session`);
    expect(response.status).toBe(200); expect((await response.json()).accountLabel).toBe("Account A");
    const options = { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ id: "session", settings: null, restart: true }) };
    expect((await fetch(`${state.url}/api/session/model`, { ...options, headers: { ...options.headers, origin: "https://foreign.invalid" } })).status).toBe(403);
    expect((await fetch(`${state.url}/api/session/model`, options)).status).toBe(200);
  });
});
