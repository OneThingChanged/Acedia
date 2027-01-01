import fs from "node:fs";
import { fileURLToPath } from "node:url";
import vm from 'node:vm';
import { describe, expect, it, vi } from "vitest";

const script = fs.readFileSync(
  fileURLToPath(new URL("./app.js", import.meta.url)),
  "utf8",
).replace(/\r\n/g, "\n");

const implementation = name => {
  const source = script.match(new RegExp(`^function ${name}\\([^]*?\\n\\}`, 'm'))?.[0];
  if (!source) throw Error(`Missing production function: ${name}`);
  return source;
};
function fixture({ mobile = false, touch = false, native = false } = {}) {
  const listeners = new Map(), settings = {};
  // Real functions run against bounded DOM/API doubles; no application UI runs.
  const tools = { append: vi.fn(value => { value.parentElement = tools; }) };
  const desktop = { append: vi.fn(value => { value.parentElement = desktop; }) };
  const context = vm.createContext({ mobileMedia: { matches: mobile, addEventListener: (event, fn) => listeners.set('mobile:' + event, fn) },
    touchMedia: { matches: touch, addEventListener: (event, fn) => listeners.set('touch:' + event, fn) }, window: { __MULTIAGENT_NATIVE_APP__: native },
    ui: { appShell: { classList: { toggle: vi.fn() } }, sessionMode: {}, screensSection: {}, searchInput: {}, sessionTools: tools,
      attachmentButton: { setAttribute: vi.fn() }, composerSettings: settings, composerSettingsSlot: desktop },
    preferredSessionViewMode: 'term', sessionViewMode: 'term', selection: { type: 'screen', id: 'screen' }, returnScreenId: 'screen', mobilePaneId: 'pane', screenRenderKey: 'old',
    screenGroups: () => [{ id: 'screen', panes: ['active'] }], allAgents: () => [{ id: 'offline', status: 'offline' }, { id: 'active', status: 'working' }],
    statusOf: agent => agent.status, localDocumentProjects: () => [], agentMap: () => new Map([['active', {}]]), preferredSessionId: () => 'active',
    t: value => value, setSessionToolsOpen: vi.fn(), renderNavigation: vi.fn(), renderSelection: vi.fn(), updateUrl: vi.fn(),
    syncDocumentSidebar: vi.fn(), syncTerminal: vi.fn(), updateSidebarToggleState: vi.fn(), refitAllTerminals: vi.fn(),
  });
  const mode = script.match(/^const isChatOnly = .*;$/m)?.[0];
  if (!mode) throw Error('Missing production chat-only mode');
  vm.runInContext(`const isMobile = () => mobileMedia.matches;\n${mode}\n${['applyScreenAvailability','defaultWorkspaceSelection','validateSelection','syncResponsiveWorkspace'].map(implementation).join('\n')}
    ${script.match(/^mobileMedia\.addEventListener\("change", syncResponsiveWorkspace\);$/m)?.[0] || 'throw Error("Missing mobile listener")'}
    ${script.match(/^touchMedia\.addEventListener\("change", syncResponsiveWorkspace\);$/m)?.[0] || 'throw Error("Missing touch listener")'}`, context);
  return { context, listeners, tools, desktop, settings };
}

describe("Remote mobile Screen routing", () => {
  it("hides Screen navigation and uses a session-only search label on mobile", () => {
    for (const device of [{ mobile: true }, { touch: true }, { native: true }, {}]) {
      const f = fixture(device), chatOnly = Boolean(device.mobile || device.touch || device.native);
      f.context.applyScreenAvailability();
      expect(f.context.ui.screensSection.hidden).toBe(chatOnly);
      expect(f.context.ui.sessionMode.hidden).toBe(chatOnly);
      expect(f.context.sessionViewMode).toBe(chatOnly ? 'chat' : 'term');
      expect(f.context.ui.searchInput.placeholder).toBe(chatOnly ? '프로젝트 · 세션 검색' : 'Screen · 프로젝트 · 세션 검색');
      expect(f.context.ui.attachmentButton.setAttribute).toHaveBeenCalledWith('aria-label',
        chatOnly ? '파일 여러 개 선택' : '이미지, 텍스트 문서 또는 ZIP 첨부');
      expect(f.settings.parentElement).toBe(chatOnly ? f.tools : f.desktop);
    }
  });

  it("does not choose a Screen as the mobile default", () => {
    const phone = fixture({ mobile: true }).context, desktop = fixture().context;
    expect(phone.defaultWorkspaceSelection()).toEqual({ type: 'session', id: 'active' });
    expect(desktop.defaultWorkspaceSelection()).toEqual({ type: 'screen', id: 'screen' });
    phone.allAgents = () => [{ id: 'offline', status: 'offline' }];
    expect(phone.defaultWorkspaceSelection()).toEqual({ type: 'session', id: 'offline' });
    phone.allAgents = () => [];
    expect(phone.defaultWorkspaceSelection()).toEqual({ type: 'usage', id: null });
  });

  it("redirects mobile Screen URLs and viewport transitions to a session", () => {
    for (const event of ['mobile:change', 'touch:change']) {
      const f = fixture();
      expect(f.listeners.get(event)).toBe(f.context.syncResponsiveWorkspace);
      if (event.startsWith('mobile')) f.context.mobileMedia.matches = true; else f.context.touchMedia.matches = true;
      f.listeners.get(event)();
      expect(f.context.selection).toEqual({ type: 'session', id: 'active' });
      expect(f.context.returnScreenId).toBeNull(); expect(f.context.mobilePaneId).toBeNull(); expect(f.context.screenRenderKey).toBe('');
      expect(f.context.updateUrl).toHaveBeenCalledOnce(); expect(f.context.refitAllTerminals).toHaveBeenCalledOnce();
    }
  });

  it("moves the same settings controls out of and back into the desktop toolbar", () => {
    const f = fixture();
    f.context.applyScreenAvailability();
    expect(f.settings.parentElement).toBe(f.desktop);
    f.context.mobileMedia.matches = true;
    f.context.applyScreenAvailability();
    expect(f.settings.parentElement).toBe(f.tools);
    f.context.mobileMedia.matches = false;
    f.context.applyScreenAvailability();
    expect(f.settings.parentElement).toBe(f.desktop);
    expect(f.desktop.append.mock.calls).toEqual([[f.settings], [f.settings]]);
  });

  it("declares one message editor before the attachment and settings toolbar", () => {
    const html = fs.readFileSync(new URL('./index.html', import.meta.url), 'utf8');
    const composer = html.match(/<form[^>]+id="composerForm"[^>]*>([^]*?)<\/form>/)?.[1];
    expect(composer?.match(/<textarea\b/g)).toHaveLength(1);
    expect(composer).toMatch(/<textarea id="messageInput"[^>]*><\/textarea>\s*<div class="composer-toolbar">/);
    expect(composer).toMatch(/<div id="composerSettingsSlot"[^>]*>\s*<div[^>]+id="composerSettings">/);
  });

  it("keeps mobile input and its controls on separate full-width rows above the keyboard", () => {
    const css = fs.readFileSync(new URL('./styles.css', import.meta.url), 'utf8');
    const rule = selector => css.split('.app-shell.touch-workspace[data-view="session"] ' + selector + ' {').at(1)?.split('}')[0];
    expect(rule('.chat-view')).toContain('flex: 1 1 0;');
    expect(rule('.composer')).toContain('grid-template-columns: minmax(0, 1fr);');
    expect(rule('.composer-toolbar')).toContain('flex-wrap: nowrap;');
    expect(rule('#messageInput')).toContain('var(--visual-viewport-height)');
    expect(rule('.composer-context')).toContain('overflow-y: auto;');
    expect(css).toMatch(/html\.keyboard-visible\s*\{[^}]*--mobile-nav-reserve:\s*0px;/);
    expect(css).toMatch(/--mobile-nav-reserve: calc\(45px \+ var\(--safe-area-bottom\)\)/);
  });

  it("fits long drafts to the visible keyboard viewport, then shrinks without rewriting the input", () => {
    const input = { style: {}, scrollHeight: 340, value: '한글 초안'.repeat(40), selectionStart: 10, selectionEnd: 14 };
    const position = { bottom: false, top: 120 };
    const context = vm.createContext({
      ui: { messageInput: input }, isMobile: () => true, isChatOnly: () => true,
      window: { visualViewport: { height: 400 }, innerHeight: 800 },
      getComputedStyle: () => ({ minHeight: '40px', maxHeight: '180px' }),
      captureChatScroll: () => position, restoreChatScroll: vi.fn(),
    });
    vm.runInContext(implementation('resizeComposerInput'), context);
    context.resizeComposerInput();
    expect(input.style).toMatchObject({ height: '128px', overflowY: 'auto' });
    context.window.visualViewport.height = 800;
    context.resizeComposerInput();
    expect(input.style).toMatchObject({ height: '180px', overflowY: 'auto' });
    input.scrollHeight = 32;
    context.resizeComposerInput();
    expect(input.style).toMatchObject({ height: '40px', overflowY: 'hidden' });
    expect(input).toMatchObject({ value: '한글 초안'.repeat(40), selectionStart: 10, selectionEnd: 14 });
    expect(context.restoreChatScroll).toHaveBeenLastCalledWith(position);
  });
});

it('keeps the recent request and retry status independent and resets the expanded request when switching sessions', () => {
  const ui = { promptPanel: { dataset: {} }, promptText: {}, sessionRetryNote: {} };
  const context = vm.createContext({ ui, text: value => value ?? '', capacityRetryLabel: retry => `Retry: ${retry.status}` });
  vm.runInContext(implementation('renderSessionRequest'), context);
  const first = { id: 'a', hook: { prompt: '  Test the mobile layout\nwith the keyboard open  ' }, capacityRetry: { status: 'scheduled' } };
  context.renderSessionRequest(first);
  expect(ui.promptPanel).toMatchObject({ hidden: false, open: false });
  expect(ui.promptText.textContent).toBe('Test the mobile layout\nwith the keyboard open');
  expect(ui.sessionRetryNote).toMatchObject({ hidden: false, textContent: 'Retry: scheduled' });
  ui.promptPanel.open = true;
  context.renderSessionRequest(first);
  expect(ui.promptPanel.open).toBe(true);
  context.renderSessionRequest({ id: 'b', hook: { prompt: '   ' } });
  expect(ui.promptPanel).toMatchObject({ hidden: true, open: false });
  expect(ui.sessionRetryNote).toMatchObject({ hidden: true, textContent: '' });
});
