import { normalizeSessionModel, sessionModelArgs } from '../shared/session-model.mjs';
import { launchOptionsProblem } from '../shared/launch-options.mjs';
import { selectedAccountId } from './provider-accounts.mjs';

const fail = message => Object.assign(new Error(message), { statusCode: 409 });
export function childLaunchPreferences(values, provider) {
  const prefs = JSON.parse(values?.['multiagent.agentDefaults.v1'] || '{}')[provider] || {};
  const remembered = JSON.parse(values?.['multiagent.newSessionPreferences.v1'] || '{}').dangerousByTool?.[provider];
  const dangerous = prefs.dangerousDefaultMode === 'remember'
    ? (typeof remembered === 'boolean' ? remembered : prefs.dangerous === true)
    : prefs.dangerousDefaultMode !== 'off';
  return { ...prefs, dangerous };
}
export class ChildLaunchPolicy {
  constructor({ parent, refreshParent, preferences, defaults, accounts, models }) {
    Object.assign(this, { parent, refreshParent, preferences, defaults, accounts, models });
  }
  async resolve({ ownerId, aiToolId, modelSettings, accountId, dangerous }) {
    if (!['codex', 'claude'].includes(aiToolId)) throw fail('자동 하위 실행은 Codex·Claude만 지원합니다.');
    let parent = this.parent(ownerId);
    const same = parent?.aiToolId === aiToolId;
    if (same && !modelSettings && this.refreshParent) {
      await this.refreshParent(ownerId);
      const refreshed = this.parent(ownerId);
      if (refreshed?.aiToolId !== aiToolId || refreshed.generation !== parent.generation) throw fail('모델 확인 중 부모 세션이 변경되었습니다. 다시 조회하세요.');
      parent = refreshed;
    }
    const identity = value => JSON.stringify([value?.id, value?.aiToolId, value?.generation, value && selectedAccountId(value), value?.codexPoolAccountId, value?.claudeAutoRoute, value?.modelSettings]);
    const expected = identity(parent);
    const prefs = await this.preferences(aiToolId);
    const selected = accountId ?? (same ? selectedAccountId(parent) : prefs[aiToolId === 'claude' ? 'claudeAccountId' : 'codexAccountId']) ?? 'default';
    const automatic = aiToolId === 'claude' && (accountId === 'automatic' ||
      (accountId == null && (same ? parent.claudeAutoRoute : prefs.claudeAutoRoute) === true));
    const account = this.accounts(aiToolId).find(item => item.id === selected);
    if (!automatic && (!account || !['default', 'saved'].includes(account.state))) throw fail('하위 세션 계정의 로그인을 설정에서 완료하세요.');
    const settings = normalizeSessionModel(modelSettings ?? (same ? parent.modelSettings : null) ?? this.defaults(aiToolId));
    if (modelSettings && Object.keys(modelSettings).some(key => !['model', 'effort', 'serviceTier'].includes(key))) throw fail('지원하지 않는 하위 모델 옵션입니다.');
    // Native Codex snapshots report Fast as priority and Fast Off as null.
    if (!settings || aiToolId === 'claude' && Object.hasOwn(settings, 'serviceTier')
      || aiToolId === 'codex' && Object.hasOwn(settings, 'serviceTier') && ![null, 'default', 'fast', 'priority'].includes(settings.serviceTier)) throw fail('하위 세션 모델·effort·Fast 설정을 확인하세요.');
    if (launchOptionsProblem(prefs.launchOptions)) throw fail('제공자의 고급 실행 옵션을 확인하세요.');
    try { sessionModelArgs(settings, prefs.launchOptions, aiToolId); } catch (error) { throw fail(error.message); }
    const pool = aiToolId === 'codex' ? same ? parent.codexPoolAccountId || undefined : prefs.codexPoolAccountId || undefined : undefined;
    const catalog = await this.models({ provider: aiToolId, accountId: automatic ? 'default' : selected, codexPoolAccountId: pool, ownerId });
    // Claude CLI help lists family aliases. Validate versioned IDs against
    // those families and pass the original model unchanged to the CLI.
    const family = aiToolId === 'claude' ? /^claude-([a-z][a-z0-9-]*?)-\d+(?:-\d+)*$/.exec(settings.model)?.[1] : undefined;
    const model = catalog.models.find(item => item.model === settings.model) ??
      (family && catalog.models.find(item => item.model === family));
    if (!model || settings.effort && !model.efforts.some(item => item.effort === settings.effort)) throw fail('선택한 계정에서 하위 세션 모델·effort를 확인하지 못했습니다. 다른 모델로 자동 변경하지 않습니다.');
    if (identity(this.parent(ownerId)) !== expected) throw fail('계정·모델 확인 중 부모 세션이 변경되었습니다. 다시 조회하세요.');
    return { modelSettings: settings, dangerous: dangerous ?? (prefs.dangerousDefaultMode === 'remember' ? prefs.dangerous === true : prefs.dangerousDefaultMode !== 'off'),
      ...(aiToolId === 'codex' ? { codexAccountId: selected, codexPoolAccountId: pool } : automatic ? { claudeAutoRoute: true } : { claudeAccountId: selected }) };
  }
}
