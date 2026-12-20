import { afterEach, expect, it, vi } from 'vitest';
import { createDictation } from './dictation.js';

afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

function setup() {
  vi.useFakeTimers();
  const stop = vi.fn(), status = vi.fn(), insert = vi.fn();
  const stream = { getTracks: () => [{ stop }] };
  const getUserMedia = vi.fn(async () => stream);
  const worker = { terminate: vi.fn(), postMessage: vi.fn() };
  vi.stubGlobal('document', new EventTarget());
  vi.stubGlobal('window', Object.assign(new EventTarget(), { isSecureContext: true, MediaRecorder: true }));
  vi.stubGlobal('navigator', { mediaDevices: { getUserMedia } });
  vi.stubGlobal('MediaRecorder', class {
    start() { this.state = 'recording'; }
    stop() { this.state = 'inactive'; queueMicrotask(() => this.onstop()); }
  });
  vi.stubGlobal('OfflineAudioContext', class {
    async decodeAudioData() { return { getChannelData: () => new Float32Array(16000).fill(.1) }; }
  });
  vi.stubGlobal('Worker', class { constructor() { return worker; } });
  return { mic: createDictation('/worker.js', status, insert), worker, stream, status, stop, insert, getUserMedia };
}

it('stops audio before running recognition and inserts once', async () => {
  const { mic, insert, stop, worker, getUserMedia } = setup();
  await mic.toggle();
  expect(getUserMedia).toHaveBeenCalledWith({ audio: true });
  await mic.toggle();
  await vi.advanceTimersByTimeAsync(1);
  expect(stop).toHaveBeenCalledTimes(1);
  worker.onmessage({ data: { ready: true } });
  expect(worker.postMessage).toHaveBeenCalledOnce();
  worker.onmessage({ data: { text: '테스트' } });
  worker.onmessage({ data: { text: '늦은 결과' } });
  expect(insert.mock.calls).toEqual([['테스트']]);
  expect(mic.busy).toBe(false);
});

it('caps recording at 30s and discards a late result on session change', async () => {
  const { mic, insert, stop, worker } = setup();
  await mic.toggle();
  await vi.advanceTimersByTimeAsync(30001);
  expect(stop).toHaveBeenCalledOnce();
  mic.cancel();
  expect(worker.terminate).toHaveBeenCalledOnce();
  worker.onmessage({ data: { text: '취소됨' } });
  expect(insert).not.toHaveBeenCalled();
});

it('releases a late permission grant after navigating away', async () => {
  const { mic, stop } = setup();
  const pending = mic.toggle();
  window.dispatchEvent(new Event('pagehide'));
  await pending;
  expect(stop).toHaveBeenCalledOnce();
  expect(mic.busy).toBe(false);
});

it('reports insecure contexts without a permission request', async () => {
  const { mic, status, getUserMedia } = setup();
  window.isSecureContext = false;
  await mic.toggle();
  expect(getUserMedia).not.toHaveBeenCalled();
  expect(status).toHaveBeenCalledWith('idle', expect.stringContaining('HTTPS'));
});
