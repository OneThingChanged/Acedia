import { mkdtempSync, unlinkSync, rmdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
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

it('deduplicates a retry by creator and key and rejects changed payloads', async () => {
  const {call,enable} = setup();
  await enable();
  const body = {...ticket,requestKey:'stable'};
  const repeats = await Promise.all(Array.from({length:100},()=>call('create',body)));
  expect(new Set(repeats.map(i=>i.id)).size).toBe(1);
  await expect(call('create',{...body,title:'changed'})).rejects.toMatchObject({statusCode:409});
  expect((await call('list')).total).toBe(1);
});
it('limits independent work, session concurrency, Windows path conflicts and builds', async () => {
  const {call,enable} = setup();
  await enable();
  const job = opts=>call('create',{...ticket,assignee:null,...opts});
  const first = await job({paths:['Assets\\Scripts'],build:true});
  const same = await job({paths:['assets/scripts/Unit.cs']});
  const build = await job({build:true});
  const other = await job({paths:['Assets/Scripts2']});
  await expect(job({paths:['../escape']})).rejects.toThrow();
  await call('claim',first,'dev');
  await expect(call('claim',same,'lead')).rejects.toThrow(/경로/);
  await expect(call('claim',build,'lead')).rejects.toThrow(/Unity/);
  await expect(call('claim',other,'dev')).rejects.toThrow(/세션/);
  await call('limits',{maxParallel:1,auto:false,workers:[]},null);
  await expect(call('claim',other,'lead')).rejects.toThrow(/한도/);
  await call('limits',{maxParallel:2,auto:false,workers:[]},null);
  await call('claim',other,'lead');
  await call('submit',{id:first.id,version:2,note:'done'},'dev');
  await call('claim',build,'dev');
});
it('reserves only idle workers, retains uncertain reservations and requires operator recovery',async()=>{
  const {call,enable,send} = setup();
  await enable();
  const entry = {};
  issues.live = ()=>entry;
  issues.inspect = vi.fn(async()=>({ready:true}));
  issues.load = ()=> 'high CPU';
  await call('limits',{maxParallel:1,auto:true,workers:['dev']},null);
  const job = await call('create',{...ticket,assignee:null,autoDispatch:true,requestKey:'auto1'});
  await issues.tick(1000);
  expect(issues.inspect).not.toHaveBeenCalled();
  issues.load = ()=>'';
  issues.inspect.mockResolvedValueOnce({ready:false});
  await issues.tick(16000);
  expect(send).not.toHaveBeenCalled();
  send.mockRejectedValueOnce(Error('unknown delivery'));
  await expect(issues.tick(31000)).rejects.toThrow('unknown delivery');
  await issues.tick(46000);
  const current = await call('get',job);
  expect(current).toMatchObject({state:'reserved',assignee:'dev'});
  expect(send).toHaveBeenCalledTimes(1);
  await expect(call('release',{...current,confirmStopped:true},'dev')).rejects.toThrow();
  await expect(call('release',current,null)).rejects.toThrow();
  await call('release',{...current,confirmStopped:true},null);
  const released = await call('get',job);
  expect(released.state).toBe('blocked');
  await expect(call('claim',released,'dev')).rejects.toThrow(/재배정/);
  await expect(call('assign',{...released,assignee:'dev'},'lead')).rejects.toThrow(/재배정/);
  const resumed = await call('assign',{...released,assignee:'dev'},null);
  expect((await call('claim',resumed,'dev')).state).toBe('working');
});
it('picks priority first and advances after submission without double dispatch',async()=>{
  const {call,enable,send} = setup();
  await enable();
  const entry = {};
  issues.live = ()=>entry;
  issues.inspect = async()=>({ready:true});
  issues.load = ()=>'';
  await call('limits',{maxParallel:1,auto:true,workers:['dev']},null);
  const create = priority=>call('create',{...ticket,autoDispatch:true,requestKey:priority,priority});
  const low = await create('low'), urgent = await create('urgent');
  await Promise.all([issues.tick(1),issues.tick(2)]);
  expect(send).toHaveBeenCalledTimes(1);
  const reserved = await call('get',urgent);
  expect(reserved.state).toBe('reserved');
  const working = await call('claim',reserved,'dev');
  await issues.tick(16000);
  expect(send).toHaveBeenCalledTimes(1);
  await call('submit',{...working,note:'verified'},'dev');
  await issues.tick(32000);
  expect((await call('get',low)).state).toBe('reserved');
  expect(send).toHaveBeenCalledTimes(2);
});
it('rejects stale writes even after a second SQLite connection commits', async()=>{
  const dir = mkdtempSync(join(tmpdir(),'acedia-issue-test-'));
  const file = join(dir,'test.sqlite');
  const {call,enable} = setup();
  issues.file = file;
  const second = new ProjectIssues({file,catalog:issues.catalog});
  try {
    await enable();
    const job = await call('create',ticket);
    await second.handle({agentId:'dev',body:{op:'claim',id:job.id,version:1}});
    expect(()=>issues.save(projectId,{...job,state:'working'},'lead','claim','stale')).toThrow(/버전/);
    expect((await call('get',job)).history).toHaveLength(2);
    issues.close(); second.close();
    issues = new ProjectIssues({file,catalog:issues.catalog});
    const other = await call('create',ticket);
    await expect(call('claim',other,'dev')).rejects.toThrow(/세션/);
  } finally {
    issues.close(); second.close(); unlinkSync(file); rmdirSync(dir);
  }
});

it('shows managed projects in the operator picker without exposing issue contents', async () => {
  const { call, enable } = setup();
  await enable();
  const projects = () => call('projects',{ownerId:'extra'},null);
  expect(await projects()).toMatchObject({ selected:'other', projects:[{id:'project',enabled:true},{id:'other',enabled:false}] });
  await call('enable',{enabled:false},null);
  expect((await projects()).projects.every(p=>!p.enabled)).toBe(true);
  await expect(call('projects')).rejects.toThrow();
});
