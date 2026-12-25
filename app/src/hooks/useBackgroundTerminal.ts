import { useCallback, type RefObject } from "react";
import type { Agent, Group, Project, SessionResumeContext, TerminalEntry } from "../types";
import { createEntry } from "../lib/terminal";
import { isElectronRuntime } from "../platform/electronBridge";
import { loadScrollback } from "../lib/scrollback";
import { type InitializingRuntimeStatus, scheduleStartupReadyFallback } from "../lib/startupReadiness";
import { collectAgentIds } from "../lib/layout";
import { buildSpawnArgs } from "../lib/spawn";
import { invoke } from "../platform/runtime";
import type { SpawnTerminalResult } from "../platform/ipcContract";

type BackgroundTerminalOptions = {
  agentsRef: RefObject<Agent[]>;
  projectsRef: RefObject<Project[]>;
  groupsRef: RefObject<Group[]>;
  termsRef: RefObject<Map<string, TerminalEntry>>;
  startupReadyTimersRef: RefObject<Map<string, number>>;
  handleOpenMarkdownPath: Parameters<typeof createEntry>[1];
  handleOpenImagePath: Parameters<typeof createEntry>[2];
  handleOpenFolderPath: Parameters<typeof createEntry>[3];
  handleOpenTerminalPath: Parameters<typeof createEntry>[4];
  clearAgentStartupReadyTimer: (id: string) => void;
  setAgentStatus: (id: string, status: Agent['status']) => void;
  setAgentSessionId: import("../lib/claudeRouting").SetSessionIdentity;
  onSessionLaunch: (id: string, folder: string | null, remoteFolder?: string | null, resumeContext?: SessionResumeContext) => void;
  text: (ko: string, en: string) => string;
};

// Explicit Remote activation can start a session without making it visible.
// The terminal renders into its (detached) element at
// a default size; when the user later opens it, PaneSlot reattaches the same
// entry and resizes (it skips re-spawning because entry.spawned is already set).
export function useBackgroundTerminal({
  agentsRef,
  projectsRef,
  groupsRef,
  termsRef,
  startupReadyTimersRef,
  handleOpenMarkdownPath,
  handleOpenImagePath,
  handleOpenFolderPath,
  handleOpenTerminalPath,
  clearAgentStartupReadyTimer,
  setAgentStatus,
  setAgentSessionId,
  onSessionLaunch,
  text,
}: BackgroundTerminalOptions) {
  return useCallback(
    async (
      agentId: string,
      options: { recovering?: boolean; claudeHandoff?: import("../lib/claudeRouting").ClaudeHandoff; verifyActive?: boolean; resumeSessionId?: string; freshSession?: boolean; poolResumeOwnerId?: string } = {}
    ) => {
      const agent = agentsRef.current.find((a) => a.id === agentId);
      if (!agent) {
        return { ok: false, error: text("세션을 찾을 수 없습니다.", "Session not found."), statusCode: 404 as const };
      }
      let entry = termsRef.current.get(agentId);
      if (entry?.spawned && entry.spawnPromise) {
        try {
          const result = await entry.spawnPromise;
          return result.cancelled
            ? { ok: false, error: text("세션 활성화가 취소되었습니다.", "Session activation was cancelled."), statusCode: 409 as const }
            : { ok: true };
        } catch (error) {
          return {
            ok: false,
            error: text(`세션을 활성화하지 못했습니다: ${String(error)}`, `Could not activate the session: ${String(error)}`),
            statusCode: 500 as const,
          };
        }
      }
      if (entry?.spawned && !options.verifyActive) return { ok: true }; // already running
      if (!entry) {
        entry = createEntry(
          agentId,
          handleOpenMarkdownPath,
          handleOpenImagePath,
          handleOpenFolderPath,
          handleOpenTerminalPath,
          {
            normalizeSshCursorKeys: !!agent.sshHostId,
          }
        );
        termsRef.current.set(agentId, entry);
      }
      if (!entry.opened && !isElectronRuntime()) {
        // Don't call term.open() on a detached element — xterm's renderer needs
        // an attached, sized node. Writes still buffer and render when PaneSlot
        // opens it on first view. Restore scrollback here, since PaneSlot only
        // restores for entries it creates itself (this one already exists).
        const saved = loadScrollback(agentId);
        if (saved) {
          entry.term.write(saved);
          entry.term.write(
            "\r\n\x1b[2m--- restored from previous session ---\x1b[0m\r\n"
          );
        }
      }
      entry.spawned = true;
      clearAgentStartupReadyTimer(agentId);
      const initializingStatus: InitializingRuntimeStatus = options.recovering
        ? "recovering"
        : "starting";
      setAgentStatus(agentId, initializingStatus);
      const waitsForLocalModel = agent.aiToolId === "qwen" && !!agent.launchOptions?.qwenLocalModel;
      const scheduleReadyFallback = () => startupReadyTimersRef.current.set(agentId, scheduleStartupReadyFallback({
        expectedStatus: initializingStatus,
        getRuntimeStatus: () =>
          agentsRef.current.find((candidate) => candidate.id === agentId)
            ?.runtimeStatus,
        onReady: () => {
          startupReadyTimersRef.current.delete(agentId);
          console.warn(
            `[startup] SessionStart hook timeout; allowing input for ${agentId}`
          );
          setAgentStatus(agentId, "running");
        },
      }));
      if (!waitsForLocalModel) scheduleReadyFallback();
      try {
        entry.spawnPromise = (async () => {
          const group = groupsRef.current.find((g) =>
            collectAgentIds(g.layout).has(agentId)
          );
          const { initCommand, ssh, cwd, launchOptions, initialPrompt, modelSettings, sessionInstructions, sessionReferenceFolders, resumeContext, codexPoolDefaultAccountId, claudeAccountId } = await buildSpawnArgs(
            agent,
            group?.sessionPins ?? null,
            setAgentSessionId,
            { resumeSessionId: options.resumeSessionId, claudeHandoff: options.claudeHandoff, freshSession: options.freshSession, agents: agentsRef.current, projects: projectsRef.current }
          );
          const result = await invoke<SpawnTerminalResult>("spawn_pty", {
            id: agentId,
            shell: null,
            cwd,
            initCommand,
            launchOptions,
            modelSettings,
            sessionInstructions,
            sessionReferenceFolders,
            resumeContext,
            poolResumeOwnerId: options.poolResumeOwnerId,
            initialPrompt,
            aiToolId: agent.aiToolId,
            codexAccountId: agent.codexAccountId,
            codexPoolAccountId: agent.codexPoolAccountId,
            codexPoolDefaultAccountId,
            claudeAccountId,
            claudeAutoRoute: !ssh && agent.aiToolId === "claude" ? agent.claudeAutoRoute : undefined,
            ssh,
            cols: 120,
            rows: 30,
          });
          if (!result.reattached && !result.cancelled) onSessionLaunch(agentId, cwd, ssh?.remoteFolder, resumeContext);
          return result;
        })();
        const pendingSpawn = entry.spawnPromise;
        const result = await pendingSpawn;
        if (entry.spawnPromise === pendingSpawn) entry.spawnPromise = null;
        if (isElectronRuntime()) {
          entry.restoreScrollbackOnAttach = !result.reattached;
          if (result.cancelled) {
            entry.spawned = false;
            clearAgentStartupReadyTimer(agentId);
            setAgentStatus(agentId, "idle");
            return {
              ok: false,
              error: text("세션 활성화가 취소되었습니다.", "Session activation was cancelled."),
              statusCode: 409 as const,
            };
          }
        }
        if (waitsForLocalModel && agentsRef.current.find(candidate => candidate.id === agentId)?.runtimeStatus === initializingStatus) {
          scheduleReadyFallback();
        }
        return { ok: true };
      } catch (err) {
        clearAgentStartupReadyTimer(agentId);
        entry.spawnPromise = null;
        entry.term.write(`\r\n\x1b[31mspawn failed: ${err}\x1b[0m\r\n`);
        setAgentStatus(agentId, "exited");
        return {
          ok: false,
          error: text(`세션을 활성화하지 못했습니다: ${String(err)}`, `Could not activate the session: ${String(err)}`),
          statusCode: 500 as const,
        };
      }
    },
    [
      agentsRef,
      projectsRef,
      groupsRef,
      termsRef,
      startupReadyTimersRef,
      handleOpenMarkdownPath,
      handleOpenImagePath,
      handleOpenFolderPath,
      handleOpenTerminalPath,
      clearAgentStartupReadyTimer,
      setAgentStatus,
      setAgentSessionId,
      onSessionLaunch,
      text,
    ]
  );
}
