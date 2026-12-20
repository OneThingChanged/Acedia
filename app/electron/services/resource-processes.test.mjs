import { expect, it } from 'vitest';
import { processChildren, sessionProcesses, terminationTargets } from './resource-processes.mjs';
import contract from '../ipc-contract.cjs';

const born = '134422167947563950';
const stats = new Map([[101, 0], [102, 101], [103, 102], [104, 101], [105, 104], [106, 101]].map(([pid, ppid]) =>
  [pid, { ppid, born: pid === 106 ? '134422167947563940' : born, name: 'tool', memoryBytes: 50, cpuPercent: 2 }]));
const processes = sessionProcesses(101, stats, processChildren(stats), new Set([101, 104]));
const session = { id: 'session', pid: 101, processes };
const request = { id: session.id, pid: 101, born, rootBorn: born, tree: true };

it('excludes other session trees and children of a previous PID owner', () => {
  expect(processes.map(p => [p.pid, p.depth])).toEqual([[101,0],[102,1],[103,2]]);
});
it('terminates children first for sessions and targets one PID for a process', () => {
  expect(terminationTargets(session, request).map(p => p.pid)).toEqual([103,102,101]);
  expect(terminationTargets(session, { ...request, pid: 102, tree: false }).map(p => p.pid)).toEqual([102]);
});
it.each([{ id: 'another' }, { pid: 102 }, { tree: false }, { pid: 104, tree: false },
  { rootBorn: '134422167947563960' }, { born: '134422167947563960', pid: 102, tree: false }])('rejects changed identity or scope %o', change => {
  expect(() => terminationTargets(session, { ...request, ...change })).toThrow();
});
it('checks IPC identity fields', () => {
  expect(() => contract.assertInvokeRequest('kill_resource_process', request)).not.toThrow();
  expect(() => contract.assertInvokeRequest('kill_resource_process', { ...request, born: undefined })).toThrow();
});
