import { afterEach, expect, it, vi } from 'vitest';
import { pollWhileVisible } from './pollWhileVisible';

afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

it('suspends hidden polling, resumes immediately and disposes the listener', () => {
  vi.useFakeTimers();
  const doc = Object.assign(new EventTarget(), { hidden: true });
  vi.stubGlobal('document', doc);
  vi.stubGlobal('window', { setInterval });
  const refresh = vi.fn();
  const stop = pollWhileVisible(refresh);
  const change = (hidden: boolean) => {
    doc.hidden = hidden;
    doc.dispatchEvent(new Event('visibilitychange'));
  };
  expect(vi.getTimerCount()).toBe(0);
  change(false);
  expect(refresh).toHaveBeenCalledTimes(1);
  vi.advanceTimersByTime(4000);
  expect(refresh).toHaveBeenCalledTimes(3);
  change(true);
  expect(vi.getTimerCount()).toBe(0);
  change(false);
  expect(refresh).toHaveBeenCalledTimes(4);
  stop();
  change(false);
  expect(vi.getTimerCount()).toBe(0);
  expect(refresh).toHaveBeenCalledTimes(4);
});
