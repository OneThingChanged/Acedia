import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { describe, expect, it, vi } from "vitest";
import { RemoteSessionActivationBroker } from "./remote-session-activation-broker.mjs";

function idFactory(...ids) {
  return () => ids.shift();
}

describe("RemoteSessionActivationBroker", () => {
  it("resolves only after the renderer confirms an active PTY", async () => {
    let active = false;
    const dispatch = vi.fn(() => true);
    const broker = new RemoteSessionActivationBroker({
      dispatch,
      isActive: () => active,
      timeoutMs: 1_000,
      idFactory: idFactory("11111111-1111-4111-8111-111111111111"),
    });

    const resultPromise = broker.activate("agent-1");
    expect(dispatch).toHaveBeenCalledWith({
      requestId: "11111111-1111-4111-8111-111111111111",
      id: "agent-1",
    });
    active = true;
    expect(broker.complete({
      requestId: "11111111-1111-4111-8111-111111111111",
      id: "agent-1",
      ok: true,
    })).toBe(true);
    await expect(resultPromise).resolves.toEqual({
      id: "agent-1",
      active: true,
      restarted: true,
    });
  });

  it("returns immediately when the PTY is already active", async () => {
    const dispatch = vi.fn(() => true);
    const broker = new RemoteSessionActivationBroker({
      dispatch,
      isActive: () => true,
    });

    await expect(broker.activate("agent-1")).resolves.toEqual({
      id: "agent-1",
      active: true,
      restarted: false,
    });
    expect(dispatch).not.toHaveBeenCalled();
  });

  it("explicitly restarts an active session only after acknowledgement and rejects overlapping requests", async () => {
    const dispatch = vi.fn(() => true);
    let runtime = { generation: 1 };
    const broker = new RemoteSessionActivationBroker({ dispatch, isActive: () => true,
      runtimeIdentity: () => runtime,
      idFactory: () => "restart-request", timeoutMs: 1000 });
    const result = broker.activate("right-clicked", { restart: true });
    expect(dispatch).toHaveBeenCalledWith({ requestId: "restart-request", id: "right-clicked", restart: true });
    await expect(broker.activate("right-clicked", { restart: true })).rejects.toMatchObject({ statusCode: 409 });
    await expect(broker.activate("right-clicked")).rejects.toMatchObject({ statusCode: 409 });
    expect(dispatch).toHaveBeenCalledTimes(1);
    expect(broker.complete({ requestId: "restart-request", id: "other", ok: true })).toBe(false);
    runtime = { generation: 2 };
    expect(broker.complete({ requestId: "restart-request", id: "right-clicked", ok: true })).toBe(true);
    await expect(result).resolves.toMatchObject({ id: "right-clicked", restarted: true });
    await expect(broker.activate("right-clicked")).resolves.toMatchObject({ restarted: false });
  });

  it("does not report a successful explicit restart when the old runtime remains active", async () => {
    const runtime = {};
    const broker = new RemoteSessionActivationBroker({ dispatch: () => true, isActive: () => true,
      runtimeIdentity: () => runtime, idFactory: () => "unchanged", timeoutMs: 1000 });
    const result = broker.activate("clicked", { restart: true });
    broker.complete({ requestId: "unchanged", id: "clicked", ok: true });
    await expect(result).rejects.toMatchObject({ statusCode: 409 });
  });

  it('keeps the expected conversation on the pending request and in the coordinator event', async () => {
    const dispatch = vi.fn(() => true), runtime = {};
    const broker = new RemoteSessionActivationBroker({ dispatch, isActive: () => true,
      runtimeIdentity: () => runtime, idFactory: () => 'managed' });
    const result = broker.activate('target', { restart: true, expectedConversationId: 'conversation' });
    expect(dispatch).toHaveBeenCalledWith({ requestId: 'managed', id: 'target', restart: true, expectedConversationId: 'conversation' });
    expect(broker.pending.get('managed')).toMatchObject({ expectedConversationId: 'conversation', previousRuntime: runtime });
    broker.complete({ requestId: 'managed', id: 'target', ok: true });
    await expect(result).rejects.toMatchObject({ statusCode: 409 });
  });

  it("rejects false acknowledgements and missing PTYs", async () => {
    const broker = new RemoteSessionActivationBroker({
      dispatch: () => true,
      isActive: () => false,
      timeoutMs: 1_000,
      idFactory: idFactory(
        "22222222-2222-4222-8222-222222222222",
        "33333333-3333-4333-8333-333333333333",
      ),
    });

    const rejected = broker.activate("agent-1");
    broker.complete({
      requestId: "22222222-2222-4222-8222-222222222222",
      id: "agent-1",
      ok: false,
      error: "세션을 찾을 수 없습니다.",
      statusCode: 404,
    });
    await expect(rejected).rejects.toMatchObject({ statusCode: 404 });

    const missingPty = broker.activate("agent-2");
    broker.complete({
      requestId: "33333333-3333-4333-8333-333333333333",
      id: "agent-2",
      ok: true,
    });
    await expect(missingPty).rejects.toMatchObject({ statusCode: 409 });
  });

  it("fails immediately when no coordinator can receive the request", async () => {
    const broker = new RemoteSessionActivationBroker({
      dispatch: () => false,
      isActive: () => false,
      timeoutMs: 1_000,
      idFactory: idFactory("44444444-4444-4444-8444-444444444444"),
    });

    await expect(broker.activate("agent-1")).rejects.toMatchObject({ statusCode: 503 });
  });
});

it('rechecks the managed restart in the host right before replacing the PTY', async () => {
  const source = readFileSync(new URL('../main.mjs', import.meta.url), 'utf8');
  const helper = source.slice(source.indexOf('function assertWorkspaceRestart('), source.indexOf('const remoteSessionActivationBroker ='));
  const handler = source.slice(source.indexOf('    case "restart_session_model":'), source.indexOf('    case "repair_active_hooks":'));
  const id = 'target', expectedConversationId = 'conversation';
  const runtime = { aiToolId: 'codex', poolRouted: false };
  const ptys = new Map([[id, runtime]]), agentSessionIds = new Map([[id, expectedConversationId]]);
  const pending = new Map([['request', { id, previousRuntime: runtime, expectedConversationId, restart: true }]]);
  const canRestart = vi.fn(() => true), rememberSessionModel = vi.fn(async () => {}), action = vi.fn();
  const accountPool = { state: { enabled: false } };
  const command = runInNewContext(`${helper}\n(async (args, event) => { switch ('restart_session_model') { ${handler} } })`, {
    ptys, accountSwitches: new Set(), sessionRegistry: { writable: () => true },
    sessionModels: { agent: () => ({ aiToolId: 'codex' }), canRestart }, agentSessionIds,
    asString: value => value, remoteSessionActivationBroker: { pending }, coordinatorWebContentsId: 2,
    claimAgentForWindow: () => true, sessionService: { resolveExact: async () => expectedConversationId },
    accountTranscriptRoot: () => null, selectedAccountId: () => 'default',
    accountPool, codexAccounts: { isApiKey: id => id === "api-profile" }, rememberSessionModel, terminalSessions: { action },
  });
  const restart = () => command({ id, interrupt: true, activationRequestId: 'request' }, { sender: { id: 2 } });
  accountPool.state.enabled = true;
  await expect(restart()).rejects.toThrow('계정 분산 설정');
  accountPool.state.enabled = false;
  canRestart.mockReturnValueOnce(false);
  await expect(restart()).rejects.toThrow('입력 준비');
  rememberSessionModel.mockImplementationOnce(async () => { agentSessionIds.set(id, 'different'); });
  await expect(restart()).rejects.toThrow('대화');
  agentSessionIds.set(id, expectedConversationId);
  rememberSessionModel.mockImplementationOnce(async () => { pending.delete('request'); });
  const request = pending.get('request');
  await expect(restart()).rejects.toThrow();
  expect(action).not.toHaveBeenCalled();
  pending.set('request', request);
  accountPool.state.enabled = true;
  runtime.codexAccountId = 'api-profile';
  await expect(restart()).resolves.toMatchObject({ sessionId: expectedConversationId });
  expect(action).toHaveBeenCalledExactlyOnceWith(id, 'restart');
});
