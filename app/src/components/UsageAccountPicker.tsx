import { useEffect, useId, useRef, useState, type CSSProperties } from "react";
import { useNativeViewOcclusion } from "../hooks/useNativeViewOcclusion";
import { claudeAccountChoice, loadAgentDefaults, saveAgentDefaults, type AgentDefaults } from "../lib/agentDefaults";
import { useAppLanguage } from "../lib/appLanguage";
import { accountBlockMessage, type LaunchPoolChoices } from "../lib/sessionLaunchAccount";
import { displayUsagePercent, type StatusBarSettings } from "../lib/statusBarSettings";
import { formatResetRemaining, formatUsagePercent, formatUsageWindow, usageTone, type UsageProviderGroup } from "../lib/usageRateLimits";
import { invoke } from "../platform/runtime";
import { canSelectAsDefault, listLoginAccounts, type AccountProvider } from "./ProviderAccounts";

type Choice = { apiKey?: boolean; id: string; label: string; available: boolean; email?: string; reason?: string; retryAt?: number };
type Choices = { routing: boolean; accounts: Choice[] };
const ASK_AT_START = "ask-at-start";

export function launchDefaultId(provider: AccountProvider, routing: boolean, defaults: AgentDefaults, accounts?: Choice[]) {
  if (provider === "claude") return claudeAccountChoice(defaults);
  if (!routing || accounts?.some(a => a.apiKey && a.id === defaults.codexAccountId)) return defaults.codexAccountId;
  return defaults.codexSessionAccountMode === "manual" ? ASK_AT_START : defaults.codexPoolAccountId;
}

export function quotaForLaunchAccount(groups: UsageProviderGroup[], provider: AccountProvider, routing: boolean, id: string) {
  return groups.find(group => {
    const profile = group.profile;
    if (!profile?.registered || profile.provider !== provider) return false;
    if (routing) return profile.source === "pool" && profile.id === id;
    return (profile.source !== "pool" && profile.id === id) || profile.aliases?.includes(`${provider}:${id}`);
  });
}

async function loadChoices(provider: AccountProvider): Promise<Choices> {
  if (provider === "codex") {
    const pool = await invoke<LaunchPoolChoices>("account_pool_choices", {});
    if (pool.enabled) return { routing: true, accounts: [...pool.accounts,
      ...(pool.apiKeyAccounts || []).map(a => ({ ...a, apiKey: true, available: true }))] };
  }
  const accounts = await listLoginAccounts(provider);
  return { routing: false, accounts: accounts.map(account => ({ id: account.id, label: account.label,
    apiKey: account.authType === "apiKey", available: canSelectAsDefault(account), email: account.identity?.email })) };
}

export async function setLaunchAccountFromPicker(provider: AccountProvider, routing: boolean, id: string) {
  const initial = loadAgentDefaults(provider);
  const latest = await loadChoices(provider);
  if (latest.routing !== routing) throw new Error("Account source changed");
  const defaults = loadAgentDefaults(provider);
  const expected = launchDefaultId(provider, routing, initial, latest.accounts);
  const current = launchDefaultId(provider, routing, defaults, latest.accounts);
  if (current !== expected && current !== id) throw new Error("Account selection changed");
  if (provider === "claude" && id === "automatic") return saveAgentDefaults(provider, { ...defaults, claudeAutoRoute: true });
  if (routing && latest.accounts.some(a => a.id === id && a.apiKey))
    return saveAgentDefaults(provider, { ...defaults, codexAccountId: id });
  const local = latest.accounts.some(a => a.id === defaults.codexAccountId && a.apiKey) ? "default" : defaults.codexAccountId;
  if (routing && id === ASK_AT_START) return saveAgentDefaults(provider, { ...defaults, codexAccountId: local, codexSessionAccountMode: "manual" });
  const available = routing && id === "" ? latest.accounts.some(account => !account.apiKey && account.available)
    : latest.accounts.some(account => account.id === id && account.available);
  if (!available) throw new Error("Account is unavailable");
  if (routing) return saveAgentDefaults(provider, { ...defaults, codexAccountId: local, codexSessionAccountMode: "automatic", codexPoolAccountId: id });
  return saveAgentDefaults(provider, { ...defaults, ...(provider === "claude" ? { claudeAccountId: id, claudeAutoRoute: false } : { codexAccountId: id }) });
}

export function UsageAccountPicker({ provider, trigger, left, groups, defaults, display, refreshing,
  onRouting, onClose, onRefresh, onUsage, onManage }: {
  provider: AccountProvider; trigger: HTMLButtonElement; left: number; groups: UsageProviderGroup[];
  defaults: AgentDefaults; display: StatusBarSettings["display"]; refreshing: boolean;
  onRouting: (enabled: boolean) => void; onClose: (restoreFocus?: boolean) => void; onRefresh: () => void;
  onUsage: () => void; onManage: (provider: AccountProvider, routing: boolean) => Promise<void> | void;
}) {
  const { text, language } = useAppLanguage();
  const titleId = useId();
  const dialog = useRef<HTMLDivElement>(null);
  const [choices, setChoices] = useState<Choices | null>(null);
  const [loading, setLoading] = useState(true);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState<"load" | "select" | "manage" | null>(null);
  const [reload, setReload] = useState(0);
  useNativeViewOcclusion();

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    void loadChoices(provider).then(value => {
      if (cancelled) return;
      setChoices(value);
      setError(current => current === "load" ? null : current);
      if (provider === "codex") onRouting(value.routing);
    }).catch(() => { if (!cancelled) setError("load"); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [onRouting, provider, refreshing, reload]);

  useEffect(() => {
    dialog.current?.focus();
    const outside = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!trigger.contains(target) && !dialog.current?.contains(target)) onClose();
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.isComposing) return;
      event.preventDefault();
      event.stopPropagation();
      onClose(true);
    };
    document.addEventListener("pointerdown", outside, true);
    document.addEventListener("keydown", escape, true);
    return () => {
      document.removeEventListener("pointerdown", outside, true);
      document.removeEventListener("keydown", escape, true);
    };
  }, [onClose, trigger]);

  const routing = choices?.routing === true;
  const activeId = launchDefaultId(provider, routing, defaults, choices?.accounts);
  const accounts = choices?.accounts ?? [];
  const selected = activeId === "automatic" || accounts.some(account => account.id === activeId);
  const rows: Choice[] = routing ? [
    { id: "", label: text("자동 배정", "Automatic assignment"), available: accounts.some(account => !account.apiKey && account.available) },
    ...accounts,
    { id: ASK_AT_START, label: text("시작할 때 묻기", "Ask at launch"), available: true },
  ] : provider === "claude" ? [
    { id: "automatic", label: text("자동 분산 · 한도 초과 시 작업 인계", "Automatic routing · hand off on quota limit"), available: true },
    ...accounts,
  ] : accounts;
  const providerName = provider === "codex" ? "Codex" : "Claude";

  const choose = async (id: string) => {
    setWorking(true);
    setError(null);
    try { await setLaunchAccountFromPicker(provider, routing, id); }
    catch { setError("select"); setReload(value => value + 1); }
    finally { setWorking(false); }
  };

  const manage = async () => {
    setWorking(true);
    setError(null);
    try { await onManage(provider, routing); }
    catch { setError("manage"); }
    finally { setWorking(false); }
  };

  return <div ref={dialog} className="usage-provider-popover usage-account-picker" style={{ "--usage-account-anchor": `${left}px` } as CSSProperties}
    role="dialog" aria-labelledby={titleId} tabIndex={-1}>
    <header className="usage-popover-heading">
      <div><strong id={titleId}>{text(`${providerName} 계정`, `${providerName} accounts`)}</strong>
        <span>{text("새 세션에 사용할 계정을 선택하세요.", "Choose the account for new sessions.")}</span></div>
      <button type="button" className="usage-picker-close" onClick={() => onClose(true)} aria-label={text("계정 선택 닫기", "Close account picker")}>×</button>
    </header>
    <div className="usage-account-picker-list" aria-busy={loading || working}>
      {loading && !choices && <p role="status">{text("계정 목록 불러오는 중…", "Loading accounts…")}</p>}
      {!loading && choices && !selected && activeId !== "" && activeId !== ASK_AT_START && <p role="status">
        {text("선택된 계정을 확인할 수 없습니다. 목록에서 다시 선택하세요.", "The selected account is unavailable. Choose again below.")}</p>}
      {rows.map(account => {
        const quota = quotaForLaunchAccount(groups, provider, routing, account.id)?.limits[0];
        const windows = [quota?.primary, quota?.secondary].filter(window => window != null);
        const label = account.id === "default" ? text("기존 로그인", "Existing login") : account.label;
        const subtitle = account.apiKey ? text("API 키 · 종량제", "API key · pay as you go") : [account.email !== label ? account.email : undefined, quota?.planType].filter(Boolean).join(" · ");
        return <button key={account.id} type="button" className="usage-picker-row" data-account-id={account.id}
          aria-pressed={account.id === activeId} disabled={working || loading || !account.available} onClick={() => void choose(account.id)}>
          <span className="usage-picker-mark" aria-hidden="true">{account.id === activeId ? "✓" : ""}</span>
          <span className="usage-picker-label"><strong>{label}</strong>{subtitle && <small>{subtitle}</small>}
            {!account.available && <small>{routing
              ? text(accountBlockMessage(account.reason, account.retryAt, false), accountBlockMessage(account.reason, account.retryAt, true))
              : text("로그인 필요", "Sign-in required")}</small>}</span>
          <span className="usage-picker-windows">
            {windows.map((window, index) => {
              const percent = displayUsagePercent(window.usedPercent, display);
              const name = formatUsageWindow(window.windowMinutes, language);
              const formatted = formatUsagePercent(percent);
              return <span key={index} className="usage-picker-window" title={`${name} · ${formatResetRemaining(window.resetsAt, undefined, language)}`}>
                <span className="usage-picker-period">{window.windowMinutes === 300 ? text("5시간", "5h") : window.windowMinutes === 10080 ? text("주간", "Week") : name}</span>
                <span className="usage-progress" aria-hidden="true"><span className={`usage-progress-fill usage-tone-${usageTone(window.usedPercent)}`} style={{ width: `${percent}%` }}/></span>
                <b className={`usage-tone-${usageTone(window.usedPercent)}`} aria-label={`${name} ${formatted}`}>{formatted}</b>
              </span>;
            })}
            {!account.apiKey && !windows.length && account.id !== "" && account.id !== ASK_AT_START && <small>{text("한도 미확인", "Quota pending")}</small>}
          </span>
        </button>;
      })}
      {error && <p className="usage-picker-error" role="alert">{error === "load" ? text("계정 목록을 불러오지 못했습니다.", "Could not load accounts.")
        : error === "manage" ? text("계정 관리 화면을 열지 못했습니다.", "Could not open account management.")
        : text("계정을 선택하지 못했습니다. 계정 상태를 확인하고 다시 시도하세요.", "Could not select the account. Check its status and retry.")}</p>}
    </div>
    <footer className="usage-picker-actions">
      <button type="button" onClick={() => { setError(null); setReload(value => value + 1); onRefresh(); }} disabled={loading || working || refreshing}>{refreshing ? text("갱신 중…", "Refreshing…") : text("새로고침", "Refresh")}</button>
      <button type="button" onClick={onUsage}>{text("전체 사용량", "All usage")}</button>
      <button type="button" onClick={() => void manage()} disabled={loading || working || !choices}>{text("계정 관리", "Manage accounts")}</button>
    </footer>
  </div>;
}
