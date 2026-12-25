import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
const require = createRequire(import.meta.url);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

async function exercise() {
  const wait = ms => new Promise(resolve => setTimeout(resolve, ms ?? 35));
  const check = (ok, message) => { if (!ok) throw new Error(message); };
  const until = async (predicate, message) => {
    for (let n = 0; n < 80; n++) { if (predicate()) return; await wait(); }
    throw new Error(message);
  };
  const input = () => document.querySelector(".app-settings-search input");
  const query = async text => {
    const field = input(); field.focus();
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(field, text);
    field.dispatchEvent(new Event("input", { bubbles: true })); await wait();
  };
  const key = (element, name, extra = {}) => element.dispatchEvent(new KeyboardEvent("keydown", { key: name, bubbles: true, cancelable: true, ...extra }));
  const open = async id => {
    const button = [...document.querySelectorAll("[data-setting-result]")].find(el => el.dataset.settingResult === id);
    check(button, "Missing search result: " + id); button.click();
    await until(() => document.querySelector(".setting-target-highlight")?.dataset.settingId === id, "Missing highlight: " + id);
    const target = document.querySelector(".setting-target-highlight");
    check(document.activeElement === target, "Target not focused: " + id);
    for (let parent = target.parentElement; parent; parent = parent.parentElement) {
      if (parent.tagName === "DETAILS") check(parent.open, "Hidden result: " + id);
    }
    const bounds = target.getBoundingClientRect();
    const body = document.querySelector(".app-settings-body").getBoundingClientRect();
    check(bounds.bottom > body.top && bounds.top < body.bottom, "Target not scrolled into view: " + id);
    const scrollBody = document.querySelector(".app-settings-body");
    check(scrollBody.scrollWidth <= scrollBody.clientWidth + 1, "Target layout overflow: " + id);
    check(target.querySelector(".setting-scope"), "Target is missing scope metadata: " + id);
  };
  await until(() => input(), "Settings did not mount"); await wait(150);
  const deferred = new Set(["conversation_storage_get", "remote_config_get", "monitor_config_get",
    "remote_access_list", "remote_server_status", "monitor_server_status", "tunnel_status"]);
  check(!window.fixtureCalls.some(call => deferred.has(call.command)), "General settings loaded hidden panels");
  const storage = JSON.stringify(localStorage);
  const workspace = document.querySelector("#preserved-workspace");
  const catalog = window.fixtureCatalog();
  for (const item of catalog) {
    await query(item.label[0]);
    await open(item.id);
  }
  check(JSON.stringify(localStorage) === storage && !window.fixtureMutation, "Search changed persisted settings");
  const allowed = new Set(["app_startup_get", "get_model_defaults", "get_default_model_catalog", "idle_preferences_get", "notification_preferences_get", "power_policy_status", "saved_commands_get","browser_preferences_get","check_tools", "codex_accounts_list", "claude_accounts_list", "qwen_region_get", "conversation_storage_get",
    "get_ssh_public_key", "remote_config_get", "monitor_config_get",
    "remote_access_list", "remote_server_status", "monitor_server_status", "tunnel_status", "account_pool_choices", "browser_extensions_list", "collector_status", "collector_sources"]);
  const readOnly = call => allowed.has(call.command)
    || (["account_pool_manage", "claude_web_settings"].includes(call.command) && call.args.action === "list");
  check(window.fixtureCalls.every(readOnly), "Navigation invoked an action: " + window.fixtureCalls.filter(call => !readOnly(call)).map(call => call.command));
  await query("환경 변수");
  check(document.querySelectorAll("[data-setting-result]").length === 5, "Expected five provider environment results");
  key(input(), "ArrowDown"); await wait();
  check(document.activeElement.dataset.settingResult === "agents.codex.env", "ArrowDown did not enter results");
  key(document.activeElement, "ArrowDown");
  check(document.activeElement.dataset.settingResult === "agents.claude.env", "Result keyboard navigation failed");
  await open("agents.claude.env");
  check(document.querySelector('[role="tab"][aria-selected="true"]').textContent.includes("Claude"), "Wrong provider tab");
  const advanced = document.querySelector(".advanced-launch-options details");
  check(advanced.open, "Advanced options did not expand");
  advanced.open = false;
  [...document.querySelectorAll("button")].find(b => b.textContent === "검색 결과로 돌아가기").click(); await wait();
  await open("agents.claude.env");
  check(document.querySelector(".advanced-launch-options details").open, "Repeated navigation did not reopen details");
  await query("커서 모양"); key(input(), "Enter"); await until(() => document.querySelector(".setting-target-highlight")?.dataset.settingId === "terminal.cursorStyle", "Enter did not select a result");
  await query("private-fixture"); check(document.querySelectorAll("[data-setting-result]").length === 0, "Private values entered the search index");
  check(document.body.textContent.includes("일치하는 설정이 없습니다"), "Empty result message missing");
  key(input(), "Escape"); await wait();
  check(input().value === "" && document.querySelector(".app-settings-screen"), "Escape did not clear search first");
  check(!document.querySelector(".setting-target-highlight"), "Clearing search retained highlight");
  await query("앱 언어"); await open("language.display");
  [...document.querySelectorAll('[role="radio"]')].find(button => button.textContent === "English").click(); await wait();
  await query("cursor"); check(document.querySelectorAll("[data-setting-result]").length === 2, "English option search failed");
  await open("terminal.cursorBlink");
  check(document.querySelector(".setting-target-highlight .setting-scope").textContent.includes("Immediate"), "Scope label did not follow language");
  await query("App language"); await open("language.display");
  [...document.querySelectorAll('[role="radio"]')].find(button => button.textContent === "한국어").click(); await wait();
  window.fixtureContext("company", ["codex", "claude"]); await wait();
  await query("remote"); check(![...document.querySelectorAll("[data-setting-result]")].some(el => el.dataset.settingResult.startsWith("remote.")), "Company exposed Remote settings");
  await query("작업자"); check(![...document.querySelectorAll("[data-setting-result]")].some(el => el.dataset.settingResult.includes(".workers.")), "Unavailable workers appeared");
  window.fixtureContext("standard"); await wait();
  await query("environment CLAUDE"); key(input(), "Enter", { isComposing: true }); await wait();
  check(document.querySelector(".settings-search-results"), "IME Enter selected a result");
  key(input(), "Escape", { isComposing: true }); await wait();
  check(document.querySelector(".settings-search-results") && input().value === "environment CLAUDE", "IME Escape closed settings or cleared search");
  await open("agents.claude.env");
  window.fixtureAccountState = "pending"; await wait(2300);
  check(document.activeElement.dataset.settingId === "agents.claude.env", "Background login stole result focus");
  window.fixtureAccountState = "saved"; await wait(2300);
  check(document.activeElement.dataset.settingId === "agents.claude.env", "Login completion stole result focus");
  window.fixtureAccountState = null;
  check(document.querySelector("#preserved-workspace") === workspace && workspace.value === "RUNNING_SESSION" && workspace.closest(".terminal-area").inert, "Covered workspace was changed");
  input().focus(); key(input(), "Escape"); await wait(); key(input(), "Escape"); await wait();
  check(!document.querySelector(".app-settings-screen") && !workspace.closest(".terminal-area").inert, "Escape did not return to workspace");
  document.querySelector(".app-topbar button").click(); await wait();
  await query("환경변수");
  return "SETTINGS_SEARCH_UI_OK " + catalog.length + " targets";
}

async function exerciseAppStartup() {
  const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms||80));
  const check=(ok,label)=>{if(!ok)throw Error(label);};
  const open=async(id,query)=>{
    const input=document.querySelector('.app-settings-search input');
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,query);
    input.dispatchEvent(new Event('input',{bubbles:true}));await wait();
    const result=document.querySelector(`[data-setting-result="${id}"]`);check(result,'startup search result missing');result.click();await wait();
  };
  await open('general.startup','Windows 로그인');
  const toggle=()=>document.querySelector('[data-setting-id="general.startup"] input');
  check(toggle()&&!toggle().checked&&!toggle().disabled,'startup default state wrong');
  const count=window.fixtureCalls.filter(c=>c.command==='app_startup_set').length;
  toggle().click();await wait();check(toggle().checked&&window.fixtureStartup.enabled,'startup enable was not applied');
  toggle().click();await wait();check(!toggle().checked&&!window.fixtureStartup.enabled,'startup disable was not applied');
  window.fixtureStartupError=true;toggle().click();await wait();
  check(!toggle().checked&&document.querySelector('[role="alert"]'),'startup save failure was hidden');window.fixtureStartupError=false;
  check(window.fixtureCalls.filter(c=>c.command==='app_startup_set').length===count+3,'startup toggles replayed');
  window.fixtureStartup={...window.fixtureStartup,registered:true,windowsDisabled:true};window.dispatchEvent(new Event('focus'));await wait();
  check(!toggle().checked&&document.querySelector('.app-settings-body').textContent.includes('Windows에서 시작 앱이 비활성화'),'Windows-disabled startup was not reflected');
  window.fixtureStartup={...window.fixtureStartup,supported:false,reason:'store'};window.dispatchEvent(new Event('focus'));await wait();
  check(toggle().disabled,'unsupported startup remained editable');
  window.fixtureStartup={supported:true,enabled:false,registered:false,windowsDisabled:false,reason:null};window.dispatchEvent(new Event('focus'));await wait();
  await open('remote.autostart','Remote 자동');
  const remote=()=>document.querySelector('[data-setting-id="remote.autostart"] input');
  const tunnel=()=>document.querySelector('[data-setting-id="remote.autostartTunnel"] input');
  const starts=window.fixtureCalls.filter(c=>['start_remote_server','start_tunnel'].includes(c.command)).length;
  remote().click();await wait();check(remote().checked&&!tunnel().disabled,'remote startup choice missing');
  check(window.fixtureRemoteConfig.auto_start!==true,'remote choice saved without Save');
  document.querySelector('[data-remote-config-save]').click();await wait();
  check(window.fixtureRemoteConfig.auto_start===true,'remote autostart not persisted');
  tunnel().click();await wait();
  document.querySelector('[data-remote-config-save]').click();await wait();
  check(window.fixtureRemoteConfig.auto_start_tunnel===true,'tunnel autostart not persisted');
  check(window.fixtureCalls.filter(c=>['start_remote_server','start_tunnel'].includes(c.command)).length===starts,'saving startup options started a service immediately');
  return 'APP_STARTUP_WINDOWS_TOGGLE_FAILURE_REMOTE_SAVE_ONLY_UI_OK';
}

async function exerciseModelDefaults() {
  const wait = ms => new Promise(resolve => setTimeout(resolve, ms || 80));
  const check = (value, message) => { if (!value) throw Error(message); };
  const until = async (predicate, label = 'state transition') => { for (let i = 0; i < 80; i++) { if (predicate()) return; await wait(); } throw Error("Model defaults UI timed out: " + label + ' ' + document.querySelector('.app-settings-body')?.textContent.slice(-800)); };
  const open = async provider => {
    await until(() => document.querySelector('.app-settings-search input'));
    const input = document.querySelector('.app-settings-search input');
    input.focus();
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, '기본 모델 ' + provider);
    input.dispatchEvent(new Event('input', { bubbles: true })); await wait();
    await until(() => document.querySelector('[data-setting-result="agents.' + provider + '.defaultModel"]'), provider + ' search result');
    document.querySelector('[data-setting-result="agents.' + provider + '.defaultModel"]').click(); await wait();
    await until(() => document.querySelector('[aria-label="기본 모델"]') && !document.querySelector('[aria-label="기본 모델"]').disabled, provider + ' editable defaults');
  };
  const select = async (label, value) => {
    const element = document.querySelector('[aria-label="' + label + '"]');
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(element, value);
    element.dispatchEvent(new Event('change', { bubbles: true })); await wait();
  };
  const save = () => [...document.querySelectorAll('button')].find(button => button.textContent === '기본 모델 저장');
  const initialCalls = window.fixtureCalls.length;
  await open('codex');
  check(document.querySelector('[aria-label="기본 모델"]').value === 'gpt-6.1-sol' && document.querySelector('[aria-label="기본 effort"]').value === 'xhigh', 'Initial Codex defaults missing');
  check(!document.querySelector('[aria-label="기본 Fast 모드"]').checked && save().disabled, 'Initial speed/save state incorrect');
  await select('기본 모델', 'fixture-small');
  check(document.querySelector('[aria-label="기본 effort"]').value === 'medium', 'Unsupported old effort retained after changing model');
  document.querySelector('[aria-label="기본 Fast 모드"]').click(); await wait();
  check(window.fixtureModelDefaults.codex.revision === 0, 'Draft auto-saved');
  save().click(); await until(() => window.fixtureModelDefaults.codex.revision === 1); await wait();
  check(JSON.stringify(window.fixtureModelDefaults.codex.settings) === JSON.stringify({model:'fixture-small',effort:'medium',serviceTier:'fast'}), 'Codex save payload incorrect');
  await select('기본 effort', ''); save().click(); await until(() => window.fixtureModelDefaults.codex.revision === 2); await wait();
  check(!Object.hasOwn(window.fixtureModelDefaults.codex.settings, 'effort'), 'Model-default effort not saved');
  window.fixtureModelSaveError = true;
  document.querySelector('[aria-label="기본 Fast 모드"]').click(); await wait(); save().click();
  await until(() => document.querySelector('[role="alert"]')?.textContent.includes('Fixture save rejected'));
  check(window.fixtureModelDefaults.codex.settings.serviceTier === 'fast' && !document.querySelector('[aria-label="기본 Fast 모드"]').checked, 'Rejected save changed preferences or discarded draft');
  window.fixtureModelSaveError = false;
  await open('claude');
  check(!document.querySelector('[aria-label="기본 Fast 모드"]'), 'Claude exposes Codex speed');
  await select('기본 모델', 'opus'); save().click(); await until(() => window.fixtureModelDefaults.claude.revision === 1); await wait();
  check(window.fixtureModelDefaults.claude.settings.effort === 'low' && window.fixtureModelDefaults.codex.settings.serviceTier === 'fast', 'Provider defaults not isolated');
  await open('codex');
  check(document.querySelector('[aria-label="기본 모델"]').value === 'fixture-small' && document.querySelector('[aria-label="기본 effort"]').value === '' && document.querySelector('[aria-label="기본 Fast 모드"]').checked, 'Saved defaults did not restore');
  window.fixtureModelCatalogError = true;
  [...document.querySelectorAll('button')].find(button => button.textContent === '다시 불러오기').click();
  await until(() => document.querySelector('[role="alert"]')?.textContent.includes('Fixture catalog unavailable'));
  check(save().disabled && document.querySelector('[aria-label="기본 모델"]').value === 'fixture-small', 'Catalog failure lost saved settings or enabled save');
  window.fixtureModelCatalogError = false; window.fixtureModelCatalogDelay = true;
  [...document.querySelectorAll('button')].find(button => button.textContent === '다시 불러오기').click(); await wait();
  await open('claude'); await wait(550);
  check(document.querySelector('[aria-label="기본 모델"]').value === 'opus' && !document.querySelector('[aria-label="기본 Fast 모드"]'), 'Late Codex response replaced Claude settings');
  window.fixtureModelCatalogDelay = false;
  check(window.fixtureCalls.slice(initialCalls).every(call => !['spawn_pty','set_session_model','restart_session_model'].includes(call.command)), 'Editing defaults mutated a running session');
  return 'MODEL_DEFAULTS_UI_OK save, restore, effort compatibility, provider isolation, errors and stale responses';
}

async function exerciseSavedCommands() {
  const wait = () => new Promise(resolve => setTimeout(resolve, 60));
  const set = (element, value) => {
    Object.getOwnPropertyDescriptor(element.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype, 'value').set.call(element, value);
    element.dispatchEvent(new Event('input', { bubbles: true }));
  };
  set(document.querySelector('.app-settings-search input'), '저장 명령'); await wait();
  document.querySelector('[data-setting-result="commands.library"]').click(); await wait();
  const panel = document.querySelector('.saved-commands-panel');
  panel.querySelector('details').open = true;
  set(panel.querySelector('details input'), 'Fixture command'); await wait();
  set(panel.querySelector('textarea'), 'echo harmless-fixture'); await wait();
  [...panel.querySelectorAll('button')].find(b => b.textContent === '명령 저장').click(); await wait();
  const saved = window.fixtureCommandConfig.commands[0];
  if (saved?.name !== 'Fixture command' || !panel.textContent.includes('echo harmless-fixture')) throw Error('Command editor did not save/render');
  [...panel.querySelectorAll('button')].find(b => b.textContent === '새 셸에서 실행').click(); await wait();
  if (window.fixtureRun?.id !== saved.id || window.fixtureRun?.projectId !== 'fixture-project') throw Error('Command run target mismatch');
  const startup = panel.querySelector('[aria-label="프로젝트 시작 명령"]'); startup.value = saved.id; startup.dispatchEvent(new Event('change', { bubbles: true })); await wait();
  panel.querySelector('input[type="checkbox"]').click(); await wait();
  if (!window.fixtureCommandConfig.startups['fixture-project']?.automatic) throw Error('Startup selection not saved');
  return 'SAVED_COMMAND_EDITOR_UI_OK';
}

async function exercisePolicies() {
  const wait=()=>new Promise(resolve=>setTimeout(resolve,100));
  const open=async(query,id)=>{
    const input=document.querySelector('.app-settings-search input');
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,query);input.dispatchEvent(new Event('input',{bubbles:true}));await wait();
    document.querySelector('[data-setting-result="'+id+'"]').click();await wait();
  };
  const select=async(element,value)=>{Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value').set.call(element,value);element.dispatchEvent(new Event('change',{bubbles:true}));await wait();};
  await open('유휴 세션 자동 중지','idle.enabled');
  document.querySelector('[aria-label="유휴 세션 자동 중지"]').click();await wait();
  await select(document.querySelector('[aria-label="유휴 시간"]'),'15');
  document.querySelector('.app-settings-body .btn-primary').click();await wait();
  if(!window.fixtureIdleConfig.enabled||window.fixtureIdleConfig.minutes!==15)throw Error('Idle policy editor failed');
  await open('완료 알림','general.completion');
  const panel=document.querySelector('[data-setting-id="general.completion"]').closest('section');
  panel.querySelector('[aria-label="완료 알림"]').click();await wait();
  panel.querySelector('[aria-label="터미널 벨 알림"]').click();await wait();
  await select(panel.querySelector('[aria-label="절전 방지"]'),'working');
  panel.querySelector('.btn-primary').click();await wait();
  if(window.fixtureNotificationConfig.completion||!window.fixtureNotificationConfig.bell||window.fixtureNotificationConfig.powerMode!=='working')throw Error('Notification policy editor failed');
  return 'NOTIFICATION_AND_IDLE_POLICY_EDITORS_UI_OK';
}

async function exerciseAccountLaunchDefaults() {
  const wait = () => new Promise(resolve => setTimeout(resolve, 100));
  for (let attempt = 0; attempt < 40 && !document.querySelector('.app-settings-search input'); attempt++) await wait();
  const search = document.querySelector('.app-settings-search input');
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(search, '계정 선택 방식');
  search.dispatchEvent(new Event('input', { bubbles: true })); await wait();
  document.querySelector('[data-setting-result="agents.codex.sessionAccountMode"]').click(); await wait();
  const mode = document.querySelector('[data-setting-id="agents.codex.sessionAccountMode"] select');
  const account = document.querySelector('[data-setting-id="agents.codex.automaticPoolAccount"] select');
  if (mode.value !== 'automatic' || account.disabled || account.value !== '') throw Error('Account launch policy did not use automatic distribution by default');
  mode.value = 'manual'; mode.dispatchEvent(new Event('change', { bubbles: true })); await wait();
  if (!account.disabled) throw Error('Manual mode did not disable the automatic default account picker');
  mode.value = 'automatic'; mode.dispatchEvent(new Event('change', { bubbles: true })); await wait();
  if (account.disabled) throw Error('Automatic mode did not enable the default account picker');
  const unavailable = account.querySelector('[value="bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb"]');
  if (!unavailable?.disabled) throw Error('Unavailable default account can be selected');
  account.value = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'; account.dispatchEvent(new Event('change', { bubbles: true })); await wait();
  const saved = JSON.parse(localStorage.getItem('multiagent.agentDefaults.v1')).codex;
  if (saved.codexSessionAccountMode !== 'automatic' || saved.codexPoolAccountId !== account.value) throw Error('Automatic account default was not persisted');
  const tabs = [...document.querySelectorAll('[role="tab"]')];
  tabs.find(tab => tab.textContent.includes('Claude')).click(); await wait();
  tabs.find(tab => tab.textContent.includes('Codex')).click(); await wait();
  const restored = document.querySelector('[data-setting-id="agents.codex.automaticPoolAccount"] select');
  if (restored.value !== saved.codexPoolAccountId || restored.disabled) throw Error('Automatic account settings did not survive tab remount');
  const restoredMode = document.querySelector('[data-setting-id="agents.codex.sessionAccountMode"] select');
  restoredMode.value = 'manual'; restoredMode.dispatchEvent(new Event('change', { bubbles: true })); await wait();
  if (!restored.disabled || restored.value !== saved.codexPoolAccountId) throw Error('Manual mode did not preserve the automatic account preference');
  return 'SESSION_ACCOUNT_LAUNCH_SETTINGS_UI_OK';
}

// The Agents page structure: one tab per tool, provider-scoped account panels,
// the Qwen region block, and a default account that survives a tab remount.
async function exerciseAgentToolTabs() {
  const wait = ms => new Promise(resolve => setTimeout(resolve, ms || 100));
  const check = (ok, message) => { if (!ok) throw Error(message); };
  const until = async (predicate, message) => {
    for (let attempt = 0; attempt < 50; attempt++) { if (predicate()) return; await wait(); }
    throw Error(message);
  };
  const accountId = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
  const storedDefault = () => JSON.parse(localStorage.getItem('multiagent.agentDefaults.v1') || '{}').codex?.codexAccountId ?? 'default';
  const tabs = () => [...document.querySelectorAll('[role="tab"]')];
  const tab = label => tabs().find(item => item.textContent.includes(label));
  const select = async label => {
    tab(label).click(); await wait();
    check(tab(label).getAttribute('aria-selected') === 'true', label + ' tab was not selected');
  };

  // A query that differs from the previous step's, so the result list is rebuilt.
  const search = document.querySelector('.app-settings-search input');
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(search, 'Qwen 리전');
  search.dispatchEvent(new Event('input', { bubbles: true })); await wait();
  const result = document.querySelector('[data-setting-result="agents.qwen.region"]');
  check(result, 'Qwen region search result missing'); result.click(); await wait();
  check(tab('Qwen')?.getAttribute('aria-selected') === 'true', 'Search did not open the Qwen tab');

  check(tabs().length === 6, 'Expected six agent tabs: ' + tabs().map(item => item.textContent.trim()).join(', '));
  for (const label of ['공통', 'Codex', 'Claude', 'Antigravity', 'Qwen', 'Cline']) check(tab(label), 'Agent tab missing: ' + label);

  const region = () => document.querySelector('[data-setting-id="agents.qwen.region"]');
  check(region()?.textContent.includes('Qwen 리전'), 'Qwen region setting missing');
  await until(() => region().querySelectorAll('.agent-region-btn').length === 1, 'Qwen region choices missing');
  check(region().querySelector('.agent-region-btn.on'), 'Current Qwen region is not marked');
  check(!document.querySelector('[data-account-provider]'), 'Account management shown for Qwen');

  await select('Claude');
  check(document.querySelector('[data-account-provider="claude"]'), 'Claude account management missing');
  check(!document.querySelector('[data-account-provider="codex"]'), 'Codex accounts leaked into the Claude tab');

  const original = storedDefault();
  window.fixtureAccountState = 'saved';
  try {
    await select('Codex');
    const account = () => document.querySelector('[data-setting-id="agents.codex.defaultAccount"] select');
    const selectable = () => {
      const option = account()?.querySelector('option[value="' + accountId + '"]');
      return Boolean(option) && !option.disabled && !account().disabled;
    };
    await until(selectable, 'Saved account is not selectable as the default');
    account().value = accountId; account().dispatchEvent(new Event('change', { bubbles: true })); await wait();
    check(storedDefault() === accountId, 'Default account was not saved');
    await select('Claude'); await select('Codex');
    await until(selectable, 'Default account selector did not reload');
    check(account().value === accountId, 'Default account did not survive a tab remount');
    account().value = original; account().dispatchEvent(new Event('change', { bubbles: true })); await wait();
    check(storedDefault() === original, 'Default account was not restored');
  } finally {
    window.fixtureAccountState = null;
  }
  return 'AGENT_TOOL_TABS_AND_DEFAULT_ACCOUNT_UI_OK';
}

async function exerciseTunnelConfiguration() {
  const wait = () => new Promise(resolve => setTimeout(resolve, 100));
  const set = async (field, value) => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(field, value);
    field.dispatchEvent(new Event('input', { bubbles: true })); await wait();
  };
  await set(document.querySelector('.app-settings-search input'), 'tunnel');
  document.querySelector('[data-setting-result="remote.tunnel"]').click(); await wait();
  const start = () => [...document.querySelectorAll('button')].find(button => button.textContent === 'Start tunnel');
  const starts = () => window.fixtureCalls.filter(call => call.command === 'start_tunnel' || call.command === 'start_remote_server').length;
  const initial = starts();
  await set(document.querySelector('[data-setting-id="remote.clientId"] input'), ' ');
  start().click(); await wait();
  if (starts() !== initial || !document.querySelector('.app-update-error')?.textContent.includes('Client ID')) throw Error('Empty OAuth settings started a tunnel or lacked input guidance');
  [...document.querySelectorAll('button')].find(button => button.textContent === 'Start').click(); await wait();
  if (starts() !== initial || !document.querySelector('[role=alert]')?.textContent.includes('Client ID')) throw Error('Empty OAuth settings started Remote');
  await set(document.querySelector('[data-setting-id="remote.clientId"] input'), 'client');
  await set(document.querySelector('[data-setting-id="remote.owner"] input'), 'owner');
  start().click(); await wait();
  if (starts() !== initial || !document.querySelector('.app-update-error')?.textContent.includes('Save')) throw Error('Unsaved settings started a tunnel');
  [...document.querySelectorAll('button')].find(button => button.textContent === 'Save').click(); await wait();
  start().click(); await wait();
  if (starts() !== initial + 1) throw Error('Saved OAuth settings did not start a quick tunnel');
  [...document.querySelectorAll('button')].find(button => button.textContent === 'Stop tunnel').click(); await wait();
  if (!start()) throw Error('Stop tunnel failed');
  return 'TUNNEL_CONFIGURATION_GUARD_UI_OK';
}

async function exerciseStatusBar() {
  const wait = () => new Promise(resolve => setTimeout(resolve,100));
  localStorage.setItem('multiagent.statusBar.v1',JSON.stringify({...JSON.parse(localStorage.getItem('multiagent.statusBar.v1')||'{}'),selectedAccount:'codex:fixture',selectedAccounts:['codex:fixture','claude']}));
  window.fixtureStatus(); await wait(); await wait();
  const check = (ok,message) => {if(!ok) throw Error(message);};
  check(document.querySelectorAll('.usage-status-provider').length === 2 && document.querySelector('.usage-status-provider').dataset.profileKey === 'codex:fixture', 'Selected status accounts missing');
  check(document.querySelector('.usage-status-limit b').textContent.includes('90%'), 'Used percentage missing');
  document.querySelector('[aria-label="status.codex"]').click(); await wait();
  check(document.querySelectorAll('.usage-status-provider').length === 1 && document.querySelector('.usage-status-provider').dataset.profileKey === 'claude', 'Account provider filter fallback failed');
  const display = document.querySelector('[aria-label="한도 비율 표시"]');
  Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value').set.call(display,'remaining');
  display.dispatchEvent(new Event('change',{bubbles:true})); await wait();
  check(document.querySelector('.usage-status-limit b').textContent.includes('10%'), 'Remaining percentage missing');
  check(document.querySelector('.usage-progress-fill').style.width === '10%', 'Remaining bar width mismatch');
  check(document.querySelector('.usage-progress-fill').className.includes('danger'), 'Warning color was inverted');
  document.querySelector('[aria-label="status.resources"]').click();
  document.querySelector('[aria-label="status.ports"]').click(); await wait();
  check(!document.querySelector('.resource-monitor') && !document.querySelector('.ports-monitor'), 'Hidden monitor still mounted');
  document.querySelector('.usage-account-overview').click(); await wait();
  check(document.querySelector('.properties-dialog').textContent.includes('계정 사용 한도'), 'Quota scope missing');
  check(document.querySelector('.usage-detail-window-meta').textContent.includes('10%'), 'Detail percentage mismatch');
  return 'STATUS_BAR_PREFERENCES_UI_OK';
}

if (process.versions.electron) {
  const { app, BrowserWindow } = require("electron");
  const directory = process.env.ACEDIA_SMOKE_DIRECTORY;
  app.setPath("userData", path.join(directory, "profile"));
  app.whenReady().then(async () => { try {
    const win = new BrowserWindow({ show: false, width: 800, height: 640, webPreferences: { offscreen: true, backgroundThrottling: false } });
    await win.loadFile(path.join(directory, "index.html"));
    if (process.argv.includes('--model-defaults-only')) {
      console.log(await win.webContents.executeJavaScript("(" + exerciseModelDefaults.toString() + ")()"));
      if (process.env.ACEDIA_SETTINGS_TARGET_SCREENSHOT) await fs.writeFile(process.env.ACEDIA_SETTINGS_TARGET_SCREENSHOT, (await win.webContents.capturePage()).toPNG());
      app.exit(0); return;
    }
    if (process.argv.includes('--account-launch-only')) {
      console.log(await win.webContents.executeJavaScript("(" + exerciseAccountLaunchDefaults.toString() + ")()"));
      for (const [width, height] of [[800, 640], [1202, 801]]) {
        win.setContentSize(width, height); await new Promise(resolve => setTimeout(resolve, 150));
        console.log(await win.webContents.executeJavaScript("(() => { const body=document.querySelector('.app-settings-body');if(body.scrollWidth>body.clientWidth+1)throw Error('Account launch settings overflow');return 'SESSION_ACCOUNT_LAUNCH_SETTINGS_LAYOUT_OK'; })()"));
      }
      if (process.env.ACEDIA_SETTINGS_TARGET_SCREENSHOT) await fs.writeFile(process.env.ACEDIA_SETTINGS_TARGET_SCREENSHOT, (await win.webContents.capturePage()).toPNG());
      const peer = new BrowserWindow({ show: false, width: 800, height: 640, webPreferences: { offscreen: true, backgroundThrottling: false } });
      await peer.loadFile(path.join(directory, 'index.html'));
      await new Promise(resolve => setTimeout(resolve, 250));
      console.log(await peer.webContents.executeJavaScript("(() => { const settings=JSON.parse(localStorage.getItem('multiagent.agentDefaults.v1')).codex;if(settings.codexSessionAccountMode!=='manual'||settings.codexPoolAccountId!=='aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa')throw Error('Launch settings were not restored in a new window');return 'SESSION_ACCOUNT_LAUNCH_SETTINGS_RESTORE_OK'; })()"));
      app.exit(0); return;
    }
    console.log(await win.webContents.executeJavaScript("(" + exercise.toString() + ")()"));
    for (const [width, height] of [[800, 640], [1202, 801], [1920, 1080]]) {
      win.setContentSize(width, height); await new Promise(resolve => setTimeout(resolve, 150));
      console.log(await win.webContents.executeJavaScript("(() => { const screen=document.querySelector('.app-settings-screen'); const body=document.querySelector('.app-settings-body');if(screen.scrollWidth>screen.clientWidth+1 || body.scrollWidth>body.clientWidth+1)throw Error('Search layout overflow');return 'SETTINGS_SEARCH_LAYOUT_OK'; })()"));
    }
    win.setContentSize(1202, 801); await new Promise(resolve => setTimeout(resolve, 200));
    if (process.env.ACEDIA_SETTINGS_SEARCH_SCREENSHOT) await fs.writeFile(process.env.ACEDIA_SETTINGS_SEARCH_SCREENSHOT, (await win.webContents.capturePage()).toPNG());
    await win.webContents.executeJavaScript("document.querySelector('[data-setting-result=\"agents.claude.env\"]').click()");
    await new Promise(resolve => setTimeout(resolve, 300));
    if (process.env.ACEDIA_SETTINGS_TARGET_SCREENSHOT) await fs.writeFile(process.env.ACEDIA_SETTINGS_TARGET_SCREENSHOT, (await win.webContents.capturePage()).toPNG());
    console.log(await win.webContents.executeJavaScript("(" + exerciseSavedCommands.toString() + ")()"));
    console.log(await win.webContents.executeJavaScript("(" + exercisePolicies.toString() + ")()"));
    console.log(await win.webContents.executeJavaScript("(" + exerciseAccountLaunchDefaults.toString() + ")()"));
    console.log(await win.webContents.executeJavaScript("(" + exerciseAgentToolTabs.toString() + ")()"));
    console.log(await win.webContents.executeJavaScript("(" + exerciseTunnelConfiguration.toString() + ")()"));
    console.log(await win.webContents.executeJavaScript("(" + exerciseAppStartup.toString() + ")()"));
    if(process.env.ACEDIA_STARTUP_SETTINGS_SCREENSHOT)await fs.writeFile(process.env.ACEDIA_STARTUP_SETTINGS_SCREENSHOT,(await win.webContents.capturePage()).toPNG());
    if(process.env.ACEDIA_WINDOWS_STARTUP_SCREENSHOT){
      await win.webContents.executeJavaScript(`{const input=document.querySelector('.app-settings-search input');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,'Windows 로그인');input.dispatchEvent(new Event('input',{bubbles:true}));}`);
      await new Promise(resolve=>setTimeout(resolve,100));await win.webContents.executeJavaScript(`document.querySelector('[data-setting-result="general.startup"]').click()`);
      await new Promise(resolve=>setTimeout(resolve,100));await fs.writeFile(process.env.ACEDIA_WINDOWS_STARTUP_SCREENSHOT,(await win.webContents.capturePage()).toPNG());
    }
    console.log(await win.webContents.executeJavaScript("(" + exerciseModelDefaults.toString() + ")()"));
    console.log(await win.webContents.executeJavaScript("(" + exerciseStatusBar.toString() + ")()"));
    const peer = new BrowserWindow({show:false,width:800,height:640,webPreferences:{offscreen:true,backgroundThrottling:false}});
    await peer.loadFile(path.join(directory,"index.html"));
    await peer.webContents.executeJavaScript('window.fixtureStatus()');
    await new Promise(resolve=>setTimeout(resolve,250));
    await peer.webContents.executeJavaScript(`if(document.querySelectorAll('.usage-status-provider').length!==1 || !document.querySelector('.usage-status-limit b').textContent.includes('10%'))throw Error('Status preferences did not restore'); document.querySelector('[aria-label="status.codex"]').click()`);
    await new Promise(resolve=>setTimeout(resolve,200));
    await win.webContents.executeJavaScript("if(document.querySelectorAll('.usage-status-provider').length!==2 || document.querySelector('.usage-status-provider').dataset.profileKey!=='codex:fixture')throw Error('Status preferences did not sync across windows')");
    console.log('STATUS_BAR_RESTORE_AND_WINDOW_SYNC_OK');
    app.exit(0);
  } catch (error) { console.error(error); app.exit(1); } });
} else {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "acedia-settings-search-"));
  try {
    const { build } = await import("esbuild");
    await build({ entryPoints: [path.join(root, "scripts/fixtures/settings-search-renderer.tsx")], bundle: true,
      define: { "import.meta.env": "{}", __MULTIAGENT_APP_VERSION__: JSON.stringify("0.0.0.0") }, jsx: "automatic", outfile: path.join(directory, "renderer.js") });
    await fs.writeFile(path.join(directory, "index.html"), '<meta charset="utf-8"><link rel="stylesheet" href="renderer.css"><style>.app-topbar{position:fixed;inset:0 0 auto;height:36px;display:flex;align-items:center;gap:12px;padding:0 14px;font-size:12px;background:var(--app-panel)}.app-topbar button{color:var(--app-text);background:var(--app-button-bg);border:1px solid var(--app-border);border-radius:4px}.terminal-area{position:absolute;inset:36px 0 0}</style><div id="root" class="app app-theme-soft"></div><script src="renderer.js"></script>');
    const env = { ...process.env, ACEDIA_SMOKE_DIRECTORY: directory }; delete env.ELECTRON_RUN_AS_NODE;
    const child = spawn(require("electron"), [fileURLToPath(import.meta.url), ...process.argv.slice(2)], { env, stdio: "inherit", windowsHide: true });
    const timer = setTimeout(() => child.kill(), 55000);
    const code = await new Promise((resolve, reject) => { child.once("error", reject); child.once("exit", resolve); }).finally(() => clearTimeout(timer));
    if (code !== 0) throw new Error("Settings search smoke failed: " + code);
  } finally {
    if (path.dirname(directory) !== path.resolve(os.tmpdir()) || !path.basename(directory).startsWith("acedia-settings-search-")) throw new Error("Unexpected cleanup path");
    await fs.rm(directory, { recursive: true, maxRetries: 5, retryDelay: 200 });
  }
}
