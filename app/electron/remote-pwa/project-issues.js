const states = { waiting:'선행 대기', ready:'준비', reserved:'배정 확인', working:'진행 중', blocked:'막힘', review:'검수', rework:'재작업', done:'완료' };
const priorities = { urgent:'긴급', high:'높음', normal:'일반', low:'낮음' };
const esc = value => String(value ?? '').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const button = (op,label) => `<button type="button" data-op="${op}">${label}</button>`;
const options = rows => rows.map(row => `<option value="${esc(row.id)}">${esc(row.name)}</option>`).join('');

export function issueBoard(root, { api, ownerId, projectId: initialProject, openSession }) {
  let epic = '', assignee = '';
  let projects, projectId = initialProject, board, detail, goal = '', busy = false;
  const call = (op, fields = {}) => api('issues', { op, projectId, ownerId, ...fields });
  const member = id => board.members.find(m => m.id === id);
  const name = id => id ? member(id)?.name || id : '미배정';
  const actions = { create:'생성', assign:'배정', claim:'착수', block:'차단', submit:'제출', review:'검수', goal:'Goal',reserve:'예약',release:'예약 해제' };
  const err = document.createElement('p');
  err.className = 'task-error';
  err.setAttribute('role','alert');
  const get = selector => root.querySelector(selector);
  function editor() {
    const people = options(board.members);
    return `<form class="issue-editor" data-key="${Array.from(crypto.getRandomValues(new Uint32Array(4))).join('-')}">
      <h3>새 일감</h3>
      <label>제목<input name="title" maxlength="180" required></label>
      <label>완료 조건<textarea name="criteria" maxlength="4000" required></textarea></label>
      <label>에픽<input name="epic" maxlength="100"></label>
      <label>우선순위<select name="priority"><option value="normal">일반</option><option value="urgent">긴급</option><option value="high">높음</option><option value="low">낮음</option></select></label>
      <label>담당 세션<select name="assignee"><option value="">미배정</option>${people}</select></label>
      <label>검수자<select name="reviewer"><option value="">사용자</option>${people}</select></label>
      <label>수정 파일 또는 폴더 · 한 줄에 하나<textarea name="paths" placeholder="Assets/Scripts/Combat"></textarea></label>
      <label>Unity 빌드 예약<select name="build"><option value="no">사용 안 함</option><option value="yes">빌드 한 자리 예약</option></select></label>
      <label>선행 일감 번호<input name="dependencies" placeholder="12, 15"></label>
      <footer><button type="submit">일감 등록</button>${button('back','취소')}</footer></form>`;
  }
  function inspector(i) {
    const assign = ['ready','waiting','rework','blocked'].includes(i.state);
    const occupied = ['reserved','working'].includes(i.state);
    const isCodex = member(i.assignee)?.aiToolId === 'codex';
    return `<article class="issue-detail">
      ${button('back','← 목록')} <small>#${i.id} · ${states[i.state]} · ${priorities[i.priority]} · ${esc(i.epic)}</small>
      <h2>${esc(i.title)}</h2><p>담당 ${esc(name(i.assignee))} · 검수 ${esc(i.reviewer ? name(i.reviewer) : '사용자')} · 선행 ${i.dependsOn.map(n=>'#'+n).join(', ') || '없음'}</p>
      <p>수정 경로 · ${esc(i.paths?.join(', ') || '미지정')} · Unity 빌드 ${i.build ? '사용' : '미사용'}</p>
      ${occupied ? '<small>세션이 종료되어도 예약은 유지됩니다. 실제 작업과 빌드가 모두 중지된 후에만 해제하세요.</small>' + button('release','중단 확인 후 예약 해제') : ''}
      <h4>완료 조건</h4><p>${esc(i.criteria)}</p>
      ${i.evidence ? '<h4>제출 결과</h4><p>'+esc(i.evidence)+'</p>' : ''}
      ${i.note && i.note !== i.evidence && i.note !== i.assignee ? '<p>'+esc(i.note)+'</p>' : ''}
      <footer>${assign ? '<select aria-label="담당 세션" data-person>'+options(board.members)+'</select>'+button('assign','배정') : ''}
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
      <h4>최근 이력</h4>${i.history.map(h=>`<p><small>${new Date(h.at).toLocaleString()} · ${esc(h.actor ? name(h.actor) : '사용자')} · ${actions[h.action]}</small><br>${esc(h.action === 'assign' ? name(h.note) : states[h.note] || h.note)}</p>`).join('')}
    </article>`;
  }
  function render() {
    const { items: all, enabled } = board;
    root.innerHTML = `<div class="issue-tools"><select data-project aria-label="프로젝트">${options(projects)}</select>
      ${button('refresh','새로고침')}${enabled ? button('new','＋ 일감') : ''}
      ${button('enable',enabled ? '관리 끄기' : '일감 관리 켜기')}</div><div data-content></div>`;
    get('[data-project]').value = projectId;
    root.insertBefore(err, get('[data-content]'));
    const content = get('[data-content]');
    if (!enabled) { content.textContent = '이 프로젝트의 일감 관리를 켜면 담당자, 선행 작업, 검수 결과를 관리할 수 있습니다. 끄더라도 기존 기록은 유지됩니다.'; return; }
    if (detail) {
      content.innerHTML = inspector(detail);
      if (detail.assignee && get('[data-person]')) get('[data-person]').value = detail.assignee;
      return;
    }
    const epics = [...new Set(all.map(i=>i.epic).filter(Boolean))].map(id=>({id,name:id}));
    const items = all.filter(i=>(!epic || i.epic === epic) && (!assignee || i.assignee === assignee));
    const limits = board.limits;
    const used = all.filter(i=>['working','reserved'].includes(i.state)).length;
    content.innerHTML = `<details class="issue-limits"><summary>동시 작업 ${used} / ${limits.maxParallel} · 세션당 1건 · Unity 빌드 1건 · 자동 배정 ${limits.auto?'켜짐':'꺼짐'} ${esc(board.pressure)}</summary>
      <p>자동 배정을 켜면 요청자 세션이 자동 전달을 지정한 새 일감만 선택한 작업 세션에 전달합니다. 일반 일감은 직접 배정합니다.</p>
      <div class="issue-tools"><label>동시 한도 <input data-max type="number" min="1" max="100" value="${limits.maxParallel}"></label>
      <label><input type="checkbox" data-auto ${limits.auto?'checked':''}> 자동 배정</label>
      <label>작업 세션 (복수 선택) <select multiple data-workers>${options(board.members.filter(m=>['codex','claude'].includes(m.aiToolId)))}</select></label>
      ${button('limits','설정 저장')}</div></details><div class="issue-tools">
      <select data-epic aria-label="에픽"><option value="">전체 에픽</option>${options(epics)}</select>
      <select data-assignee aria-label="담당자"><option value="">전체 담당자</option>${options(board.members)}</select>
      <small>표시 ${items.length} / ${all.length}</small></div><p>완료 ${items.filter(i=>i.state==='done').length} / ${items.length} · 검수 대기 ${items.filter(i=>i.state==='review').length}</p>
      <div class="issue-columns">${Object.entries(states).map(([state,label])=>{
        const cards = items.filter(i=>i.state===state);
        return `<section><h3>${label} · ${cards.length}</h3>${cards.map(i=>`<button type="button" data-id="${i.id}"><small>#${i.id} · ${priorities[i.priority]} ${esc(i.epic)}</small><strong>${esc(i.title)}</strong>${esc(name(i.assignee))}</button>`).join('')}</section>`;
      }).join('')}</div>`;
    for (const opt of get('[data-workers]').options) opt.selected = limits.workers.includes(opt.value);
    get('[data-epic]').value = epic;
    get('[data-assignee]').value = assignee;
  }
  async function run(fn) {
    if (busy) return;
    busy = true; err.textContent = '';
    root.inert = true;
    try { await fn(); }
    catch (e) { err.textContent = e.message || String(e); if (!root.contains(err)) root.append(err); }
    finally { root.inert = false; busy = false; }
  }
  async function refresh(id) {
    board = await call('list');
    detail = board.enabled && id ? await call('get',{id}) : null;
    render();
  }
  root.onchange = e => {
    if (e.target.matches('[data-epic],[data-assignee]')) {
      epic = get('[data-epic]').value;
      assignee = get('[data-assignee]').value;
      render();
    }
    if (e.target.matches('[data-project]')) void run(async () => {
      projectId = e.target.value; epic = assignee = goal = ''; root.replaceChildren(); await refresh();
    });
  };
  root.onsubmit = e => {
    e.preventDefault();
    const data = Object.fromEntries(new FormData(e.target));
    const { dependencies, paths, build, ...fields } = data;
    const requestKey = e.target.dataset.key;
    void run(async () => {
      const item = await call('create',{ ...fields, requestKey, paths:paths.split(/\r?\n/).map(p=>p.trim()).filter(Boolean),build:build==='yes', assignee:fields.assignee || null, reviewer:fields.reviewer || null,
        dependsOn: dependencies.trim() ? dependencies.trim().split(/[,\s]+/).map(Number) : [] });
      epic = assignee = '';
      await refresh(item.id);
    });
  };
  root.onclick = e => {
    const b = e.target.closest('[data-op],[data-id]');
    if (!b) return;
    void run(async () => {
      const op = b.dataset.op;
      if (!op?.startsWith('goal-')) goal = '';
      if (b.dataset.id) return refresh(Number(b.dataset.id));
      if (op === 'new') { detail = null; get('[data-content]').innerHTML = editor(); get('[name=epic]').value = epic; return; }
      if (op === 'limits') {
        await call('limits',{maxParallel:Number(get('[data-max]').value),auto:get('[data-auto]').checked,
          workers:[...get('[data-workers]').selectedOptions].map(o=>o.value)});
        return refresh();
      }
      if (op === 'open') return openSession?.(detail.assignee);
      if (op === 'refresh') return refresh(detail?.id);
      if (op === 'back') return refresh();
      if (op === 'enable') { await call(op,{enabled:!board.enabled}); return refresh(); }
      const args = { id: detail.id, version: detail.version, note: get('[data-note]')?.value };
      if (op === 'release') {
        if (!confirm('작업과 관련 빌드가 모두 중지되었나요? 실제 프로세스는 종료되지 않습니다. 일감을 막힘 상태로 전환하고 예약을 해제합니다.')) return;
        await call('release',{...args,confirmStopped:true});
      } else if (op.startsWith('goal-')) {
        if (args.note) throw Error('작성 중인 처리 내용을 먼저 저장하거나 비워 주세요.');
        goal = (await call('goal',{ ...args, control:op.slice(5) })).status;
      } else if (op === 'assign') await call(op,{...args, assignee:get('[data-person]').value});
      else if (op === 'approve' || op === 'reject') await call('review',{...args, approve:op==='approve'});
      else await call(op,args);
      await refresh(detail.id);
    });
  };
  return {
    enter() {
      void run(async () => {
        const result = await call('projects');
        projects = result.projects;
        if (!projects.length) { root.textContent = '등록된 프로젝트가 없습니다.'; return; }
        if (!projects.some(p=>p.id===projectId)) projectId = projects.find(p=>p.id===result.selected)?.id || projects[0].id;
        goal = '';
        await refresh();
      });
    },
    leave() {},
  };
}
