import { it, expect, vi } from 'vitest';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ExternalMailbox } from './external-mailbox.mjs';
import { SessionMessages } from './session-messages.mjs';

function call(config, name, args = {}, method = 'tools/call') {
  return new Promise((resolve,reject) => {
    const child = spawn(process.execPath,config.args,{ windowsHide:true,env:{...config.env,SystemRoot:process.env.SystemRoot || ''} });
    let stdout = '';
    child.stdout.on('data', bytes => stdout += bytes);
    child.on('error',reject);
    child.on('exit', () => {
      try {
        const {result} = JSON.parse(stdout);
        resolve(method === 'tools/call' ? {error:result.isError, ...JSON.parse(result.content[0].text)} : result);
      } catch (e) { reject(e); }
    });
    child.stdin.end(JSON.stringify({jsonrpc:'2.0',id:1,method,params:{name,arguments:args}})+'\n');
  });
}

it('pairs a local Desktop stdio client, delivers UTF-8 both ways and revokes its project access', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(),'mail-'));
  const agents = [{id:'local',name:'Local',projectId:'p',aiToolId:'codex'},
    {id:'foreign',name:'Other',projectId:'other',aiToolId:'claude'},
    {id:'remote',projectId:'p',aiToolId:'claude',sshHostId:'ssh'}];
  const options = { file:path.join(dir,'clients.json'), script:fileURLToPath(new URL('./desktop-mail-mcp.mjs',import.meta.url)),
    catalog:()=>({agents,projects:[{id:'p',name:'Test'}]}),active:()=>true,messages:()=>messages };
  let registry = new ExternalMailbox(options);
  const notify = vi.fn(async () => ({status:'started'}));
  const entry = {aiToolId:'codex'};
  const messages = new SessionMessages({ file:path.join(dir,'messages.json'), notify,
    sessionFor:id=>registry.lookup(id) || agents.find(a=>a.id===id),
    context:id=>id==='local'?{entry,conversationId:'thread'}:registry.lookup(id) });
  try {
    const data = await registry.manage({action:'register',projectId:'p',name:'Desk'});
    const config = Object.values(data.config.mcpServers)[0];
    const id = data.connections[0].id;
    expect(fs.readFileSync(options.file,'utf8')).not.toContain(config.env.ACEDIA_MAIL_TOKEN);
    expect((await registry.manage({action:'list'})).config).toBeUndefined();
    expect((await call(config,'',{},'tools/list')).tools).toHaveLength(7);
    const list = await call(config,'acedia_sessions_list');
    expect(list.sessions.map(s=>s.id)).toEqual(['local']);
    const send = 'acedia_session_message_send', receive = 'acedia_session_message_receive';
    const req = {sessionId:'local',message:'테스트 요청 🌊',requestKey:'request-1'};
    for (const extra of [{sessionId:'foreign'},{sessionId:'remote'},{messageFile:'private'},{startIfOffline:true},{agentId:'local'}])
      expect((await call(config,send,{...req,...extra})).error).toBeTruthy();
    expect(notify).not.toHaveBeenCalled();
    const first = await call(config,send,req);
    expect(first).toMatchObject({sourceId:id,targetId:'local',saved:true,status:'started'});
    expect((await call(config,send,req)).messageId).toBe(first.messageId);
    expect(notify).toHaveBeenCalledTimes(1);
    const received = await messages.receive('local',{messageId:first.messageId});
    expect(received.messages[0].message).toBe(req.message);
    const body = {sessionId:id,replyTo:first.messageId,message:'답장 완료',requestKey:'reply-1',notify:true};
    await expect(messages.send('foreign',body)).rejects.toThrow('restricted');
    const reply = await messages.send('local',body);
    expect(reply.delivery.status).toBe('inbox');
    expect(notify).toHaveBeenCalledTimes(1);
    registry.close();
    registry = new ExternalMailbox(options);
    await registry.start();
    expect((await call(config,receive)).messages[0]).toMatchObject({message:body.message,replyTo:first.messageId});
    expect((await call(config,receive)).messages).toEqual([]);
    expect((await call(config,receive,{direction:'outbox'})).messages[0].readAt).toBeTruthy();
    messages.prepare = async () => ({ready:false,reason:'turn-working'});
    const queued = await call(config,send,{...req,requestKey:'queued'});
    expect(queued.status).toBe('queued');
    const listQueue = await call(config, 'acedia_session_queue_list', {sessionId:'local'});
    expect(listQueue.messages[0]).toMatchObject({messageId:queued.messageId, reason:'turn-working'});
    expect((await call(config, 'acedia_session_queue_cancel', {messageId:first.messageId})).error).toBeTruthy();
    agents[0].projectId = 'other';
    await messages.wake('local',[0]);
    expect(messages.findRecord(queued.messageId).delivery.reason).toBe('external-access-changed');
    agents[0].projectId = 'p';
    const pending = await call(config,send,{...req,requestKey:'pending'});
    await registry.manage({action:'register',projectId:'p',name:'Second'});
    await registry.manage({action:'revoke',id});
    expect((await call(config,receive)).error).toBeTruthy();
    await messages.wake('local',[0]);
    expect(messages.findRecord(pending.messageId).delivery.reason).toBe('sender-removed');
    expect(notify).toHaveBeenCalledTimes(1);
  } finally {
    registry.close(); messages.close();
    fs.rmSync(dir,{recursive:true});
  }
},30000);
