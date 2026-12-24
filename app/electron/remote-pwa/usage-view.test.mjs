import { expect, it, vi } from 'vitest';
import { createUsageView } from './usage-view.js';

it('keeps one refresh timer only while the usage panel is visible and active', () => {
  const control = { addEventListener() {} };
  const ui = new Proxy({}, { get: () => control });
  const timers = new Set();
  vi.stubGlobal('window', {
    setTimeout(fn) { timers.add(fn); return fn; },
    clearTimeout(fn) { timers.delete(fn); },
  });
  vi.stubGlobal('document', { hidden: false, querySelector: () => control });
  try {
    let selected = true, sessions = false, active = true;
    const view = createUsageView({ ui, isSelected: () => selected, isPageActive: () => active, isSessionsView: () => sessions });
    view.schedule(); view.schedule();
    expect(timers.size).toBe(1);
    sessions = true;
    const callback = [...timers][0];
    timers.delete(callback);
    callback(); // The tab changed after this timeout was scheduled.
    expect(timers.size).toBe(0);
    sessions = false; active = false;
    view.schedule();
    expect(timers.size).toBe(0);
    active = true; selected = false;
    view.schedule();
    expect(timers.size).toBe(0);
    selected = true;
    view.schedule();
    expect(timers.size).toBe(1);
    document.hidden = true;
    view.schedule();
    expect(timers.size).toBe(0);
  } finally { vi.unstubAllGlobals(); }
});
