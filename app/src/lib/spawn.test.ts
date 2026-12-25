import { beforeEach, describe, expect, it, vi } from "vitest";
import { LS_SSH_HOSTS, type Agent, type Project } from "../types";
import {
  addTerminalCompatibilityArgs,
  buildSpawnArgs,
  resolveLocalToolCommand,
  resolveRemoteToolCommand,
} from "./spawn";
import { applyAgentHookEvent } from "./agentActivity";

const { invokeMock } = vi.hoisted(() => ({ invokeMock: vi.fn() }));
vi.mock("../platform/runtime", () => ({ invoke: invokeMock }));

beforeEach(() => {
  invokeMock.mockReset();
  vi.unstubAllGlobals();
});

describe("inherited session launch", () => {
  it('reopens a proven empty startup without transcript fallback, an old pinned conversation or a repeated account handoff', async () => {
    invokeMock.mockResolvedValue('unrelated-old-conversation');
    const agent = { id: 'fresh', folder: 'C:/workspace', aiToolId: 'claude', pendingAccountHandoff: { toAccountId: 'default', prompt: 'Must not replay' } } as Agent;
    const result = await buildSpawnArgs(agent, null, vi.fn(), { freshSession: true });
    expect(result.initCommand).toBe('claude'); expect(result.initialPrompt).toBeUndefined(); expect(result.resumeContext).toBeUndefined();
    expect(invokeMock).not.toHaveBeenCalled();
    await expect(buildSpawnArgs(agent, { fresh: 'old-pinned' }, vi.fn(), { freshSession: true })).rejects.toThrow('대화 상태');
  });
  it("keeps the original conversation folder for fresh project-inherited sessions across later cwd changes", async () => {
    invokeMock.mockImplementation(async (_command, args) => args?.preferredSessionId || null);
    const projects: Project[] = [
      { id: "parent", name: "Parent", folder: "C:/original-parent", createdAt: 1 },
      { id: "child", name: "Child", folder: "C:/registered-child", createdAt: 1, hierarchy: { parentId: "parent", inheritFolder: true } },
    ];
    const initial = { id: "a", projectId: "child", folder: "C:/registered-child", aiToolId: "codex", runtimeStatus: "running", status: "running" } as Agent;
    const first = await buildSpawnArgs(initial, null, vi.fn(), { projects, agents: [initial] });
    const launched = applyAgentHookEvent({ ...initial, folder: first.cwd! }, { id: "a", event: "working", session_id: "fresh-owned-chat" });
    expect(launched.sessionHierarchy?.resumeContext).toEqual({ sessionId: "fresh-owned-chat", folder: "C:/original-parent" });
    const changed = projects.map(p => p.id === "parent" ? { ...p, folder: "C:/new-parent" } : p);
    const resumed = await buildSpawnArgs(launched, null, vi.fn(), { projects: changed, agents: [launched] });
    expect(resumed.cwd).toBe("C:/new-parent");
    expect(resumed.initCommand).toContain("resume fresh-owned-chat");
    expect(invokeMock).toHaveBeenLastCalledWith("resolve_cli_session", expect.objectContaining({ folder: "C:/original-parent", preferredSessionId: "fresh-owned-chat" }));
  });
  it("delivers project instructions, references and write-folder requests to the owned Codex launch", async () => {
    invokeMock.mockResolvedValue(null);
    const agent = { id: "a", projectId: "child", folder: "C:/child", aiToolId: "codex" } as Agent;
    const projects: Project[] = [
      { id: "parent", name: "Parent", folder: "C:/parent", createdAt: 1, hierarchy: { instructions: "Project parent rules" } },
      { id: "child", name: "Child", folder: "C:/child", createdAt: 1, hierarchy: { parentId: "parent", references: [{ projectId: "resources", path: "Client", scopes: ["code"], access: "write" }] } },
      { id: "resources", name: "Resources", folder: "C:/resources", createdAt: 1 },
    ];
    const result = await buildSpawnArgs(agent, null, vi.fn(), { projects, agents: [agent] });
    expect(result.cwd).toBe("C:/child");
    expect(result.initCommand).toContain("Project parent rules");
    expect(result.initCommand).toContain("C:/resources/Client");
    expect(result.sessionReferenceFolders).toEqual([{ path: "C:/resources/Client", access: "write" }]);
    expect(invokeMock).toHaveBeenCalledWith("resolve_cli_session", expect.objectContaining({ agentId: "a", folder: "C:/child" }));
  });
  it("resolves inherited folder and model at spawn without changing own settings or resume ownership", async () => {
    invokeMock.mockResolvedValue(null);
    const parent = { id: "parent", projectId: "p", folder: "C:/parent", aiToolId: "codex", modelSettings: { model: "parent-model", effort: "high" }, sessionHierarchy: { instructions: "Parent's rules\nStay in scope" } } as Agent;
    const child = { id: "child", projectId: "p", folder: "C:/old", aiToolId: "codex", modelSettings: { model: "own-model" }, sessionHierarchy: { parentId: "parent", inheritModel: true, instructions: "Child rules" } } as Agent;
    const result = await buildSpawnArgs(child, null, vi.fn(), { agents: [parent, child] });
    expect(result.cwd).toBe("C:/parent");
    expect(result.modelSettings).toEqual(parent.modelSettings);
    expect(result.initCommand).toContain("developer_instructions=");
    expect(result.initCommand).toContain("Child rules");
    expect(child.modelSettings).toEqual({ model: "own-model" });
    expect(invokeMock).toHaveBeenCalledWith("resolve_cli_session", expect.objectContaining({ agentId: "child", folder: "C:/old" }));
    expect(result.initCommand).not.toContain("resume parent");
  });
  it.each(["codex", "claude"])("keeps the owned %s conversation across inherited folder changes and subsequent launches", async aiToolId => {
    const parent = { id: "parent", projectId: "p", folder: "C:/next", aiToolId } as Agent;
    const child = { id: "child", projectId: "p", folder: "C:/original", aiToolId, lastSessionId: "own-chat", sessionHierarchy: { parentId: "parent" } } as Agent;
    invokeMock.mockImplementation(async (_command, args) => args.folder === "C:/original" ? "own-chat" : null);
    const first = await buildSpawnArgs(child, null, vi.fn(), { agents: [parent, child] });
    expect(first).toMatchObject({ cwd: "C:/next", resumeContext: { sessionId: "own-chat", folder: "C:/original" } });
    expect(first.initCommand).toContain(aiToolId === "codex" ? "resume own-chat" : "--resume own-chat");
    if (aiToolId === "codex") expect(first.initCommand).toContain('tui.resume_cwd="current"');
    const relaunched = { ...child, folder: "C:/next", sessionHierarchy: { ...child.sessionHierarchy, resumeContext: first.resumeContext } };
    const save = vi.fn();
    const second = await buildSpawnArgs(relaunched, null, save, { agents: [parent, relaunched], resumeSessionId: "own-chat" });
    expect(second.initCommand).toContain("own-chat");
    expect(save).not.toHaveBeenCalled();
  });
  it("ignores an old lookup folder when switching to a different conversation", async () => {
    invokeMock.mockResolvedValue("new-chat");
    const child = { id: "child", folder: "C:/new", aiToolId: "codex", lastSessionId: "new-chat", sessionHierarchy: { resumeContext: { sessionId: "old-chat", folder: "C:/old" } } } as Agent;
    const result = await buildSpawnArgs(child, null, vi.fn());
    expect(invokeMock).toHaveBeenCalledWith("resolve_cli_session", expect.objectContaining({ folder: "C:/new", preferredSessionId: "new-chat" }));
    expect(result.resumeContext).toEqual({ sessionId: "new-chat", folder: "C:/new" });
  });
  it("passes multiline Claude guidance separately from user launch arguments", async () => {
    invokeMock.mockResolvedValue(null);
    const child = { id: "child", folder: "C:/project", aiToolId: "claude", sessionHierarchy: { instructions: "First line\nSecond line" } } as Agent;
    const result = await buildSpawnArgs(child, null, vi.fn());
    expect(result.sessionInstructions).toBe("First line\nSecond line");
    expect(result.launchOptions).toBeUndefined();
  });
});

describe("Antigravity terminal sessions", () => {
  it("resumes only the resolved conversation and propagates missing-session errors", async () => {
    const id = "11111111-1111-4111-8111-111111111111";
    const agent = { id: "agy-a", aiToolId: "agy", folder: "C:/workspace", dangerous: true } as Agent;
    invokeMock.mockResolvedValue(id);
    const save = vi.fn();
    expect((await buildSpawnArgs(agent, null, save)).initCommand).toBe(`agy --conversation ${id} --dangerously-skip-permissions`);
    expect(save).toHaveBeenCalledWith(agent.id, id);
    invokeMock.mockRejectedValue(new Error("Saved Antigravity conversation is unavailable"));
    await expect(buildSpawnArgs(agent, null, save)).rejects.toThrow("unavailable");
  });
  it("prefers a pinned conversation and rejects unsafe resolved IDs", async () => {
    const id = "11111111-1111-4111-8111-111111111111";
    const agent = { id: "agy-a", aiToolId: "agy", lastSessionId: "old", folder: "C:/workspace" } as Agent;
    invokeMock.mockResolvedValue(id);
    await buildSpawnArgs(agent, { "agy-a": id }, vi.fn());
    expect(invokeMock).toHaveBeenCalledWith("resolve_cli_session", expect.objectContaining({ preferredSessionId: id }));
    invokeMock.mockResolvedValue("x; echo unsafe");
    await expect(buildSpawnArgs(agent, null, vi.fn())).rejects.toThrow("Invalid Antigravity");
  });
  it("rejects a saved Gemini session instead of silently launching a shell", async () => {
    await expect(buildSpawnArgs({ id: "legacy", aiToolId: "gemini" } as Agent, null, vi.fn())).rejects.toThrow("Gemini CLI was removed");
  });
  it("launches Antigravity with its own approval flag and native Windows SSH command", async () => {
    const agent = { id: "agy-a", aiToolId: "agy", folder: "C:/workspace", dangerous: true } as Agent;
    expect((await buildSpawnArgs(agent, null, vi.fn())).initCommand).toBe("agy --dangerously-skip-permissions");
    expect(resolveRemoteToolCommand("agy", "agy", { remoteOs: "windows" })).toBe("agy");
  });
  it.each([false, true])("starts new conversations with dangerous=%s when no owned ID exists", async dangerous => {
    const agent = { id: "agy-a", aiToolId: "agy", folder: "C:/workspace", dangerous } as Agent;
    const result = await buildSpawnArgs(agent, null, vi.fn());
    expect(result).toMatchObject({ initCommand: dangerous ? "agy --dangerously-skip-permissions" : "agy", cwd: "C:/workspace", ssh: null });
    expect(invokeMock).toHaveBeenCalledWith("resolve_cli_session", expect.objectContaining({ aiToolId: "agy", agentId: "agy-a", preferredSessionId: null }));
  });
  it("uses the Windows SSH shim and leaves POSIX commands portable", () => {
    expect(resolveRemoteToolCommand("agy", "agy", { remoteOs: "windows" })).toBe("agy");
    expect(resolveRemoteToolCommand("agy", "agy", { remoteOs: "posix" })).toBe("agy");
    expect(resolveRemoteToolCommand("agy", "agy", { remoteOs: "windows", preferCmdShim: false })).toBe("agy");
  });
});

it("preserves saved shell commands and refuses a missing SSH target", async () => {
  const agent = { id: "shell", aiToolId: "none", folder: "C:/workspace", shellCommand: "echo fixture" } as Agent;
  expect(await buildSpawnArgs(agent, null, vi.fn())).toMatchObject({ initCommand: "echo fixture", cwd: "C:/workspace", ssh: null });
  vi.stubGlobal("localStorage", { getItem: () => null });
  await expect(buildSpawnArgs({ ...agent, sshHostId: "remote" }, null, vi.fn())).rejects.toThrow();
  vi.stubGlobal("localStorage", { getItem: (key: string) => key === LS_SSH_HOSTS ? JSON.stringify([{ id: "remote", host: "example.test", user: "fixture", remoteOs: "posix" }]) : null });
  expect(await buildSpawnArgs({ ...agent, sshHostId: "remote", remoteFolder: "/srv/project" }, null, vi.fn())).toMatchObject({ initCommand: "echo fixture", cwd: null, ssh: { hostId: "remote", remoteFolder: "/srv/project" } });
  expect(invokeMock).not.toHaveBeenCalled();
});

describe("resolveLocalToolCommand", () => {
  it("keeps built-in agent commands portable on local Windows", () => {
    expect(resolveLocalToolCommand("codex", "codex")).toBe("codex");
    expect(resolveLocalToolCommand("claude", "claude")).toBe("claude");
    expect(resolveLocalToolCommand("qwen", "qwen")).toBe("qwen");
    expect(resolveLocalToolCommand("cline", "cline")).toBe("cline");
  });

  it("keeps custom commands unchanged", () => {
    expect(
      resolveLocalToolCommand("codex", "C:\\Tools\\codex.exe")
    ).toBe("C:\\Tools\\codex.exe");
  });
});

describe("resolveRemoteToolCommand", () => {
  it("uses .cmd shims for Codex on Windows SSH by default", () => {
    expect(
      resolveRemoteToolCommand("codex", "codex", { remoteOs: "windows" })
    ).toBe("codex.cmd");
  });

  it("uses .cmd shims for Claude on Windows SSH by default", () => {
    expect(
      resolveRemoteToolCommand("claude", "claude", { remoteOs: "windows" })
    ).toBe("claude.cmd");
  });

  it("keeps POSIX remote commands unchanged", () => {
    expect(
      resolveRemoteToolCommand("codex", "codex", { remoteOs: "posix" })
    ).toBe("codex");
  });

  it("allows Windows hosts to opt out", () => {
    expect(
      resolveRemoteToolCommand("codex", "codex", {
        remoteOs: "windows",
        preferCmdShim: false,
      })
    ).toBe("codex");
  });
});

describe("addTerminalCompatibilityArgs", () => {
  it("runs new Codex sessions in the normal terminal buffer", () => {
    expect(addTerminalCompatibilityArgs("codex", "codex.cmd")).toBe(
      "codex.cmd --no-alt-screen"
    );
  });

  it("runs resumed Codex sessions in the normal terminal buffer", () => {
    expect(
      addTerminalCompatibilityArgs("codex", "codex resume session-123")
    ).toBe("codex resume session-123 --no-alt-screen");
  });

  it("does not duplicate the flag or modify other tools", () => {
    expect(
      addTerminalCompatibilityArgs("codex", "codex --no-alt-screen")
    ).toBe("codex --no-alt-screen");
    expect(addTerminalCompatibilityArgs("claude", "claude")).toBe("claude");
  });

  it("skips the flag when the session opts into alt-screen", () => {
    expect(addTerminalCompatibilityArgs("codex", "codex.cmd", true)).toBe(
      "codex.cmd"
    );
    expect(
      addTerminalCompatibilityArgs("codex", "codex resume session-123", true)
    ).toBe("codex resume session-123");
  });
});

describe("buildSpawnArgs resume recovery", () => {
  const agent = {
    id: "agent-a",
    projectId: "project-a",
    name: "A",
    folder: "C:\\workspace",
    aiToolId: "codex",
    aiLabel: "Codex",
    dangerous: false,
    status: "idle",
    createdAt: 1,
  } as Agent;
  it.each(["codex", "claude"])("requires the exact existing %s conversation for a model restart", async aiToolId => {
    invokeMock.mockResolvedValue("saved");
    const result = await buildSpawnArgs({ ...agent, aiToolId }, null, vi.fn(), { resumeSessionId: "saved" });
    expect(result.initCommand).toContain(aiToolId === "claude" ? "--resume saved" : "resume saved");
    expect(invokeMock).toHaveBeenLastCalledWith("resolve_cli_session", expect.objectContaining({ strictExact: true, preferredSessionId: "saved" }));
    invokeMock.mockResolvedValue(null);
    await expect(buildSpawnArgs({ ...agent, aiToolId }, null, vi.fn(), { resumeSessionId: "saved" })).rejects.toThrow("conversation is unavailable");
  });
  it("requires the exact suspended conversation even for the existing login", async () => {
    const suspended = {...agent,idleResumeSessionId:"saved",lastSessionId:"saved"};
    invokeMock.mockResolvedValue("saved");
    expect((await buildSpawnArgs(suspended,null,vi.fn())).initCommand).toContain("resume saved");
    expect(invokeMock).toHaveBeenLastCalledWith("resolve_cli_session",expect.objectContaining({strictExact:true,preferredSessionId:"saved"}));
    invokeMock.mockResolvedValue("different");
    await expect(buildSpawnArgs(suspended,null,vi.fn())).rejects.toThrow("suspended conversation");
    invokeMock.mockRejectedValue(Error("unavailable"));
    await expect(buildSpawnArgs(suspended,null,vi.fn())).rejects.toThrow("unavailable");
  });
  it("transports advanced settings without merging them into generated shell text", async () => {
    const launchOptions = { executable: "", args: ["--profile", "work space"], env: [{ name: "LANG", value: "ko" }] };
    invokeMock.mockImplementation(async command => command === "runtime_flags" ? { advanced_launch_options: true } : "saved-session");
    const result = await buildSpawnArgs({ ...agent, launchOptions }, null, vi.fn());
    expect(result.initCommand).toBe("codex resume saved-session --no-alt-screen -c mcp_servers.multiagent_browser.enabled=true");
    expect(result.launchOptions).toEqual(launchOptions);
    expect(result.launchOptions).not.toBe(launchOptions);
  });
  it("requires a capable backend rather than silently ignoring new options in a stale dev process", async () => {
    invokeMock.mockResolvedValue({});
    await expect(buildSpawnArgs({ ...agent, launchOptions: { executable: "", args: ["--profile", "work"], env: [] } }, null, vi.fn())).rejects.toThrow("Restart the app");
  });
  it("does not send local advanced settings to SSH", async () => {
    vi.stubGlobal("localStorage", { getItem: (key: string) => key === LS_SSH_HOSTS ? JSON.stringify([{ id: "remote", host: "example.test", user: "user", remoteOs: "windows" }]) : null });
    const result = await buildSpawnArgs({ ...agent, sshHostId: "remote", launchOptions: { executable: "C:/local/cli.exe", args: ["local"], env: [] } }, null, vi.fn());
    expect(result.launchOptions).toBeUndefined();
    expect(result.initCommand).toBe("codex.cmd --no-alt-screen");
    expect(invokeMock).not.toHaveBeenCalled();
  });

  it("recovers a missing localStorage id from the per-agent backend index", async () => {
    invokeMock.mockResolvedValueOnce("session-from-hook-index");
    const setAgentSessionId = vi.fn();

    const result = await buildSpawnArgs(agent, null, setAgentSessionId);

    expect(invokeMock).toHaveBeenCalledWith("resolve_cli_session", {
      aiToolId: "codex",
      folder: "C:\\workspace",
      agentId: "agent-a",
      agentName: "A",
      preferredSessionId: null,
    });
    expect(result.initCommand).toBe(
      "codex resume session-from-hook-index --no-alt-screen -c mcp_servers.multiagent_browser.enabled=true"
    );
    expect(setAgentSessionId).toHaveBeenCalledWith(
      "agent-a",
      "session-from-hook-index"
    );
  });

  it("keeps a stored resume id when validation is temporarily unavailable", async () => {
    invokeMock.mockRejectedValueOnce(new Error("temporary scan failure"));
    const setAgentSessionId = vi.fn();

    const result = await buildSpawnArgs(
      { ...agent, lastSessionId: "stored-session" },
      null,
      setAgentSessionId
    );

    expect(result.initCommand).toBe(
      "codex resume stored-session --no-alt-screen -c mcp_servers.multiagent_browser.enabled=true"
    );
    expect(setAgentSessionId).not.toHaveBeenCalled();
  });

  it("does not silently discard an invalid pinned resume target", async () => {
    invokeMock.mockResolvedValueOnce(null);

    const result = await buildSpawnArgs(
      { ...agent, lastSessionId: "newer-session" },
      { "agent-a": "pinned-session" },
      vi.fn()
    );

    expect(result.initCommand).toBe(
      "codex resume pinned-session --no-alt-screen -c mcp_servers.multiagent_browser.enabled=true"
    );
  });

  it("scopes managed account resume lookup and forces file credentials", async () => {
    invokeMock.mockResolvedValueOnce("work-session");
    const result = await buildSpawnArgs({ ...agent, codexAccountId: "work" }, null, vi.fn());
    expect(invokeMock).toHaveBeenCalledWith("resolve_cli_session", expect.objectContaining({ codexAccountId: "work" }));
    expect(result.initCommand).toContain("codex resume work-session");
    expect(result.initCommand).toContain("-c cli_auth_credentials_store=file");
  });

  it("passes the selected Claude account when resuming", async () => {
    invokeMock.mockResolvedValueOnce("claude-work-session");
    const result = await buildSpawnArgs({ ...agent, aiToolId: "claude", claudeAccountId: "work" }, null, vi.fn());
    expect(invokeMock).toHaveBeenCalledWith("resolve_cli_session", expect.objectContaining({ aiToolId: "claude", claudeAccountId: "work" }));
    expect(result.initCommand).toBe("claude --resume claude-work-session");
  });

  it.each(["codex", "claude"])("refuses unverified managed %s resume targets", async (provider) => {
    const managed = { ...agent, aiToolId: provider, codexAccountId: "work", claudeAccountId: "work", lastSessionId: "old-session" };
    invokeMock.mockRejectedValueOnce(new Error("lookup unavailable"));
    await expect(buildSpawnArgs(managed, null, vi.fn())).rejects.toThrow("lookup unavailable");
    invokeMock.mockResolvedValueOnce(null);
    await expect(buildSpawnArgs(managed, { "agent-a": "other-account-session" }, vi.fn())).rejects.toThrow();
  });

  it("ignores legacy content workers on resume and preserves user instructions", async () => {
    invokeMock.mockResolvedValueOnce("existing-session");
    const legacy = { ...agent, lastSessionId: "existing-session", sessionHierarchy: { instructions: "Keep the user's instructions.\nUse Korean." }, workerSettings: { documents: "codex-luna-max", html: "claude-opus" } };
    const result = await buildSpawnArgs(legacy, null, vi.fn());
    expect(result.initCommand).toContain("codex resume existing-session --no-alt-screen");
    expect(result.initCommand).toContain("developer_instructions=");
    expect(result.initCommand).toContain("user\\u0027s");
    expect(result.initCommand).not.toMatch(/default_subagent|multiagent_docs_writer|multiagent_html_builder|features.multi_agent|agents.enabled|claude -p/);
    expect(invokeMock.mock.calls.some(([command]) => command === "prepare_worker_roles")).toBe(false);
  });

  it("passes a pending handoff only to a fresh target-account conversation", async () => {
    invokeMock.mockResolvedValueOnce(null);
    const handoff = { id: "h", fromAccountId: "default", toAccountId: "work", createdAt: 1, prompt: "[Account switch handoff] Continue here" };
    const fresh = await buildSpawnArgs({ ...agent, codexAccountId: "work", pendingAccountHandoff: handoff }, null, vi.fn());
    expect(fresh.initialPrompt).toBe(handoff.prompt);

    invokeMock.mockResolvedValueOnce("existing-work-session");
    const resumed = await buildSpawnArgs({ ...agent, codexAccountId: "work", pendingAccountHandoff: handoff }, null, vi.fn());
    expect(resumed.initialPrompt).toBeUndefined();
    expect(resumed.initCommand).toContain("resume existing-work-session");
  });
});

describe('Claude automatic routing', () => {
  const session = { id: 'worker', aiToolId: 'claude', folder: 'C:/project', claudeAutoRoute: true, claudeAccountId: 'default' } as Agent;
  it('binds a new session to the planned profile without a foreign resume', async () => {
    const commit = vi.fn();
    invokeMock.mockResolvedValueOnce({ accountId: 'work' }).mockResolvedValueOnce(null);
    const result = await buildSpawnArgs(session, null, commit, { freshSession: true });
    expect(result.claudeAccountId).toBe('work');
    expect(result.initCommand).toBe('claude');
    expect(result.initialPrompt).toBeUndefined();
    expect(commit).toHaveBeenCalledWith('worker', null, expect.objectContaining({ claudeAccountId: 'work' }));
    expect(invokeMock.mock.calls.map(c => c[0])).toEqual(['claude_route_plan', 'claude_accounts_switch']);
  });
  it('hands off text on a verified interruption without resuming the previous profile', async () => {
    const commit = vi.fn();
    invokeMock.mockResolvedValueOnce(null);
    const result = await buildSpawnArgs({ ...session, lastSessionId: 'old', claudeAccountSessions: { work: 'stale' } }, null, commit,
      { claudeHandoff: { accountId: 'work', blocks: [
        { role: 'user', kind: 'text', text: '작업 계속' }, { role: 'tool', kind: 'tool-result', text: 'private-data' },
        { role: 'assistant', kind: 'reasoning', text: 'private-data' },
      ] } });
    expect(result.initialPrompt).toContain('작업 계속');
    expect(result.initialPrompt).not.toContain('private-data');
    expect(result.initCommand).toBe('claude');
    expect(commit.mock.calls[0][2].claudeAccountSessions.default).toBe('old');
    expect(invokeMock.mock.calls.map(c => c[0])).toEqual(['claude_accounts_switch']);
  });
  it('rejects mismatched history and never commits a failed switch', async () => {
    const commit = vi.fn();
    invokeMock.mockResolvedValueOnce({ accountId: 'b' }).mockResolvedValueOnce({ sessionId: 'other', blocks: [] });
    await expect(buildSpawnArgs({ ...session, lastSessionId: 'old' }, null, commit)).rejects.toThrow('현재 대화');
    invokeMock.mockResolvedValueOnce({ accountId: 'b' }).mockRejectedValueOnce(new Error('changed'));
    await expect(buildSpawnArgs(session, null, commit)).rejects.toThrow('changed');
    expect(commit).not.toHaveBeenCalled();
  });
  it('leaves pinned and exact resumes and manual sessions alone', async () => {
    invokeMock.mockResolvedValue('old');
    for (const args of [
      buildSpawnArgs(session, { worker: 'old' }, vi.fn()),
      buildSpawnArgs(session, null, vi.fn(), { resumeSessionId: 'old' }),
      buildSpawnArgs({ ...session, claudeAutoRoute: false }, null, vi.fn()),
    ]) expect((await args).initCommand).toContain('--resume old');
    expect(invokeMock.mock.calls.every(c => c[0] === 'resolve_cli_session')).toBe(true);
  });
});
