import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Agent, Project } from "../types";
import { invoke } from "../platform/runtime";
import { useAppLanguage } from "../lib/appLanguage";
import { claudeAccountChoice, loadAgentDefaults, saveAgentDefaults, subscribeAgentDefaults, type AgentDefaults } from "../lib/agentDefaults";
import { accountBlockMessage, type LaunchPoolAccount } from "../lib/sessionLaunchAccount";
import type { SettingsNavigation } from "../lib/settingsCatalog";
import { AccountsPanel, AccountSelect, AccountSessions, type AccountProvider } from "./ProviderAccounts";
import { CodexLaunchSettings } from "./CodexLaunchSettings";
import { SettingScope, settingTarget } from "./SettingsSearch";
import "./AccountSettings.css";

type PoolAccount = LaunchPoolAccount & {
  sessionIds?: string[];
  state: string; enabled: boolean; active: number; email: string | null; deviceCode: string | null; error: string | null;
};
type Pool = { enabled: boolean; writable: boolean; refreshing: boolean; accounts: PoolAccount[] };
type Action = { action: "list" | "refresh_all" | "retry_storage" }
  | { action: "configure"; enabled: boolean }
  | { action: "create"; label: string }
  | { action: "update"; id: string; enabled: boolean }
  | { action: "rename"; id: string; label: string }
  | { action: "login"; id: string; method: "browser" | "device" }
  | { action: "remove" | "cancel"; id: string };
type DefaultsProps = { defaults: AgentDefaults; updateDefaults: (patch: Partial<AgentDefaults>) => boolean };

export function AccountSettings({ navigation, projects, agents }: {
  navigation: SettingsNavigation | null; projects?: Project[]; agents?: Agent[];
}) {
  const sessionNames = useMemo(() => {
    const projectNames = new Map(projects?.map(p => [p.id, p.name]));
    return new Map(agents?.map(a => [a.id, [projectNames.get(a.projectId), a.name || a.id].filter(Boolean).join(" · ")]));
  }, [projects, agents]);
  const { text } = useAppLanguage();
  const [provider, setProvider] = useState<AccountProvider>(navigation?.agentTab === "claude" ? "claude" : "codex");
  useEffect(() => {
    if (navigation?.agentTab === "claude" || navigation?.agentTab === "codex") setProvider(navigation.agentTab);
  }, [navigation]);
  return <div className="agent-settings-tabs routing-settings">
    <div className="agent-settings-tablist" role="group" aria-label={text("계정 종류", "Account provider")}>
      {(["codex", "claude"] as const).map(id => <button type="button" key={id} aria-pressed={id === provider}
        onClick={() => setProvider(id)}>{id === "codex" ? "Codex" : "Claude"}</button>)}
    </div>
    <ProviderSettings key={provider} provider={provider} sessionNames={sessionNames} />
  </div>;
}

function ProviderSettings({ provider, sessionNames }: { provider: AccountProvider; sessionNames: ReadonlyMap<string, string> }) {
  const { text } = useAppLanguage();
  const [defaults, setDefaults] = useState(() => loadAgentDefaults(provider));
  const [failed, setFailed] = useState(false);
  useEffect(() => subscribeAgentDefaults(() => setDefaults(loadAgentDefaults(provider))), [provider]);
  const updateDefaults = (patch: Partial<AgentDefaults>) => {
    try {
      setDefaults(saveAgentDefaults(provider, { ...loadAgentDefaults(provider), ...patch }));
      setFailed(false);
      return true;
    } catch { setFailed(true); return false; }
  };
  const claude = provider === "claude";
  const selected = claude ? claudeAccountChoice(defaults) : defaults.codexAccountId;
  const choose = (id: string) => updateDefaults(claude ? id === "automatic" ? { claudeAutoRoute: true }
    : { claudeAutoRoute: false, claudeAccountId: id } : { codexAccountId: id });
  const local = <>
    <div className="agent-settings-card agent-defaults">
      <div className="agent-settings-row" {...settingTarget(claude ? "accounts.claude.default" : undefined)}>
        {claude && <SettingScope id="accounts.claude.default" />}
        <AccountSelect provider={provider} value={selected} onChange={choose} hint=""
          label={text("새 세션 기본 계정", "Default for new sessions")} />
      </div>
    </div>
    <AccountsPanel provider={provider} settingId={claude ? undefined : "accounts.codex.local"} defaultAccountId={selected} onMakeDefault={choose} sessionNames={sessionNames} />
  </>;
  return <>
    {failed && <p className="account-flow-error" role="alert">{text("기본 계정을 저장하지 못했습니다.", "Could not save the default account.")}</p>}
    {claude ? <>
      <ClaudeWebSettings />
      {local}
    </> : <>
      <h3>{text("로컬 로그인 및 API 키", "Local logins and API keys")}</h3>
      <p className="check-hint">{text("분산을 켜면 브라우저 로그인보다 분산 설정이 우선합니다. API 키 계정은 항상 선택한 키를 사용합니다.", "Routing takes precedence over local browser logins. API key accounts always use the selected key.")}</p>
      {local}
      <CodexPoolSettings defaults={defaults} updateDefaults={updateDefaults} sessionNames={sessionNames} />
    </>}
  </>;
}

function ClaudeWebSettings() {
  const { text } = useAppLanguage();
  const [enabled, setEnabled] = useState<boolean>();
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const sync = useCallback(async (next?: boolean) => {
    setBusy(true);
    try {
      const result = await invoke<{ enabled: boolean }>("claude_web_settings",
        next === undefined ? { action: "list" } : { action: "configure", enabled: next });
      setEnabled(result.enabled);
      setFailed(false);
    } catch { setFailed(true); }
    finally { setBusy(false); }
  }, []);
  useEffect(() => { void sync(); }, [sync]);
  useEffect(() => {
    const refresh = () => { if (!busy) void sync(); };
    window.addEventListener("focus", refresh);
    return () => window.removeEventListener("focus", refresh);
  }, [busy, sync]);
  return <div className="agent-settings-card" {...settingTarget("accounts.claude.web")}>
    <label className="agent-settings-row">
      <span>
        <span className="agent-row-title">{text("Remote · 대시보드에서 계정 선택", "Account selection in Remote & Dashboard")}<SettingScope id="accounts.claude.web" /></span>
        <span className="agent-row-sub">{text("웹에서 계정을 등록하고 새 Claude 세션에 지정할 수 있습니다. Remote에서는 소유자만 사용할 수 있습니다.",
          "Register accounts and choose a login for new Claude sessions on the web. Only the owner can do this in Remote.")}</span>
      </span>
      <input type="checkbox" role="switch" checked={!!enabled} disabled={busy || failed || enabled === undefined}
        onChange={e => void sync(e.target.checked)} />
    </label>
    {failed && <div className="agent-settings-row" role="alert">{text("웹 설정을 확인해 주세요.", "Could not verify web settings.")}
      <button type="button" className="agent-refresh" disabled={busy} onClick={() => void sync()}>{text("다시 조회", "Reload")}</button></div>}
  </div>;
}

function CodexPoolSettings({ defaults, updateDefaults, sessionNames }: DefaultsProps & { sessionNames: ReadonlyMap<string, string> }) {
  const { text } = useAppLanguage();
  const [pool, setPool] = useState<Pool>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [edit, setEdit] = useState<{ id?: string; label: string }>();
  const [removing, setRemoving] = useState<string>();
  const sequence = useRef(0);
  const writing = useRef(false);
  const run = useCallback(async (request: Action) => {
    if (writing.current) return;
    const ticket = ++sequence.current;
    const mutation = request.action !== "list";
    if (mutation) { writing.current = true; setBusy(true); }
    try {
      const result = await invoke<Pool>("account_pool_manage", request);
      if (sequence.current !== ticket) return;
      setPool(result);
      setError("");
      if (request.action === "create" || request.action === "rename") setEdit(undefined);
      if (request.action === "remove") setRemoving(undefined);
    } catch (e) {
      if (sequence.current !== ticket) return;
      setError(String(e).split("Error: ").pop() || String(e));
      // A failed sign-in or save can still change login or storage status.
      if (mutation) {
        try {
          const latest = await invoke<Pool>("account_pool_manage", { action: "list" });
          if (sequence.current === ticket) setPool(latest);
        } catch { /* keep the original error and the last known state */ }
      }
    } finally {
      if (mutation) { writing.current = false; setBusy(false); }
    }
  }, []);
  useEffect(() => {
    const refresh = () => void run({ action: "list" });
    refresh();
    window.addEventListener("focus", refresh);
    return () => { sequence.current++; window.removeEventListener("focus", refresh); };
  }, [run]);
  const pending = pool?.accounts.some(a => a.state === "login_pending");
  useEffect(() => {
    if (busy) return;
    const timer = window.setInterval(() => {
      if (!document.hidden) void run({ action: "list" });
    }, pending || pool?.refreshing ? 2000 : 15000);
    return () => window.clearInterval(timer);
  }, [busy, pending, pool?.refreshing, run]);
  const disabled = busy || !pool?.writable;
  const available = pool?.accounts.filter(a => a.available).length ?? 0;
  const submit = () => {
    if (!edit?.label.trim()) return;
    if (!edit.id) return void run({ action: "create", label: edit.label.trim() });
    void run({ action: "rename", id: edit.id, label: edit.label.trim() });
  };
  return <>
    <div {...settingTarget("accounts.codex.pool")}>
      <div className="agent-settings-sectionhead">
        <h4>{text("Codex 분산 계정", "Codex routing accounts")}<SettingScope id="accounts.codex.pool" /></h4>
        <button type="button" className="agent-refresh" disabled={busy || pool?.refreshing}
          onClick={() => void run({ action: pool?.writable && !error ? "refresh_all" : "list" })}>
          {pool?.refreshing ? text("갱신 중…", "Refreshing…") : text("새로고침", "Refresh")}
        </button>
      </div>
      {error && <p role="alert" className="account-flow-error">{error}</p>}
      {!pool && !error && <p role="status">{text("불러오는 중…", "Loading…")}</p>}
      {pool && <div className="agent-settings-card">
        {!pool.writable && <div role="alert" className="agent-settings-row">
          {text("저장 오류로 읽기 전용입니다.", "Read-only due to a storage error.")}
          <button type="button" className="agent-refresh" disabled={busy} onClick={() => void run({ action: "retry_storage" })}>{text("저장 다시 시도", "Retry saving")}</button>
        </div>}
        <label className="agent-settings-row">
          <span>
            <span className="agent-row-title">{text("계정 분산", "Account routing")} · {text("사용 가능", "Available")} {available}/{pool.accounts.length}</span>
            <span className="agent-row-sub">{!available
              ? text("계정을 추가하고 로그인한 뒤 ‘분산 참여’를 선택하세요.", "Add an account, sign in, then select Include in routing.")
              : text("켜면 새로 시작하는 세션에 참여 계정을 배정합니다. 끄면 기존 분산 세션은 작업이 끝난 후 기본 로그인으로 전환됩니다.",
                "New launches use participating accounts. Turning this off returns routed sessions to the default login when idle.")}</span>
          </span>
          <input type="checkbox" role="switch" checked={pool.enabled} disabled={disabled || (!pool.enabled && !available)}
            onChange={e => void run({ action: "configure", enabled: e.target.checked })} />
        </label>
        {pool.accounts.map(a => {
          const waiting = a.state === "login_pending";
          const state = a.available ? text("분산 참여", "Included in routing")
            : a.state === "login_failed" ? text("로그인 실패", "Sign-in failed")
            : text(accountBlockMessage(a.reason, a.retryAt, false), accountBlockMessage(a.reason, a.retryAt, true));
          const login = (method: "browser" | "device") => void run({ action: "login", id: a.id, method });
          const blocked = disabled || !!pending || a.active > 0 || pool.refreshing;
          return <div key={a.id} className="agent-settings-row routing-profile">
            <div>
              <strong>{a.label}</strong> {a.email && <span className="agent-row-sub">{a.email}</span>}
              <span className={a.available ? "account-flow-success" : "agent-row-sub"}>{state}
                {a.active > 0 && " · " + text("작업 중", "Working") + " " + a.active}</span>
              <AccountSessions ids={a.sessionIds} names={sessionNames} />
              {a.error && <span className="account-flow-error">{a.error}</span>}
              {waiting && <span role="status">{a.deviceCode
                ? <>{text("기기 코드", "Device code")} <code>{a.deviceCode}</code></>
                : text("브라우저에서 로그인을 완료하세요.", "Finish signing in in your browser.")}</span>}
            </div>
            <div className="account-list-actions">
              {waiting ? <button type="button" className="agent-refresh" disabled={disabled}
                onClick={() => void run({ action: "cancel", id: a.id })}>{text("로그인 취소", "Cancel sign-in")}</button> : <>
                {a.state === "ready" && <button type="button" className="agent-region-btn" disabled={disabled}
                  onClick={() => void run({ action: "update", id: a.id, enabled: !a.enabled })}>
                  {a.enabled ? text("분산 제외", "Exclude from routing") : text("분산 참여", "Include in routing")}</button>}
                <details open={a.state !== "ready"}>
                  <summary>{a.state === "ready" ? text("관리", "Manage") : text("로그인", "Sign in")}</summary>
                  <div className="account-list-actions">
                    <button type="button" className="agent-refresh" disabled={blocked} onClick={() => login("browser")}>{text("브라우저 로그인", "Browser login")}</button>
                    <button type="button" className="agent-refresh" disabled={blocked} onClick={() => login("device")}>{text("기기 코드", "Device code")}</button>
                    <button type="button" className="agent-refresh" disabled={disabled} onClick={() => { setRemoving(undefined); setEdit({ id: a.id, label: a.label }); }}>{text("이름 변경", "Rename")}</button>
                    <button type="button" className="agent-refresh" disabled={disabled || a.active > 0 || pool.refreshing} onClick={() => { setEdit(undefined); setRemoving(a.id); }}>{text("제거", "Remove")}</button>
                  </div>
                </details>
              </>}
            </div>
            {removing === a.id && <div className="account-flow-error" role="alert">
              {text("이 계정에 연결된 대화를 계속할 수 없게 됩니다.", "Conversations linked to this account will no longer resume.")}
              <button type="button" className="agent-refresh" disabled={disabled} onClick={() => setRemoving(undefined)}>{text("취소", "Cancel")}</button>
              <button type="button" className="agent-refresh" disabled={disabled || waiting || a.active > 0} onClick={() => void run({ action: "remove", id: a.id })}>{text("제거 확인", "Confirm removal")}</button>
            </div>}
          </div>;
        })}
        <div className="agent-settings-row">
          {edit ? <form key={edit.id || "create"} className="account-list-actions" onSubmit={e => { e.preventDefault(); submit(); }}>
            <input autoFocus required maxLength={80} value={edit.label} placeholder={text("계정 이름", "Account name")}
              aria-label={text("계정 이름", "Account name")} disabled={disabled} onChange={e => setEdit({ ...edit, label: e.target.value })} />
            <button type="submit" className="agent-region-btn" disabled={disabled || !edit.label.trim()}>{edit.id ? text("이름 저장", "Save name") : text("추가", "Add")}</button>
            <button type="button" className="agent-refresh" disabled={busy} onClick={() => setEdit(undefined)}>{text("취소", "Cancel")}</button>
          </form> : <button type="button" className="agent-region-btn" disabled={disabled} onClick={() => setEdit({ label: "" })}>+ {text("분산 계정 추가", "Add routing account")}</button>}
        </div>
      </div>}
    </div>
    {pool && <CodexLaunchSettings defaults={defaults} updateDefaults={updateDefaults} choices={pool} />}
  </>;
}
