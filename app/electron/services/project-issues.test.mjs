import { it, expect, vi, afterEach } from 'vitest';
import { ProjectIssues } from './project-issues.mjs';
import { CodexNativeHandoff } from './codex-native-handoff.mjs';

let issues;
afterEach(() => issues?.close());
const projectId = 'project';
const ticket = { title:'Build', criteria:'Pass tests', assignee:'dev', reviewer:'qa' };
function setup() {
  const send = vi.fn();
  const channel = { threadId:'thread', goal: vi.fn() };
  issues = new ProjectIssues({
    file: ':memory:', send, channel: () => ({ channel, threadId:'thread' }),
    catalog: () => ({
      projects:[{ id:projectId },{ id:'other' }],
      agents:['lead','dev','qa','extra'].map(id => ({ id, projectId:id === 'extra' ? 'other' : projectId, aiToolId:'codex' })),
    }),
  });
  const call = (op, body = {}, agentId = 'lead') => issues.handle({ agentId, operator:!agentId, body:{ projectId, ...body, op } });
  const enable = () => call('enable',{enabled:true},null);
  return { call, enable, send, channel };
}
it('isolates project boards, rejects self-review and retains issues when disabled', async () => {
  const { call, enable } = setup();
  await expect(call('create',ticket)).rejects.toThrow();
  await expect(call('enable',{enabled:true})).rejects.toThrow();
  await enable();
  await expect(call('list',{},'extra')).rejects.toThrow();
  await expect(call('create',{...ticket,reviewer:'dev'})).rejects.toThrow();
  await expect(call('create',{...ticket,assignee:'extra'})).rejects.toThrow();
  await call('create',ticket);
  await call('enable',{enabled:false},null);
  expect((await call('list')).items).toHaveLength(0);
  await enable();
  expect((await call('list')).items).toHaveLength(1);
});
it('guards versions, dispatches by stable key and unlocks dependencies after review only', async () => {
  const { call, enable, send } = setup();
  await enable();
  const {id,version} = await call('create',ticket);
  const next = await call('create',{...ticket, dependsOn:[id]});
  await expect(call('claim',next,'dev')).rejects.toThrow();
  await call('dispatch',{id,version});
  expect(send).toHaveBeenCalledWith('lead',expect.objectContaining({sessionId:'dev',requestKey:'issue-1-1'}));
  await call('claim',{id,version},'dev');
  await expect(call('submit',{id,version,note:'stale'},'dev')).rejects.toThrow();
  await call('block',{id,version:2,note:'dependency'},'dev');
  await call('claim',{id,version:3},'dev');
  await call('submit',{id,version:4,note:'tests'},'dev');
  await expect(call('review',{id,version:5,approve:true},'dev')).rejects.toThrow();
  await call('review',{id,version:5,approve:false,note:'retry'},'qa');
  expect((await call('get',next)).state).toBe('waiting');
  await call('claim',{id,version:6},'dev');
  await call('submit',{id,version:7,note:'verified'},'dev');
  await call('review',{id,version:8,approve:true},'qa');
  expect((await call('get',next)).state).toBe('ready');
  expect((await call('get',{id})).history).toHaveLength(9);
});
it('allows one session to claim a shared item', async () => {
  const {call,enable} = setup();
  await enable();
  const issue = await call('create',{...ticket,assignee:null});
  const attempts = await Promise.allSettled(['dev','lead'].map(id=>call('claim',issue,id)));
  expect(attempts.map(a=>a.status)).toEqual(['fulfilled','rejected']);
});
it('requires operator intent for Goals, protects unrelated goals and separates review', async () => {
  const {call,enable,channel} = setup();
  await enable();
  const item = await call('create',ticket);
  await call('claim',item,'dev');
  const {objective} = await call('get',item);
  const start = {id:item.id,version:2,control:'start'};
  await expect(call('goal',start,'dev')).rejects.toThrow();
  channel.goal.mockResolvedValueOnce({objective:'unrelated'});
  await expect(call('goal',start,null)).rejects.toThrow();
  channel.goal.mockResolvedValueOnce(null).mockResolvedValueOnce({objective,status:'active'});
  expect(await call('goal',start,null)).toEqual({status:'active'});
  channel.goal.mockResolvedValueOnce({objective,status:'complete'});
  expect(await call('goal',{...start,version:3,control:'get'},null)).toEqual({status:'complete'});
  expect((await call('get',item)).state).toBe('working');
});
it('routes goal RPC replies only to the owning native request', async () => {
  const send = vi.fn();
  const bridge = new CodexNativeHandoff(send);
  bridge.bind({id:'thread'});
  const read = bridge.goal('thread');
  const req = send.mock.calls[0][0];
  expect(req.method).toBe('thread/goal/get');
  expect(bridge.inbound({id:req.id,result:{goal:null}})).toBe(true);
  expect(await read).toBeNull();
  const pending = bridge.goal('thread',{status:'paused'});
  expect(send.mock.calls[1][0].params).toEqual({threadId:'thread',origin:'user',status:'paused'});
  bridge.close();
  await expect(pending).rejects.toThrow();
});
