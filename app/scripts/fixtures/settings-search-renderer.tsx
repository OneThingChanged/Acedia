import { UsageStatusBar } from '../../src/components/UsageStatusBar';
import { StatusBarSettingsPanel } from '../../src/components/StatusBarSettingsPanel';
import React, { useState } from "react";
import { createRoot } from "react-dom/client";
import { SettingsModal } from "../../src/components/SettingsModal";
import { availableSettings, searchSettings } from "../../src/lib/settingsCatalog";
import { AppLanguageProvider } from "../../src/lib/appLanguage";
import { defaultCommandShortcuts } from "../../src/lib/commandRegistry";
import "../../src/App.css";

window.fixtureCalls = [];
window.fixtureStartup = { supported: true, enabled: false, registered: false, windowsDisabled: false, reason: null };
window.fixtureRemoteConfig = { client_id: "private-fixture", owner: "", client_secret: "", tunnel_token: "", public_hostname: "", server_port: 0 };
window.fixtureIdleConfig = {revision:0,enabled:false,minutes:30};
window.fixtureNotificationConfig = {revision:0,completion:true,bell:false,suppressFocused:false,powerMode:"off"};
window.fixtureCommandConfig = { revision: 0, commands: [], startups: {} };
window.fixtureModelDefaults = {
  codex: { settings: { model: "gpt-6.1-sol", effort: "xhigh", serviceTier: "default" }, revision: 0 },
  claude: { settings: { model: "sonnet", effort: "medium" }, revision: 0 },
};
if (!localStorage.getItem("multiagent.appLanguage.v1")) localStorage.setItem("multiagent.appLanguage.v1", "ko");
window.multiAgentElectron = {
  invoke: async (command, args) => {
    window.fixtureCalls.push({ command, args });
    if (command === "account_pool_manage" && args.action === "list") return { enabled: false, writable: true, refreshing: false, accounts: [] };
    if (command === "claude_web_settings" && args.action === "list") return { enabled: false };
    if (command === 'app_startup_get') return structuredClone(window.fixtureStartup);
    if (command === 'app_startup_set') {
      if (window.fixtureStartupError) throw new Error('Fixture Windows startup rejected');
      window.fixtureStartup = { ...window.fixtureStartup, enabled: args.enabled, registered: args.enabled, windowsDisabled: false };
      return structuredClone(window.fixtureStartup);
    }
    if (command === "get_model_defaults") return structuredClone(window.fixtureModelDefaults[args.provider]);
    if (command === "get_default_model_catalog") {
      if (window.fixtureModelCatalogDelay && args.provider === "codex") await new Promise(resolve => setTimeout(resolve, 400));
      if (window.fixtureModelCatalogError) throw new Error("Fixture catalog unavailable");
      const option = (model, efforts, defaultEffort) => ({ model, label: model, efforts: efforts.map(effort => ({ effort, description: "" })), defaultEffort, isDefault: false });
      return { accountLabel: "Fixture " + args.provider, capabilitiesSource: args.provider === "claude" ? "cli-help" : "account",
        models: args.provider === "codex" ? [option("gpt-6.1-sol", ["low", "high", "xhigh"], "low"), option("fixture-small", ["medium"], "medium")]
          : [option("sonnet", ["medium", "high"], "medium"), option("opus", ["low", "high"], "low")] };
    }
    if (command === "set_model_defaults") {
      if (window.fixtureModelSaveError) throw new Error("Fixture save rejected");
      window.fixtureModelDefaults[args.provider] = { settings: structuredClone(args.settings), revision: args.revision + 1 };
      return structuredClone(window.fixtureModelDefaults[args.provider]);
    }
    if (command === "usage_rate_limits_get") return {updatedAt:Date.now(),limits:['codex:fixture','claude'].map(limitId => ({limitId,limitName:limitId.startsWith('codex')?'Codex fixture':'Claude',primary:{usedPercent:90,windowMinutes:300,resetsAt:null},secondary:null,credits:{},updatedAt:Date.now()}))};
    if (command === "idle_preferences_get") return structuredClone(window.fixtureIdleConfig);
    if (command === "idle_preferences_set") { window.fixtureIdleConfig={...args.patch,revision:args.revision+1};return structuredClone(window.fixtureIdleConfig); }
    if (command === "notification_preferences_get") return structuredClone(window.fixtureNotificationConfig);
    if (command === "notification_preferences_set") {window.fixtureNotificationConfig={...args.patch,revision:args.revision+1};return structuredClone(window.fixtureNotificationConfig);}
    if (command === "power_policy_status") return {active:false,workingCount:0};
    if (command === "saved_commands_get") return structuredClone(window.fixtureCommandConfig);
    if (command === "saved_commands_set") { window.fixtureCommandConfig = { ...window.fixtureCommandConfig, ...args.patch, revision: window.fixtureCommandConfig.revision + 1 }; return structuredClone(window.fixtureCommandConfig); }
    if (command === "browser_preferences_get") return { revision: 0, home: "https://example.com/", search: "google", zoom: 100, links: "external", compatibility: true, profiles: [{ id: "multiagent-browser", label: "Default" }], defaultProfile: "multiagent-browser", restoreTabs: false };
    if (command === "browser_extensions_list") return [];
    if (command === "collector_sources") return [];
    if (command === "collector_status") return { enrolled: false, enabled: false, roots: [], events: 0, pending: 0 };
    if (command === "check_tools") return Object.fromEntries(["codex", "claude", "qwen", "cline"].map(id => [id, { available: true, path: "C:/fixture/" + id + ".exe" }]));
    if (command === "account_pool_choices") return { enabled: true, accounts: [
      { id: "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa", label: "Work pool", available: true },
      { id: "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb", label: "Exhausted pool", available: false },
    ] };
    if (command.endsWith("_accounts_list")) return [
      { id: "default", label: "Existing login", state: "default" },
      ...(window.fixtureAccountState ? [{ id: "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa", label: "Fixture", state: window.fixtureAccountState }] : []),
    ];
    if (command === "qwen_region_get") return { available: true, region: "international", regions: [{ id: "international", label: "International" }] };
    if (command === "conversation_storage_get") return { path: "C:/fixture/storage", custom: false, available: true, conversations: 0, blocks: 0, artifacts: 0, bytes: 0 };
    if (command === "remote_config_get") return structuredClone(window.fixtureRemoteConfig);
    if (command === "remote_config_set") { window.fixtureRemoteConfig = structuredClone(args.config); return structuredClone(window.fixtureRemoteConfig); }
    if (command === "start_tunnel") return { running: true, publicUrl: "https://fixture.trycloudflare.com" };
    if (command === "stop_tunnel") return { running: false, publicUrl: null };
    if (command === "monitor_config_get") return { enabled: false, serverPort: 4421 };
    if (command === "remote_access_list") return { pending: [], approved: [] };
    if (command.endsWith("_status")) return { running: false };
    return null;
  },
  onEvent: () => () => {},
};
function Harness() {
  const [statusOnly,setStatusOnly] = useState(false);
  window.fixtureStatus = () => setStatusOnly(true);
  const [open, setOpen] = useState(true);
  const [variant, setVariant] = useState<"standard" | "company" | "store">("standard");
  const [disabled, setDisabled] = useState<string[]>([]);
  window.fixtureContext = (next, tools = []) => { setVariant(next); setDisabled(tools); setOpen(true); };
  window.fixtureCatalog = () => availableSettings({ buildVariant: variant, disabledTools: disabled });
  window.fixtureSearch = query => searchSettings(query, { buildVariant: variant, disabledTools: disabled });
  if (statusOnly) return <AppLanguageProvider><StatusBarSettingsPanel enabled onEnabledChange={()=>{}}/><UsageStatusBar agents={[]} projects={[]} onSelectProject={()=>{}}/></AppLanguageProvider>;
  return <AppLanguageProvider>
    <div className="app-topbar">Acedia <button onClick={() => setOpen(true)}>Settings</button></div>
    <div className="terminal-area"><input id="preserved-workspace" defaultValue="RUNNING_SESSION" /></div>
    {open && <SettingsModal projects={[{ id: "fixture-project", name: "Fixture project", folder: "C:/fixture/project", createdAt: 0 }]} onRunSavedCommand={async (id, projectId) => { window.fixtureRun = { id, projectId }; }} theme="soft" onThemeChange={() => { window.fixtureMutation = true; }}
      desktopPetEnabled={false} desktopPetAvailable={true} onDesktopPetEnabledChange={() => {}} onResetDesktopPetPosition={() => {}}
      commandShortcuts={defaultCommandShortcuts()} onCommandShortcutsChange={() => { window.fixtureMutation = true; }}
      disabledTools={disabled} onToggleTool={() => { window.fixtureMutation = true; }}
      showUsageBar onShowUsageBarChange={() => {}} buildVariant={variant} updateProvider={variant === "store" ? "microsoft-store" : "github"} onClose={() => setOpen(false)} />}
  </AppLanguageProvider>;
}
createRoot(document.getElementById("root")!).render(<React.StrictMode><Harness /></React.StrictMode>);
