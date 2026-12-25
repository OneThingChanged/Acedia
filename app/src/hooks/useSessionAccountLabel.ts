import { useEffect, useMemo, useState } from 'react';
import type { Agent } from '../types';
import { invoke } from '../platform/runtime';
import { useAppLanguage } from '../lib/appLanguage';

type AccountStatus = {
  mode: 'pool' | 'pool_next' | 'direct' | 'inactive';
  label: string | null;
  authType?: "apiKey";
  directTransition?: string;
  automaticFallback?: boolean;
  excludedPin?: boolean;
  hasReplacement?: boolean;
  assigned?: boolean;
  preferred?: boolean;
};

type AccountQuery = { id: string; aiToolId: string; accountId: string; codexPoolAccountId?: string };

export function useSessionAccountLabel(agent: Agent | undefined): string | null {
  const { text } = useAppLanguage();
  const id = agent?.id, aiToolId = agent?.aiToolId, codexPoolAccountId = agent?.codexPoolAccountId;
  const accountId = (aiToolId === 'claude' ? agent?.claudeAccountId : agent?.codexAccountId) || 'default';
  const query = useMemo<AccountQuery | null>(() => id && aiToolId ? { id, aiToolId, accountId, codexPoolAccountId } : null,
    [id, aiToolId, accountId, codexPoolAccountId]);
  const [result, setResult] = useState<{ query: AccountQuery; status: AccountStatus | null } | null>(null);

  useEffect(() => {
    if (!query) return;
    let disposed = false, pending = false;
    const refresh = async () => {
      if (pending) return;
      pending = true;
      let status: AccountStatus | null = null;
      try { status = await invoke<AccountStatus>('account_session_status', query); }
      catch { /* The session account can be unavailable during a host restart. */ }
      finally { pending = false; }
      if (!disposed) setResult({ query, status });
    };
    void refresh();
    const timer = window.setInterval(() => void refresh(), 3000);
    return () => { disposed = true; window.clearInterval(timer); };
  }, [query]);

  if (!query) return null;
  if (result?.query !== query) return text('계정 확인 중', 'Checking account');
  const { status } = result;
  if (!status) return text('계정 확인 실패', 'Account unavailable');
  const account = status.label || text('계정 확인 필요', 'Account unavailable');
  if (aiToolId === 'claude' && agent?.claudeAutoRoute && !agent.sshHostId) {
    return status.mode === 'inactive' && !agent.lastSessionId ? text('자동 분산 · 배정 대기', 'Automatic routing · awaiting assignment')
      : text('자동 분산', 'Automatic routing') + ' · ' + account;
  }
  if (status.authType === "apiKey") return account + " · " + text("API 키 · 종량제", "API key · pay as you go");
  if (status.mode === 'pool' && status.directTransition) {
    const reasons: Record<string, string> = {
      working: text('작업 완료 대기', 'Waiting for work to finish'),
      input: text('터미널 입력·대기열 확인', 'Check terminal input and queue'),
      question: text('응답 대기', 'Waiting for an answer'),
      conversation: text('대화 확인 대기', 'Waiting for conversation verification'),
      window: text('기본 창 또는 작업 종료 대기', 'Waiting for the main window or task completion'),
      switching: text('기본 로그인으로 전환 중', 'Switching to direct login'),
      failed: text('전환 확인 실패 · 세션 확인 필요', 'Switch unconfirmed · check session'),
      waiting: text('기본 로그인 전환 대기', 'Waiting to switch to direct login'),
    };
    return account + ' · ' + (reasons[status.directTransition] || reasons.waiting);
  }
  if (status.mode === 'pool' && status.automaticFallback) {
    return `${text('자동 배정', 'Automatic')} · ${account} · ${text('지정 계정 제외로 전환', 'Pinned account excluded at launch')}`;
  }
  if (status.mode === 'pool') return status.assigned
    ? `${text('분산', 'Routing')} · ${account}`
    : text('분산 · 배정 대기', 'Routing · awaiting assignment');
  if (status.mode === 'pool_next' && status.excludedPin) {
    const next = status.hasReplacement ? text('다음 시작 시 자동 배정', 'Automatic on next launch')
      : text('사용 가능한 대체 계정 없음', 'No replacement available');
    return `${account} · ${text('분산에서 제외됨', 'Excluded from routing')} · ${next}`;
  }
  if (status.mode === 'pool_next') return status.preferred
    ? `${text('다음 시작', 'Next launch')} · ${account}`
    : text('다음 시작 · 자동 배정', 'Next launch · Automatic');
  if (status.mode === 'inactive') return `${text('선택', 'Selected')} · ${account}`;
  return account;
}
