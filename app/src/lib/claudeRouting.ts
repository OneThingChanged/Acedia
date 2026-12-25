import type { Agent } from "../types";
import type { ChatBlock, ChatBlocksResult } from "../platform/ipcContract";
import { invoke } from "../platform/runtime";
import { claudeHandoffText } from "../../electron/shared/claude-handoff.mjs";
import { makeAccountHandoff } from "./accountHandoff";
import { loadAppLanguagePreference, resolveAppLanguage } from "./appLanguage";

export type ClaudeHandoff = { accountId: string; blocks: ChatBlock[] };
export type ClaudeAssignment = Pick<Agent, "claudeAccountId" | "claudeAccountSessions" | "pendingAccountHandoff">;
export type SetSessionIdentity = (id: string, sessionId: string | null, assignment?: ClaudeAssignment) => void;

export async function assignClaudeLogin(agent: Agent, commit: SetSessionIdentity, live?: ClaudeHandoff) {
  const previous = agent.claudeAccountId || "default";
  const sessionId = agent.lastSessionId;
  const plan = live ?? await invoke<{ accountId: string; reattached?: boolean }>("claude_route_plan", {
    id: agent.id, accountId: previous, continuing: !!sessionId || !!agent.pendingAccountHandoff,
    model: agent.modelSettings?.model,
  });
  if (plan.accountId === previous) return agent;
  if (!plan.accountId || ("reattached" in plan && plan.reattached)) {
    throw new Error("Claude 실행 계정이 변경되었습니다. 세션을 다시 확인하세요.");
  }
  const accountId = plan.accountId;
  const sessions = { ...agent.claudeAccountSessions };
  let pending = agent.pendingAccountHandoff;
  if (sessionId) {
    const history = live ? { sessionId, blocks: live.blocks } : await invoke<ChatBlocksResult>("chat_blocks", {
      id: agent.id, sessionId, limit: 40, turnLimit: 3,
    });
    const blocks = claudeHandoffText(history.blocks);
    if (history.sessionId !== sessionId || history.pendingQuestion || !blocks.length) {
      throw new Error("현재 대화를 확인하지 못해 Claude 자동 인계를 중지했습니다. Check the conversation before switching accounts.");
    }
    sessions[previous] = sessionId;
    pending = makeAccountHandoff({
      id: crypto.randomUUID(), fromAccountId: previous, toAccountId: accountId,
      blocks, folder: agent.folder, contextOnly: !live,
      language: resolveAppLanguage(loadAppLanguagePreference(), globalThis.navigator?.languages),
    });
  } else if (pending) {
    pending = { ...pending, toAccountId: accountId };
  }
  // A prior conversation on the destination can be stale. Start a fresh
  // thread for this handoff, keeping the old login's transcript for return.
  await invoke("claude_accounts_switch", { id: agent.id, folder: agent.folder, accountId });
  const assignment = { claudeAccountId: accountId, claudeAccountSessions: sessions, pendingAccountHandoff: pending };
  commit(agent.id, null, assignment);
  return { ...agent, ...assignment, lastSessionId: undefined };
}
