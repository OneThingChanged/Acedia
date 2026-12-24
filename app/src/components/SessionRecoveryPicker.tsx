import { useEffect, useMemo, useRef, useState } from 'react';
import { useAppLanguage } from '../lib/appLanguage';
import type { RecoveryRow, RecoveryStatus } from '../lib/sessionRecovery';
import { descendants, filterRecoveryTree, needsAttention, recoveryTree, type RecoveryFilter } from '../lib/sessionRecoveryTree';
import { ProviderLogo } from './ProviderLogo';
import { SidebarIcon } from './SidebarIcon';

function updated(set: Set<string>, ids: string[], checked: boolean) {
  const next = new Set(set);
  for (const id of ids) if (checked) next.add(id); else next.delete(id);
  return next;
}

export function SessionRecoveryPicker({ offer, error, busy, onLater, onRestore }: {
  offer: RecoveryStatus; error: string; busy: boolean; onLater: () => void; onRestore: (ids: string[], resume: string[]) => void;
}) {
  const { text: t } = useAppLanguage();
  const dialog = useRef<HTMLDialogElement>(null);
  const [review, setReview] = useState(false);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<RecoveryFilter>('all');
  const [picked, setPicked] = useState(new Set<string>());
  const [resume, setResume] = useState(new Set<string>());
  const [folded, setFolded] = useState(new Set<string>());
  const [focused, setFocused] = useState('');
  const rows = offer.sessions;
  const groups = useMemo(() => recoveryTree(rows), [rows]);
  const visible = useMemo(() => filterRecoveryTree(groups, filter, query, picked), [groups, filter, query, picked]);
  const targets = visible.flatMap(g => g.targets);
  const current = visible.flatMap(g => g.items).find(item => item.row.id === focused)?.row || visible[0]?.items[0]?.row;
  const family = groups.find(g => g.items.some(item => item.row === current));
  const kids = current && family ? descendants(family.items, current.id) : [];
  const stamp = offer.savedAt ? new Date(offer.savedAt).toLocaleString() : '';
  const problem = offer.error || (rows.length && !offer.source ? t('앱을 다시 시작한 후 세션을 선택해 주세요.', 'Restart the app to enable selective recovery.') : '');
  const available = !problem && rows.length > 0;
  const filters: [RecoveryFilter, string, number][] = [
    ['all', t('전체', 'All'), rows.length], ['working', t('작업 중', 'Working'), offer.workingCount || 0],
    ['attention', t('확인 필요', 'Check'), rows.filter(needsAttention).length], ['picked', t('선택됨', 'Selected'), picked.size],
  ];
  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    return () => el.close();
  }, []);
  useEffect(() => { dialog.current?.querySelector<HTMLElement>(review ? '.recovery-back' : 'input[type=search]')?.focus(); }, [review]);

  function change(list: RecoveryRow[], checked: boolean) {
    const ids = list.filter(r => !r.blocked).map(r => r.id);
    setPicked(updated(picked, ids, checked));
    if (!checked) setResume(updated(resume, ids, false));
  }
  function check(list: RecoveryRow[], label: string) {
    const count = list.filter(r => picked.has(r.id)).length;
    return <input type="checkbox" aria-label={label} disabled={busy || !list.length || list.every(r => !!r.blocked)}
      ref={el => { if (el) el.indeterminate = count > 0 && count < list.length; }}
      checked={!!count && count === list.length} onChange={e => change(list, e.currentTarget.checked)} />;
  }
  function fold(key: string, label: string) {
    const open = !folded.has(key);
    return <button className="recovery-fold" type="button" aria-label={label} aria-expanded={open}
      onClick={() => setFolded(updated(folded, [key], open))}><SidebarIcon name="chevron" /></button>;
  }
  function status(row: RecoveryRow) {
    return <span className={'recovery-mode ' + (row.blocked ? 'blocked' : row.mode)}>
      {row.blocked === 'already-active' ? t('실행 중', 'Active') : row.blocked === 'already-processed' ? t('처리됨', 'Processed')
        : row.blocked ? t('복구 불가', 'Unavailable') : row.mode === 'working' ? t('작업 중', 'Working')
        : row.mode === 'waiting' ? t('응답 대기', 'Waiting') : t('대기', 'Idle')}</span>;
  }
  function note(row: RecoveryRow) {
    if (row.blocked === 'already-active') return t('이미 실행 중인 세션입니다.', 'This session is already running.');
    if (row.blocked === 'already-processed') return t('복구를 시도한 세션입니다. 최근 대화에서 확인하세요.', 'Recovery was attempted. Check Recent conversations.');
    if (row.blocked === 'session-configuration-changed') return t('세션 또는 계정 설정이 변경되었습니다.', 'Session or account settings changed.');
    if (row.blocked) return t('이전 대화를 확인할 수 없습니다. 최근 대화에서 직접 열어 주세요.', 'Could not verify the original conversation. Open it from Recent conversations.');
    if (row.fresh) return t('대화 기록이 없는 세션입니다. 입력 없이 새로 엽니다.', 'This unused session will open without input.');
    if (row.mode === 'waiting') return t('질문과 승인 요청은 직접 확인해야 합니다.', 'Questions and approvals wait for your input.');
    if (row.mode === 'working') return t('기본으로 대화만 엽니다. 다음 단계에서 작업을 이어갈 수 있습니다.', 'Opens the conversation. You can opt to continue work in the next step.');
    return t('이전 대화를 열고 입력을 기다립니다.', 'Opens the previous conversation and waits for input.');
  }
  const allKids = kids.every(r => picked.has(r.id));
  const projectLabel = (name: string) => name || t('기타 세션', 'Other sessions');
  const later = () => { if (!busy) onLater(); };

  return <dialog className="recovery-picker" ref={dialog} aria-labelledby="recovery-title" onKeyDown={e => e.stopPropagation()}
    onCancel={e => { e.preventDefault(); if (!busy) review ? setReview(false) : later(); }}>
    <header>
      <SidebarIcon name="history" />
      <div><h2 id="recovery-title">{review ? t('선택한 세션 확인', 'Review sessions') : t('이전 세션 불러오기', 'Restore previous sessions')}</h2>
        <p>{review ? t('체크한 작업에만 이어가기 요청을 한 번 보냅니다.', 'Only checked tasks receive a request to continue.')
          : t('다시 열 세션을 선택하세요. 선택하지 않은 세션은 시작하지 않습니다.', 'Choose which sessions to reopen. Unselected sessions stay closed.')}</p></div>
      <button className="recovery-close" aria-label={t('닫기', 'Close')} disabled={busy} onClick={later}><SidebarIcon name="close" /></button>
    </header>
    {available && <div className="recovery-stamp"><strong>{offer.source === 'auto' ? t('자동 저장', 'Autosaved') : t('종료 시 저장', 'Saved on exit')} · {stamp}</strong>
      <span>{t('1분마다 자동 저장 · 최근 1개만 유지', 'Every minute · Latest save only')}</span></div>}
    {!available ? <p className="recovery-empty">{problem || t('불러올 세션이 없습니다.', 'No sessions to restore.')}</p>
      : review ? <section className="recovery-review">
        {groups.map(group => {
          const items = group.items.filter(i => picked.has(i.row.id));
          return items.length > 0 && <div key={group.id}><h3>{projectLabel(group.name)} · {items.length}</h3>
            {items.map(({ row }) => <div className="recovery-review-row" key={row.id}>
              <ProviderLogo toolId={row.provider || ''} /><strong title={row.name}>{row.name}</strong>{status(row)}
              {row.mode === 'working' ? <label><input type="checkbox" disabled={busy} checked={resume.has(row.id)}
                aria-label={row.name + ' ' + t('작업 이어가기', 'Continue work')}
                onChange={e => setResume(updated(resume, [row.id], e.currentTarget.checked))} />{t('작업 이어가기', 'Continue work')}</label>
                : <span>{t('대화만 열기', 'Open only')}</span>}
            </div>)}</div>;
        })}
      </section> : <div className="recovery-body">
        <section className="recovery-list">
          <div className="recovery-tools">
            <input type="search" placeholder={t('프로젝트 또는 세션 검색', 'Search projects or sessions')} aria-label={t('세션 검색', 'Search sessions')}
              value={query} onChange={e => { setQuery(e.target.value); setFolded(new Set()); }}/>
            <div className="recovery-filters">{filters.map(([value, label, count]) =>
              <button key={value} aria-pressed={filter === value} onClick={() => { setFilter(value); setFolded(new Set()); }}>{label} {count}</button>)}</div>
            <div className="recovery-bulk"><label>{check(targets, t('검색 결과 선택', 'Select matches'))}{t('목록 선택', 'Select matches')} · {targets.length}</label>
              <button onClick={() => setFolded(folded.size ? new Set() : new Set(groups.map(g => 'p:' + g.id)))}>
                {folded.size ? t('모두 펼치기', 'Expand all') : t('모두 접기', 'Collapse all')}</button></div>
          </div>
          <div className="recovery-tree">
            {!visible.length && <p className="recovery-empty">{t('조건에 맞는 세션이 없습니다.', 'No matching sessions.')}</p>}
            {visible.map(group => {
              const key = 'p:' + group.id;
              let hiddenBelow = Infinity;
              return <div key={key}>
                <div className="recovery-project">{fold(key, projectLabel(group.name))}{check(group.targets, projectLabel(group.name))}
                  <SidebarIcon name="folder" /><strong>{projectLabel(group.name)}</strong><span>{group.targets.filter(r => picked.has(r.id)).length} / {group.targets.length}</span></div>
                {!folded.has(key) && group.items.map(({ row, depth }, i) => {
                  if (depth > hiddenBelow) return null;
                  const expandable = group.items[i + 1]?.depth > depth;
                  hiddenBelow = expandable && folded.has(row.id) ? depth : Infinity;
                  return <div key={row.id} className="recovery-leaf" data-current={row === current} style={{ paddingLeft: 10 + Math.min(depth, 9) * 15 }}>
                    {expandable ? fold(row.id, row.name) : <span className="recovery-fold" />}
                    {check([row], row.name)}
                    <button className="recovery-row" title={row.name} aria-pressed={row === current} onClick={() => setFocused(row.id)}>
                      <ProviderLogo toolId={row.provider || ''} /><strong>{row.name}</strong>{status(row)}</button>
                  </div>;
                })}
              </div>;
            })}
          </div>
        </section>
        <section className="recovery-detail">
          {current && <><p>{projectLabel(family?.name || '')}</p><h3>{current.name}</h3>{status(current)}
            <dl><dt>{t('모델', 'Model')}</dt><dd>{[current.model || (current.provider === 'claude' ? 'Claude' : 'Codex'), current.effort].filter(Boolean).join(' · ')}</dd>
              <dt>{t('저장 시점', 'Saved')}</dt><dd>{stamp}</dd></dl>
            <p className="recovery-note">{note(current)}</p>
            {!current.blocked && <button aria-pressed={picked.has(current.id)} onClick={() => change([current], !picked.has(current.id))}>
              {picked.has(current.id) ? t('선택 해제', 'Deselect') : t('이 세션 선택', 'Select session')}</button>}
            {kids.length > 0 && <button onClick={() => change(kids, !allKids)}>
              {allKids ? t('하위 세션 선택 해제', 'Deselect children') : t('하위 세션 선택', 'Select children')} · {kids.length}</button>}
          </>}
        </section>
      </div>}
    {error && <p role="alert">{error}</p>}
    <footer>
      {available && <span aria-live="polite">{review ? t('작업 이어가기', 'Continue work') + ' ' + resume.size + ' / ' + picked.size : t('선택', 'Selected') + ' ' + picked.size + ' / ' + rows.length}</span>}
      {review ? <button className="recovery-back" disabled={busy} onClick={() => setReview(false)}>{t('다시 선택', 'Back')}</button>
        : <button disabled={busy} onClick={later}>{available ? t('나중에', 'Later') : t('닫기', 'Close')}</button>}
      {available && <button className="recovery-primary" disabled={busy || !picked.size}
        onClick={() => review ? onRestore([...picked], [...resume]) : setReview(true)}>
        {review ? t('선택 세션 불러오기', 'Restore selected') : t('선택 확인', 'Review selection')} ({picked.size})</button>}
    </footer>
  </dialog>;
}
