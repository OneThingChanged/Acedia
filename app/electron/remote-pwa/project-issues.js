import {
  button, columns, dashboard, esc, filteredItems, initialSelection, options, pageSize,
  priorities, settings, setup, states,
} from './issue-overview.js';

const emptyFilters = () => ({ query:'', assignee:'', epic:'', state:'' });

export function issueBoard(root, { api, ownerId, projectId: initialProject, openSession }) {
  root.classList.add('issue-view');
  let filters = emptyFilters(), sizes = [], returnPosition = 0;
  let screen = 'board', dirty = false, focusAfter, visible = false;
  const scroll = root.closest('.task-flow') || root;
  let projects, projectId = initialProject, board, detail, goal = '', busy = false;
  const call = (op, fields = {}) => api('issues', { op, projectId, ownerId, ...fields });
  let members = new Map();
  const member = id => members.get(id);
  const name = id => id ? member(id)?.name || id : '미배정';
  const actions = { create:'생성', assign:'배정', claim:'착수', block:'차단', submit:'제출', review:'검수', goal:'Goal',reserve:'예약',release:'예약 해제' };
  const err = document.createElement('p');
  err.className = 'task-error';
  err.setAttribute('role','alert');
  const get = selector => root.querySelector(selector);

  function editor() {
    const people = options(board.members);
    return `<form class="issue-panel issue-editor" data-key="${Array.from(crypto.getRandomValues(new Uint32Array(4))).join('-')}">
      <h2>새 일감</h2>
      <label>제목<input name="title" maxlength="180" required placeholder="어떤 작업이 필요한가요?"></label>
      <label>완료 조건<textarea name="criteria" maxlength="4000" required placeholder="검수자가 확인할 결과와 테스트 기준을 적어 주세요."></textarea></label>
      <div class="issue-fields">
        <label>담당 세션<select name="assignee"><option value="">미배정</option>${people}</select></label>
        <label>검수자<select name="reviewer"><option value="">사용자</option>${people}</select></label>
        <label>에픽<input name="epic" maxlength="100" value="${esc(filters.epic)}" placeholder="관련 일감을 묶을 이름"></label>
        <label>우선순위<select name="priority"><option value="normal">일반</option><option value="urgent">긴급</option><option value="high">높음</option><option value="low">낮음</option></select></label>
      </div>
      <details><summary>선행 일감 · 수정 경로 · Unity 빌드 예약</summary>
        <label>선행 일감 번호<input name="dependencies" placeholder="12, 15"></label>
        <label>수정 파일 또는 폴더 · 프로젝트 상대 경로를 한 줄에 하나씩 입력하세요<textarea name="paths" placeholder="Assets/Scripts/Combat"></textarea></label>
        <label>Unity 빌드 예약<select name="build"><option value="no">사용 안 함</option><option value="yes">빌드 한 자리 예약</option></select></label>
      </details>
      <p>직접 등록하면 보드에만 기록됩니다. 담당 세션에 별도로 작업을 요청하세요.</p>
      <footer>${button('back','취소')}<button type="submit">일감 등록</button></footer></form>`;
  }
  function inspector(i) {
    const assign = ['ready','waiting','rework','blocked'].includes(i.state);
    const occupied = ['reserved','working'].includes(i.state);
    const isCodex = member(i.assignee)?.aiToolId === 'codex';
    return `<article class="issue-panel issue-detail">
      <div>#${i.id} <span class="issue-state" data-state="${i.state}">${states[i.state]}</span> · ${priorities[i.priority]} ${esc(i.epic)}</div>
      <h2>${esc(i.title)}</h2><p>담당 ${esc(name(i.assignee))} · 검수 ${esc(i.reviewer ? name(i.reviewer) : '사용자')} · 선행 ${i.dependsOn.map(n=>'#'+n).join(', ') || '없음'}</p>
      <p>수정 경로 · ${esc(i.paths?.join(', ') || '미지정')} · Unity 빌드 ${i.build ? '사용' : '미사용'}</p>
      <h4>완료 조건</h4><p>${esc(i.criteria)}</p>
      ${i.evidence ? '<h4>제출 결과</h4><p>'+esc(i.evidence)+'</p>' : ''}
      ${i.note && i.note !== i.evidence && i.note !== i.assignee ? '<p>'+esc(i.note)+'</p>' : ''}
      <footer>${assign ? '<select aria-label="담당 세션" data-person><option value="">담당 세션 선택</option>'+options(board.members.filter(m=>m.id!==i.reviewer))+'</select>'+button('assign','배정') : ''}
      ${i.assignee ? button('open','담당 세션 열기') : ''}
      ${i.assignee && (assign || i.state === 'reserved') && i.state !== 'waiting' ? button('claim','진행 중으로 변경') : ''}</footer>
      ${assign ? '<small>배정은 기록만 변경합니다. 담당 세션에서 일감을 가져오거나 요청자가 MCP로 전달하세요.</small>' : ''}
      ${['working','review'].includes(i.state) ? '<textarea data-note maxlength="4000" aria-label="처리 내용" placeholder="결과 및 검증 근거 또는 재작업·차단 사유"></textarea><footer>'+
        (i.state === 'working' ? button('submit','검수 요청')+button('block','막힘') : button('approve','승인 및 완료')+button('reject','재작업 요청'))+'</footer>' : ''}
      ${isCodex ? `<details ${goal ? 'open' : ''}><summary>Codex Goal · ${esc(goal || '상태 확인')}</summary>
        <p>네이티브 연결이 필요합니다. Goal과 일감 상태는 별도로 관리합니다. 목표를 변경해도 일감이 자동 완료되지 않습니다.</p>
        <pre>${esc(i.objective)}</pre><footer>${button('goal-get','상태 조회')}
        ${i.state === 'working' && goal === 'none' ? button('goal-start','이 목표로 시작') : ''}
        ${goal === 'active' ? button('goal-pause','일시정지') : ''}
        ${goal === 'paused' && i.state === 'working' ? button('goal-resume','재개') : ''}</footer></details>` : ''}
      <details><summary>최근 이력 · ${i.history.length}건</summary>${i.history.map(h=>`<p><small>${new Date(h.at).toLocaleString()} · ${esc(h.actor ? name(h.actor) : '사용자')} · ${actions[h.action]}</small><br>${esc(h.action === 'assign' ? name(h.note) : states[h.note] || h.note)}</p>`).join('')}
      </details>
      ${occupied ? '<details><summary>예약 해제</summary><p>세션이 종료되어도 예약은 유지됩니다. 실제 작업과 빌드가 모두 중지된 후에만 해제하세요.</p>' + button('release','중단 확인 후 예약 해제') + '</details>' : ''}
    </article>`;
  }

  function updateResults(reset = false) {
    if (!get('[data-results]')) return;
    if (reset) sizes = [];
    const items = filteredItems(board.items, filters);
    get('[data-count]').textContent = items.length + ' / ' + board.items.length + '건';
    get('[data-op="reset"]').disabled = !Object.values(filters).some(Boolean);
    get('[data-results]').innerHTML = columns(items, name, filters.state, sizes);
  }

  function updateWorkers() {
    const workers = [...root.querySelectorAll('[data-worker]')];
    const search = get('[data-worker-filter]').value.trim().toLowerCase();
    for (const input of workers) {
      const row = input.closest('label');
      row.hidden = !row.textContent.toLowerCase().includes(search);
    }
    const count = workers.filter(input=>input.checked).length;
    get('[data-selected]').textContent = '작업 세션 · ' + count + '개 선택';
    get('[data-no-workers]').hidden = workers.some(input=>!input.closest('label').hidden);
    const missing = get('[data-auto]').checked && !count;
    get('[data-worker-required]').hidden = !missing;
    get('[type="submit"]').disabled = missing;
  }

  function render(next = 'board', notice = '') {
    const project = projects.find(p=>p.id === projectId);
    if (screen === 'board' && next !== 'board') returnPosition = scroll.scrollTop;
    screen = next;
    dirty = false;
    let html;
    if (!board?.enabled) html = setup(projects, projectId, board?.members || []);
    else if (screen === 'board') html = dashboard(projects, projectId, board, filters);
    else {
      html = `<div class="issue-subnav">${button('back','← 일감 목록')}<strong>${esc(project.name)}</strong>
        ${screen === 'detail' ? button('refresh','새로고침') : ''}</div>`;
      if (screen === 'settings') html += settings(board, project.name);
      else if (screen === 'editor') html += editor();
      else html += inspector(detail);
    }
    root.innerHTML = (notice ? `<div role="status" class="issue-notice">${esc(notice)}</div>` : '') + html;
    root.prepend(err);
    if (get('[data-project]')) get('[data-project]').value = projectId;
    if (get('[data-query]')) {
      for (const [key,attr] of [['epic','epic'],['assignee','assignee'],['state','state-filter']]) {
        const field = get('[data-'+attr+']');
        field.value = filters[key];
        if (field.selectedIndex < 0) field.value = filters[key] = '';
      }
      updateResults();
    }
    if (screen === 'settings') updateWorkers();
    if (screen === 'editor') focusAfter = get('[name=title]');
    if (screen === 'detail' && detail.assignee && get('[data-person]')) get('[data-person]').value = detail.assignee;
    if (visible) scroll.scrollTop = screen === 'board' && !notice ? returnPosition : 0;
  }

  async function run(fn) {
    if (busy) return;
    busy = true;
    err.textContent = '';
    root.inert = true;
    root.setAttribute('aria-busy','true');
    try { await fn(); }
    catch (e) {
      err.textContent = e.message || String(e);
      if (!root.contains(err)) root.prepend(err);
      if (!board && !get('[data-project]')) {
        root.innerHTML = button('retry','다시 시도');
        root.prepend(err);
      }
      if (visible) scroll.scrollTop = 0;
    } finally {
      root.inert = false;
      root.removeAttribute('aria-busy');
      busy = false;
      if (visible) focusAfter?.focus({preventScroll:true});
      focusAfter = null;
    }
  }

  async function refresh(id, notice) {
    const latest = projectId ? await call('list') : null;
    const item = latest?.enabled && id ? await call('get',{id}) : null;
    board = latest;
    detail = item;
    members = new Map(board?.members.map(m=>[m.id,m]));
    const project = projects.find(p=>p.id===projectId);
    if (project) project.enabled = board.enabled;
    render(detail ? 'detail' : 'board', notice);
  }

  async function load() {
    const result = await call('projects');
    projects = result.projects;
    if (!projects.length) {
      root.innerHTML = '<p>등록된 프로젝트가 없습니다.</p>'+button('retry','새로고침');
      return;
    }
    projectId = initialSelection(projects, projectId, result.selected);
    goal = '';
    await refresh();
  }

  function resetFilters() {
    filters = emptyFilters();
    sizes = [];
    returnPosition = 0;
  }

  root.oninput = e => {
    if (e.target.matches('[data-query]')) {
      filters.query = e.target.value;
      updateResults(true);
    } else if (e.target.matches('[data-worker-filter]')) updateWorkers();
    else if (e.target.closest('form') || e.target.matches('[data-note]')) dirty = true;
  };
  root.onchange = e => {
    if (e.target.matches('[data-auto],[data-worker]')) updateWorkers();
    if (e.target.matches('[data-epic],[data-assignee],[data-state-filter]')) {
      filters.epic = get('[data-epic]').value;
      filters.assignee = get('[data-assignee]').value;
      filters.state = get('[data-state-filter]').value;
      updateResults(true);
    }
    if (e.target.matches('[name=assignee],[name=reviewer]')) {
      const assignee = get('[name=assignee]').value;
      const reviewer = get('[name=reviewer]');
      reviewer.setCustomValidity(assignee && assignee===reviewer.value ? '담당자와 다른 검수자를 선택하세요.' : '');
    }
    if (e.target.matches('[data-project]')) void run(async () => {
      projectId = e.target.value;
      resetFilters();
      goal = '';
      board = detail = null;
      root.innerHTML = '<p role="status">일감을 불러오는 중…</p>';
      await refresh();
      focusAfter = get('[data-project]');
    });
  };

  root.onsubmit = e => {
    e.preventDefault();
    if (e.target.matches('[data-settings]')) return void run(async () => {
      const workers = [...root.querySelectorAll('[data-worker]:checked')].map(o=>o.value);
      await call('limits',{maxParallel:Number(get('[data-max]').value),auto:get('[data-auto]').checked, workers});
      await refresh(null,'작업 설정을 저장했습니다.');
    });
    const data = Object.fromEntries(new FormData(e.target));
    const { dependencies, paths, build, ...fields } = data;
    const requestKey = e.target.dataset.key;
    void run(async () => {
      const item = await call('create',{ ...fields, requestKey, paths:paths.split(/\r?\n/).map(p=>p.trim()).filter(Boolean),build:build==='yes', assignee:fields.assignee || null, reviewer:fields.reviewer || null,
        dependsOn: dependencies.trim() ? dependencies.trim().split(/[,\s]+/).map(Number) : [] });
      resetFilters();
      await refresh(item.id, '일감을 등록했습니다. 담당 세션에는 별도로 작업을 요청하세요.');
    });
  };

  root.onclick = e => {
    const b = e.target.closest('[data-op],[data-id]');
    if (!b) return;
    void run(async () => {
      const op = b.dataset.op;
      if (op === 'retry') return load();
      if (op === 'reset') { resetFilters(); render(); focusAfter = get('[data-query]'); return; }
      if (op === 'more') {
        const lane = b.closest('[data-lane]').dataset.lane;
        const start = sizes[lane] || pageSize;
        sizes[lane] = start + pageSize;
        updateResults();
        focusAfter = get('[data-lane="'+lane+'"]').querySelectorAll('[data-id]')[start];
        return;
      }
      if (op === 'new') return render('editor');
      if (op === 'settings') return render('settings');
      if (op === 'open') return openSession?.(detail.assignee);
      if ((op === 'back' || op === 'refresh') && dirty && !confirm('저장하지 않은 내용을 버릴까요?')) return;
      if (!op?.startsWith('goal-')) goal = '';
      if (b.dataset.id) return refresh(Number(b.dataset.id));
      if (op === 'refresh') {
        if (screen === 'board') returnPosition = scroll.scrollTop;
        return refresh(detail?.id);
      }
      if (op === 'back') {
        const id = detail?.id;
        await refresh();
        if (id) focusAfter = get('[data-id="'+id+'"]');
        return;
      }
      if (op === 'enable' || op === 'disable') {
        if (op === 'disable' && !confirm('이 프로젝트의 일감 관리를 끌까요? 저장한 기록은 유지되며 진행 중인 작업은 종료되지 않습니다.')) return;
        await call('enable',{enabled:op==='enable'});
        resetFilters();
        return refresh();
      }
      const args = { id: detail.id, version: detail.version, note: get('[data-note]')?.value };
      if (op === 'release') {
        if (!confirm('작업과 관련 빌드가 모두 중지되었나요? 실제 프로세스는 종료되지 않습니다. 일감을 막힘 상태로 전환하고 예약을 해제합니다.')) return;
        await call('release',{...args,confirmStopped:true});
      } else if (op.startsWith('goal-')) {
        if (args.note) throw Error('작성 중인 처리 내용을 먼저 저장하거나 비워 주세요.');
        goal = (await call('goal',{ ...args, control:op.slice(5) })).status;
      } else if (op === 'assign') {
        const assignee = get('[data-person]').value;
        if (!assignee) throw Error('담당 세션을 선택하세요.');
        await call(op,{...args, assignee});
      }
      else if (op === 'approve' || op === 'reject') await call('review',{...args, approve:op==='approve'});
      else await call(op,args);
      await refresh(detail.id);
    });
  };
  return {
    enter() {
      visible = true;
      if (dirty || busy) return;
      if (!board) root.innerHTML = '<p role="status">일감을 불러오는 중…</p>';
      void run(load);
    },
    leave() { visible = false; },
  };
}
