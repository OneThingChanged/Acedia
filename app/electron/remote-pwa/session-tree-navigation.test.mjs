import fs from 'node:fs';
import vm from 'node:vm';
import { expect, it, vi } from 'vitest';
import { buildSessionFamilies, normalizeChildSessionVisibility } from './session-tree.js';
import { searchText } from './workspace-ui.js';
import { matchesSessionWorkFilter, sessionFilterCounts, childSessionVisibilityState } from '../shared/session-state.mjs';
import { remoteAgentStatus, remoteAgentView } from '../../src/lib/remoteSessionProjection.ts';

const source = fs.readFileSync(new URL('./app.js', import.meta.url), 'utf8');
const implementation = name => {
  const code = source.match(new RegExp(`^function ${name}\\([^]*?\\n\\}`, 'm'))?.[0];
  if (!code) throw Error(`Missing production function ${name}`); return code;
};
// A bounded DOM double: execute the real renderer and event handlers in Node,
// without a browser, desktop windows, native input or a user's sessions.
class Element {
  constructor(tag, className = '', value = '') {
    Object.assign(this, { tag, className, value, children: [], dataset: {}, attributes: {}, listeners: {}, style: { setProperty() {} } });
    this.classList = { toggle: (name, force) => { const names = new Set(this.className.split(' ').filter(Boolean));
      const enabled = force ?? !names.has(name); enabled ? names.add(name) : names.delete(name); this.className = [...names].join(' '); },
    add: name => { if (!this.className.split(' ').includes(name)) this.className += ' ' + name; } };
  }
  get textContent() { return this.value + this.children.map(c => c.textContent).join(''); }
  set textContent(value) { this.value = value; this.children = []; }
  append(...children) { for (const child of children) { if (child.tag === 'fragment') this.append(...child.children); else { child.parentElement = this; this.children.push(child); } } }
  appendChild(child) { this.append(child); }
  replaceChildren(...children) { this.children = []; this.value = ''; this.append(...children); }
  setAttribute(key, value) { this.attributes[key] = String(value); }
  getAttribute(key) { return this.attributes[key] ?? null; }
  addEventListener(event, listener) { this.listeners[event] = listener; }
  focus() {}
  querySelectorAll(selector) {
    const [first, ...rest] = selector.split(' '), descendants = this.children.flatMap(child => [child, ...child.querySelectorAll('*')]);
    const matches = node => first === '*' || first.startsWith('.') ? first === '*' || node.className.split(' ').includes(first.slice(1))
      : first === '[data-filter]' ? !!node.dataset.filter : first === '[data-child-visibility]' ? !!node.dataset.childVisibility : node.tag === first;
    const found = descendants.filter(matches);
    return rest.length ? found.flatMap(node => node.querySelectorAll(rest.join(' '))) : found;
  }
  querySelector(selector) { return this.querySelectorAll(selector)[0] || null; }
}
const make = (tag, className, value) => new Element(tag, className || '', value ?? '');
const records = () => [
  { id: 'manager', name: 'RnDHub', runtimeStatus: 'exited' },
  { id: 'middle', name: 'VFX_New · Codex', deferredStart: true, resumeEligible: true, runtimeStatus: 'idle', sessionHierarchy: { parentId: 'manager' } },
  { id: 'worker', name: '몬스터 · Sol', status: 'working', runtimeStatus: 'running', sessionHierarchy: { parentId: 'middle' } },
  { id: 'sibling', name: 'Sleeping sibling', deferredStart: true, resumeEligible: true, runtimeStatus: 'idle', sessionHierarchy: { parentId: 'middle' } },
].map(agent => ({ projectId: 'p', aiToolId: 'codex', status: 'idle', ...agent }));

function fixture(visibility = { idle: false, stopped: false, sleeping: false }) {
  const all = records(), names = new Map([['p', 'RnDHub']]);
  const catalog = () => JSON.parse(JSON.stringify(all.map(a => ({ ...remoteAgentView(a), ...remoteAgentStatus(a, names) }))));
  const ui = Object.fromEntries(['filters', 'childSessionVisibility', 'screenCount', 'screenList', 'visibleSessionCount', 'sessionList', 'emptyState', 'emptySessionMessage', 'resetSessionFilter', 'overviewButton', 'documentsButton', 'usageButton', 'accountsButton', 'usageView', 'usageTitle', 'hostingButton', 'mobileHostingButton', 'detailFamily'].map(key => [key, make('div')]));
  for (const key of ['idle', 'stopped', 'sleeping']) {
    const button = make('button', '', key); button.dataset.childVisibility = key; ui.childSessionVisibility.append(button);
  }
  ui.searchInput = make('input');
  ui.openSearchResult = make('button');
  ui.relatedSearchResults = make('button');
  const stored = new Map(), storage = { getItem: key => stored.get(key) ?? null, setItem: vi.fn((key, value) => stored.set(key, value)) };
  const context = vm.createContext({ ui, make, buildSessionFamilies, normalizeChildSessionVisibility, childSessionVisibilityState, sessionFilterCounts, matchesSessionWorkFilter, text: value => String(value || ''),
    childSessionVisibility: normalizeChildSessionVisibility(visibility), CHILD_SESSION_VISIBILITY_KEY: 'multiagent.remote.childSessionVisibility.v1',
    t: (value, values = []) => value.replace(/\{(\d+)\}/g, (_, index) => String(values[index])), getLanguage: () => 'ko',
    sessionModelEditor: { update() {} }, navigationAgents: catalog, accountPoolView: { view: () => 'history' },
    sessionRows: new Map(), rowState: new WeakMap(), favoriteIds: new Set(), pendingFavorites: new Set(), toggleSessionFavorite: vi.fn(),
    searchText, toolName: agent => agent.aiToolId, includeRelatedSessions: false,
    projectMap: () => new Map(context.remoteState.view.projects.map(project => [project.id, project])),
    screenGroups: () => [], agentMap: () => new Map(catalog().map(a => [a.id, a])), projectName: () => 'RnDHub',
    remoteState: { view: { projects: [{ id: 'p', name: 'RnDHub' }] } }, activeFilter: 'active', selection: { type: 'session', id: 'worker' },
    sessionFamilyRevealKey: '', sessionFamilyTrailKey: '', sessionNavigationStructureKey: '', projectFolds: new Set(), sessionFamilyFolds: new Set(),
    rememberSessionFamilyFolds: vi.fn(), completedUnread: new Set(), selectSession: vi.fn(), closeRemoteSession: vi.fn(),
    providerLogo: () => make('svg'), outputPreview: () => 'terminal output',
    displayStatusOf: a => a.deferredStart ? 'sleeping' : a.runtimeStatus === 'running' ? a.status : 'offline',
    STATUS: { sleeping: { label: 'Sleeping' }, working: { label: 'Working' }, idle: { label: 'Idle' }, offline: { label: 'Offline' } },
    document: { createDocumentFragment: () => make('fragment'), getElementById: id => ui[id] }, localStorage: storage,
  });
  vm.runInContext(['loadChildSessionVisibility', 'isChildSessionVisible', 'syncChildSessionVisibility', 'bindChildSessionVisibility', 'sessionFamilyAncestors', 'renderSessionFamilyTrail',
    'matchesSessionMetadata', 'sessionSearch', 'bindSessionSearch', 'syncUsageNavigation', 'renderNavigation'].map(implementation).join('\n'), context);
  context.bindChildSessionVisibility();
  context.bindSessionSearch();
  return { all, ui, context, stored, storage };
}

it('highlights the active account or usage page independently of the session tree', () => {
  const { ui, context } = fixture();
  context.selection = { type: 'usage', id: null };
  context.accountPoolView.view = () => 'accounts';
  context.renderNavigation();
  expect(ui.accountsButton.className).toContain('selected');
  expect(ui.usageButton.className).not.toContain('selected');
  expect(ui.usageTitle.textContent).toBe('계정 및 분산');
  context.accountPoolView.view = () => 'sessions';
  context.renderNavigation();
  expect(ui.usageButton.className).toContain('selected');
  expect(ui.accountsButton.className).not.toContain('selected');
  expect(ui.usageTitle.textContent).toBe('사용량');
});

it('toggles idle, stopped and sleeping children independently and persists the local choice without changing sessions', () => {
  const { all, ui, context, stored } = fixture(null);
  all.push({ id: 'idle', name: 'Idle child', projectId: 'p', aiToolId: 'codex', status: 'idle', runtimeStatus: 'running', sessionHierarchy: { parentId: 'manager' } },
    { id: 'stopped', name: 'Stopped child', projectId: 'p', aiToolId: 'codex', status: 'exited', runtimeStatus: 'exited', sessionHierarchy: { parentId: 'manager' } });
  const original = JSON.stringify(all);
  const ids = () => ui.sessionList.querySelectorAll('.session-row').map(row => row.dataset.agentId);
  const buttons = ui.childSessionVisibility.querySelectorAll('[data-child-visibility]');
  const click = key => ui.childSessionVisibility.listeners.click({ target: { closest: () => buttons.find(button => button.dataset.childVisibility === key) } });
  context.renderNavigation(); expect(ids()).toEqual(['manager', 'middle', 'worker', 'sibling', 'idle', 'stopped']);
  click('idle'); expect(ids()).toContain('idle'); expect(ids()).toContain('stopped'); expect(ids()).toContain('sibling');
  click('stopped'); expect(ids()).not.toContain('stopped');
  click('sleeping'); expect(ids()).toEqual(['manager', 'middle', 'worker', 'idle']);
  context.activeFilter = 'all'; context.renderNavigation();
  expect(ui.visibleSessionCount.textContent).toBe('3');
  expect(ui.sessionList.querySelectorAll('.session-family-count').map(node => node.textContent)).toEqual(['1', '1']);
  expect(buttons.map(button => button.getAttribute('aria-pressed'))).toEqual(['false', 'false', 'false']);
  expect(context.loadChildSessionVisibility()).toEqual({ idle: false, stopped: false, sleeping: false });
  expect(JSON.parse(stored.get(context.CHILD_SESSION_VISIBILITY_KEY))).toEqual({ idle: false, stopped: false, sleeping: false });
  expect(JSON.stringify(all)).toBe(original);
  expect(context.selection.id).toBe('worker'); expect(context.selectSession).not.toHaveBeenCalled(); expect(context.closeRemoteSession).not.toHaveBeenCalled();
  click('sleeping'); expect(ids()).toContain('sibling'); expect(ids()).not.toContain('idle'); expect(ids()).not.toContain('stopped');
  expect(buttons[2].getAttribute('aria-pressed')).toBe('true');
});

it('finds the Webcanvas session when all 29 sessions share the project and folder', () => {
  const { all, ui, context } = fixture();
  const project = { id: 'p', name: 'WebCanvas', folder: 'G:\\Projects\\WebCanvas' };
  context.remoteState.view.projects = [project];
  context.projectName = () => project.name;
  context.activeFilter = 'all';
  all.length = 0;
  for (let i = 0; i < 29; i++) all.push({
    id: 'agent-' + i, name: ['FastLogin', 'Plugin', 'Webcanvas'][i] || 'Task ' + i,
    folder: project.folder, projectId: 'p', aiToolId: 'claude', status: 'idle', runtimeStatus: 'idle', deferredStart: true, resumeEligible: true,
  });
  const ids = () => ui.sessionList.querySelectorAll('.session-row').map(row => row.dataset.agentId);
  ui.searchInput.value = 'webcanvas';
  context.renderNavigation();
  expect(ids()).toEqual(['agent-2']);
  expect(ui.visibleSessionCount.textContent).toBe('1');
  expect(context.selectSession).not.toHaveBeenCalled();
  expect(ui.openSearchResult.textContent).toContain('Webcanvas');
  expect(ui.relatedSearchResults.hidden).toBe(false);
  expect(ui.relatedSearchResults.textContent).toContain('28');
  ui.relatedSearchResults.listeners.click();
  expect(ids()).toHaveLength(29);
  expect(ids()[0]).toBe('agent-2');
  expect(ui.relatedSearchResults.getAttribute('aria-expanded')).toBe('true');
  ui.openSearchResult.listeners.click();
  expect(context.selectSession).toHaveBeenCalledWith('agent-2');
  expect(all[2].deferredStart).toBe(true);
  ui.searchInput.value = '  WebCAN  ';
  ui.searchInput.listeners.input();
  expect(ids()).toEqual(['agent-2']);
  ui.searchInput.value = 'g:/projects/webcanvas/';
  ui.searchInput.listeners.input();
  expect(ids()).toHaveLength(29);
  expect(ui.relatedSearchResults.hidden).toBe(true);
});

it('ranks the exact child above partial names in earlier projects, keeping its parent for context only', () => {
  const { all, ui, context } = fixture();
  context.activeFilter = 'all';
  context.remoteState.view.projects.unshift({ id: 'other', name: 'A' });
  all.unshift({ ...all[0], id: 'partial', name: 'A 몬스터', projectId: 'other' },
    { ...all[0], id: 'prefix', name: '몬스터 프로젝트', projectId: 'other' });
  all.push({ ...all[0], id: 'exact', name: '몬스터', projectId: 'p', sessionHierarchy: { parentId: 'manager' } });
  ui.searchInput.value = '몬스터';
  ui.searchInput.listeners.input();
  expect(ui.sessionList.querySelectorAll('.session-row').map(row => row.dataset.agentId))
    .toEqual(['manager', 'exact', 'middle', 'worker', 'prefix', 'partial']);
  expect(ui.visibleSessionCount.textContent).toBe('4');
  expect(ui.sessionList.querySelectorAll('.search-ancestor')).toHaveLength(2);
  const sendKey = props => ui.searchInput.listeners.keydown({ key: 'Enter', preventDefault: vi.fn(), ...props });
  sendKey({ isComposing: true });
  sendKey({ keyCode: 229 });
  sendKey({ key: 'ArrowDown' });
  sendKey({ repeat: true });
  expect(context.selectSession).not.toHaveBeenCalled();
  sendKey();
  expect(context.selectSession).toHaveBeenCalledWith('exact');
  for (const value of ['unknown-name', '']) {
    ui.searchInput.value = value;
    ui.searchInput.listeners.input();
    expect(ui.openSearchResult.hidden).toBe(true);
    sendKey();
  }
  expect(context.selectSession).toHaveBeenCalledOnce();
});

it('keeps metadata-only project searches and restricts expansion to the chosen filter', () => {
  const { ui, context } = fixture();
  context.activeFilter = 'favorites';
  context.favoriteIds.add('worker');
  context.favoriteIds.add('manager');
  ui.searchInput.value = 'RnDHub';
  ui.searchInput.listeners.input();
  expect(ui.visibleSessionCount.textContent).toBe('1');
  ui.relatedSearchResults.listeners.click();
  expect(ui.visibleSessionCount.textContent).toBe('2');
  ui.relatedSearchResults.listeners.click();
  expect(ui.visibleSessionCount.textContent).toBe('1');
  context.favoriteIds.delete('manager');
  context.renderNavigation();
  expect(ui.relatedSearchResults.hidden).toBe(true);
  expect(ui.openSearchResult.dataset.agentId).toBe('worker');
});

it('searches within the selected filter and follows runtime changes', () => {
  const { all, ui, context } = fixture();
  const ids = () => ui.sessionList.querySelectorAll('.session-row').map(row => row.dataset.agentId);
  context.renderNavigation(); expect(ids()).not.toContain('sibling');
  ui.searchInput.value = 'Sleeping sibling'; context.renderNavigation();
  expect(ids()).toEqual([]);
  context.activeFilter = 'all'; context.renderNavigation();
  expect(ids()).toEqual(['manager', 'middle', 'sibling']);
  context.activeFilter = 'active';
  ui.searchInput.value = ''; context.renderNavigation(); expect(ids()).not.toContain('sibling');
  Object.assign(all[3], { deferredStart: false, resumeEligible: true, runtimeStatus: 'running', status: 'working' });
  context.renderNavigation(); expect(ids()).toContain('sibling');
  all[3].status = 'idle'; context.renderNavigation(); expect(ids()).toContain('sibling');
});

it('shows starred sleeping children alone and refreshes a changed star without replacing the row', () => {
  const { ui, context } = fixture();
  context.favoriteIds.add('sibling');
  context.activeFilter = 'favorites';
  context.renderNavigation();
  const rows = () => ui.sessionList.querySelectorAll('.session-row');
  expect(rows().map(r => r.dataset.agentId)).toEqual(['sibling']);
  const star = rows()[0].querySelector('.session-favorite');
  expect(star.getAttribute('aria-pressed')).toBe('true');
  star.listeners.click();
  expect(context.toggleSessionFavorite).toHaveBeenCalledWith('sibling');
  expect(context.selectSession).not.toHaveBeenCalled();
  context.favoriteIds.clear();
  context.renderNavigation();
  expect(rows()).toHaveLength(0);
  context.activeFilter = 'active';
  context.renderNavigation();
  const worker = rows().at(-1);
  context.favoriteIds.add('worker');
  context.renderNavigation();
  expect(rows().at(-1)).toBe(worker);
  expect(worker.querySelector('.session-favorite').textContent).toBe('★');
});

it('shows idle roots and parents in Active', () => {
  const { all, ui, context } = fixture();
  all[0].runtimeStatus = 'running';
  all.push({ id: 'idle-root', name: 'Idle root', projectId: 'p', aiToolId: 'codex', status: 'idle', runtimeStatus: 'running' });
  context.renderNavigation();
  const rows = () => ui.sessionList.querySelectorAll('.session-row');
  expect(rows().map(row => row.dataset.agentId)).toEqual(['manager', 'middle', 'worker', 'idle-root']);
  expect(rows()[0].querySelector('.session-status').textContent).toBe('Idle');
  context.activeFilter = 'all'; context.renderNavigation();
  expect(rows().some(row => row.dataset.agentId === 'idle-root')).toBe(true);
});

it('applies child preferences in All/Sleeping and recovers from invalid or inaccessible local storage', () => {
  const { ui, context, stored, storage } = fixture();
  context.activeFilter = 'all'; context.renderNavigation();
  expect(ui.sessionList.querySelectorAll('.session-row').map(row => row.dataset.agentId)).toEqual(['manager', 'middle', 'worker']);
  context.activeFilter = 'sleeping'; context.renderNavigation();
  expect(ui.sessionList.querySelectorAll('.session-row')).toHaveLength(0); expect(ui.emptyState.hidden).toBe(false); expect(ui.resetSessionFilter.hidden).toBe(false);
  stored.set(context.CHILD_SESSION_VISIBILITY_KEY, '{broken');
  expect(context.loadChildSessionVisibility()).toEqual({ idle: true, stopped: true, sleeping: true });
  storage.getItem = () => { throw Error('Storage disabled'); };
  expect(context.loadChildSessionVisibility()).toEqual({ idle: true, stopped: true, sleeping: true });
  storage.setItem.mockImplementation(() => { throw Error('Storage disabled'); });
  const button = ui.childSessionVisibility.querySelectorAll('[data-child-visibility]')[2];
  expect(() => ui.childSessionVisibility.listeners.click({ target: { closest: () => button } })).not.toThrow();
  expect(ui.sessionList.querySelectorAll('.session-row').map(row => row.dataset.agentId)).toEqual(['manager', 'middle', 'sibling']);
});

it('renders real projected Active sessions under their inactive ancestors, folds and updates the editable parent', () => {
  const { all, ui, context } = fixture(); context.renderNavigation();
  const rows = () => ui.sessionList.querySelectorAll('.session-row');
  expect(rows().map(row => [row.dataset.agentId, row.dataset.depth, row.dataset.parentId])).toEqual([
    ['manager', '0', undefined], ['middle', '1', 'manager'], ['worker', '2', 'middle'],
  ]);
  const worker = rows()[2];
  expect(worker.querySelector('.session-parent').textContent).toBe('↳ VFX_New · Codex');
  expect(rows()[1].querySelector('.session-family-count').textContent).toBe('1');
  expect(ui.visibleSessionCount.textContent).toBe('3');
  rows()[1].querySelector('.session-family-toggle').listeners.click();
  expect(rows().map(row => row.dataset.agentId)).toEqual(['manager', 'middle']);
  ui.searchInput.value = '몬스터'; context.renderNavigation();
  expect(rows().map(row => row.dataset.agentId)).toEqual(['manager', 'middle', 'worker']);
  ui.searchInput.value = ''; all[2].sessionHierarchy.parentId = 'manager'; context.renderNavigation();
  expect(rows().find(row => row.dataset.agentId === 'worker').dataset.parentId).toBe('manager');
  expect(rows().find(row => row.dataset.agentId === 'worker').querySelector('.session-parent').textContent).toBe('↳ RnDHub');
  expect(context.selectSession).not.toHaveBeenCalled(); expect(context.closeRemoteSession).not.toHaveBeenCalled();
});

it('gives long session names their own full-width title and keeps controls and status on the metadata line', () => {
  const { all, ui, context } = fixture();
  const name = 'ProjectWitch · Codex 개발 · 멀티플레이 전투와 VFX 검증 <원문 이름>';
  all[2].name = name; context.renderNavigation();
  const row = ui.sessionList.querySelectorAll('.session-row').find(r => r.dataset.agentId === 'worker');
  const select = row.querySelector('.session-select'), metadata = row.querySelector('.session-meta');
  expect(select.querySelector('strong').textContent).toBe(name);
  expect(select.querySelector('strong').title).toBe(name);
  expect(select.getAttribute('aria-label')).toBe(name);
  expect(select.querySelectorAll('button')).toHaveLength(0);
  expect(select.querySelector('.status-dot')).toBeNull(); expect(select.querySelector('svg')).toBeNull();
  expect(metadata.querySelector('.status-dot')).not.toBeNull(); expect(metadata.querySelector('svg')).not.toBeNull();
  expect(metadata.querySelector('.session-status').textContent).toBe('Working');
  expect(metadata.querySelector('.session-parent').textContent).toBe('↳ VFX_New · Codex');
  expect(metadata.querySelector('.session-row-actions')).not.toBeNull();
  const manager = ui.sessionList.querySelectorAll('.session-row')[0];
  expect(manager.querySelector('.session-family-toggle').parentElement).toBe(manager.querySelector('.session-meta'));
  expect(manager.querySelector('.session-family-count').parentElement).toBe(manager.querySelector('.session-meta'));
  select.listeners.click(); expect(context.selectSession).toHaveBeenCalledExactlyOnceWith('worker');
  context.renderNavigation();
  expect(ui.sessionList.querySelectorAll('.session-row').find(r => r.dataset.agentId === 'worker').querySelector('.session-select')).toBe(select);
  metadata.querySelector('.session-close').listeners.click(); expect(context.closeRemoteSession).toHaveBeenCalledExactlyOnceWith('worker');
});

it('shows parent navigation in chat, retains breadcrumb focus targets on polls and clears detached ancestry', () => {
  const { all, ui, context } = fixture(); context.renderSessionFamilyTrail(all[2]);
  const links = () => ui.detailFamily.querySelectorAll('.session-ancestor-link');
  expect(links().map(link => link.textContent)).toEqual(['RnDHub', 'VFX_New · Codex']);
  const parent = links()[1]; parent.listeners.click();
  expect(context.selectSession).toHaveBeenCalledExactlyOnceWith('middle');
  context.renderSessionFamilyTrail(all[2]); expect(links()[1]).toBe(parent);
  all[1].name = 'Renamed manager'; context.renderSessionFamilyTrail(all[2]);
  expect(links()[1].textContent).toBe('Renamed manager');
  delete all[2].sessionHierarchy; context.renderSessionFamilyTrail(all[2]);
  expect(ui.detailFamily.hidden).toBe(true); expect(links()).toHaveLength(0);
});
