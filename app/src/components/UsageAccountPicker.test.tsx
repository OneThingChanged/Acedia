import { afterEach, expect, it, vi } from "vitest";
import { loadAgentDefaults, saveAgentDefaults } from "../lib/agentDefaults";
import { buildNewProjectWithFirstAgent } from "../lib/projectCreation";
import { buildSpawnArgs } from "../lib/spawn";
import { groupUsageProfiles } from "../lib/usageRateLimits";
import { invoke } from "../platform/runtime";
import { launchDefaultId, quotaForLaunchAccount, setLaunchAccountFromPicker } from "./UsageAccountPicker";

vi.mock("../platform/runtime", () => ({ invoke: vi.fn() }));

const personal = "11111111-1111-4111-8111-111111111111";
const work = "22222222-2222-4222-8222-222222222222";
const routed = "33333333-3333-4333-8333-333333333333";

afterEach(() => { vi.resetAllMocks(); vi.unstubAllGlobals(); });

function stubStorage() {
  const state = new Map<string, string>();
  vi.stubGlobal("localStorage", { getItem: (key: string) => state.get(key) ?? null,
    setItem: (key: string, value: string) => state.set(key, value) });
}

it.each(["codex", "claude"] as const)("uses the chosen %s profile for new local sessions and honors an explicit override", async provider => {
  stubStorage();
  const payload = { name: "Project", folder: "C:/project", aiToolId: provider, dangerous: false };
  const existing = buildNewProjectWithFirstAgent(payload).agent;
  const accountKey = provider === "codex" ? "codexAccountId" : "claudeAccountId";
  if (provider === "codex") vi.mocked(invoke).mockResolvedValueOnce({ enabled: false, accounts: [] });
  vi.mocked(invoke).mockResolvedValueOnce([{ id: personal, state: "saved", label: "Personal" }]);
  await setLaunchAccountFromPicker(provider, false, personal);
  expect(buildNewProjectWithFirstAgent(payload).agent[accountKey]).toBe(personal);
  expect(buildNewProjectWithFirstAgent({ ...payload, [accountKey]: "default" }).agent[accountKey]).toBe("default");
  expect(buildNewProjectWithFirstAgent({ ...payload, sshHostId: "ssh" }).agent[accountKey]).toBeUndefined();
  expect(existing[accountKey]).toBe("default");
});

it("selects a paid profile and can return to routing without including it in automatic assignment", async () => {
  stubStorage();
  vi.mocked(invoke).mockResolvedValue({ enabled: true, accounts: [], apiKeyAccounts: [{ id: personal, label: "API" }] });
  await setLaunchAccountFromPicker("codex", true, personal);
  expect(loadAgentDefaults("codex").codexAccountId).toBe(personal);
  await expect(setLaunchAccountFromPicker("codex", true, "")).rejects.toThrow("unavailable");
  await setLaunchAccountFromPicker("codex", true, "ask-at-start");
  expect(loadAgentDefaults("codex").codexAccountId).toBe("default");
});

it("sets the routed launch default and returns to automatic assignment through the same preferences", async () => {
  stubStorage();
  saveAgentDefaults("codex", { ...loadAgentDefaults("codex"), codexSessionAccountMode: "manual", codexAccountId: personal });
  vi.mocked(invoke).mockResolvedValue({ enabled: true, accounts: [{ id: routed, label: "Work", available: true }] });
  const { agent } = buildNewProjectWithFirstAgent({ name: "Project", folder: "C:/project", aiToolId: "codex", dangerous: false });
  const saved = await setLaunchAccountFromPicker("codex", true, routed);
  expect(saved.codexAccountId).toBe(personal);
  expect(launchDefaultId("codex", true, saved)).toBe(routed);
  expect((await buildSpawnArgs(agent, null, vi.fn(), { freshSession: true })).codexPoolDefaultAccountId).toBe(routed);
  const automatic = await setLaunchAccountFromPicker("codex", true, "");
  expect(launchDefaultId("codex", true, automatic)).toBe("");
});

it("leaves the default intact when availability, routing mode, or an overlapping choice changes", async () => {
  stubStorage();
  vi.mocked(invoke).mockResolvedValueOnce({ enabled: true, accounts: [{ id: routed, available: false }] });
  await expect(setLaunchAccountFromPicker("codex", true, routed)).rejects.toThrow("unavailable");
  vi.mocked(invoke).mockResolvedValueOnce({ enabled: false, accounts: [] }).mockResolvedValueOnce([]);
  await expect(setLaunchAccountFromPicker("codex", true, routed)).rejects.toThrow("source changed");
  expect(loadAgentDefaults("codex").codexPoolAccountId).toBe("");

  let complete!: (accounts: unknown) => void;
  vi.mocked(invoke).mockReturnValueOnce(new Promise(resolve => { complete = resolve; }));
  const pending = setLaunchAccountFromPicker("claude", false, personal);
  saveAgentDefaults("claude", { ...loadAgentDefaults("claude"), claudeAccountId: work });
  complete([{ id: personal, state: "saved", label: "Personal" }]);
  await expect(pending).rejects.toThrow("selection changed");
  expect(loadAgentDefaults("claude").claudeAccountId).toBe(work);
});

it("links merged Codex quota by the registered profile alias and rejects a namesake", () => {
  const groups = groupUsageProfiles({ updatedAt: 0, limits: [], profiles: [
    { key: `codex:${routed}`, provider: "codex", id: routed, label: "Work", source: "pool",
      registered: true, current: false, hidden: true, visible: false, aliases: [`codex:${personal}`] },
    { key: `claude:${work}`, provider: "claude", id: work, label: "Work",
      registered: true, current: false, hidden: false, visible: true },
  ] });
  expect(quotaForLaunchAccount(groups, "codex", false, personal)?.profile?.id).toBe(routed);
  expect(quotaForLaunchAccount(groups, "codex", true, routed)?.profile?.id).toBe(routed);
  expect(quotaForLaunchAccount(groups, "codex", false, work)).toBeUndefined();
});

it('keeps Claude automatic mode opt-in and gives a manual login priority', async () => {
  stubStorage();
  const payload = { name: 'P', folder: 'C:/project', aiToolId: 'claude', dangerous: false };
  vi.mocked(invoke).mockResolvedValue([{ id: work, state: 'saved', label: 'Work' }]);
  expect(buildNewProjectWithFirstAgent(payload).agent.claudeAutoRoute).toBeUndefined();
  await setLaunchAccountFromPicker('claude', false, 'automatic');
  expect(launchDefaultId('claude', false, loadAgentDefaults('claude'))).toBe('automatic');
  expect(buildNewProjectWithFirstAgent(payload).agent).toMatchObject({ claudeAutoRoute: true, claudeAccountId: 'default' });
  expect(buildNewProjectWithFirstAgent({ ...payload, claudeAccountId: work }).agent.claudeAutoRoute).toBeUndefined();
  expect(buildNewProjectWithFirstAgent({ ...payload, sshHostId: 'ssh' }).agent.claudeAutoRoute).toBeUndefined();
  await setLaunchAccountFromPicker('claude', false, work);
  expect(launchDefaultId('claude', false, loadAgentDefaults('claude'))).toBe(work);
});
