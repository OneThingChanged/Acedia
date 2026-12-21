import { useEffect, useState } from 'react';
import { useAppLanguage } from '../lib/appLanguage';
import type { BoardSession } from '../lib/workBoard';
import { invoke } from '../platform/runtime';

export function SidebarDivider({ compact = false }: { compact?: boolean }) {
  const { text } = useAppLanguage();
  const initial = compact ? 280 : 34;
  const min = compact ? 180 : 24, max = compact ? 520 : 54;
  const [width, setWidth] = useState(initial);
  const resize = (el: HTMLElement, next: number) => {
    const value = Math.max(min, Math.min(max, Math.round(next)));
    setWidth(value);
    el.parentElement?.style.setProperty(compact ? '--sessions-width' : '--queue-width', value + (compact ? 'px' : '%'));
  };
  return <div role="separator" tabIndex={0} aria-orientation="vertical" className="wb-divider"
    aria-label={compact ? text('세션 목록 너비', 'Session list width') : text('메시지 영역 너비', 'Message sidebar width')} aria-valuenow={width} aria-valuemin={min} aria-valuemax={max}
    onPointerDown={e => e.currentTarget.setPointerCapture(e.pointerId)}
    onPointerMove={e => {
      if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
      const rect = e.currentTarget.parentElement!.getBoundingClientRect();
      resize(e.currentTarget, compact ? e.clientX - rect.left : 100 * (rect.right - e.clientX) / rect.width);
    }}
    onDoubleClick={e => resize(e.currentTarget, initial)}
    onKeyDown={e => {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      e.preventDefault();
      resize(e.currentTarget, width + (e.key === 'ArrowLeft' ? 1 : -1) * (compact ? -12 : 2));
    }}/>;
}

type Preview = { sequence: number; sender: string; preview: string; held: boolean; createdAt: number; reason: string };

function MessageBody({ id, sequence }: { id: string; sequence: number }) {
  const { text } = useAppLanguage();
  const [body, setBody] = useState<string | null>();
  useEffect(() => {
    let active = true;
    invoke<string | null>('session_queue_get', { id, sequence }).then(value => {
      if (active) setBody(value);
    }).catch(() => { if (active) setBody(null); });
    return () => { active = false; };
  }, [id, sequence]);
  return <div className="wb-queue-body">{body === undefined ? '…' : body ?? text('원문을 불러올 수 없습니다.', 'Message unavailable.')}</div>;
}

export function QueueSidebar({ session }: { session: BoardSession }) {
  const { text } = useAppLanguage();
  const { id, messageQueue: q } = session;
  const [items, setItems] = useState<Preview[] | null>([]);
  const [filter, setFilter] = useState<'all' | 'waiting' | 'held'>('all');
  const [expanded, setExpanded] = useState<number>();
  const [refresh, setRefresh] = useState(0);
  useEffect(() => {
    let active = true;
    if (q) invoke<Preview[]>('session_queue_get', { id, previews: true }).then(rows => {
      if (active) setItems(rows);
    }).catch(() => { if (active) setItems(null); });
    else setItems([]);
    return () => { active = false; };
  }, [id, q?.through, q?.held, q?.waiting, refresh]);
  if (!q) return <h3>{text('수신 큐', 'Incoming queue')} · 0</h3>;
  const rows = items?.filter(r => filter === 'all' || r.held === (filter === 'held'));
  return <section className="wb-queue">
    <h3>{text('수신 큐', 'Incoming queue')} · {q.waiting + q.held}</h3>
    <div className="wb-queue-tabs">
      {(['all', 'waiting', 'held'] as const).map(key => <button key={key} aria-pressed={filter === key} onClick={() => setFilter(key)}>
        {key === 'all' ? text('전체', 'All') : key === 'waiting' ? text('전달 대기', 'Waiting') + ' ' + q.waiting : text('보류', 'Held') + ' ' + q.held}
      </button>)}
      <button onClick={() => setRefresh(n => n + 1)}>{text('새로고침', 'Refresh')}</button>
    </div>
    {!!q.held && <p>{text('업데이트 전 보류된 메시지는 자동 전달되지 않습니다.', 'Held messages from before the update will not be delivered automatically.')}</p>}
    <div className="wb-queue-list">
      {!rows ? text('큐 조회 실패', 'Queue unavailable') : !rows.length ? text('메시지 없음', 'No messages') : rows.map(r =>
        <article key={r.sequence}>
          <button aria-expanded={expanded === r.sequence} onClick={() => setExpanded(expanded === r.sequence ? undefined : r.sequence)}>
            <strong>{r.sender}</strong> · <span className="wb-queue-count">{r.held ? text('보류', 'Held') : text('전달 대기', 'Waiting')}</span>
            <small>#{r.sequence} · {new Date(r.createdAt).toLocaleString()}{!r.held && r.reason ? ' · ' + r.reason : ''}</small>
            {expanded !== r.sequence && <span className="wb-queue-preview">{r.preview}</span>}
          </button>
          {expanded === r.sequence && <MessageBody id={id} sequence={r.sequence}/>}
        </article>)}
    </div>
  </section>;
}
