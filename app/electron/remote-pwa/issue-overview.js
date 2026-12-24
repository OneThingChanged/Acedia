// Shared by the desktop board and Remote. All list interactions use local summaries.
export const states = { waiting:'선행 대기', ready:'준비', reserved:'배정 확인', working:'진행 중', blocked:'막힘', review:'검수', rework:'재작업', done:'완료' };
export const priorities = { urgent:'긴급', high:'높음', normal:'일반', low:'낮음' };
export const esc = value => String(value ?? '').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
export const button = (op,label) => `<button type="button" data-op="${op}">${label}</button>`;
export const options = rows => rows.map(row => `<option value="${esc(row.id)}">${esc(row.name)}</option>`).join('');

const icons = {
  board:'M3 4h18v16H3z M8 8v8 M12 8v4 M16 8v6',
  add:'M5 12h14 M12 5v14',
  refresh:'M20 10a8 8 0 1 0 0 5 M20 4v6h-6',
  settings:'M3 7h4m4 0h10M3 17h10m4 0h4 M7 5h4v4H7z M13 15h4v4h-4z',
  check:'M4 12l5 5L20 6',
  search:'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0 M15 15l6 6',
};
const icon = key => `<svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round" fill="none"><path d="${icons[key]}"/></svg>`;

export function initialSelection(projects, preferred, owner) {
  const enabled = projects.filter(p => p.enabled);
  return projects.find(p => p.id === preferred)?.id || projects.find(p => p.id === owner)?.id ||
    (projects.length === 1 ? projects[0].id : enabled.length === 1 ? enabled[0].id : '');
}

function picker(projects, projectId) {
  const group = (label, rows) => rows.length ? `<optgroup label="${label}">${options(rows)}</optgroup>` : '';
  return `<select data-project aria-label="프로젝트">
    ${projectId ? '' : '<option value="" disabled selected>프로젝트를 선택하세요</option>'}
    ${group('관리 중', projects.filter(p=>p.enabled))}${group('관리 안 함', projects.filter(p=>!p.enabled))}
  </select>`;
}

export function setup(projects, projectId, members) {
  const project = projects.find(p=>p.id === projectId);
  return `<section class="issue-start">
    <div><span class="issue-emblem">${icon('board')}</span>
      <h2>프로젝트 일감 관리</h2>
      <p>여러 세션의 작업을 한곳에서 배정하고 검수하세요.</p>
      <label>프로젝트${picker(projects,projectId)}</label>
      <small>${project ? '등록된 로컬 세션 ' + members.length + '개 · 관리 꺼짐' : '일감을 관리할 프로젝트를 먼저 선택하세요.'}</small>
      <button type="button" data-op="enable" ${project ? '' : 'disabled'}>일감 관리 켜기</button>
      <small>선택한 프로젝트에만 적용됩니다. 기존 메시지 큐는 그대로 유지됩니다.</small>
    </div>
    <ol>${[
      ['일감 등록','제목과 완료 조건을 적고 담당 세션과 검수자를 정합니다.'],
      ['작업 배정','세션에 직접 요청하거나 작업 설정에서 자동 배정할 세션을 선택합니다.'],
      ['검수와 완료','제출된 결과를 확인하고 승인하거나 재작업을 요청합니다.'],
    ].map(([title,body],n)=>`<li><span>${n+1}</span><div><strong>${title}</strong><p>${body}</p></div></li>`).join('')}</ol>
  </section>`;
}

export function settings({limits, members}, projectName) {
  const workers = members.filter(m=>['codex','claude'].includes(m.aiToolId));
  const selected = new Set(limits.workers);
  return `<form class="issue-panel issue-settings" data-settings>
    <h2>작업 설정</h2>
    <section><label class="issue-row">동시 작업 한도 <input required data-max type="number" min="1" max="100" value="${limits.maxParallel}"></label>
      <p>세션당 한 건씩 진행합니다. 같은 프로젝트에서 수정 경로가 겹치거나 Unity 빌드 예약이 중복되면 다음 작업은 기다립니다.</p></section>
    <section><label class="issue-row"><input type="checkbox" data-auto ${limits.auto?'checked':''}>자동 배정</label>
      <p>요청자 세션이 MCP로 자동 전달을 지정한 일감만 배정합니다. 여기서 직접 등록한 일감은 자동으로 전송되지 않습니다.</p>
      <div class="issue-row"><strong data-selected></strong>
        <input type="search" data-worker-filter placeholder="세션 검색" aria-label="작업 세션 검색"></div>
      <div class="issue-workers">${workers.map(m=>`<label>
        <input type="checkbox" data-worker value="${esc(m.id)}" ${selected.has(m.id)?'checked':''}>
        <span>${esc(m.name)}</span><small>${m.aiToolId==='codex'?'Codex':'Claude'}</small></label>`).join('')}
      </div>
      <p data-no-workers>${workers.length ? '검색 결과가 없습니다.' : '이 프로젝트에 로컬 Codex 또는 Claude 세션을 추가하세요.'}</p>
      <p data-worker-required>자동 배정할 작업 세션을 한 개 이상 선택하세요.</p>
    </section>
    <footer>${button('back','취소')}<button type="submit">설정 저장</button></footer>
    <div class="issue-disable"><span>${esc(projectName)}의 일감 관리를 꺼도 기존 기록은 유지됩니다.</span>${button('disable','관리 끄기')}</div>
  </form>`;
}

export function dashboard(projects, projectId, {items, limits, members, pressure}, filters) {
  const done = items.filter(i=>i.state==='done').length;
  const used = items.filter(i=>i.state==='working'||i.state==='reserved').length;
  const epics = [...new Set(items.map(i=>i.epic).filter(Boolean))].map(id=>({id,name:id}));
  return `<div class="issue-toolbar">
    ${picker(projects, projectId)}
    <span class="issue-stretch"></span>
    ${button('refresh',icon('refresh')+'새로고침')}${button('settings',icon('settings')+'작업 설정')}
    ${items.length ? button('new',icon('add')+'새 일감') : ''}
  </div>
  <div class="issue-metrics">
    <span>완료 <b>${done} / ${items.length}</b><progress aria-label="전체 일감 완료율" max="${items.length || 1}" value="${done}"></progress></span>
    <span>동시 작업 <b>${used} / ${limits.maxParallel}</b></span>
    <span>자동 배정 <b>${limits.auto?'켜짐 · '+limits.workers.length+'개 세션':'꺼짐'}</b></span>
    ${pressure ? '<strong>'+esc(pressure)+'</strong>':''}
  </div>
  ${!items.length ? `<section class="issue-empty"><span class="issue-emblem">${icon('board')}</span><h2>첫 일감을 등록하세요</h2>
    <p>제목과 완료 조건만 있어도 시작할 수 있습니다.<br>직접 등록한 일감은 담당 세션에 따로 작업을 요청하세요.</p>
    ${button('new',icon('add')+'새 일감')}</section>` : `
  <div class="issue-filters">
    <label>${icon('search')}<input type="search" data-query aria-label="일감 검색" placeholder="제목 또는 번호 검색" value="${esc(filters.query)}"></label>
    <select data-state-filter aria-label="상태"><option value="">전체 상태</option>${options(Object.entries(states).map(([id,name])=>({id,name})))}</select>
    <select data-epic aria-label="에픽"><option value="">전체 에픽</option>${options(epics)}</select>
    <select data-assignee aria-label="담당자"><option value="">전체 담당자</option><option value="-">미배정</option>${options(members)}</select>
    ${button('reset','초기화')}<span data-count role="status"></span>
  </div><div data-results></div>`}`;
}

const lanes = [
  ['대기 · 준비', ['waiting','ready']],
  ['진행 중', ['reserved','working']],
  ['검수 · 조치', ['blocked','review','rework']],
  ['완료', ['done']],
];
export const pageSize = 24;

export function filteredItems(items, {query, epic, assignee, state}) {
  const term = query.trim().toLowerCase();
  return items.filter(i => (!state || i.state === state) && (!epic || i.epic === epic) &&
    (!assignee || (i.assignee || '-') === assignee) &&
    (!term || i.title.toLowerCase().includes(term) || ('#'+i.id).includes(term)));
}

function card(item, name) {
  const {id, priority, state, title, epic, assignee} = item;
  return `<button type="button" data-id="${id}" class="issue-card">
    <span class="issue-card-meta"><span>#${id}</span><span class="issue-state" data-state="${state}">${states[state]}</span></span>
    <strong>${esc(title)}</strong>
    ${epic ? '<small>'+esc(epic)+'</small>':''}
    <span class="issue-card-meta"><span>${esc(name(assignee))}</span><span data-priority="${priority}">${priorities[priority]}</span></span>
  </button>`;
}

export function columns(items, name, state, sizes) {
  if (!items.length) return `<section class="issue-empty"><h3>조건에 맞는 일감이 없습니다</h3>${button('reset','필터 초기화')}</section>`;
  return `<div class="issue-columns ${state?'issue-single':''}">${lanes.map(([label, keys],index)=>{
    if (state && !keys.includes(state)) return '';
    const list = items.filter(i=>keys.includes(i.state));
    const limit = sizes[index] || pageSize;
    return `<section data-lane="${index}"><h3>${state ? states[state] : label} <span>${list.length}</span></h3>
      <div>${list.slice(0,limit).map(i=>card(i,name)).join('') || '<small>일감 없음</small>'}</div>
      ${list.length > limit ? button('more','더 보기 · '+(list.length-limit)+'건 남음') : ''}
    </section>`;
  }).join('')}</div>`;
}
