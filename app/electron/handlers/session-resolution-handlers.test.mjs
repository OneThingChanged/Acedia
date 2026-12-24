import { expect, it, vi } from "vitest";
import { createSessionResolutionHandlers } from "./session-resolution-handlers.mjs";

const request = { agentId: "editor", aiToolId: "codex", codexAccountId: "first", folder: "/project" };

function fixture() {
  const accountBindings = new Map();
  const agentTranscripts = new Map([["editor", "existing"]]);
  const sessionService = { resolve: vi.fn(async () => "found") };
  const handlers = createSessionResolutionHandlers({
    sessionService, accountBindings, agentTranscripts,
    accountSwitches: new Set(), ptys: new Map(), agentSessionIds: new Map(),
    agentTranscriptTool: new Map(), transcriptMissUntil: new Map(),
    accountsForTool: () => ({ home: vi.fn() }),
    accountTranscriptRoot: (_, id) => "/accounts/" + id,
  });
  return { handlers, accountBindings, agentTranscripts, sessionService };
}

it("reserves shared-folder fallback for explicit relinking", async () => {
  const { handlers, sessionService, accountBindings, agentTranscripts } = fixture();
  await handlers.resolve_cli_session(request);
  expect(sessionService.resolve).toHaveBeenCalledWith(expect.objectContaining({
    allowFolderFallback: false, transcriptRoot: "/accounts/first",
  }));
  expect(accountBindings.get("editor").sessionId).toBe("found");
  expect(agentTranscripts.has("editor")).toBe(false);
  await handlers.relink_cli_session(request);
  expect(sessionService.resolve).toHaveBeenLastCalledWith(expect.objectContaining({
    allowFolderFallback: true, preferredSessionId: null,
  }));
});

it("keeps the new account and transcript if the binding changes during resolution", async () => {
  const { handlers, accountBindings, agentTranscripts } = fixture();
  const pending = handlers.resolve_cli_session(request);
  const next = { toolId: "codex", accountId: "second" };
  accountBindings.set("editor", next);
  await expect(pending).rejects.toThrow(/계정 선택/);
  expect(accountBindings.get("editor")).toBe(next);
  expect(agentTranscripts.get("editor")).toBe("existing");
});
