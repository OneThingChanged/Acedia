import { expect, it } from 'vitest';
import { parseProcessCounters, windowsProcessStats } from './windows-process-stats.mjs';

function sample() {
  // Different field order and offsets from a typical Windows host.
  const object = 104;
  const counters = [[1478,8,8], [186,8,16], [1410,4,24], [784,4,28], [684,8,32], [6,8,40]];
  const definitions = 64 + counters.length * 40;
  const instance = object + definitions;
  const block = instance + 40;
  const data = Buffer.alloc(block + 48);
  const u32 = (offset, n) => data.writeUInt32LE(n, offset);
  data.write('PERF', 0, 'utf16le');
  u32(8,1); u32(20,data.length); u32(24,object); u32(28,1);
  u32(object,data.length-object); u32(object+4,definitions); u32(object+8,64); u32(object+12,230);
  u32(object+32,counters.length); u32(object+40,1); data.writeBigUInt64LE(10000000n,object+56);
  counters.forEach(([id,size,offset], index) => {
    const pos = object + 64 + index * 40;
    u32(pos,40); u32(pos+4,id); u32(pos+32,size); u32(pos+36,offset);
  });
  u32(instance,40); u32(instance+16,24); u32(instance+20,6);
  data.write('도구', instance+24, 'utf16le');
  u32(block,48);
  data.writeBigUInt64LE(0n,block+8);
  data.writeBigUInt64LE(10n * 1024n ** 3n,block+16);
  u32(block+24,100); u32(block+28,process.pid);
  data.writeBigUInt64LE(134427869310912725n,block+32);
  data.writeBigUInt64LE(123456789n,block+40);
  return data;
}

it('preserves zero RAM, 64-bit commit, CPU ticks, PID and exact FILETIME', async () => {
  expect(await windowsProcessStats(async () => ({data:sample()}))).toEqual([{
    pid:process.pid, ppid:100, name:'도구', born:'134427869310912725',
    cpuTime:123456789, privateWorkingSetBytes:0, memoryBytes:10 * 1024 ** 3,
  }]);
});

it('rejects truncated data and missing private counters, falling back to commit only', async () => {
  expect(() => parseProcessCounters(sample().subarray(0,105))).toThrow();
  const data = sample();
  data.writeUInt32LE(180,104+64+4); // Shared working set is not a private working set.
  expect(() => parseProcessCounters(data)).toThrow();
  const fallback = Buffer.from(JSON.stringify({ ProcessId:77, PrivatePageCount:300, Born:'134427869310912720' }));
  const responses = [data, fallback];
  expect(await windowsProcessStats(async () => ({data:responses.shift()}))).toMatchObject([
    {pid:77, privateWorkingSetBytes:null, memoryBytes:300},
  ]);
  expect(await windowsProcessStats(async () => { throw Error('unavailable'); })).toEqual([]);
});
