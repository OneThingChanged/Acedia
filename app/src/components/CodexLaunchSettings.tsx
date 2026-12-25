import type { AgentDefaults } from "../lib/agentDefaults";
import type { LaunchPoolChoices } from "../lib/sessionLaunchAccount";
import { useAppLanguage } from "../lib/appLanguage";
import { SettingScope, settingTarget } from "./SettingsSearch";
import { PoolAccountSelect } from "./PoolAccountSelect";

export function CodexLaunchSettings({ defaults, updateDefaults, choices }: {
  defaults: AgentDefaults;
  updateDefaults: (patch: Partial<AgentDefaults>) => void;
  choices?: LaunchPoolChoices;
}) {
  const { text } = useAppLanguage();
  return <>
    <div className="agent-settings-sectionhead"><h4>{text("세션 시작 계정 선택", "Session start account selection")}</h4></div>
    <div className="agent-settings-card agent-defaults">
      <div className="agent-settings-row" {...settingTarget("agents.codex.sessionAccountMode")}>
        <label className="field"><span className="field-label">{text("계정 선택 방식", "Account selection mode")}<SettingScope id="agents.codex.sessionAccountMode" /></span>
          <select value={defaults.codexSessionAccountMode} onChange={event => updateDefaults({ codexSessionAccountMode: event.target.value as AgentDefaults["codexSessionAccountMode"] })}>
            <option value="automatic">{text("자동", "Automatic")}</option><option value="manual">{text("수동", "Manual")}</option>
          </select>
          <span className="check-hint">{text("자동은 선택 창 없이 시작합니다. 수동은 세션을 시작하거나 재시작할 때 계정을 묻습니다.", "Automatic starts without a selection dialog. Manual asks for an account when starting or restarting a session.")}</span>
        </label>
      </div>
      <div className="agent-settings-row" {...settingTarget("agents.codex.automaticPoolAccount")}>
        <PoolAccountSelect suppliedChoices={choices} alwaysShow value={defaults.codexPoolAccountId} disabled={defaults.codexSessionAccountMode !== "automatic"}
          onChange={codexPoolAccountId => updateDefaults({ codexPoolAccountId })}
          label={<>{text("자동 시작 기본 계정", "Default account for automatic start")}<SettingScope id="agents.codex.automaticPoolAccount" /></>}
          hint={text("자동 모드에서 사용합니다. 세션에 지정한 계정이 우선이며, 지정하지 않은 세션에는 이 기본값을 적용합니다. 사용 불가 계정으로는 시작하지 않습니다.", "Used in Automatic mode. A session's selected account takes priority; sessions without one use this default. Unavailable accounts prevent launch.")} />
      </div>
    </div>
  </>;
}
