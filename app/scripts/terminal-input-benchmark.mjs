// Synthetic main-process contention test. No real shell, agent, IPC or renderer.
import assert from 'node:assert/strict';
import { setImmediate as tick } from 'node:timers/promises';
import { TerminalSessionService } from '../electron/services/terminal-session-service.mjs';
import { CodexScrollbackFilter, TrackedTerminalFilter } from '../electron/services/terminal-stream.mjs';

const count = Number(process.argv[2] || 50);
const service = new TerminalSessionService();
const frame = Array.from({ length: 42 }, (_, i) =>
  '\x1b[' + (i + 1) + ';1H\x1b[32m' + 'build 한국어 test '.repeat(9) + '\x1b[0m').join('').repeat(Number(process.argv[3] || 1));
const terminals = Array.from({ length: count }, (_, i) => {
  const id = String(i);
  const pty = { onData(fn) { this.emit = fn; }, onExit() {}, pause() {}, resume() {},
    write(data) { this.emit(data); }, kill() {} };
  const Filter = i % 2 ? TrackedTerminalFilter : CodexScrollbackFilter;
  service.register({ id, process: pty, filter: new Filter(48, 180) }, service.beginSpawn(id));
  return pty;
});
service.attach('0', 1);
const delays = [], totals = [];
try {
  for (let i = 0; i < 35; i++) {
    await tick();
    const start = performance.now();
    const measureInput = () => tick().then(() => {
      service.write('0', '가');
      assert.equal(service.snapshotSince('0').sequenceEnd, i + 1);
      return performance.now() - start;
    });
    // Alternate whether the input is queued before or behind output callbacks.
    const early = i % 2 ? measureInput() : null;
    for (const pty of terminals.slice(1)) pty.emit(frame);
    const delay = await (early ?? measureInput());
    while (terminals.some((_, j) => service.get(String(j)).outputChunks.length)) await tick();
    if (i >= 5) { delays.push(delay); totals.push(performance.now() - start); }
  }
  for (let i = 1; i < count; i++) assert.equal(service.snapshotSince(String(i)).sequenceEnd, frame.length * 35);
  const stats = values => {
    values.sort((a,b) => a-b);
    return ['p50','p95','max'].map((name,i) => name + '=' + values[[14,28,29][i]].toFixed(2)).join(' ');
  };
  console.log(count, 'sessions, ms to input:', stats(delays), 'ms to drain:', stats(totals));
} finally { service.closeAll(); }
