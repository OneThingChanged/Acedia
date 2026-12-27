import { expect, it } from 'vitest';
import { processChildren, resourceBreakdown, sessionProcesses, terminationTargets } from './resource-processes.mjs';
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
  expect(() => contract.assertInvokeRequest('resource_usage', {})).not.toThrow();
  expect(() => contract.assertInvokeRequest('resource_usage', {summaryOnly: true})).not.toThrow();
  expect(() => contract.assertInvokeRequest('resource_usage', {summaryOnly: 'true'})).toThrow();
  expect(() => contract.assertInvokeRequest('kill_resource_process', request)).not.toThrow();
  expect(() => contract.assertInvokeRequest('kill_resource_process', { ...request, born: undefined })).toThrow();
});

it('counts the server and its tools once without granting terminal kill access', () => {
  const tree = new Map([[10, 0], [101, 10], [102, 101], [103, 102], [110, 10], [111, 110], [112, 10]]
    .map(([pid, ppid]) => [pid, { ppid, born, memoryBytes: 100, cpuPercent: 0.14, privateWorkingSetBytes: 20 }]));
  const report = resourceBreakdown(10, [
    {id:'session', pid:101, serverPid:110},
    {id:'sub', pid:103, serverPid:110},
  ], tree);
  const [parent, sub] = report.sessions;
  expect(parent).toMatchObject({process_count:4, private_working_set_bytes:80, memory_bytes:400, cpu_percent:0.6});
  expect(parent.server_processes.map(p => p.pid)).toEqual([110, 111]);
  expect(sub).toMatchObject({process_count:1, private_working_set_bytes:20, memory_bytes:100});
  expect(report.outside).toMatchObject({process_count:2, private_working_set_bytes:40, memory_bytes:200});
  expect(report.total).toMatchObject({process_count:7, private_working_set_bytes:140, memory_bytes:700, cpu_percent:1});
  expect(terminationTargets(parent, request).map(p => p.pid)).toEqual([102, 101]);
  expect(() => terminationTargets(parent, { ...request, pid:111, tree:false })).toThrow();
});

it('keeps unavailable private RAM unknown and rejects unrelated server PIDs', () => {
  const report = resourceBreakdown(101, [{id:'a',pid:102,serverPid:105}], stats);
  expect(report.sessions[0]).toMatchObject({private_working_set_bytes:null, memory_bytes:100, server_processes:[]});
  expect(report.total).toMatchObject({private_working_set_bytes:null, memory_bytes:250});
});
