import type { ClaudeAssignment, ClaudeHandoff } from "../lib/claudeRouting";
import { useCallback, useRef, useState, type Dispatch, type SetStateAction } from "react";
import type {
  Agent,
  AgentRuntimeStatus,
  AgentStatus,
  TerminalEntry,
} from "../types";
import * as groupOps from "../lib/groupOps";
import { applyAgentRuntimeStatus } from "../lib/agentActivity";
import { clearScrollback, saveScrollback } from "../lib/scrollback";
import { invoke } from "../platform/runtime";
import { isElectronRuntime } from "../platform/electronBridge";
import { removeSessionFromHierarchy } from "../lib/sessionHierarchy";

type RefValue<T> = { current: T };
type ApplyGroupOp = (
  operation: (state: groupOps.GroupState) => groupOps.GroupState
) => void;

type SessionLifecycleOptions = {
  agentsRef: RefValue<Agent[]>;
  detachedAgentIdsRef: RefValue<Set<string>>;
  removedAgentIdsRef: RefValue<Set<string>>;
  termsRef: RefValue<Map<string, TerminalEntry>>;
  setAgents: Dispatch<SetStateAction<Agent[]>>;
  applyGroupOp: ApplyGroupOp;
  beforeDeleteConfirm?: () => void;
  afterDeleteSettled?: () => void;
  onDeleteBlocked?: () => void;
  beforeRestart?: (agentId: string) => void;
  prepareRestart?: (agentId: string) => Promise<boolean>;
  pinnedSessionId?: (agentId: string) => string | undefined;
};

function disposeTerminal(
  termsRef: RefValue<Map<string, TerminalEntry>>,
  agentId: string
) {
  const entry = termsRef.current.get(agentId);
  if (!entry) return;
  try {
    entry.term.dispose();
  } catch {}
  termsRef.current.delete(agentId);
}

export function useSessionLifecycleActions({
  agentsRef,
  detachedAgentIdsRef,
  removedAgentIdsRef,
  termsRef,
  setAgents,
  applyGroupOp,
  beforeDeleteConfirm,
  afterDeleteSettled,
  onDeleteBlocked,
  beforeRestart,
  prepareRestart,
  pinnedSessionId,
}: SessionLifecycleOptions) {
  const [pendingDeletion, setPendingDeletion] = useState<Agent | null>(null);
  const deletingRef = useRef(false);
  const restartingRef = useRef(new Set<string>());
  const [restartingAgentIds, setRestartingAgentIds] = useState<Set<string>>(new Set());
  const restartAgent = useCallback(async (agentId: string, spawn: (id: string, options: {
    recovering: boolean; claudeHandoff?: ClaudeHandoff; resumeSessionId?: string; poolResumeOwnerId?: string;
  }) => Promise<{ ok: boolean; error?: string }>, remoteRequest?: { requestId: string; expectedConversationId?: string; verify: () => Promise<void> }) => {
    const agent = agentsRef.current.find(candidate => candidate.id === agentId);
    if (!agent || detachedAgentIdsRef.current.has(agentId)) throw new Error("Session is unavailable or belongs to another window.");
    if (restartingRef.current.has(agentId) || ["starting", "recovering"].includes(agent.runtimeStatus || agent.status)) {
      throw new Error("Session is already starting or restarting.");
    }
    restartingRef.current.add(agentId); setRestartingAgentIds(new Set(restartingRef.current));
    try {
      // Remote uses the saved launch settings without opening the desktop picker.
      if (remoteRequest) await remoteRequest.verify();
      else if (prepareRestart && !await prepareRestart(agentId)) return false;
      const launchAgent = agentsRef.current.find(candidate => candidate.id === agentId);
      if (!launchAgent || detachedAgentIdsRef.current.has(agentId)) {
        throw new Error("Session changed while preparing to restart.");
      }
      let result: { sessionId: string | null; poolResumeOwnerId?: string; claudeHandoff?: ClaudeHandoff } = { sessionId: null };
      if (isElectronRuntime() && (remoteRequest?.expectedConversationId || (!agent.sshHostId && ["codex", "claude"].includes(agent.aiToolId)))) {
        result = await invoke("restart_session_model", { id: agentId,
          expectedSessionId: pinnedSessionId?.(agentId), interrupt: true,
          ...(remoteRequest ? { activationRequestId: remoteRequest.requestId } : {}),
          ...(agent.aiToolId === "codex" ? { codexPoolAccountId: launchAgent.codexPoolAccountId ?? null } : {}) });
      } else if (isElectronRuntime()) {
        await invoke("terminal_session_action", { id: agentId, action: "restart" });
      } else {
        await invoke("kill_pty", { id: agentId });
      }
      if (!agentsRef.current.some(candidate => candidate.id === agentId) || detachedAgentIdsRef.current.has(agentId)) {
        throw new Error("Session changed while restarting.");
      }
      beforeRestart?.(agentId);
      const entry = termsRef.current.get(agentId);
      if (entry) {
        try { saveScrollback(agentId, entry.serialize.serialize({ scrollback: 1000 })); } catch {}
      }
      disposeTerminal(termsRef, agentId);
      // Replace only the right-clicked session. Its pane and the current
      // selection stay in place; an unopened session starts in the background.
      const next = agentsRef.current.map(candidate => candidate.id === agentId ? {
        ...candidate, lastSessionId: result.sessionId || candidate.lastSessionId, deferredStart: false,
        terminalEpoch: (candidate.terminalEpoch || 0) + 1,
      } : candidate);
      agentsRef.current = next; setAgents(next);
      const started = await spawn(agentId, { recovering: true,
        resumeSessionId: result.claudeHandoff ? undefined : result.sessionId || undefined,
        ...(result.claudeHandoff ? { claudeHandoff: result.claudeHandoff } : {}), poolResumeOwnerId: result.poolResumeOwnerId });
      if (!started.ok) throw new Error(started.error || "Session restart failed.");
      return true;
    } finally {
      restartingRef.current.delete(agentId); setRestartingAgentIds(new Set(restartingRef.current));
    }
  }, [agentsRef, beforeRestart, detachedAgentIdsRef, pinnedSessionId, prepareRestart, setAgents, termsRef]);
  const recoverExitedAgent = useCallback(async (agentId: string) => {
    const wasIdle =
      agentsRef.current.find((agent) => agent.id === agentId)?.status === "idle";
    if (isElectronRuntime()) {
      await invoke("terminal_session_action", {
        id: agentId,
        action: "restart",
      });
    } else {
      await invoke("kill_pty", { id: agentId }).catch(() => {});
    }
    const entry = termsRef.current.get(agentId);
    if (entry) {
      try { saveScrollback(agentId, entry.serialize.serialize({ scrollback: 1000 })); } catch {}
    }
    disposeTerminal(termsRef, agentId);
    setAgents((current) =>
      current.map((agent) =>
        agent.id === agentId
          ? applyAgentRuntimeStatus(agent, wasIdle ? "starting" : "idle")
          : agent
      )
    );
  }, [agentsRef, setAgents, termsRef]);

  const deactivateAgent = useCallback(async (agentId: string) => {
    // Remove the pane before stopping the PTY. Otherwise the still-mounted
    // terminal can observe the exit and immediately try to spawn again.
    applyGroupOp((state) =>
      groupOps.removeAgentFromLayout(state, agentId)
    );
    disposeTerminal(termsRef, agentId);
    setAgents((current) =>
      current.map((agent) =>
        agent.id === agentId
          ? applyAgentRuntimeStatus(agent, "idle")
          : agent
      )
    );
    if (isElectronRuntime()) {
      await invoke("terminal_session_action", {
        id: agentId,
        action: "sleep",
      }).catch(() => {});
    } else {
      await invoke("kill_pty", { id: agentId }).catch(() => {});
    }
    // The PTY exit event may race this action and temporarily mark the agent
    // as exited/running. Deactivation is authoritative, so settle on idle.
    setAgents((current) =>
      current.map((agent) =>
        agent.id === agentId
          ? applyAgentRuntimeStatus(agent, "idle")
          : agent
      )
    );
  }, [applyGroupOp, setAgents, termsRef]);

  const setAgentStatus = useCallback(
    (agentId: string, status: AgentStatus) => {
      setAgents((current) =>
        current.map((agent) => {
          if (agent.id !== agentId) return agent;
          if (
            status === "idle" ||
            status === "starting" ||
            status === "recovering" ||
            status === "running" ||
            status === "exited" ||
            status === "unreachable"
          ) {
            return applyAgentRuntimeStatus(
              agent,
              status as AgentRuntimeStatus
            );
          }
          return { ...agent, runtimeStatus: "running", status };
        })
      );
    },
    [setAgents]
  );

  const setAgentSessionId = useCallback(
    (agentId: string, sessionId: string | null, assignment?: ClaudeAssignment) => {
      setAgents((current) =>
        current.map((agent) =>
          agent.id === agentId
            ? { ...agent, lastSessionId: sessionId || undefined,
                pendingAccountHandoff: sessionId ? undefined : agent.pendingAccountHandoff,
                ...(assignment ? { ...assignment, activity: undefined, idleResumeSessionId: undefined,
                  sessionHierarchy: agent.sessionHierarchy && { ...agent.sessionHierarchy, resumeContext: undefined } } : {}) }
            : agent
        )
      );
    },
    [setAgents]
  );

  const removeAgent = useCallback((agentId: string) => {
    if (deletingRef.current) return;
    const agent = agentsRef.current.find(
      (candidate) => candidate.id === agentId
    );
    if (!agent) return;
    if (detachedAgentIdsRef.current.has(agentId)) {
      beforeDeleteConfirm?.();
      onDeleteBlocked?.();
      return;
    }
    // Keep confirmation in the renderer so dismissal does not cross the
    // blocking native dialog focus boundary.
    beforeDeleteConfirm?.();
    setPendingDeletion(agent);
  }, [agentsRef, beforeDeleteConfirm, detachedAgentIdsRef, onDeleteBlocked]);

  const cancelDeletion = useCallback(() => {
    setPendingDeletion(null);
    afterDeleteSettled?.();
  }, [afterDeleteSettled]);

  const clearDeletedSessionWorkspace = useCallback((agentId: string) => {
    disposeTerminal(termsRef, agentId);
    clearScrollback(agentId);
    applyGroupOp(state => groupOps.removeAgentFromLayout(state, agentId));
  }, [applyGroupOp, termsRef]);

  const confirmDeletion = useCallback(async () => {
    if (!pendingDeletion || deletingRef.current) return;
    const agentId = pendingDeletion.id;
    deletingRef.current = true;
    setPendingDeletion(null);
    try {
      // Revalidate ownership after the user has considered confirmation.
      if (!agentsRef.current.some((agent) => agent.id === agentId) ||
          detachedAgentIdsRef.current.has(agentId)) return;
      removedAgentIdsRef.current.add(agentId);
      await invoke(
        isElectronRuntime() ? "terminal_session_action" : "kill_pty",
        isElectronRuntime()
          ? { id: agentId, action: "close" }
          : { id: agentId }
      ).catch(() => {});
      // Prune the workspace before the catalog entry. This makes the surviving
      // pane authoritative and avoids a second catalog-effect removal racing it.
      clearDeletedSessionWorkspace(agentId);
      setAgents((current) =>
        removeSessionFromHierarchy(current, agentId)
      );
    } finally {
      deletingRef.current = false;
      afterDeleteSettled?.();
    }
  }, [
    agentsRef,
    afterDeleteSettled,
    clearDeletedSessionWorkspace,
    pendingDeletion,
    detachedAgentIdsRef,
    removedAgentIdsRef,
    setAgents,
  ]);

  return {
    restartAgent,
    restartingAgentIds,
    recoverExitedAgent,
    deactivateAgent,
    setAgentStatus,
    setAgentSessionId,
    removeAgent,
    clearDeletedSessionWorkspace,
    pendingDeletion,
    confirmDeletion,
    cancelDeletion,
  };
}
