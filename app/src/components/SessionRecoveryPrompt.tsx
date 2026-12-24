import { useEffect, useRef, useState } from 'react';
import { invoke } from '../platform/runtime';
import { useAppLanguage } from '../lib/appLanguage';
import { useNativeViewOcclusion } from '../hooks/useNativeViewOcclusion';
import type { RecoveryStatus } from '../lib/sessionRecovery';
import { SessionRecoveryPicker } from './SessionRecoveryPicker';
import './SessionRecoveryPrompt.css';

export function SessionRecoveryPrompt({ enabled, openRequest = 0, onRestore, onOpenSession }: {
  enabled: boolean; openRequest?: number; onRestore: (checkpointId: string, ids: string[]) => Promise<unknown>; onOpenSession: (id: string) => void;
}) {
  const { text } = useAppLanguage();
  const [offer, setOffer] = useState<RecoveryStatus | null>(null), [status, setStatus] = useState<RecoveryStatus | null>(null);
  const [busy, setBusy] = useState(false), [error, setError] = useState('');
  const acting = useRef(false), lastRequest = useRef(0);
  useNativeViewOcclusion(!!offer);
  useEffect(() => {
    if (!enabled || acting.current) return;
    const manual = openRequest !== lastRequest.current;
    let stopped = false;
    void invoke<RecoveryStatus>('session_recovery', { action: 'offer' }).then(value => {
      if (stopped) return;
      lastRequest.current = openRequest;
      if (manual || value.activeCount || value.error) { setError(''); setOffer(value); }
    }).catch(() => { if (!stopped) setError(text('이전 실행 상태를 확인하지 못했습니다.', 'Could not read the previous session state.')); });
    return () => { stopped = true; };
  }, [enabled, openRequest]);
  useEffect(() => {
    if (!status?.checkpointId || !status.sessions.some(r => ['pending', 'launching', 'waiting-ready'].includes(r.state))) return;
    let stopped = false;
    const poll = async () => {
      try { const next = await invoke<RecoveryStatus>('session_recovery', { action: 'status' }); if (!stopped) setStatus(next.checkpointId === status.checkpointId ? next : null); }
      catch { if (!stopped) setError(text('복구 상태를 확인하지 못했습니다.', 'Could not check recovery progress.')); }
    };
    const timer = setInterval(() => { void poll(); }, 2000);
    return () => { stopped = true; clearInterval(timer); };
  }, [status?.checkpointId, status?.sessions.some(r => ['pending', 'launching', 'waiting-ready'].includes(r.state))]);
  const decide = async (ids: string[] = [], continueIds: string[] = []) => {
    const restore = ids.length > 0;
    if (acting.current || !offer) return;
    if (!offer.checkpointId || (!restore && !offer.activeCount)) { setOffer(null); setError(''); return; }
    acting.current = true; setBusy(true); setError('');
    try {
      const result = await invoke<RecoveryStatus & { sessionIds: string[] }>('session_recovery', { action: 'decide', checkpointId: offer.checkpointId, restore, ...(restore ? { ids, continueIds } : {}) });
      if (!restore) { setOffer(null); return; }
      setStatus(result); setOffer(null);
      const selected = new Set(ids);
      await onRestore(offer.checkpointId, result.sessionIds.filter(id => selected.has(id)));
      setStatus(await invoke<RecoveryStatus>('session_recovery', { action: 'status' }));
    } catch {
      const latest = await invoke<RecoveryStatus>('session_recovery', { action: 'offer' }).catch(() => null);
      if (latest && latest.checkpointId !== offer.checkpointId) {
        setOffer(latest);
        setError(text('저장된 목록이 바뀌었습니다. 다시 선택해 주세요.', 'The saved list changed. Review your selection again.'));
      } else setError(text('일부 세션을 복구하지 못했습니다. 기존 세션을 확인해 주세요.', 'Some sessions could not be restored. Check the existing sessions.'));
    }
    finally { acting.current = false; setBusy(false); }
  };
  const waiting = status?.sessions.filter(r => ['pending', 'launching', 'waiting-ready'].includes(r.state)).length || 0;
  const attention = status?.sessions.filter(r => ['needs-attention', 'uncertain', 'skipped'].includes(r.state)) || [];
  const reason = (value: string | null) => value === 'startup-timeout' ? text('시작 준비 시간 초과', 'Startup timed out')
    : value === 'question-or-login-pending' ? text('로그인·질문 확인 필요', 'Login or question needs attention')
    : value === 'input-already-provided' || value === 'already-active' ? text('기존 입력·실행 상태 유지', 'Existing input or session preserved')
    : text('기존 대화·설정 확인 필요', 'Check the existing conversation and settings');
  return <>
    {offer && <SessionRecoveryPicker key={offer.checkpointId} offer={offer} error={error} busy={busy}
      onLater={() => void decide()} onRestore={(ids, continueIds) => void decide(ids, continueIds)} />}
    {!offer && (status || error) && <aside className="session-recovery-status" aria-label={text('이전 세션 복구 상태', 'Previous session recovery status')}>
      <button className="session-recovery-dismiss" aria-label={text('복구 안내 닫기', 'Dismiss recovery status')} onClick={() => { setStatus(null); setError(''); }}>×</button>
      <p role="status">{waiting || busy ? text(`이전 세션 복구 중 · 준비 대기 ${waiting}개`, `Restoring previous sessions · ${waiting} waiting`)
        : text(`이전 세션 복구 처리됨 · 확인 필요 ${attention.length}개`, `Previous session recovery processed · ${attention.length} need attention`)}</p>
      {error && <p role="alert">{error}</p>}
      {attention.length > 0 && <details><summary>{text('확인할 세션', 'Sessions to check')}</summary>{attention.map(r => <p key={r.id}><button onClick={() => onOpenSession(r.id)}>{r.name}</button> · {reason(r.reason)}</p>)}</details>}
    </aside>}
  </>;
}
