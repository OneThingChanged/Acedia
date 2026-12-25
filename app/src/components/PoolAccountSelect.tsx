import { useEffect, useState, type ReactNode } from "react";
import { useAppLanguage } from "../lib/appLanguage";
import { invoke } from "../platform/runtime";
import { isElectronRuntime } from "../platform/electronBridge";
import { accountBlockMessage, type LaunchPoolChoices } from "../lib/sessionLaunchAccount";

export function PoolAccountSelect({ localAccountId, suppliedChoices, value, onChange, disabled = false, alwaysShow = false, label, hint }: {
  localAccountId?: string;
  suppliedChoices?: LaunchPoolChoices;
  value?: string;
  onChange: (accountId: string) => void;
  disabled?: boolean;
  alwaysShow?: boolean;
  label?: ReactNode;
  hint?: string;
}) {
  const { text } = useAppLanguage();
  const [fetched, setChoices] = useState<LaunchPoolChoices | null>(null);
  const [loadError, setLoadError] = useState(false);
  const electron = typeof window !== "undefined" && isElectronRuntime();
  useEffect(() => {
    if (!electron || suppliedChoices) return;
    let cancelled = false;
    void invoke<LaunchPoolChoices>("account_pool_choices", {}).then(result => {
      if (!cancelled) setChoices(result);
    }).catch(() => { if (!cancelled) { setChoices(null); setLoadError(true); } });
    return () => { cancelled = true; };
  }, [electron, suppliedChoices]);
  const choices = suppliedChoices ?? fetched;
  if (localAccountId && choices?.apiKeyAccounts?.some(a => a.id === localAccountId)) return null;
  if (!electron || (!alwaysShow && !choices?.accounts.length && !value)) return null;
  const accounts = choices?.accounts ?? [];
  return <label className="field">
    <span className="field-label">{label ?? text("분산 계정", "Routed account")}</span>
    <select value={value || ""} disabled={disabled || !choices} onChange={event => onChange(event.target.value)}>
      <option value="">{text("자동 배정", "Automatic")}</option>
      {accounts.map(account => <option key={account.id} value={account.id} disabled={!account.available && account.id !== value}>
        {account.label}{account.available ? "" : ` · ${text(accountBlockMessage(account.reason, account.retryAt, false), accountBlockMessage(account.reason, account.retryAt, true))}`}
      </option>)}
      {value && !accounts.some(account => account.id === value) && <option value={value} disabled>{text("등록되지 않은 계정", "Account no longer registered")}</option>}
    </select>
    <span className="check-hint">{hint ?? (choices?.enabled
      ? text("지정 계정이 분산에서 제외되면 시작할 때 다른 계정을 자동 배정합니다. 다시 참여하면 다음 시작부터 지정 계정을 사용합니다.", "If the pinned account is excluded from routing, another account is selected automatically at launch. The pin applies again on the next launch after rejoining.")
      : text("계정 분산이 꺼져 있습니다. 분산을 켠 뒤 시작하면 선택이 적용됩니다.", "Account routing is off. This choice applies after routing is enabled and the session starts."))}</span>
    {alwaysShow && !choices && <span className="check-hint" role={loadError ? "alert" : "status"}>{loadError
      ? text("분산 계정을 불러오지 못했습니다. 설정을 다시 열어 주세요.", "Could not load routed accounts. Reopen settings to retry.")
      : text("불러오는 중…", "Loading…")}</span>}
    {alwaysShow && choices && !choices.enabled && <span className="check-hint">{text("계정 분산이 꺼져 있습니다. 설정의 계정 및 분산에서 켜면 적용됩니다.", "Account routing is off. Enable it in Settings → Accounts & routing.")}</span>}
  </label>;
}
