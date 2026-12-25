import { toolForId } from "../types";
import { availableAccountId } from "./removedAccounts";
import { normalizeLaunchOptions, launchOptionsProblem, type LaunchOptions } from "./launchOptions";

export const AGENT_DEFAULTS_KEY = "multiagent.agentDefaults.v1";
const DEFAULTS_CHANGED = "multiagent:agent-defaults-changed";
export type DangerousDefaultMode = "remember" | "on" | "off";
export type AgentDefaults = {
  launchOptions?: LaunchOptions;
  dangerous: boolean;
  dangerousDefaultMode: DangerousDefaultMode;
  useAltScreen: boolean;
  codexAccountId: string;
  codexSessionAccountMode: "automatic" | "manual";
  codexPoolAccountId: string;
  claudeAccountId: string;
  claudeAutoRoute?: boolean;
};
export function normalizeAgentDefaults(toolId: string, raw: unknown): AgentDefaults {
  const value = raw && typeof raw === "object" ? raw as Record<string, unknown> : {};
  const codex = toolId === "codex";
  // Unconfigured supported tools start ON. Only an explicit mode can opt into
  // remembering the last checkbox. Existing sessions keep their saved flags.
  const dangerousDefaultMode: DangerousDefaultMode = !toolForId(toolId).dangerousFlag ? "off"
    : value.dangerousDefaultMode === "on" || value.dangerousDefaultMode === "off" || value.dangerousDefaultMode === "remember" ? value.dangerousDefaultMode
    : "on";
  return {
    launchOptions: toolForId(toolId).command ? normalizeLaunchOptions(value.launchOptions) : undefined,
    dangerous: dangerousDefaultMode === "on" || (dangerousDefaultMode === "remember" && value.dangerous === true),
    dangerousDefaultMode,
    useAltScreen: codex && value.useAltScreen === true,
    codexSessionAccountMode: codex && value.codexSessionAccountMode !== "manual" ? "automatic" : "manual",
    codexPoolAccountId: codex && typeof value.codexPoolAccountId === "string" && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(value.codexPoolAccountId)
      ? value.codexPoolAccountId : "",
    codexAccountId: codex && typeof value.codexAccountId === "string" && /^(default|[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})$/i.test(value.codexAccountId)
      ? availableAccountId("codex", value.codexAccountId) : "default",
    ...(toolId === "claude" && value.claudeAutoRoute === true ? { claudeAutoRoute: true } : {}),
    claudeAccountId: toolId === "claude" && typeof value.claudeAccountId === "string" && /^(default|[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})$/i.test(value.claudeAccountId)
      ? availableAccountId("claude", value.claudeAccountId) : "default",
  };
}
// "automatic" is a picker value only. Stored sessions always refer to an
// actual login so transcript resolution and model settings stay scoped.
export function claudeAccountChoice(defaults: AgentDefaults) {
  return defaults.claudeAutoRoute ? "automatic" : defaults.claudeAccountId;
}
export function newClaudeAccount(selection: string | undefined, defaults: AgentDefaults) {
  const choice = selection ?? claudeAccountChoice(defaults);
  return choice === "automatic"
    ? { claudeAutoRoute: true, claudeAccountId: "default" }
    : { claudeAccountId: choice };
}

export function loadAgentDefaults(toolId: string): AgentDefaults {
  try { return normalizeAgentDefaults(toolId, JSON.parse(localStorage.getItem(AGENT_DEFAULTS_KEY) || "{}")[toolId]); }
  catch { return normalizeAgentDefaults(toolId, null); }
}
export function saveAgentDefaults(toolId: string, value: AgentDefaults): AgentDefaults {
  let stored: Record<string, unknown> = {};
  try {
    const parsed = JSON.parse(localStorage.getItem(AGENT_DEFAULTS_KEY) || "{}");
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) stored = parsed;
  } catch { /* replace malformed optional preferences */ }
  const normalized = normalizeAgentDefaults(toolId, value);
  const problem = launchOptionsProblem(normalized.launchOptions);
  if (problem) throw new Error(problem);
  stored[toolId] = normalized;
  localStorage.setItem(AGENT_DEFAULTS_KEY, JSON.stringify(stored));
  if (typeof window !== "undefined") window.dispatchEvent(new Event(DEFAULTS_CHANGED));
  return normalized;
}

export function subscribeAgentDefaults(listener: () => void) {
  const sync = (event: StorageEvent) => {
    if (event.key === AGENT_DEFAULTS_KEY || event.key === null) listener();
  };
  window.addEventListener("storage", sync);
  window.addEventListener(DEFAULTS_CHANGED, listener);
  window.addEventListener("multiagent:accounts-changed", listener);
  return () => {
    window.removeEventListener("storage", sync);
    window.removeEventListener(DEFAULTS_CHANGED, listener);
    window.removeEventListener("multiagent:accounts-changed", listener);
  };
}
