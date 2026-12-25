import { requestJson } from './requests.js';
import { t, getLanguage } from './i18n.js';
import { codexQuotaInfo } from './codex-quota.js';
import { createClaudeAccountsView } from './claude-accounts.js';

function quotaTime(ms) {
  return new Date(ms).toLocaleString(getLanguage(), { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}

export function displayCredit(balance) {
  const amount = Number(balance);
  if (!Number.isFinite(amount) || !String(balance).trim()) return balance;
  return amount > 0 && amount < 0.01 ? '<0.01' : amount.toLocaleString(getLanguage(), { maximumFractionDigits: 2 });
}

export function creditPresentation(limits) {
  const quota = codexQuotaInfo(limits);
  const bucket = limits?.rateLimitsByLimitId?.codex || limits?.rateLimits;
  return { ...quota, unlimited: bucket?.credits?.unlimited === true,
    balance: bucket?.credits?.balance == null ? null : String(bucket.credits.balance).slice(0, 100) };
}

export function quotaPresentation(window, limitsAt, now = Date.now()) {
  const remaining = Math.max(0, Math.min(100, 100 - window.usedPercent));
  if (Number.isFinite(window.resetsAt) && window.resetsAt * 1000 <= now) return { state: 'expired', remaining };
  if (!Number.isFinite(limitsAt) || now - limitsAt > 60 * 60_000) return { state: 'stale', remaining };
  return { state: 'current', remaining };
}

export function recordedTokens(record) {
  const input = record?.inputTokens;
  const output = record?.outputTokens;
  if (!Number.isSafeInteger(input) || input < 0 || !Number.isSafeInteger(output) || output < 0) return null;
  const known = record?.usageReported === true
    || (record?.usageReported !== false && input + output > 0);
  return known && Number.isSafeInteger(input + output) ? input + output : null;
}

export function requestStatus(record) {
  if (record.status === 'cancelled') return record.completionObserved === false
    ? '완료 전 연결 종료' : '연결 종료 (완료 여부 미확인)';
  return { completed: '완료', failed: '실패' }[record.status] || '처리 중…';
}

export function routingPresentation(data, failed = false) {
  const available = (data?.accounts || []).filter(account => account.available === true).length;
  const participating = (data?.accounts || []).filter(account => account.enabled).length;
  const active = (data?.accounts || []).reduce((sum, account) => sum + (Number.isSafeInteger(account.active) && account.active > 0 ? account.active : 0), 0);
  const state = failed ? 'error' : !data ? 'loading' : data.canManage && data.storage?.writable === false ? 'storage-error'
    : !data.enabled ? 'off' : !data.canManage ? 'enabled'
    : data.running !== true ? 'connecting' : active ? 'working' : available ? 'ready' : 'unavailable';
  const labels = { loading: '분산 상태 확인 중…', error: '분산 상태 조회 실패', 'storage-error': '분산 상태 · 저장 복구 필요', off: '분산 꺼짐', enabled: '분산 켜짐', connecting: '분산 켜짐 · 연결 준비 중', working: '분산 켜짐 · 처리 중', ready: '분산 켜짐 · 요청 대기', unavailable: '분산 켜짐 · 사용 가능한 계정 없음' };
  return { state, label: labels[state], available, participating, active };
}

export function usageRoute(url) {
  const accounts = url.searchParams.get('accounts');
  const login = /^[0-9a-f-]{36}$/i.test(url.searchParams.get('poolLogin') || '');
  const view = login || ['1', 'claude'].includes(accounts) ? 'accounts'
    : url.searchParams.get('sessions') === '1' ? 'sessions' : 'history';
  return { view, provider: !login && accounts === 'claude' ? 'claude' : 'codex' };
}

export function setUsageRoute(url, view, provider) {
  url.searchParams.delete('accounts');
  url.searchParams.delete('sessions');
  if (view === 'accounts') url.searchParams.set('accounts', provider === 'claude' ? 'claude' : '1');
  else if (view === 'sessions') url.searchParams.set('sessions', '1');
  return url;
}

export function createAccountPoolView(root, { sessionLabel = (id) => id, openSession, onChange = () => {}, onViewChange = () => {}, onNavigate = () => {} } = {}) {
  const pageUrl = new URL(location.href);
  const loginAccountId = /^[0-9a-f-]{36}$/i.test(pageUrl.searchParams.get('poolLogin') || '') ? pageUrl.searchParams.get('poolLogin') : null;
  const dashboardUrl = new URL(location.pathname, location.origin); dashboardUrl.searchParams.set('usage', '1'); dashboardUrl.searchParams.set('accounts', '1');
  let returnTimer = null;
  let data = null, loadFailed = false, busy = false, visible = false, timer = null, entered = false, editingId = null;
  let usageSignature = '';
  let selectedView = 'history';
  let provider = usageRoute(pageUrl).provider;
  const el = (tag, text, className) => { const node = document.createElement(tag); if (text) node.textContent = t(text); if (className) node.className = className; return node; };
  const tabs = el('div', '', 'pool-tabs'); tabs.setAttribute('aria-label', t('사용량 보기'));
  const history = el('button', '계정 한도'); const sessions = el('button', '세션별 사용량'); const accounts = el('button', '계정 및 분산');
  history.type = sessions.type = accounts.type = 'button'; tabs.append(history, sessions, accounts);
  history.dataset.usageView = 'history'; sessions.dataset.usageView = 'sessions'; accounts.dataset.usageView = 'accounts';
  sessions.dataset.usageSessionsTab = 'true';
  const panel = el('section', '', 'pool-panel'); panel.hidden = true;
  const providers = el('div', '', 'pool-tabs pool-providers');
  providers.setAttribute('role', 'group');
  providers.setAttribute('aria-label', t('계정 종류'));
  const codexTab = el('button', 'Codex'); const claudeTab = el('button', 'Claude');
  codexTab.type = claudeTab.type = 'button';
  providers.append(codexTab, claudeTab);
  const codexPanel = el('div'); const claudePanel = el('section');
  const claudeView = createClaudeAccountsView(claudePanel, (card, account) => appendSessions(card, account, 'claude'));
  const routingSummary = el('div', '', 'pool-routing-summary'); routingSummary.setAttribute('role', 'status'); routingSummary.setAttribute('aria-live', 'polite');
  let summarySignature = '';
  const expanded = new Set();
  function disclosure(label, key) {
    const node = el('details', '', 'pool-details');
    node.append(el('summary', label));
    node.open = expanded.has(key);
    node.ontoggle = () => {
      if (node.isConnected) node.open ? expanded.add(key) : expanded.delete(key);
    };
    return node;
  }
  function appendSessions(card, account, tool) {
    if (loginAccountId || !account.sessionIds?.length) return;
    const assigned = disclosure('배정된 세션', tool + '-sessions-' + account.id);
    assigned.classList.add('pool-sessions');
    assigned.firstElementChild.append(' · ' + account.sessionIds.length);
    const list = el('ul');
    for (const id of account.sessionIds) {
      const label = sessionLabel(id);
      const item = el('li');
      if (openSession && label !== id) {
        const button = el('button');
        button.type = 'button';
        button.textContent = label;
        button.onclick = () => openSession(id);
        item.append(button);
      } else item.textContent = label;
      list.append(item);
    }
    assigned.append(list);
    card.append(assigned);
  }
  const intro = el('p', '분산 전용 계정을 등록하면 새로 시작하는 Codex 세션에 적용됩니다. 진행 중인 세션은 다시 열어야 합니다.');
  const status = el('p'); status.setAttribute('role', 'status'); status.setAttribute('aria-live', 'polite');
  const toolbar = el('div', '', 'pool-toolbar');
  const toggle = el('button', '분산 켜기'); toggle.type = 'button';
  const refresh = el('button', '목록 새로고침'); refresh.type = 'button';
  const retryStorage = el('button', '저장 다시 시도'); retryStorage.type = 'button'; retryStorage.hidden = true;
  toolbar.append(toggle, refresh, retryStorage);
  const refreshStatus = el('p', '', 'pool-refresh-status'); refreshStatus.setAttribute('role', 'status'); refreshStatus.setAttribute('aria-live', 'polite');
  const form = el('form', '', 'pool-toolbar'); const label = el('label', '계정 이름');
  const input = el('input'); input.required = true; input.maxLength = 80; input.autocomplete = 'off'; label.append(input);
  const add = el('button', '계정 추가'); add.type = 'submit';
  const cancelEdit = el('button', '취소'); cancelEdit.type = 'button'; cancelEdit.hidden = true;
  form.append(label, add, cancelEdit);
  const list = el('div', '', 'pool-list');
  const editor = disclosure('계정 추가', 'editor');
  editor.classList.add('pool-editor');
  editor.append(form);
  const recordsTitle = disclosure('최근 분산 요청', 'records'); const records = el('div', '', 'pool-records');
  recordsTitle.classList.add('pool-history');
  const recordsHint = el('p', '요청별 토큰 정보가 없어도 사용량이 발생할 수 있습니다. 대화 기록의 토큰 합계는 위 계정 카드에서 확인하세요.', 'pool-records-hint');
  recordsTitle.append(recordsHint, records);
  const controls = el('div', '', 'pool-controls');
  controls.append(toolbar, refreshStatus);
  codexPanel.append(routingSummary, controls, intro, editor, status, list, recordsTitle);
  panel.append(providers, codexPanel, claudePanel); root.append(tabs, panel);
  if (loginAccountId) {
    provider = 'codex';
    tabs.hidden = true;
    providers.hidden = true;
    intro.textContent = t('인증 탭에서 로그인한 뒤 이 화면으로 돌아오세요. 완료되면 계정 관리 화면으로 자동 이동합니다.');
    const back = el('a', 'Dashboard로 돌아가기', 'pool-return'); back.href = dashboardUrl.href; codexPanel.prepend(back);
  }
  const textBindings = []; const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) if (walker.currentNode.nodeValue.trim()) textBindings.push([walker.currentNode, walker.currentNode.nodeValue]);
  let language = getLanguage();
  function translate() {
    if (language === getLanguage()) return; language = getLanguage();
    for (const [node, source] of textBindings) if (node.isConnected) node.nodeValue = t(source);
    tabs.setAttribute('aria-label', t('사용량 보기'));
    providers.setAttribute('aria-label', t('계정 종류'));
    claudeView.translate();
    render();
  }
  async function api(body) {
    const { response, data: result } = await requestJson('/api/account-pool', body ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : {}, 45000);
    if (!response.ok) throw new Error(result.error || `HTTP ${response.status}`);
    return result;
  }
  function schedule() {
    clearTimeout(timer);
    if (visible && entered && provider === 'codex' && !root.closest('[hidden]')) timer = setTimeout(() => void run(() => api(), true), data?.quotaRefresh?.running ? 1500
      : data?.accounts.some(a => a.state === 'login_pending') ? 2500 : 15000);
  }
  let revision = 0;
  let rendered = '';
  async function run(task, quiet = false) {
    if (busy) return;
    const ticket = ++revision;
    clearTimeout(timer);
    if (!quiet) {
      busy = true; codexPanel.setAttribute('aria-busy', 'true');
      status.textContent = t('처리 중…');
      for (const node of codexPanel.querySelectorAll('button,input')) node.disabled = true;
    }
    try {
      const result = await task();
      if (ticket !== revision) return;
      data = result; loadFailed = false; status.textContent = '';
      const signature = JSON.stringify(data.accounts.map(account => [account.id, account.label, account.enabled, account.state, account.limitsAt]));
      if (signature !== usageSignature) { usageSignature = signature; onChange(); }
    }
    catch (error) { if (ticket === revision) { loadFailed = true; status.textContent = error.message; } }
    finally {
      if (ticket === revision) {
        busy = false; codexPanel.setAttribute('aria-busy', 'false');
        const next = JSON.stringify([data, loadFailed, getLanguage(), Math.floor(Date.now() / 60000)]);
        if (!quiet || rendered !== next || data?.storage?.message) render();
        rendered = next;
        schedule();
      }
    }
  }
  function button(text, action, row, disabled = false) {
    const node = el('button', text); node.type = 'button'; node.disabled = disabled || data?.storage?.writable === false;
    node.onclick = () => void run(action); row.append(node); return node;
  }
  const names = { ready: '인증 완료', login_required: '로그인 필요', login_pending: '로그인 대기', login_failed: '로그인 실패' };
  function render() {
    const admin = data?.canManage === true;
    const canWrite = admin && data.storage?.writable !== false;
    const presentation = routingPresentation(data, loadFailed);
    const nextSummary = JSON.stringify([presentation, admin, data?.directModelRequests, data?.directTransitions, getLanguage()]);
    routingSummary.hidden = Boolean(loginAccountId);
    if (summarySignature !== nextSummary) {
      summarySignature = nextSummary;
      routingSummary.dataset.state = presentation.state;
      const heading = el('strong', presentation.label, 'pool-routing-heading');
      if (admin && !loadFailed) heading.prepend(el('span', '새 세션 계정 배정', 'pool-scope'));
      routingSummary.replaceChildren(heading);
      if (admin) {
        const metrics = el('div', '', 'pool-routing-metrics');
        for (const [name, count] of [['참여 계정', presentation.participating], ['사용 가능한 계정', presentation.available], [data.directModelRequests ? '처리 중인 세션' : '처리 중인 요청', presentation.active]]) {
          const metric = el('div'); metric.append(el('span', name), el('b', String(count))); metrics.append(metric);
        }
        const hint = presentation.state === 'error' ? '이전 조회 상태를 표시합니다. 목록을 새로고침해 다시 확인하세요.'
          : presentation.state === 'storage-error' ? '계정·한도·배정은 계속 표시합니다. 새 요청은 저장 복구 후 사용할 수 있습니다.'
          : presentation.state === 'off' ? '새 세션은 기본 로그인을 사용합니다. 기존 분산 세션은 작업이 끝나고 터미널 입력이 비면 같은 대화로 자동 전환됩니다.'
          : presentation.state === 'unavailable' ? '계정 로그인·분산 참여·한도를 확인하세요.'
          : presentation.state === 'connecting' ? '분산 서버가 아직 준비되지 않았습니다. 목록을 새로고침해 상태를 확인하세요.'
          : presentation.active ? '아래 계정 카드에서 현재 요청을 처리하는 계정을 확인하세요.' : '분산이 켜져 있으며 현재 처리 중인 요청은 없습니다.';
        routingSummary.append(metrics);
        if (!['working', 'ready', 'enabled'].includes(presentation.state)) routingSummary.append(el('p', hint));
        if (presentation.state === 'off' && data.directTransitions?.length) {
          const reasons = {
            working: '작업 완료 대기',
            input: '터미널 입력·대기열 확인',
            question: '응답 대기',
            conversation: '대화 확인 대기',
            window: '기본 창 또는 작업 종료 대기',
            switching: '기본 로그인으로 전환 중',
            failed: '전환 확인 실패 · 세션 확인 필요',
            waiting: '기본 로그인 전환 대기',
          };
          const list = disclosure('기본 로그인 전환 상태', 'transitions');
          list.firstElementChild.append(' (' + data.directTransitions.length + ')');
          for (const { id, reason } of data.directTransitions) {
            const row = el('p');
            row.textContent = sessionLabel(id) + ' · ' + t(reasons[reason] || reasons.waiting);
            list.append(row);
          }
          routingSummary.append(list);
        }
      }
    }
    editor.hidden = !canWrite || Boolean(loginAccountId);
    editor.firstElementChild.textContent = t(editingId ? '이름 변경' : '계정 추가');
    intro.hidden = !loginAccountId;
    recordsTitle.hidden = !admin || Boolean(loginAccountId);
    toolbar.hidden = (!admin && !loadFailed) || Boolean(loginAccountId);
    refreshStatus.hidden = !admin || Boolean(loginAccountId);
    for (const node of codexPanel.querySelectorAll('button,input')) node.disabled = !canWrite || busy;
    toggle.textContent = t(data?.enabled ? '분산 끄기' : '분산 켜기'); toggle.setAttribute('aria-pressed', String(Boolean(data?.enabled)));
    toggle.disabled = !canWrite || busy || (!data.enabled && !presentation.available);
    toggle.title = canWrite && !data.enabled && !presentation.available ? t('로그인 후 분산에 참여할 계정을 활성화하세요.') : '';
    const job = data?.quotaRefresh;
    refresh.disabled = (!admin && !loadFailed) || busy || (canWrite && Boolean(job?.running));
    retryStorage.hidden = !admin || data.storage?.writable !== false || Boolean(loginAccountId);
    retryStorage.disabled = !admin || busy;
    if (admin && data.storage?.message && !loadFailed) status.textContent = t(data.storage.message) + ` (${data.storage.code})`;
    refresh.textContent = t(job?.running ? '갱신 중…' : '목록 새로고침');
    refresh.title = t(canWrite ? '모든 계정의 한도와 목록을 새로고칩니다.' : '저장된 계정 상태를 다시 읽습니다.');
    refreshStatus.textContent = !job ? '' : job.running
      ? t('계정 한도 갱신 중… {0}/{1}', [job.completed, job.total])
      : job.total === 0 ? t('갱신할 계정이 없습니다. 계정을 추가하고 로그인하세요.')
      : t('목록 갱신 완료 · 성공 {0} · 실패 {1} · 건너뜀 {2}', [job.succeeded, job.failed, job.skipped]);
    add.textContent = t(editingId ? '이름 저장' : '계정 추가'); cancelEdit.hidden = !editingId;
    list.replaceChildren(); records.replaceChildren();
    if (!data) return;
    if (!admin) { list.append(el('p', '계정 등록과 분산 설정은 소유자만 관리할 수 있습니다.')); recordsTitle.hidden = recordsHint.hidden = true; return; }
    recordsTitle.hidden = recordsHint.hidden = records.hidden = Boolean(loginAccountId);
    if (loginAccountId) {
      const target = data.accounts.find(account => account.id === loginAccountId);
      if (!target) status.textContent = t('로그인 계정을 찾을 수 없습니다. Dashboard로 돌아가 다시 시작하세요.');
      else if (target.state === 'ready' && !target.login) {
        status.textContent = t('로그인이 완료되었습니다. Dashboard로 이동합니다.');
        if (visible && entered && !returnTimer) returnTimer = setTimeout(() => location.replace(dashboardUrl.href), 1200);
      }
    }
    if (!data.accounts.length && canWrite) editor.open = true;
    if (!data.enabled && !presentation.available && !loginAccountId) list.append(el('p', '계정 추가 → 로그인 → 분산 참여 → 분산 켜기', 'pool-steps'));
    for (const account of data.accounts.filter(account => !loginAccountId || account.id === loginAccountId)) {
      const quotaResult = job?.results?.find(item => item.id === account.id);
      const quotaBusy = job?.running && quotaResult?.status === 'running';
      const card = el('article', '', 'pool-card'); const title = el('h3'); title.textContent = account.label;
      const badges = el('div', '', 'pool-account-badges');
      badges.append(el('span', account.enabled ? '분산 대상' : '분산 대상 아님', `pool-account-badge ${account.enabled ? 'participating' : ''}`));
      const working = Number.isSafeInteger(account.active) && account.active > 0;
      if (working) badges.append(el('span', t(data.directModelRequests ? '세션 {0}개 처리 중' : '요청 처리 중 {0}건', [account.active]), 'pool-account-badge working'));
      else if (account.available === true) badges.append(el('span', data.enabled ? '요청 대기' : '분산 대기', 'pool-account-badge ready'));
      card.dataset.routingActive = String(working);
      const state = el('p', [account.email, account.plan, t(names[account.state] || '확인 필요')].filter(Boolean).join(' · '));
      if (account.reason === 'quota-exhausted') state.append(el('span', ' · ' + t('Codex 사용 한도 소진')));
      else if (account.reason === 'rate-limited' && account.retryAt > Date.now()) {
        const retryAt = new Date(account.retryAt).toLocaleString(getLanguage());
        state.append(el('span', ' · ' + t('일시 제한 · 재시도 가능 시각 {0}', [retryAt])));
      }
      const statistics = account.stats;
      const legacy = Number(statistics.legacyFailedOrCancelled) || 0;
      const legacyDisconnected = Number(statistics.version >= 3 ? statistics.legacyDisconnected : statistics.cancelled) || 0;
      const cancelled = statistics.version >= 3 ? Number(statistics.cancelled) || 0 : 0;
      const numbers = el('p', `${t(data.directModelRequests ? '이전 중계 요청' : '요청')} ${statistics.requests.toLocaleString()} · ${t(legacy ? '새 집계 실패' : '실패')} ${statistics.failures.toLocaleString()} · ${t('완료 전 연결 종료')} ${cancelled.toLocaleString()}`);
      const measured = Number(statistics.measuredRequests) > 0 || statistics.inputTokens + statistics.outputTokens > 0;
      const transcript = account.transcriptUsage;
      const usage = el('p', transcript?.events > 0
        ? `${t('대화 기록 입력 토큰')} ${transcript.inputTokens.toLocaleString()} · ${t('대화 기록 출력 토큰')} ${transcript.outputTokens.toLocaleString()}`
        : measured
          ? `${t('확인된 입력 토큰')} ${statistics.inputTokens.toLocaleString()} · ${t('확인된 출력 토큰')} ${statistics.outputTokens.toLocaleString()}`
          : t('토큰 사용량 미집계'));
      const header = el('div', '', 'pool-card-header');
      header.append(title, badges);
      state.className = 'pool-identity';
      card.append(header, state);
      const stats = disclosure('사용량 상세', 'usage-' + account.id);
      if (!data.directModelRequests || statistics.requests > 0) stats.append(numbers);
      stats.append(usage);
      if (transcript?.events > 0) stats.append(el('small', '기록된 계정 배정 기간의 Codex 대화 토큰입니다.'));
      if (legacy) stats.append(el('small', t('기존 실패·취소 혼합 {0}건은 분리할 수 없습니다.', [legacy.toLocaleString()])));
      if (legacyDisconnected) stats.append(el('small', t('기존 연결 종료 {0}건은 완료 여부를 확인할 수 없습니다.', [legacyDisconnected.toLocaleString()])));
      if (statistics.unmeasuredRequests > 0) stats.append(el('small', t('응답 토큰 정보가 없는 생성 요청 {0}건', [statistics.unmeasuredRequests.toLocaleString()])));
      if (account.error) card.append(el('p', account.error));
      if (quotaResult?.status === 'failed') card.append(el('p', '한도 갱신에 실패했습니다. 이전 조회값을 유지합니다.'));
      if (quotaResult?.reason === 'login_required') card.append(el('small', '로그인이 필요해 한도 갱신을 건너뛰었습니다.'));
      if (quotaResult?.reason === 'login_pending') card.append(el('small', '로그인 진행 중인 계정은 한도 갱신을 건너뜁니다.'));
      const bucket = account.limits?.rateLimitsByLimitId?.codex || account.limits?.rateLimits;
      const credit = creditPresentation(account.limits);
      const creditInfo = el('div', '', 'pool-credit-info');
      if (credit.creditsAvailable) {
        const label = credit.unlimited ? t('추가 크레딧 무제한') : t('추가 크레딧 사용 가능');
        creditInfo.append(el('p', label + (!credit.unlimited && credit.balance !== null ? ' · ' + t('크레딧 잔액 {0}', [displayCredit(credit.balance)]) : ''), 'usage-credit'));
        if (credit.includedExhausted) creditInfo.append(el('small', '포함 한도를 소진했지만 추가 크레딧으로 요청할 수 있습니다.'));
      }
      for (const [name, w] of [[t('기본 한도'), bucket?.primary], [t('추가 한도'), bucket?.secondary]]) {
        if (typeof w?.usedPercent !== 'number') continue;
        const quota = quotaPresentation(w, account.limitsAt);
        const description = quota.state === 'expired' ? t('한도 갱신 필요')
          : quota.state === 'stale' ? `${t('마지막 조회 당시 남음')} ${quota.remaining.toFixed(0)}%`
          : `${t('남음')} ${quota.remaining.toFixed(0)}%`;
        const row = el('div', '', 'pool-quota');
        row.dataset.state = quota.state;
        row.append(el('span', name), el('strong', description));
        if (quota.state !== 'expired') {
          const meter = el('meter'); meter.min = 0; meter.max = 100; meter.value = quota.remaining; meter.setAttribute('aria-label', name); row.append(meter);
        }
        if (w.resetsAt) row.append(el('small', t(quota.state === 'expired' ? '지난 초기화' : '초기화') + ' ' + quotaTime(w.resetsAt * 1000)));
        card.append(row);
      }
      if (credit.creditsAvailable) card.append(creditInfo);
      card.append(el('small', account.limitsAt ? `${t('한도 조회')} ${quotaTime(account.limitsAt)}` : '한도를 아직 조회하지 않았습니다.'));
      const actions = el('div', '', 'pool-toolbar');
      if (account.login) {
        const login = el('div', '', 'pool-login');
        const link = el('a', '로그인 페이지 열기');
        link.href = account.login.url; link.target = '_blank'; link.rel = 'noopener noreferrer';
        if (account.login.code) login.append(el('p', '로그인 페이지에서 아래 코드를 입력하세요.'), el('strong', account.login.code));
        else login.append(el('p', 'Acedia가 실행 중인 PC의 브라우저에서 링크를 열고 로그인하세요. 휴대폰에서는 기기 코드 로그인을 사용하세요.'));
        const address = el('input'); address.type = 'text'; address.readOnly = true;
        address.value = account.login.url; address.setAttribute('aria-label', t('로그인 페이지 열기'));
        address.style.cssText = 'display:block;width:100%;min-width:0;box-sizing:border-box;margin-top:12px';
        address.onclick = () => address.select();
        login.append(link, address); card.append(login);
        button('로그인 취소', () => api({ action: 'cancel', id: account.id }), actions);
      } else if (!loginAccountId) {
        const methods = data.defaultLoginMethod === 'device' ? ['device', 'browser'] : ['browser', 'device'];
        for (const method of methods) {
          const start = button(method === 'browser' ? '브라우저 로그인' : '기기 코드 로그인', () => {}, actions, account.active > 0 || quotaBusy);
          start.onclick = () => {
            if (busy || !canWrite) return;
            // Reserve the tab during the user gesture, before the asynchronous request.
            const authTab = window.open('about:blank', '_blank');
            if (authTab) authTab.opener = null;
            void run(async () => {
              try {
                const result = await api({ action: 'login', id: account.id, method });
                const url = result.accounts.find(item => item.id === account.id)?.login?.url;
                if (authTab && !authTab.closed) {
                  if (url) authTab.location.replace(url); else authTab.close();
                }
                return result;
              } catch (error) { if (authTab && !authTab.closed) authTab.close(); throw error; }
            });
          };
        }
        if (data.defaultLoginMethod === 'device') card.append(el('small', '다른 기기에서는 기기 코드 로그인을 사용하세요. ChatGPT 보안 설정에서 기기 코드 로그인을 활성화해야 합니다.'));
        if (account.state === 'ready' || account.enabled) {
          const participation = button(account.enabled ? '분산 제외' : '분산 참여', () => api({ action: 'update', id: account.id, enabled: !account.enabled }), header);
          participation.className = 'pool-participation';
        }
        const rename = el('button', '이름 변경'); rename.type = 'button'; rename.disabled = !canWrite || busy;
        rename.onclick = () => { editingId = account.id; input.value = account.label; editor.open = true; render(); input.focus(); }; actions.append(rename);
        button('제거', async () => {
          if (!window.confirm(`${account.label}: ${t('계정을 제거하면 이 계정에 연결된 대화를 계속할 수 없습니다. 제거할까요?')}`)) return data;
          return api({ action: 'remove', id: account.id });
        }, actions, account.active > 0 || quotaBusy);
      }
      appendSessions(card, account, 'codex');
      if (account.login || account.state !== 'ready') card.append(actions);
      else if (!loginAccountId) {
        const manage = disclosure('계정 관리', 'manage-' + account.id);
        manage.append(actions);
        card.append(manage);
      }
      card.append(stats);
      list.append(card);
    }
    if (loginAccountId) return;
    if (data.directModelRequests) records.append(el('p', '직접 연결의 사용량은 계정 카드의 대화 기록 토큰에서 확인할 수 있습니다.'));
    else if (!data.recent.length) records.append(el('p', '분산으로 처리한 요청이 없습니다. 분산을 켜고 새 Codex 세션을 시작하세요.'));
    if (data.recent.length) {
      const table=el('table'), head=el('thead'), hr=el('tr'), body=el('tbody');
      for(const label of ['시간','세션','계정','처리 상태','토큰']) hr.append(el('th',label));
      head.append(hr); table.append(head,body); records.append(table);
      for (const item of data.recent.slice(0, 20)) {
        const name = data.accounts.find(a => a.id === item.accountId)?.label || t('제거된 계정');
        const state = requestStatus(item), total = recordedTokens(item);
        const tokens = item.operation === 'tool' ? t('도구 요청 · 대화 토큰과 별도')
          : item.operation === 'models' ? t('사용량 대상 아님')
          : total == null ? t('요청별 토큰 정보 없음') : total.toLocaleString();
        const row=el('tr');
        for(const value of [new Date(item.at).toLocaleString(),sessionLabel(item.sessionId),name,t(state),tokens]) {
          const cell=el('td'); cell.textContent=value; row.append(cell);
        }
        body.append(row);
      }
    }
  }

  function syncProvider() {
    const showClaude = provider === 'claude';
    codexTab.setAttribute('aria-pressed', String(!showClaude));
    claudeTab.setAttribute('aria-pressed', String(showClaude));
    codexPanel.hidden = showClaude;
    claudePanel.hidden = !showClaude;
    claudeView.setVisible(entered && visible && showClaude);
    if (entered && visible && !showClaude) void run(() => api()); else clearTimeout(timer);
  }
  codexTab.onclick = () => navigate('accounts', 'codex');
  claudeTab.onclick = () => navigate('accounts', 'claude');

  function select(value, nextProvider = provider) {
    if (loginAccountId) { value = 'accounts'; nextProvider = 'codex'; }
    provider = nextProvider;
    selectedView = value;
    visible = selectedView === 'accounts'; panel.hidden = !visible; root.parentElement.classList.toggle('pool-mode', selectedView !== 'history');
    history.setAttribute('aria-pressed', String(selectedView === 'history'));
    sessions.setAttribute('aria-pressed', String(selectedView === 'sessions'));
    accounts.setAttribute('aria-pressed', String(visible));
    onViewChange(selectedView);
    syncProvider();
  }
  function navigate(view, nextProvider = provider) {
    if (selectedView === view && provider === nextProvider) return;
    select(view, nextProvider);
    onNavigate();
  }
  history.onclick = () => navigate('history'); accounts.onclick = () => navigate('accounts');
  sessions.onclick = () => navigate('sessions');
  form.onsubmit = event => { event.preventDefault(); void run(async () => {
    const result = await api(editingId ? { action: 'rename', id: editingId, label: input.value } : { action: 'create', label: input.value });
    input.value = ''; editingId = null; editor.open = false; return result;
  }); };
  cancelEdit.onclick = () => { editingId = null; input.value = ''; render(); input.focus(); };
  refresh.onclick = () => { refresh.textContent = t('갱신 중…'); void run(() => data?.storage?.writable === false || !data ? api() : api({ action: 'refresh_all' })); };
  retryStorage.onclick = () => void run(() => api({ action: 'retry_storage' }));
  toggle.onclick = () => void run(() => api({ action: 'configure', enabled: !data.enabled }));
  select(usageRoute(pageUrl).view);
  return { translate, select, view: () => selectedView, provider: () => provider, enter: () => { if (entered) return; entered = true; syncProvider(); },
    leave: () => { entered = false; claudeView.setVisible(false); clearTimeout(timer); clearTimeout(returnTimer); returnTimer = null; } };
}
