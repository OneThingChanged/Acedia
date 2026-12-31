import { useEffect, useState } from 'react';
import { invoke, listen } from '../platform/runtime';
import { useAppLanguage } from '../lib/appLanguage';
import { deliveryStatusMessage, isDeliveryWarning, isMailboxConversationChanged, type SessionDelivery } from '../lib/sessionDelivery';
import './SessionDeliveryNotice.css';

type Queue = { count: number; held: number; through: number; reason: string; sender: string };

function InboxQueue({ agentId }: { agentId: string }) {
  const { text } = useAppLanguage();
  const [queue, setQueue] = useState<Queue | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let active = true, revision = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const refresh = async () => {
      const current = ++revision;
      const value = await invoke<Queue>('session_queue_get', { id: agentId });
      if (active && revision === current) setQueue(value);
    };
    const stop = listen<SessionDelivery>('agent:session-delivery', event => {
      if (!active || event.payload.targetId !== agentId) return;
      clearTimeout(timer);
      timer = setTimeout(() => void refresh().catch(() => {}), 80);
    });
    void stop.then(refresh).catch(() => {});
    return () => { active = false; clearTimeout(timer); void stop.then(fn => fn()).catch(() => {}); };
  }, [agentId]);
  if (!queue?.count) return null;
  const resume = async () => {
    if (!window.confirm(text(
      `이전 버전에서 보류된 ${queue.held}건을 다시 전달할까요? 오래된 지시가 실행될 수 있습니다. 24시간이 지난 항목은 만료됩니다.`,
      `Resume ${queue.held} held messages? Old instructions may run. Messages older than 24 hours expire.`
    ))) return;
    setBusy(true);
    setError('');
    try {
      setQueue(await invoke<Queue>('session_queue_resume', { id: agentId, through: queue.through }));
    } catch (e) { setError(String(e)); }
    finally { setBusy(false); }
  };
  const clear = async () => {
    if (!window.confirm(text(
      `이 세션에서 대기 중인 ${queue.count}건의 메시지를 삭제할까요? 전송 중인 항목은 유지됩니다.`,
      `Delete ${queue.count} waiting messages for this session? In-flight messages will be kept.`
    ))) return;
    setBusy(true);
    setError('');
    try {
      const result = await invoke<Queue>('session_queue_clear', { id: agentId, through: queue.through });
      setQueue(result);
      if (result.count) setError(text('전송 중이거나 새로 도착한 메시지가 남았습니다.', 'New or in-flight messages remain.'));
    } catch (e) { setError(String(e)); }
    finally { setBusy(false); }
  };
  const reasons: Record<string, string> = {
    'turn-working': text('작업 중', 'Working'), 'target-offline': text('수신 세션 꺼짐', 'Receiver offline'),
    'conversation-restoring': text('같은 대화 복원 대기', 'Waiting for the same conversation to resume'),
    'composer-or-runtime-not-ready': text('터미널 입력 준비 대기', 'Waiting for terminal input readiness'),
    'transcript-unavailable': text('대화 기록 확인 대기', 'Waiting for conversation history'),
    'question-pending': text('답변 대기', 'Question pending'), 'composer-draft': text('입력 중', 'Draft present'),
    'queued': text('전달 대기', 'Waiting'), 'sent': text('수신 확인 중', 'Awaiting receipt'),
    'received': text('작업 시작 대기', 'Awaiting start'),
  };
  return <div className="session-inbox-queue" role="status">
    <strong>{text(`수신 대기 ${queue.count}건`, `Inbox queue · ${queue.count}`)}</strong>
    {queue.sender && <span>{queue.sender} · {reasons[queue.reason] || queue.reason}</span>}
    {queue.held > 0 && <button className="btn-secondary" type="button" disabled={busy} onClick={() => void resume()}>
      {text(`이전 보류 ${queue.held}건 전달 재개`, `Resume ${queue.held} held messages`)}
    </button>}
    {error && <span role="alert">{error}</span>}
    <button className="btn-secondary" type="button" disabled={busy} onClick={() => void clear()}>{text('대기열 비우기', 'Clear queue')}</button>
  </div>;
}

export function SessionDeliveryNotice({ agentId }: { agentId: string }) {
  return <><InboxQueue agentId={agentId} /><LatestDelivery agentId={agentId} /></>;
}

function DeliveryText({ agentId, messageId }: { agentId: string; messageId: string }) {
  const { text } = useAppLanguage();
  const [body, setBody] = useState<string | null>();
  useEffect(() => {
    let active = true;
    void invoke<string | null>('session_delivery_text', { id: agentId, messageId })
      .then(value => { if (active) setBody(value); })
      .catch(() => { if (active) setBody(null); });
    return () => { active = false; };
  }, [agentId, messageId]);
  return <pre className="session-delivery-text" tabIndex={0}>{body === undefined
    ? text('원문을 불러오는 중…', 'Loading original…')
    : body ?? text('보관된 원문을 찾을 수 없습니다.', 'Original unavailable.')}</pre>;
}

function LatestDelivery({ agentId }: { agentId: string }) {
  const [expanded, setExpanded] = useState<string | null>(null);
  const [records, setRecords] = useState<SessionDelivery[]>([]);
  const [dismissed, setDismissed] = useState<string | null>(null);
  const { text } = useAppLanguage();
  useEffect(() => {
    setRecords([]);
    setDismissed(null);
    let cancelled = false, events = 0;
    let unsubscribe: (() => void) | undefined;
    void listen<SessionDelivery>('agent:session-delivery', event => {
      if (cancelled || ![event.payload.sourceId, event.payload.targetId].includes(agentId)) return;
      events++;
      setRecords(old => [{ ...old.find(r => r.sourceId === event.payload.sourceId && r.requestKey === event.payload.requestKey), ...event.payload }, ...old.filter(r => r.sourceId !== event.payload.sourceId || r.requestKey !== event.payload.requestKey)]
        .sort((a, b) => b.createdAt - a.createdAt).slice(0, 20));
    }).then(async stop => {
      if (cancelled) { stop(); return; }
      unsubscribe = stop;
      const version = events;
      const current = await invoke<SessionDelivery[]>('session_deliveries_get', { id: agentId });
      if (!cancelled && events === version) setRecords(current);
    }).catch(() => {});
    return () => { cancelled = true; unsubscribe?.(); };
  }, [agentId]);
  const record = records[0];
  if (record && record.sourceId !== agentId && record.targetId !== agentId) return null;
  if (!record || record.reason === 'queue-cleared' || record.reason === 'queue-expired' || dismissed === record.deliveryId + ':' + record.status) return null;
  const bad = isDeliveryWarning(record);
  const stages = [
    ...(record.isMessage ? [{ ko: '저장됨', en: 'Saved', at: record.savedAt }] : []),
    { ko: '전송됨', en: 'Sent', at: record.sentAt },
    { ko: '수신됨', en: 'Received', at: record.receivedAt },
    ...(record.isMessage ? [{ ko: '원문 읽음', en: 'Text read', at: record.readAt }] : []),
    { ko: record.isMessage ? '응답 시작' : '작업 시작됨', en: record.isMessage ? 'Response started' : 'Task started', at: record.startedAt },
  ];
  return <div className={`session-delivery-notice ${!bad && record.isMessage && record.readAt ? 'read' : record.status}`} role={bad ? 'alert' : 'status'}>
    <div className='session-delivery-summary'>
      <strong>{record.sourceId === agentId
        ? text(`${record.targetName}에게 작업 전달`, `Task sent to ${record.targetName}`)
        : text(`${record.sourceName}에서 받은 작업`, `Task from ${record.sourceName}`)}</strong>
      <span>{text(deliveryStatusMessage(record, false), deliveryStatusMessage(record, true))}{bad && record.reason && !isMailboxConversationChanged(record) ? ` · ${record.reason}` : ''}</span>
    </div>
    {record.messageId && <div className="session-delivery-controls">
      <time>{new Date(record.createdAt).toLocaleTimeString()}</time>
      {record.transport === 'native' && <span>Native API</span>}
      <button type="button" aria-expanded={expanded === record.messageId}
        onClick={() => setExpanded(expanded === record.messageId ? null : record.messageId!)}>
        {expanded === record.messageId ? text('원문 접기', 'Hide original') : text('원문 보기', 'Show original')}
      </button>
    </div>}
    <ol aria-label={text('전달 진행 상태', 'Delivery progress')}>
      {stages.map(stage => <li key={stage.en} className={stage.at ? 'confirmed' : ''}>
        <span aria-hidden='true'>{stage.at ? '✓' : '○'}</span> {text(stage.ko, stage.en)}
      </li>)}
    </ol>
    {record.messageId && expanded === record.messageId &&
      <DeliveryText key={agentId + record.messageId} agentId={agentId} messageId={record.messageId} />}
    <button type='button' aria-label={text('전달 안내 닫기', 'Dismiss delivery notice')}
      onClick={() => setDismissed(record.deliveryId + ':' + record.status)}>×</button>
  </div>;
}
