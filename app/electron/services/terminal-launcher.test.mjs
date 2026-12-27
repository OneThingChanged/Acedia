import os from "node:os";
import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createTerminalLauncher, referenceFolderArgs } from "./terminal-launcher.mjs";
import { TerminalSessionService } from "./terminal-session-service.mjs";
import { SessionModelMemory } from "./session-model-memory.mjs";
import { SessionModelDefaults } from "./session-model-defaults.mjs";

const fixtures = [];
function deferred() {
  let resolve;
  const promise = new Promise(done => { resolve = done; });
  return { promise, resolve };
}

function fixture() {
  const sessions = new TerminalSessionService();
  const ports = new Set();
  const processes = [];
  const hookService = {
    port: 12345, token: "fixture-token", infoPath: path.join(os.tmpdir(), "fixture", "hook-info.json"), runtimeId: "fixture-runtime",
    setupProject: vi.fn(async () => {}),
    setupCodexHome: vi.fn(async () => {}),
    setupClaudeHome: vi.fn(async () => {}),
  };
  const providers = Object.fromEntries(["codex", "claude"].map(provider => [provider, {
    environment: vi.fn(id => ({
      Path: "fixture-path", NO_COLOR: "1",
      [provider === "codex" ? "CODEX_HOME" : "CLAUDE_CONFIG_DIR"]: path.join(os.tmpdir(), "acedia-launch-test", provider, id),
    })),
  }]));
  const dependencies = {
    terminalSessions: sessions, hookService,
    ensureBrowserIntegrationReady: vi.fn(async () => {}),
    waitForHooks: vi.fn(async () => {}),
    accountsForTool: vi.fn(tool => providers[tool] ?? null),
    accountBindings: new Map(), accountSwitches: new Set(),
    defaultShell: () => "/bin/bash",
    allocateRemotePort: vi.fn(() => { ports.add(49152); return 49152; }),
    releaseRemotePort: vi.fn(port => ports.delete(port)),
    sshPasswords: new Map([["host-a", "fixture-password"]]),
    resolveSshExecutable: () => "ssh",
    browserMcpScriptPath: "/fixture/browser-mcp.mjs",
    development: true, platform: "linux", baseEnv: { Path: "base-path" },
    spawnProcess: vi.fn(() => {
      let onData;
      const process = {
        write: vi.fn(), kill: vi.fn(), resize: vi.fn(),
        onData: callback => { onData = callback; }, onExit: vi.fn(),
        emitData: value => onData(value),
      };
      processes.push(process);
      return process;
    }),
  };
  const args = { id: "session-a", aiToolId: "codex", codexAccountId: "account-a", cwd: os.tmpdir() };
  const test = { dependencies, sessions, ports, processes, providers, args };
  fixtures.push(test);
  return { ...test, launch: createTerminalLauncher(dependencies) };
}

afterEach(() => {
  for (const { sessions } of fixtures.splice(0)) sessions.closeAll();
  vi.useRealTimers();
});

describe("terminal launch lifecycle", () => {
  it('launches automatic Claude on the assigned home and registers the policy on the live terminal', async () => {
    const f = fixture(), launch = createTerminalLauncher(f.dependencies);
    await launch({ ...f.args, aiToolId: 'claude', claudeAccountId: 'account-b', claudeAutoRoute: true });
    expect(f.sessions.get(f.args.id)).toMatchObject({ claudeAccountId: 'account-b', claudeAutoRoute: true });
    expect(f.dependencies.spawnProcess.mock.calls[0][2].env.CLAUDE_CONFIG_DIR).toContain('account-b');
  });
  it.each(['codex', 'claude'])('retains only the exact %s resume identity and copies it before registering a PTY', async provider => {
    const f = fixture(), registered = vi.fn();
    const context = { sessionId: 'existing-thread', folder: os.tmpdir() };
    const launch = createTerminalLauncher({ ...f.dependencies, onRegistered: registered });
    await launch({ ...f.args, aiToolId: provider, initCommand: provider === 'codex' ? 'codex resume existing-thread' : 'claude --resume existing-thread', resumeContext: context });
    const entry = f.sessions.get(f.args.id);
    expect(entry.resumeContext).toEqual(context); expect(entry.resumeContext).not.toBe(context);
    expect(registered).toHaveBeenCalledWith(entry);
    context.sessionId = 'changed-after-spawn'; expect(entry.resumeContext.sessionId).toBe('existing-thread');
  });

  it('rejects stale, conflicting or remote resume metadata before creating a process', async () => {
    const f = fixture(), resumeContext = { sessionId: 'original', folder: os.tmpdir() };
    for (const patch of [
      { initCommand: 'codex' }, { initCommand: 'codex resume another' }, { initCommand: 'echo resume original' },
      { initCommand: 'codex resume original resume another' },
      { initCommand: 'codex resume original', launchOptions: { args: ['--resume', 'another'] } },
      { initCommand: 'codex resume original', ssh: { host: 'example.invalid' } },
    ]) await expect(f.launch({ ...f.args, resumeContext, ...patch })).rejects.toThrow(/resume|Resume/);
    expect(f.dependencies.spawnProcess).not.toHaveBeenCalled(); expect(f.sessions.has(f.args.id)).toBe(false);
  });
  it('enables Qwen atomic repaints only on local terminals and preserves an explicit opt-out', async () => {
    const f = fixture();
    await f.launch({ ...f.args, aiToolId: 'qwen' });
    expect(f.dependencies.spawnProcess.mock.calls[0][2].env.QWEN_CODE_SYNCHRONIZED_OUTPUT).toBe('1');
    await f.launch({ ...f.args, id: 'opt-out', aiToolId: 'qwen',
      launchOptions: { env: [{ name: 'QWEN_CODE_SYNCHRONIZED_OUTPUT', value: '0' }] } });
    expect(f.dependencies.spawnProcess.mock.calls[1][2].env.QWEN_CODE_SYNCHRONIZED_OUTPUT).toBe('0');
    await f.launch({ ...f.args, id: 'remote', aiToolId: 'qwen', ssh: { host: 'fixture.invalid', username: 'test', authMethod: 'key' } });
    expect(f.dependencies.spawnProcess.mock.calls[2][2].env).not.toHaveProperty('QWEN_CODE_SYNCHRONIZED_OUTPUT');
    expect(f.dependencies.baseEnv).not.toHaveProperty('QWEN_CODE_SYNCHRONIZED_OUTPUT');
  });
  it('defaults npm install confirmation to yes only for local Qwen Dangerous launches', async () => {
    const f = fixture();
    for (const [id, options] of Object.entries({
      dangerous: { aiToolId: 'qwen', initCommand: 'qwen --yolo' },
      normal: { aiToolId: 'qwen', initCommand: 'qwen' },
      codex: { aiToolId: 'codex', initCommand: 'codex --yolo' },
      ssh: { aiToolId: 'qwen', initCommand: 'qwen --yolo', ssh: { host: 'fixture.invalid', user: 'test', authMethod: 'key' } },
      override: { aiToolId: 'qwen', initCommand: 'qwen --yolo',
        launchOptions: { env: [{ name: 'NPM_CONFIG_YES', value: 'false' }] } },
    })) {
      await f.launch({ ...f.args, id, ...options });
      const env = f.dependencies.spawnProcess.mock.lastCall[2].env;
      expect(env.npm_config_yes).toBe(id === 'dangerous' ? 'true' : undefined);
      if (id === 'override') expect(env.NPM_CONFIG_YES).toBe('false');
    }
    expect(f.dependencies.baseEnv).not.toHaveProperty('npm_config_yes');
  });
  it('refreshes newly installed CLI paths before per-session environment overrides, preserving account isolation', async () => {
    const f = fixture(), refreshPath = vi.fn(env => ({ ...env, Path: env.Path + ';new-install' }));
    const launch = createTerminalLauncher({ ...f.dependencies, refreshPath, platform: 'win32', defaultShell: () => 'powershell.exe' });
    await launch({ ...f.args, aiToolId: 'claude', claudeAccountId: 'account-a' });
    expect(f.dependencies.spawnProcess.mock.calls[0][2].env.Path).toBe('fixture-path;new-install');
    expect(f.providers.claude.environment.mock.results[0].value.Path).toBe('fixture-path');
    await launch({ ...f.args, id: 'session-b', aiToolId: 'claude', claudeAccountId: 'account-b',
      launchOptions: { env: [{ name: 'PATH', value: 'explicit-session-path' }] } });
    const env = f.dependencies.spawnProcess.mock.calls[1][2].env;
    expect(env.PATH).toBe('explicit-session-path'); expect(env).not.toHaveProperty('Path');
    expect(env.CLAUDE_CONFIG_DIR).toContain('account-b');
    expect(refreshPath).toHaveBeenCalledTimes(2);
  });
  it.each(["codex", "claude"])("passes Acedia defaults through the unconfigured %s launch and remembers a later terminal change", async aiToolId => {
    vi.useFakeTimers();
    const f = fixture();
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "acedia-default-launch-"));
    const defaults = new SessionModelDefaults(path.join(root, "defaults.json"));
    const memory = new SessionModelMemory(path.join(root, "memory.json"), { defaultSettings: args => defaults.get(args.aiToolId).settings });
    const launch = createTerminalLauncher({ ...f.dependencies, accountPoolLaunch: () => null,
      resolveModelSettings: args => memory.resolve(args), onRegistered: entry => memory.started(entry) });
    try {
      const args = { ...f.args, aiToolId, claudeAccountId: "account-a", initCommand: aiToolId === "codex" ? "codex resume saved-id" : "claude --resume saved-id" };
      await launch(args); await vi.advanceTimersByTimeAsync(600);
      const entry = f.sessions.get(args.id);
      const expected = defaults.get(aiToolId).settings;
      expect(entry.modelSettings).toEqual(expected);
      expect(f.processes[0].write.mock.calls[0][0]).toContain(`'--model' '${expected.model}'`);
      expect(f.providers[aiToolId].environment).toHaveBeenCalledWith("account-a");
      entry.runtimeModelSettings = { model: "terminal-choice", effort: "high" }; memory.remember(entry);
      f.sessions.close(args.id);
      await launch(args); await vi.advanceTimersByTimeAsync(600);
      expect(f.processes[1].write.mock.calls[0][0]).toContain("'--model' 'terminal-choice'");
    } finally { fs.rmSync(root, { recursive: true }); }
  });
  it("restores the last native session settings and applies a staged model without losing Fast", async () => {
    vi.useFakeTimers(); const f = fixture();
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "acedia-launch-memory-"));
    const memory = new SessionModelMemory(path.join(root, "session-model-memory.json"));
    f.sessions.onBeforeClose = entry => memory.remember(entry);
    const callbacks = [];
    const launch = createTerminalLauncher({ ...f.dependencies,
      resolveModelSettings: args => memory.resolve(args), onRegistered: entry => memory.started(entry),
      onModelSettings: entry => memory.remember(entry),
      accountPoolLaunch: async (_id, _fixed, _resume, context) => {
        callbacks.push(context.onThreadSettings);
        context.onThreadSettings({ settings: { model: "gpt-6-astra", effort: "max", serviceTier: "fast" } });
        return { env: { ACEDIA_CODEX_REMOTE_TOKEN: "fixture" }, args: ["--remote", "ws://127.0.0.1:12345"] };
      },
    });
    const original = { model: "gpt-6-sol", effort: "low" };
    try {
      await launch({ ...f.args, modelSettings: original, initCommand: "codex resume saved-id" });
      expect(memory.record(f.args).settings).toEqual({ model: "gpt-6-astra", effort: "max", serviceTier: "fast" });
      f.sessions.action(f.args.id, "sleep");
      const reopened = new SessionModelMemory(memory.file);
      expect(reopened.resolve({ ...f.args, modelSettings: original }).settings).toEqual(memory.record(f.args).settings);
      memory.stage(f.args, { model: "gpt-6-luna", effort: "medium" });
      await launch({ ...f.args, modelSettings: original, initCommand: "codex resume saved-id" });
      const nextEntry = f.sessions.get(f.args.id);
      expect(nextEntry.modelSettings).toEqual({ model: "gpt-6-luna", effort: "medium", serviceTier: "fast" });
      await vi.advanceTimersByTimeAsync(600);
      const command = f.processes[1].write.mock.calls[0][0];
      expect(command).toContain("saved-id"); expect(command).toContain('service_tier="fast"');
      expect(command).toContain('model_reasoning_effort="medium"');
      expect(command).toContain("gpt-6-luna");
      callbacks[0]({ settings: { model: "stale", effort: "low", serviceTier: null } });
      expect(nextEntry.runtimeModelSettings.model).toBe("gpt-6-astra");
    } finally { f.sessions.closeAll(); fs.rmSync(root, { recursive: true }); }
  });
  it('grants additional CLI folders only for explicit write references', async () => {
    expect(referenceFolderArgs([{ path: os.tmpdir(), access: 'read' }], 'codex')).toEqual([]);
    expect(referenceFolderArgs([{ path: os.tmpdir(), access: 'write' }], 'codex')).toEqual(['--add-dir', path.resolve(os.tmpdir())]);
    expect(() => referenceFolderArgs([{ path: '../relative', access: 'write' }], 'codex')).toThrow('Invalid reference');
    expect(() => referenceFolderArgs([{ path: os.tmpdir(), access: 'write' }], 'codex', true)).toThrow('Unsupported');
    const f = fixture();vi.useFakeTimers();
    await f.launch({ ...f.args, initCommand: 'codex', sessionReferenceFolders: [{ path: os.tmpdir(), access: 'write' }] });
    await vi.advanceTimersByTimeAsync(600);
    expect(f.processes[0].write.mock.calls[0][0]).toContain('--add-dir');
  });
  it('appends multiline Claude instructions and refreshes the prompt on resumed conversations', async () => {
    const f = fixture();
    vi.useFakeTimers();
    await f.launch({ ...f.args, aiToolId: 'claude', initCommand: 'claude --resume own-conversation', sessionInstructions: "Parent's rules\nChild rules" });
    await vi.advanceTimersByTimeAsync(600);
    const command = f.processes[0].write.mock.calls[0][0];
    expect(command).toContain('--append-system-prompt');
    expect(command).toContain('Child rules');
    expect(command).toContain('--system-prompt-snapshot');
    expect(command).toContain("'off'");
    expect(command).toContain('own-conversation');
  });
  it("uses only the API key profile on resume even with a pinned routing account", async () => {
    vi.useFakeTimers();
    const f = fixture(), accountPoolLaunch = vi.fn();
    f.providers.codex.isApiKey = () => true;
    f.providers.codex.checkApiKey = vi.fn();
    const launch = createTerminalLauncher({ ...f.dependencies, accountPoolLaunch });
    await launch({ ...f.args, codexPoolAccountId: "pool-pin", initCommand: "codex resume original" });
    await vi.advanceTimersByTimeAsync(600);
    expect(f.providers.codex.checkApiKey).toHaveBeenCalledWith("account-a");
    expect(accountPoolLaunch).not.toHaveBeenCalled();
    const command = f.processes[0].write.mock.calls[0][0];
    expect(command).toContain("cli_auth_credentials_store=keyring");
    expect(command).toContain("forced_login_method=api");
    expect(f.sessions.get(f.args.id).poolRouted).toBe(false);
  });
  it("stops without routing or launching when a keyring is unavailable", async () => {
    const f = fixture(), accountPoolLaunch = vi.fn();
    f.providers.codex.isApiKey = () => true;
    f.providers.codex.checkApiKey = async () => { throw new Error("missing key"); };
    const launch = createTerminalLauncher({ ...f.dependencies, accountPoolLaunch });
    await expect(launch(f.args)).rejects.toThrow("missing key");
    expect(accountPoolLaunch).not.toHaveBeenCalled();
    expect(f.processes).toHaveLength(0);
  });
  it('retains generated MCP and worker settings for the native routed server and releases it with the terminal', async () => {
    const f = fixture(); const release = vi.fn();
    const accountPoolLaunch = vi.fn(async () => ({ env: { ACEDIA_CODEX_REMOTE_TOKEN: 'fixture' }, args: ['--remote', 'ws://127.0.0.1:12345'], release }));
    const launch = createTerminalLauncher({ ...f.dependencies, accountPoolLaunch });
    await launch({ ...f.args, initCommand: `codex resume saved-id -c 'mcp_servers.multiagent_browser.enabled=true' -c 'developer_instructions="worker config"'` });
    expect(accountPoolLaunch.mock.calls[0][3].configArgs).toEqual(['resume', 'saved-id', '-c', 'mcp_servers.multiagent_browser.enabled=true', '-c', 'developer_instructions="worker config"']);
    f.sessions.close('session-a'); expect(release).toHaveBeenCalledOnce();
  });
  it('passes the effective cwd to a resumed native remote TUI without changing its conversation or permissions', async () => {
    const f = fixture(); vi.useFakeTimers();
    let serverPid = 1234;
    const accountPoolLaunch = vi.fn(async () => ({ native: true, serverPid: () => serverPid, env: { ACEDIA_CODEX_REMOTE_TOKEN: 'fixture' },
      args: ['--remote', 'ws://127.0.0.1:12345'] }));
    const launch = createTerminalLauncher({ ...f.dependencies, accountPoolLaunch });
    await launch({ ...f.args, initCommand: 'codex resume owned-thread --yolo -c \'tui.resume_cwd="current"\'' });
    await vi.advanceTimersByTimeAsync(600);
    const command = f.processes[0].write.mock.calls[0][0];
    expect(command).toContain("'--cd' '" + f.args.cwd + "'");
    expect(command).toContain('owned-thread');
    expect(command).toContain('tui.resume_cwd="current"');
    expect(f.sessions.get(f.args.id).serverPid()).toBe(1234);
    serverPid = undefined;
    expect(f.sessions.get(f.args.id).serverPid()).toBeUndefined();
    expect(command).not.toContain('--yolo');
    expect(accountPoolLaunch.mock.calls[0][3]).toMatchObject({ cwd: f.args.cwd,
      configArgs: ['resume', 'owned-thread', '--yolo', '-c', 'tui.resume_cwd="current"'] });
  });
  it.each(["codex", "claude"])("passes session model/effort to the resumed %s CLI without changing its account", async aiToolId => {
    vi.useFakeTimers();
    const f = fixture();
    const launch = createTerminalLauncher({ ...f.dependencies, accountPoolLaunch: () => null });
    const modelSettings = { model: aiToolId === "codex" ? "account-model" : "opus", effort: "high" };
    await launch({ ...f.args, aiToolId, claudeAccountId: "account-a", modelSettings,
      initCommand: aiToolId === "codex" ? "codex resume saved-id" : "claude --resume saved-id" });
    await vi.advanceTimersByTimeAsync(600);
    const command = f.processes[0].write.mock.calls[0][0];
    expect(command).toContain("saved-id"); expect(command).toContain(`'--model' '${modelSettings.model}'`);
    expect(command).toContain(aiToolId === "claude" ? "'--effort' 'high'" : "'model_reasoning_effort=\"high\"'");
    expect(f.sessions.get(f.args.id).modelSettings).toEqual(modelSettings);
    expect(f.providers[aiToolId].environment).toHaveBeenCalledWith("account-a");
  });
  it("applies Acedia account pool only to a new local Codex launch, preserving home and resume", async () => {
    vi.useFakeTimers();
    const f = fixture();
    const accountPoolLaunch = vi.fn(() => ({ env: { ACEDIA_ACCOUNT_POOL_KEY: "lb-secret" }, args: ["-c", 'model_provider="acedia_pool"'] }));
    const launch = createTerminalLauncher({ ...f.dependencies, accountPoolLaunch });
    const routedAccountId = "12345678-1234-1234-1234-123456789abc";
    await launch({ ...f.args, codexPoolAccountId: routedAccountId, initCommand: "codex resume saved-id", initialPrompt: "continue work" });
    const env = f.dependencies.spawnProcess.mock.calls[0][2].env;
    expect(f.sessions.get(f.args.id).poolRouted).toBe(true);
    expect(env.CODEX_HOME).toContain("account-a");
    expect(env.ACEDIA_ACCOUNT_POOL_KEY).toBe("lb-secret");
    expect(accountPoolLaunch).toHaveBeenCalledWith(f.args.id, routedAccountId, null, expect.objectContaining({
      cwd: os.tmpdir(), env: expect.objectContaining({ MULTIAGENT_AGENT_ID: f.args.id, CODEX_HOME: env.CODEX_HOME,
        MULTIAGENT_RUNTIME_FILE: f.dependencies.hookService.infoPath, MULTIAGENT_RUNTIME_ID: "fixture-runtime" }),
    }));
    await vi.advanceTimersByTimeAsync(600);
    expect(f.processes[0].write.mock.calls[0][0]).toBe("'codex' resume saved-id '-c' 'model_provider=\"acedia_pool\"' 'continue work'\r");
    expect(f.processes[0].write.mock.calls[0][0]).not.toContain("lb-secret");
    await launch({ ...f.args });
    expect(accountPoolLaunch).toHaveBeenCalledOnce();
  });
  it("does not apply acedia_pool to SSH or another provider", async () => {
    const f = fixture(); const accountPoolLaunch = vi.fn(() => { throw new Error("must not run"); });
    const launch = createTerminalLauncher({ ...f.dependencies, accountPoolLaunch });
    await launch({ ...f.args, aiToolId: "claude" });
    expect(f.sessions.get(f.args.id).poolRouted).toBe(false);
    await launch({ ...f.args, id: "remote", ssh: { host: "example.test", user: "test" } });
    expect(accountPoolLaunch).not.toHaveBeenCalled();
    expect(f.dependencies.spawnProcess.mock.calls[1][2].env).toMatchObject({
      MULTIAGENT_RUNTIME_FILE: "", MULTIAGENT_RUNTIME_ID: "",
    });
  });
  it("does not fall back to direct Codex when connection preparation fails", async () => {
    const f = fixture();
    const launch = createTerminalLauncher({ ...f.dependencies, accountPoolLaunch: () => { throw new Error("key unavailable"); } });
    await expect(launch({ ...f.args, initCommand: "codex" })).rejects.toThrow("key unavailable");
    expect(f.dependencies.spawnProcess).not.toHaveBeenCalled();
  });
  it.each([false, true])("installs the Antigravity quota bridge only for local sessions (SSH=%s)", async remote => {
    const f = fixture(); const setupAntigravityUsage = vi.fn();
    const launch = createTerminalLauncher({ ...f.dependencies, setupAntigravityUsage });
    await launch({ ...f.args, aiToolId: "agy", ...(remote ? { ssh: { host: "example.test", user: "test" } } : {}) });
    expect(setupAntigravityUsage).toHaveBeenCalledTimes(remote ? 0 : 1);
  });
  it.each(["codex", "claude", "shell"])("removes inherited NO_COLOR for release %s sessions", async aiToolId => {
    const f = fixture();
    const inherited = { Path: "fixture-path", NO_COLOR: "1", No_Color: "1", CODEX_HOME: os.tmpdir() };
    if (f.providers[aiToolId]) f.providers[aiToolId].environment.mockReturnValue(inherited);
    const launch = createTerminalLauncher({ ...f.dependencies, development: false, baseEnv: inherited });
    await launch({ ...f.args, aiToolId });
    const env = f.dependencies.spawnProcess.mock.calls[0][2].env;
    expect(Object.keys(env).some(key => key.toUpperCase() === "NO_COLOR")).toBe(false);
    expect(env).toMatchObject({ Path: "fixture-path", TERM: "xterm-256color", COLORTERM: "truecolor" });
    expect(inherited.NO_COLOR).toBe("1");
    expect(inherited.No_Color).toBe("1");
  });

  it("waits for the broker and account configuration before spawning with isolated credentials", async () => {
    const f = fixture();
    const ready = deferred();
    f.dependencies.ensureBrowserIntegrationReady.mockReturnValue(ready.promise);
    const configured = deferred();
    f.dependencies.hookService.setupCodexHome.mockReturnValue(configured.promise);
    const launching = f.launch(f.args);
    expect(f.dependencies.hookService.setupProject).not.toHaveBeenCalled();
    ready.resolve();
    await vi.waitFor(() => expect(f.dependencies.hookService.setupCodexHome).toHaveBeenCalled());
    expect(f.dependencies.spawnProcess).not.toHaveBeenCalled();
    configured.resolve();
    await expect(launching).resolves.toEqual({ reattached: false });
    const accountEnv = f.providers.codex.environment.mock.results[0].value;
    expect(f.dependencies.hookService.setupCodexHome).toHaveBeenCalledWith(accountEnv.CODEX_HOME);
    expect(f.dependencies.spawnProcess.mock.calls[0][2]).toMatchObject({
      cwd: os.tmpdir(), cols: 120, rows: 30,
      env: { CODEX_HOME: accountEnv.CODEX_HOME, TERM: "xterm-256color", COLORTERM: "truecolor",
        MULTIAGENT_AGENT_ID: "session-a", MULTIAGENT_TOKEN: "fixture-token", MULTIAGENT_MCP_SCRIPT: "/fixture/browser-mcp.mjs",
        MULTIAGENT_RUNTIME_FILE: f.dependencies.hookService.infoPath, MULTIAGENT_RUNTIME_ID: "fixture-runtime" },
    });
    expect(f.dependencies.spawnProcess.mock.calls[0][2].env.NO_COLOR).toBeUndefined();
    expect(accountEnv.NO_COLOR).toBe("1");
  });

  it("keeps simultaneous account environments separate", async () => {
    const f = fixture();
    await Promise.all([
      f.launch(f.args),
      f.launch({ ...f.args, id: "session-b", codexAccountId: "account-b" }),
    ]);
    const environments = f.dependencies.spawnProcess.mock.calls.map(call => call[2].env);
    expect(environments.map(env => path.basename(env.CODEX_HOME))).toEqual(["account-a", "account-b"]);
    expect(f.sessions.get("session-b").codexAccountId).toBe("account-b");
  });
  it('installs standalone skills into the selected Claude account before launching', async () => {
    const f = fixture(), installed = deferred();
    f.dependencies.hookService.setupClaudeHome.mockReturnValue(installed.promise);
    const launching = f.launch({ ...f.args, aiToolId: 'claude', claudeAccountId: 'account-b' });
    await vi.waitFor(() => expect(f.dependencies.hookService.setupClaudeHome).toHaveBeenCalled());
    expect(f.dependencies.spawnProcess).not.toHaveBeenCalled(); installed.resolve(); await launching;
    const home = f.providers.claude.environment.mock.results[0].value.CLAUDE_CONFIG_DIR;
    expect(f.dependencies.hookService.setupClaudeHome).toHaveBeenCalledWith(home);
    expect(f.dependencies.spawnProcess.mock.calls[0][2].env.CLAUDE_CONFIG_DIR).toBe(home);
    expect(f.dependencies.hookService.setupCodexHome).not.toHaveBeenCalled();
  });

  it.each(["login", "binding"])("rejects a pending %s before creating a process", async reason => {
    const f = fixture();
    if (reason === "login") f.providers.codex.login = { id: "account-a" };
    else f.dependencies.accountBindings.set("session-a", { toolId: "codex", accountId: "account-b" });
    await expect(f.launch(f.args)).rejects.toThrow();
    expect(f.dependencies.spawnProcess).not.toHaveBeenCalled();
  });

  it.each(["close", "closeAll"])("cancels a pending launch after %s", async action => {
    const f = fixture();
    const ready = deferred();
    f.dependencies.ensureBrowserIntegrationReady.mockReturnValue(ready.promise);
    const pending = f.launch(f.args);
    if (action === "closeAll") f.sessions.closeAll("app-quit");
    else f.sessions.close("session-a");
    ready.resolve();
    await expect(pending).resolves.toMatchObject({ cancelled: true });
    expect(f.dependencies.spawnProcess).not.toHaveBeenCalled();
    expect(f.sessions.has("session-a")).toBe(false);
  });

  it("keeps only the latest concurrent launch and reattaches an existing process", async () => {
    const f = fixture();
    const ready = deferred();
    f.dependencies.ensureBrowserIntegrationReady.mockReturnValue(ready.promise);
    const first = f.launch(f.args);
    const second = f.launch(f.args);
    ready.resolve();
    await expect(first).resolves.toMatchObject({ cancelled: true });
    await expect(second).resolves.toEqual({ reattached: false });
    await expect(f.launch(f.args)).resolves.toEqual({ reattached: true });
    expect(f.dependencies.spawnProcess).toHaveBeenCalledTimes(1);
  });

  it.each(["account switch", "app quit"])("cancels after %s during account-home setup", async action => {
    const f = fixture();
    const configured = deferred();
    f.dependencies.hookService.setupCodexHome.mockReturnValue(configured.promise);
    const pending = f.launch(f.args);
    await vi.waitFor(() => expect(f.dependencies.hookService.setupCodexHome).toHaveBeenCalled());
    if (action === "app quit") f.sessions.closeAll("app-quit");
    else {
      f.sessions.beginSpawn("session-a");
      f.dependencies.accountBindings.set("session-a", { toolId: "codex", accountId: "account-b" });
    }
    configured.resolve();
    await expect(pending).resolves.toMatchObject({ cancelled: true });
    expect(f.dependencies.spawnProcess).not.toHaveBeenCalled();
  });

  it("never starts a process when account configuration fails", async () => {
    const f = fixture();
    f.dependencies.hookService.setupCodexHome.mockRejectedValue(new Error("config unavailable"));
    await expect(f.launch(f.args)).rejects.toThrow("config unavailable");
    expect(f.dependencies.spawnProcess).not.toHaveBeenCalled();
  });

  it("cancels the delayed initial command when the session closes", async () => {
    vi.useFakeTimers();
    const f = fixture();
    await f.launch({ ...f.args, initCommand: "codex --no-alt-screen" });
    f.sessions.close("session-a");
    await vi.advanceTimersByTimeAsync(1000);
    expect(f.processes[0].write).not.toHaveBeenCalled();
    expect(f.processes[0].kill).toHaveBeenCalledTimes(1);
  });

  it("delivers the generated command and handoff prompt as one launch", async () => {
    vi.useFakeTimers();
    const f = fixture();
    await f.launch({ ...f.args, initCommand: "codex --no-alt-screen", initialPrompt: "continue 'here'" });
    await vi.advanceTimersByTimeAsync(600);
    expect(f.processes[0].write).toHaveBeenCalledTimes(1);
    expect(f.processes[0].write.mock.calls[0][0]).toBe("'codex' --no-alt-screen 'continue '\"'\"'here'\"'\"''\r");
  });

  it.each(["codex", "claude", "terminal"])("settles the Windows %s shell lifecycle", async aiToolId => {
    vi.useFakeTimers();
    const f = fixture();
    const exit = vi.fn();
    f.sessions.broadcastExit = exit;
    const launch = createTerminalLauncher({ ...f.dependencies,
      platform: "win32", defaultShell: () => "powershell.exe" });
    await launch({ ...f.args, aiToolId, initCommand: aiToolId === "terminal" ? "echo test" : aiToolId });
    await vi.advanceTimersByTimeAsync(600);
    expect(f.processes[0].write).toHaveBeenCalledWith(aiToolId === "terminal"
      ? "echo test\r" : `${aiToolId}; exit $LASTEXITCODE\r`);
    f.processes[0].onExit.mock.calls[0][0]({ exitCode: 0 });
    expect(f.sessions.has(f.args.id)).toBe(false);
    expect(exit).toHaveBeenCalledWith({ id: f.args.id, exitCode: 0, reason: "natural" });
  });

  const ssh = { host: "example.test", user: "fixture", hostId: "host-a", authMethod: "password", remoteOs: "posix" };
  it("releases the reserved SSH port if option parsing fails", async () => {
    const f = fixture();
    await expect(f.launch({ ...f.args, ssh: { ...ssh, extraOptions: '"unterminated' } })).rejects.toThrow("SSH");
    expect(f.ports.size).toBe(0);
    expect(f.dependencies.spawnProcess).not.toHaveBeenCalled();
  });

  it("releases the SSH port when native process creation fails", async () => {
    const f = fixture();
    f.dependencies.spawnProcess.mockImplementation(() => { throw new Error("spawn failed"); });
    await expect(f.launch({ ...f.args, ssh })).rejects.toThrow("spawn failed");
    expect(f.ports.size).toBe(0);
    expect(f.dependencies.releaseRemotePort).toHaveBeenCalledTimes(1);
  });

  it("uses remote bootstrap without local account changes and supplies the password once", async () => {
    const f = fixture();
    await f.launch({ ...f.args, ssh, initCommand: "codex" });
    expect(f.dependencies.hookService.setupProject).not.toHaveBeenCalled();
    expect(f.dependencies.hookService.setupCodexHome).not.toHaveBeenCalled();
    expect(f.providers.codex.environment).not.toHaveBeenCalled();
    expect(f.dependencies.spawnProcess.mock.calls[0][1]).toContain("49152:127.0.0.1:12345");
    f.processes[0].emitData("password:");
    f.processes[0].emitData("password:");
    expect(f.processes[0].write).toHaveBeenCalledExactlyOnceWith("fixture-password\r");
    f.sessions.close("session-a");
    expect(f.ports.size).toBe(0);
    expect(f.dependencies.releaseRemotePort).toHaveBeenCalledTimes(1);
  });

  it("leaves an ordinary shell independent of agent integration", async () => {
    const f = fixture();
    await f.launch({ ...f.args, aiToolId: "terminal", cwd: path.join(os.tmpdir(), "app.asar", "virtual") });
    expect(f.dependencies.ensureBrowserIntegrationReady).not.toHaveBeenCalled();
    expect(f.dependencies.waitForHooks).toHaveBeenCalledOnce();
    expect(f.dependencies.hookService.setupProject).not.toHaveBeenCalled();
    expect(f.dependencies.spawnProcess.mock.calls[0][2].cwd).toBe(os.homedir());
    expect(f.sessions.get("session-a").quitCommand).toBe("exit\r");
  });
  it("starts Antigravity with the CLI lifecycle and no unsupported hook configuration", async () => {
    vi.useFakeTimers();
    const f = fixture();
    const launch = createTerminalLauncher({ ...f.dependencies, platform: "win32", defaultShell: () => "pwsh.exe" });
    await launch({ ...f.args, aiToolId: "agy", initCommand: "agy" });
    expect(f.dependencies.hookService.setupProject).not.toHaveBeenCalled();
    expect(f.dependencies.hookService.setupCodexHome).not.toHaveBeenCalled();
    expect(f.sessions.get("session-a").quitCommand).toBe("/quit\r");
    expect(f.sessions.get("session-a").terminate).toBeTypeOf("function");
    await vi.advanceTimersByTimeAsync(600);
    expect(f.processes[0].write).toHaveBeenCalledWith("agy; exit $LASTEXITCODE\r");
  });
});
