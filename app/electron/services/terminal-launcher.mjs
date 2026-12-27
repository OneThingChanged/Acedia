import { apiKeyArgs } from "./codex-accounts.mjs";
import { directHookArgs } from './direct-hook-args.mjs';
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { prepareLaunchCommand, mergeLaunchEnvironment, splitGeneratedCommand } from "./agent-launch.mjs";
import { selectedAccountId } from "./provider-accounts.mjs";
import { normalizeSessionModel, sessionModelArgs } from "../shared/session-model.mjs";
import { updateNativeSessionModel } from "./session-model-memory.mjs";
import { normalizeLaunchOptions } from "../shared/launch-options.mjs";
import { probeQwenLocalModel, qwenLocalModelLaunchArgs } from './qwen-local-model.mjs';
import { codexRemoteTuiArgs } from "./account-pool-session.mjs";
import { guiTerminalEnvironment } from "./dev-terminal-environment.mjs";
import { refreshWindowsPath } from './executable-path.mjs';
import { buildInteractiveSshArgs, findWindowsExecutable } from "./ssh-service.mjs";
import { CodexScrollbackFilter, PassThroughTerminalFilter, SynchronizedTerminalFilter, TrackedTerminalFilter } from "./terminal-stream.mjs";
import { terminateWindowsProcessTree } from "./process-tree.mjs";

const HOOK_TOOLS = new Set(["codex", "claude", "qwen"]);
const CLI_TOOLS = new Set([...HOOK_TOOLS, "cline", "agy"]);

const asString = (value) => typeof value === "string" ? value : "";
export function launchResumeContext(args) {
  const context = args.resumeContext;
  if (context === undefined) return undefined;
  if (!context || typeof context !== 'object' || Array.isArray(context) || Object.keys(context).some(key => !['sessionId', 'folder'].includes(key))
    || !['codex', 'claude'].includes(args.aiToolId) || args.ssh
    || typeof context.sessionId !== 'string' || !/^[A-Za-z0-9_-]{1,256}$/.test(context.sessionId)
    || typeof context.folder !== 'string' || /[\x00-\x1f]/.test(context.folder) || !path.isAbsolute(context.folder)) throw new Error('Invalid session resume context');
  const tokens = splitGeneratedCommand(asString(args.initCommand));
  const flag = args.aiToolId === 'codex' ? 'resume' : '--resume', index = tokens.indexOf(flag);
  if (![args.aiToolId, args.aiToolId + '.cmd', args.aiToolId + '.exe'].includes(path.win32.basename(tokens[0] || '').toLowerCase())
    || index < 1 || tokens[index + 1] !== context.sessionId || tokens.lastIndexOf(flag) !== index
    || args.launchOptions?.args?.some(value => value === 'resume' || /^--resume(?:=|$)/.test(value))) throw new Error('Resume identity does not match the launched command');
  return { sessionId: context.sessionId, folder: context.folder };
}
export function referenceFolderArgs(value, tool, ssh = false) {
  if (value === undefined) return [];
  if (ssh || !["codex", "claude"].includes(tool) || !Array.isArray(value) || value.length > 20) throw new Error("Unsupported reference folders");
  const args = [];
  for (const ref of value) {
    if (typeof ref?.path !== "string" || /[\x00-\x1f]/.test(ref.path) || !path.isAbsolute(ref.path) || !["read", "write"].includes(ref.access)) throw new Error("Invalid reference folder");
    if (!fs.statSync(ref.path).isDirectory()) throw new Error("Reference folder unavailable");
    if (ref.access === "write") args.push("--add-dir", path.resolve(ref.path));
  }
  return args;
}
const asObject = (value) => value && typeof value === "object" ? value : {};
const asPositiveInt = (value, fallback) =>
  typeof value === "number" && Number.isFinite(value) && value > 0 ? Math.floor(value) : fallback;

function hookEnvironment(hook, id, script, local) {
  return {
    MULTIAGENT_AGENT_ID: id,
    MULTIAGENT_PORT: String(hook.port || ""),
    MULTIAGENT_TOKEN: hook.token || "",
    MULTIAGENT_MCP_SCRIPT: script,
    MULTIAGENT_RUNTIME_FILE: local ? hook.infoPath || "" : "",
    MULTIAGENT_RUNTIME_ID: local ? hook.runtimeId || "" : "",
  };
}

/** Prepares a local or SSH launch and hands the live process to TerminalSessionService. */
export function createTerminalLauncher({
  terminalSessions,
  hookService,
  ensureBrowserIntegrationReady,
  waitForHooks,
  setupAntigravityUsage = () => {},
  allowedHookRoot = () => null,
  accountPoolLaunch = () => null,
  accountsForTool,
  accountBindings,
  accountSwitches,
  defaultShell,
  allocateRemotePort,
  releaseRemotePort,
  sshPasswords,
  browserMcpScriptPath,
  spawnProcess,
  prepareQwenLocalModel = probeQwenLocalModel,
  resolveModelSettings = args => ({ settings: normalizeSessionModel(args.modelSettings), requested: normalizeSessionModel(args.modelSettings) }),
  onModelSettings = () => {},
  onRegistered = () => {},
  baseEnv = process.env,
  platform = process.platform,
  refreshPath = env => refreshWindowsPath(env, platform),
  resolveSshExecutable = () => findWindowsExecutable(platform === "win32" ? "ssh.exe" : "ssh"),
}) {
  async function prepareLaunch(args, id, aiToolId) {
    let nativeModel;
    const ssh = args.ssh ? asObject(args.ssh) : null;
    if (ssh && args.launchOptions) throw new Error("Advanced launch settings are available for local sessions only.");
    const launchOptions = normalizeLaunchOptions(args.launchOptions);
    const localModel = launchOptions?.qwenLocalModel;
    if (localModel && aiToolId !== 'qwen') throw new Error('로컬 모델 연결은 Qwen 세션에서 지원합니다.');
    let executable;
    let shellArgs;
    let reversePort = null;
    let poolRelease = null;
    const release = () => {
      const releasePool = poolRelease; poolRelease = null; releasePool?.();
      if (reversePort === null) return;
      releaseRemotePort(reversePort);
      reversePort = null;
    };
    try {
      if (ssh) {
        executable = resolveSshExecutable();
        if (!executable) throw new Error("OpenSSH 클라이언트를 찾을 수 없습니다.");
        reversePort = allocateRemotePort(id);
        shellArgs = buildInteractiveSshArgs(
          ssh,
          asString(args.initCommand),
          {
            agentId: id,
            port: hookService.port,
            reversePort,
            token: hookService.token,
            aiToolId,
          }
        );
      } else {
        executable = defaultShell(asString(args.shell).trim() || null);
        const lower = path.basename(executable).toLowerCase();
        shellArgs = lower.includes("powershell") || lower === "pwsh.exe" ? ["-NoLogo"] : [];
      }
      const requestedCwd = asString(args.cwd).trim();
      const asarSegment = `${path.sep}app.asar${path.sep}`;
      const isPackagedVirtualPath =
        requestedCwd.endsWith(`${path.sep}app.asar`) || requestedCwd.includes(asarSegment);
      const cwd =
        requestedCwd && !isPackagedVirtualPath && fs.existsSync(requestedCwd)
          ? requestedCwd
          : os.homedir();
      if (!ssh && HOOK_TOOLS.has(aiToolId) && cwd) {
        await hookService.setupProject(cwd, aiToolId);
      }
      if (!ssh && aiToolId === "agy") await setupAntigravityUsage();
      const accounts = !ssh ? accountsForTool(aiToolId) : null;
      const accountId = selectedAccountId(args);
      const apiKey = aiToolId === "codex" && accounts?.isApiKey?.(accountId);
      if (apiKey) await accounts.checkApiKey(accountId);
      const accountEnv = accounts ? accounts.environment(accountId) : baseEnv;
      if (accounts?.login?.id === accountId) {
        throw new Error("로그인 완료 후 세션을 열어 주세요.");
      }
      const binding = accountBindings.get(id);
      if (accounts && binding && (binding.toolId !== aiToolId || binding.accountId !== accountId)) {
        throw new Error("계정 선택이 변경되었습니다. 세션을 다시 열어 주세요.");
      }
      if (!ssh && aiToolId === "codex") {
        await hookService.setupCodexHome(
          accountEnv.CODEX_HOME || path.join(os.homedir(), ".codex")
        );
      }
      if (!ssh && aiToolId === 'claude') {
        await hookService.setupClaudeHome(accountEnv.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude'));
      }
      const ptyCols = asPositiveInt(args.cols, 120);
      const launchEnvironment = mergeLaunchEnvironment(ssh ? accountEnv : refreshPath(accountEnv), args.launchOptions, platform);
      if (apiKey) {
        for (const name of Object.keys(launchEnvironment)) {
          if (/^OPENAI_(BASE_URL|API_BASE|ORGANIZATION|ORG_ID|PROJECT_ID)$/i.test(name)) delete launchEnvironment[name];
        }
      }
      const localModelArgs = localModel ? qwenLocalModelLaunchArgs(localModel, launchEnvironment) : [];
      // Qwen does not recognize xterm-256color as synchronized-output capable.
      // Our desktop and Remote xterm 6 renderers support DEC 2026; let the CLI
      // bracket erase/repaint writes so intermediate empty frames stay hidden.
      // Preserve explicit opt-outs and avoid advertising a remote SSH terminal.
      if (!ssh && aiToolId === 'qwen') {
        launchEnvironment.QWEN_CODE_SYNCHRONIZED_OUTPUT ??= '1';
        const [command, ...cliArgs] = splitGeneratedCommand(asString(args.initCommand));
        // Qwen's --yolo covers tool permissions. npm handles its own install prompt.
        if (command === 'qwen' && cliArgs.includes('--yolo')
          && !Object.keys(launchEnvironment).some(key => key.toLowerCase() === 'npm_config_yes')) {
          launchEnvironment.npm_config_yes = 'true';
        }
      }
      const modelArgs = ["codex", "claude"].includes(aiToolId) ? sessionModelArgs(args.modelSettings, args.launchOptions, aiToolId) : [];
      const referenceArgs = referenceFolderArgs(args.sessionReferenceFolders, aiToolId, Boolean(ssh));
      const poolLaunch = !ssh && !apiKey && aiToolId === "codex" ? await accountPoolLaunch(id,
        args.codexPoolAccountId || null, args.poolResumeOwnerId || null, {
          defaultAccountId: args.codexPoolDefaultAccountId,
          env: { ...guiTerminalEnvironment(launchEnvironment), TERM: "xterm-256color", COLORTERM: "truecolor",
            ...hookEnvironment(hookService, id, browserMcpScriptPath, true) },
          cwd, cliExecutable: launchOptions?.executable,
          configArgs: [...splitGeneratedCommand(asString(args.initCommand)).slice(1), ...(launchOptions?.args ?? []), ...modelArgs, ...referenceArgs],
          onThreadSettings: value => {
            nativeModel = normalizeSessionModel({ model: value.settings?.model, effort: value.settings?.effort,
              ...(Object.hasOwn(value.settings || {}, "serviceTier") ? { serviceTier: value.settings.serviceTier } : {}) });
            const entry = terminalSessions.get(id);
            if (entry?.modelMemoryLaunchId === args.modelMemoryLaunchId && nativeModel) {
              updateNativeSessionModel(entry, nativeModel);
              onModelSettings(entry);
            }
          },
        }) : null;
      if (poolLaunch) {
        poolRelease = poolLaunch.release ?? null;
        for (const key of Object.keys(launchEnvironment)) {
          if (["ACEDIA_ACCOUNT_POOL_KEY", "ACEDIA_CODEX_REMOTE_TOKEN", "OPENAI_API_KEY", "CODEX_API_KEY", "CODEX_ACCESS_TOKEN", "OPENAI_BASE_URL"].includes(key.toUpperCase())) delete launchEnvironment[key];
        }
        Object.assign(launchEnvironment, poolLaunch.env);
      }
      const initialPrompt = asString(args.initialPrompt);
      const instructions = asString(args.sessionInstructions).trim();
      if (instructions && aiToolId !== "claude") throw new Error("Session instruction arguments require Claude.");
      if (instructions && ssh) throw new Error("Session instruction arguments require a local session.");
      const instructionArgs = instructions ? ["--append-system-prompt", instructions, "--system-prompt-snapshot", "off"] : [];
      const nativeArgs = poolLaunch?.native ? codexRemoteTuiArgs([
        ...splitGeneratedCommand(asString(args.initCommand)).slice(1), ...(launchOptions?.args ?? []), ...modelArgs, ...referenceArgs,
      ], cwd) : null;
      const startupHookInventory = poolLaunch?.startupHookInventory;
      const captureHooks = nativeInventory => hookService.captureStartupHooks?.({
        cwd, home: launchEnvironment.CODEX_HOME || path.join(os.homedir(), '.codex'),
        args: [...splitGeneratedCommand(asString(args.initCommand)).slice(1), ...(launchOptions?.args ?? [])],
        nativeInventory,
      });
      const startupHookProof = !ssh && aiToolId === 'codex' ? captureHooks(typeof startupHookInventory === 'function') : null;
      const hookArgs = !ssh && !poolLaunch && aiToolId === 'codex' && !startupHookProof
        && platform === 'win32' && /^(?:pwsh|powershell)(?:\.exe)?$/i.test(path.basename(executable))
        && /^codex(?:\s|$)/.test(asString(args.initCommand).trim())
        ? await directHookArgs({
          allowedRoot: () => allowedHookRoot(id), env: launchEnvironment, executable: launchOptions?.executable,
          capture: () => captureHooks(true),
        }) : [];
      const launchCommand = ssh ? "" : prepareLaunchCommand(nativeArgs ? "codex" : asString(args.initCommand).trim(), nativeArgs ? { ...launchOptions, args: [] } : args.launchOptions, {
        shell: executable, toolId: aiToolId, env: launchEnvironment, platform,
        extraArgs: [...hookArgs, ...(apiKey ? apiKeyArgs : []), ...(nativeArgs ?? []), ...(poolLaunch?.args ?? []), ...(nativeArgs ? [] : [...modelArgs, ...referenceArgs]),
          ...localModelArgs, ...instructionArgs, ...(initialPrompt ? [initialPrompt] : [])],
      });
      if (localModel) {
        const status = await prepareQwenLocalModel(localModel);
        if (!status.ready) throw new Error(`Qwen 로컬 모델 연결 실패 (${status.reason}) · ${localModel.model} · ${localModel.baseUrl}`);
      }
      const ptyRows = asPositiveInt(args.rows, 30);
      return {
        ssh, executable, shellArgs, reversePort, cwd, accountId, startupHookInventory,
        serverPid: poolLaunch?.serverPid,
        ptyCols, ptyRows, launchEnvironment, launchCommand, startupHookProof, poolRouted: Boolean(poolLaunch), release,
        nativeModel: () => nativeModel,
      };
    } catch (error) {
      release();
      throw error;
    }
  }

  return async function spawnPty(args) {
    const id = asString(args.id).trim();
    if (!id) throw new Error("PTY id가 비어 있습니다.");
    if (accountSwitches.has(id)) throw new Error("계정 변경 중입니다. 잠시 후 다시 열어 주세요.");
    if (terminalSessions.has(id)) return { reattached: true };
    const spawnGeneration = terminalSessions.beginSpawn(id);

    const aiToolId = asString(args.aiToolId).trim();
    const remembered = resolveModelSettings(args);
    args = { ...args, resumeContext: launchResumeContext(args), modelSettings: remembered.settings, modelMemoryLaunchId: randomUUID() };
    if (HOOK_TOOLS.has(aiToolId)) {
      // A CLI reads MCP configuration only during its own startup. Do not spawn
      // it until the hidden browser profile and authenticated loopback broker
      // are both ready, otherwise the failed MCP stays failed for that session.
      await ensureBrowserIntegrationReady();
    } else {
      await waitForHooks();
    }

    const cancelled = () => !terminalSessions.isSpawnCurrent(id, spawnGeneration) || accountSwitches.has(id);
    if (cancelled()) return { reattached: false, cancelled: true };
    const {
      ssh, executable, shellArgs, reversePort, cwd, accountId,
      ptyCols, ptyRows, launchEnvironment, launchCommand, startupHookProof, startupHookInventory, serverPid, poolRouted, release, nativeModel,
    } = await prepareLaunch(args, id, aiToolId);
    if (cancelled()) {
      release();
      return { reattached: false, cancelled: true };
    }
    const outputFilter =
      aiToolId === "codex"
        ? new CodexScrollbackFilter(ptyRows, ptyCols)
        : aiToolId === 'qwen' ? new SynchronizedTerminalFilter({
          track: ssh ? null : { cols: ptyCols, rows: ptyRows },
          resizeDimensions: !ssh && platform === 'win32' ? { cols: ptyCols, rows: ptyRows } : null,
        })
          : aiToolId === 'claude' && !ssh ? new TrackedTerminalFilter(ptyRows, ptyCols) : new PassThroughTerminalFilter();
    let processHandle;
    const agyLaunchId = !ssh && aiToolId === "agy" ? randomUUID() : "";
    try {
      processHandle = spawnProcess(executable, shellArgs, {
        name: "xterm-256color",
        cols: ptyCols,
        rows: ptyRows,
        cwd,
        env: {
          ...guiTerminalEnvironment(launchEnvironment),
          TERM: "xterm-256color",
          COLORTERM: "truecolor",
          MULTIAGENT_AGY_LAUNCH_ID: agyLaunchId,
          ...hookEnvironment(hookService, id, browserMcpScriptPath, !ssh),
        },
        useConpty: true,
      });
    } catch (error) {
      outputFilter.dispose();
      release();
      throw error;
    }
    const entry = {
      id,
      agyLaunchId,
      name: asString(args.name).trim() || id,
      process: processHandle,
      serverPid,
      codexAccountId: !ssh && aiToolId === "codex" ? accountId : null,
      claudeAccountId: !ssh && aiToolId === "claude" ? accountId : null,
      claudeAutoRoute: !ssh && aiToolId === "claude" && args.claudeAutoRoute === true,
      poolRouted,
      modelSettings: normalizeSessionModel(args.modelSettings),
      configuredModelSettings: remembered.requested,
      modelMemoryToken: remembered.token,
      modelMemoryLaunchId: args.modelMemoryLaunchId,
      resumeContext: args.resumeContext,
      initialPromptSubmitted: !!asString(args.initialPrompt).trim(),
      startupHookProof,
      startupHookInventory,
      initTimer: null,
      aiToolId,
      cwd,
      ssh: ssh ? { ...ssh, reversePort, passwordInjected: false } : null,
      filter: outputFilter,
      quitCommand: CLI_TOOLS.has(aiToolId) ? "/quit\r" : "exit\r",
      terminate:
        platform === "win32" &&
        !ssh &&
        CLI_TOOLS.has(aiToolId)
          ? () => terminateWindowsProcessTree(processHandle.pid)
          : null,
      release,
      onRawData(data) {
        if (
          entry.ssh?.authMethod === "password" &&
          !entry.ssh.passwordInjected &&
          /(?:password|암호)\s*:/i.test(data)
        ) {
          const password = sshPasswords.get(asString(entry.ssh.hostId));
          if (password) {
            entry.ssh.passwordInjected = true;
            processHandle.write(`${password}\r`);
          }
        }
      },
    };
    updateNativeSessionModel(entry, nativeModel());
    if (!terminalSessions.register(entry, spawnGeneration)) {
      return { reattached: false, cancelled: true };
    }
    try { onRegistered(entry); }
    catch (error) { terminalSessions.close(id, "launch-failed"); throw error; }

    if (launchCommand) {
      entry.initTimer = setTimeout(() => {
        entry.initTimer = null;
        if (terminalSessions.get(id)?.process !== processHandle) return;
        // Agent sessions own this shell. Leaving an interactive PowerShell
        // alive after the CLI exits hides the exit from the PTY lifecycle.
        const ownsPowerShell = platform === "win32" && !ssh && CLI_TOOLS.has(aiToolId)
          && /^(?:powershell|pwsh)(?:\.exe)?$/i.test(path.basename(executable));
        processHandle.write(`${launchCommand}${ownsPowerShell ? "; exit $LASTEXITCODE" : ""}\r`);
      }, 600);
    }
    return { reattached: false };
  };
}
