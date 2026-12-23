// Installed Claude TUI + loopback mock model, isolated credentials and workspace.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import {createRequire} from 'node:module';
import {spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {TrackedTerminalFilter} from '../electron/services/terminal-stream.mjs';
import {QuestionResponder} from '../electron/services/question-responder.mjs';
import {claudeQuestionFrame} from '../electron/services/claude-question-responder.mjs';
import {ActiveQuestions} from '../electron/services/active-questions.mjs';
import {devElectronEnvironment} from './electron-dev-environment.mjs';
import {StartupAutomation, startupPrompt} from '../electron/services/startup-automation.mjs';
import {firstMessageSession} from '../electron/services/session-first-message.mjs';
import {SessionDeliveries, deliveryComposerReady} from '../electron/services/session-delivery.mjs';
import {SessionReadiness} from '../electron/services/session-readiness.mjs';
import {SessionMessages} from '../electron/services/session-messages.mjs';
import {submitPtyMessage} from '../electron/services/pty-submit.mjs';
const require=createRequire(import.meta.url),pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const cases=[
  {name:'remote-korean',form:{questions:[{header:'표시 기준',multiSelect:false,
    question:"기존 화면을 기준으로 다시 구성하려고 합니다. 비교 페이지에 표시된 세 가지 항목 중 어떤 것을 기준으로 사용할까요?",
    options:[{label:"'첫 번째' 탭",description:'첫 번째 미리보기의 기준을 유지합니다.'},
      {label:"'두 번째 (작업 중)' 탭",description:'새로 작업한 화면으로 진행합니다.'},
      {label:'원본 기준',description:'기존 화면으로 진행합니다.'}]}]},
    answers:[{id:'claude-0',optionIndex:2,text:''}],expected:['원본 기준']},
  {name:'three',form:{questions:[
    {header:'Scope',question:'어느 범위로 구현할까요?',options:[{label:'A+B+C (권장)',description:'세 가지'},{label:'A+B',description:'두 가지'}],multiSelect:false},
    {header:'Period',question:'기간 기본값은?',options:[{label:'7일',description:'최근 일주일'},{label:'30일',description:'최근 한 달'}],multiSelect:false},
    {header:'Backend',question:'백엔드도 변경할까요?',options:[{label:'ComfyUI만',description:'한 화면'},{label:'둘 다',description:'두 화면'}],multiSelect:false},
  ]},answers:[{id:'claude-0',optionIndex:1},{id:'claude-1',optionIndex:null,text:'최근 14일'},{id:'claude-2',optionIndex:0}],expected:['A+B','최근 14일','ComfyUI만']},
  {name:'checkbox',form:{questions:[{header:'Features',question:'Which file kinds?',multiSelect:true,options:[{label:'Images',description:'Image results'},{label:'ZIP',description:'Archives'},{label:'Docs',description:'Documents'}]}]},
    answers:[{id:'claude-0',optionIndex:null,optionIndices:[0,2],text:'추가 항목'}],expected:['Images','Docs','추가 항목']},
  {name:'single',form:{questions:[{header:'Scope',question:'Choose a scope?',multiSelect:false,options:[{label:'One',description:'First'},{label:'Both',description:'Second'}]}]},
    answers:[{id:'claude-0',optionIndex:1}],expected:['Both']},
  {name:'long-korean',form:{questions:[{header:'작업 범위',
    question:"'Generate in Parts'(모델을 부위별로 나눠서 생성)를 앱에도 실제로 되게 만들까요? 지금은 버튼만 있고 준비 중이라 눌리지 않습니다. 기능을 활성화하려면 플러그인을 갱신하고 프로젝트에서 다시 테스트해야 합니다. 부위별 모드를 켜면 몇 가지 선택 항목은 함께 쓸 수 없어서 자동으로 꺼지고, 생성 결과를 확인하려면 검토 과정도 필요합니다.",
    options:[{label:'네, 되게 만들어 주세요',description:'연결 코드 수정 후 다시 설치하고 새 환경에서 동작을 확인합니다.'},
      {label:'만들되 검증은 나중에',description:'코드만 고치고 로컬 빌드까지만 확인합니다.'},
      {label:'지금은 준비 중으로 두기',description:'화면만 유지하고 기능 구현은 나중에 진행합니다.'}],multiSelect:false}]},
    answers:[{id:'claude-0',optionIndex:0}],expected:['네, 되게 만들어 주세요']},
];
async function exercise(root){
  const binary=process.env.ACEDIA_CLAUDE_BINARY;
  assert.ok(binary&&path.isAbsolute(binary),'Set ACEDIA_CLAUDE_BINARY to the installed Claude executable');
  const screen=new TrackedTerminalFilter(45,110),asked=new Set(),answered=new Map();
  const handoff = process.env.ACEDIA_CLAUDE_HANDOFF_FIXTURE === '1';
  const launchEntry = { id:'fixture', aiToolId:'claude', cwd:root, filter:screen, startedAt:Date.now() };
  let phase=0,child,raw='',modelRequests=0,debugTranscript,childExited=false;
  const toolId=()=>`toolu_acedia_question_${phase}`;
  const server=http.createServer(async(request,response)=>{
    let rawBody='';for await(const chunk of request)rawBody+=chunk;
    if(request.url.includes('count_tokens')){response.writeHead(200,{'content-type':'application/json'});response.end('{"input_tokens":100}');return;}
    if(!request.url.startsWith('/v1/messages')){response.writeHead(200,{'content-type':'application/json'});response.end('{}');return;}
    const body=JSON.parse(rawBody);modelRequests++;
    for(const message of body.messages||[])for(const item of Array.isArray(message.content)?message.content:[]){
      if(item.type==='tool_result'&&item.tool_use_id?.startsWith('toolu_acedia_question_'))answered.set(item.tool_use_id,item);
    }
    const ask=!handoff&&!asked.has(phase)&&body.tools?.some(tool=>tool.name==='AskUserQuestion');if(ask)asked.add(phase);
    const block=ask?{type:'tool_use',id:toolId(),name:'AskUserQuestion',input:cases[phase].form}:{type:'text',text:'CLAUDE_QUESTION_FLOW_OK'};
    const message={id:'msg_fixture_'+modelRequests,type:'message',role:'assistant',model:body.model,content:[block],stop_reason:ask?'tool_use':'end_turn',stop_sequence:null,usage:{input_tokens:100,output_tokens:30}};
    if(!body.stream){response.writeHead(200,{'content-type':'application/json'});response.end(JSON.stringify(message));return;}
    response.writeHead(200,{'content-type':'text/event-stream'});
    for(const event of [{type:'message_start',message:{...message,content:[],stop_reason:null}},
      {type:'content_block_start',index:0,content_block:ask?{...block,input:{}}:{type:'text',text:''}},
      {type:'content_block_delta',index:0,delta:ask?{type:'input_json_delta',partial_json:JSON.stringify(cases[phase].form)}:{type:'text_delta',text:block.text}},
      {type:'content_block_stop',index:0},{type:'message_delta',delta:{stop_reason:message.stop_reason,stop_sequence:null},usage:{output_tokens:30}},{type:'message_stop'}])response.write('event: '+event.type+'\ndata: '+JSON.stringify(event)+'\n\n');
    response.end();
  });
  const until=async(predicate,label)=>{for(let n=0;n<200;n++){if(await predicate())return;await pause(75);}throw Error('Native Claude timeout: '+label);};
  try{
    await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
    const home=path.join(root,'home'),config=path.join(home,'.claude');await fs.mkdir(config,{recursive:true});
    await fs.writeFile(path.join(config,'.claude.json'),JSON.stringify({hasCompletedOnboarding:true,theme:'dark'}));
    const settings=path.join(root,'settings.json');await fs.writeFile(settings,JSON.stringify({permissions:{allow:['AskUserQuestion']}}));
    const env={...process.env,HOME:home,USERPROFILE:home,APPDATA:path.join(home,'AppData/Roaming'),LOCALAPPDATA:path.join(home,'AppData/Local'),CLAUDE_CONFIG_DIR:config,TERM:'xterm-256color',ANTHROPIC_API_KEY:'fixture-only',ANTHROPIC_BASE_URL:'http://127.0.0.1:'+server.address().port,CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC:'1',DISABLE_AUTOUPDATER:'1'};
    for(const key of Object.keys(env))if(/TOKEN|API_KEY|AUTH|CODEX|MULTIAGENT|GEMINI/.test(key)&&key!=='ANTHROPIC_API_KEY')delete env[key];
    child=require('node-pty').spawn(binary,['--setting-sources','','--settings',settings,'--model','sonnet'],{cwd:root,env,cols:110,rows:45,useConpty:true});
    child.onExit(()=>{childExited=true;});
    screen.shadow.onData(data=>child.write(data));child.onData(data=>{raw+=data;screen.push(data);});
    launchEntry.process=child;
    if(handoff){
      await until(()=>startupPrompt(launchEntry)?.startupKind==='folder-trust','native parsed Claude trust');
      await pause(300);
      const writes=[],automation=new StartupAutomation({entry:()=>launchEntry,allowedRoot:()=>root,write:(_id,key)=>{writes.push(key);child.write(key);}});
      await until(()=>automation.check('fixture'),'scoped Claude automatic trust');
      assert.deepEqual(writes,['\x1b[B','\r']);assert.equal(automation.check('fixture'),false);
      console.log('NATIVE_CLAUDE_SCOPED_TRUST_ONCE_NO_WINDOW_OK');
    }else{
      await until(()=>screen.viewportText().includes('Yes, I trust this folder'),'isolated workspace trust');
      await pause(800);child.write('\x1b[B');
      await until(()=>/❯\s+Yes, I trust this folder/.test(screen.viewportText()),'fixture trust selection');child.write('\r');
    }
    await until(()=>screen.viewportText().includes('Detected a custom API key'),'fixture key confirmation');
    await pause(500);child.write('\x1b[A');
    await until(()=>/❯\s+Yes/.test(screen.viewportText()),'fixture key selection');child.write('\r');
    await until(()=>screen.viewportText().includes('auto mode on'),'fixture composer');
    if(handoff){
      await until(()=>deliveryComposerReady(launchEntry),'native empty Claude composer');
      const monitor=new ActiveQuestions(),parentEntry={};let sessionId,transcriptPath;
      const context=id=>id==='parent'?{entry:parentEntry,name:'한글 검증',projectName:'Fixture'}:{entry:launchEntry,conversationId:sessionId||null,state:'WAIT',reason:'ready'};
      const read=async()=>{
        if(!modelRequests)return null;
        const files=(await fs.readdir(config,{recursive:true})).filter(file=>/[0-9a-f-]{36}\.jsonl$/i.test(file)&&!file.includes('subagents'));
        if(!files.length)return null;assert.equal(files.length,1);
        transcriptPath=path.join(config,files[0]);debugTranscript=transcriptPath;sessionId=path.basename(transcriptPath,'.jsonl');
        return monitor.read({id:'fixture',tool:'claude',root:config,transcriptPath,sessionId});
      };
      const freshRead=()=>firstMessageSession({entry:launchEntry,agent:{id:'fixture'},conversationId:sessionId});
      let submits=0;
      const deliveries=new SessionDeliveries({file:path.join(root,'delivery.json'),context,read,freshRead,ready:t=>deliveryComposerReady(t.entry),
        submit:async(_id,entry,message,isCurrent)=>{submits++;entry.firstMessageSubmitted=true;return submitPtyMessage({ptyProcess:child,message,isCurrent});}});
      const ready=new SessionReadiness({context,read,freshRead,ready:deliveries.ready});
      const messages=new SessionMessages({file:path.join(root,'inbox.json'),sessionFor:id=>({id,aiToolId:'claude'}),context,
        prepare:(id,{waitMs,context:pinned})=>ready.waitForReady(id,waitMs,pinned),
        notify:(agentId,body)=>deliveries.handle({action:'send',agentId,body,freshSession:true,mailboxNotification:true}),
        receipt:(agentId,requestKey)=>deliveries.handle({action:'delivery',agentId,body:{requestKey,waitMs:0}})});
      const status=await ready.handle({sessionId:'fixture'});assert.equal(status.firstMessageReady,true);assert.equal(status.conversationId,null);
      const body={sessionId:'fixture',requestKey:'native-first',message:'한글 첫 지시 → 내용 보존\n격리 CLI 테스트',waitMs:0};
      const sent=await messages.handle({action:'message-send',agentId:'parent',body});
      await until(async()=>{const result=await read();deliveries.observe('fixture',launchEntry,result);return deliveries.list('parent')[0]?.status==='started';},'native Claude exact user/assistant receipt');
      assert.ok((await fs.readFile(transcriptPath,'utf8')).includes(' From: Fixture / session parent | Acedia session message '));
      assert.equal(deliveries.list('parent')[0].notificationFrom,'Fixture / 한글 검증');
      const inbox=await messages.handle({action:'message-receive',agentId:'fixture',body:{messageId:sent.messageId}});assert.equal(inbox.messages[0].message,body.message);
      await messages.handle({action:'message-send',agentId:'parent',body});assert.equal(submits,1);
      assert.ok(deliveries.list('parent')[0].turnId);assert.equal(deliveries.list('parent')[0].conversationId,sessionId);
      deliveries.dispose();console.log('NATIVE_CLAUDE_FIRST_MESSAGE_UTF8_EXACT_TURN_AND_NO_REPLAY_OK');return;
    }
    const monitor=new ActiveQuestions(),entry={aiToolId:'claude',process:child};let transcriptPath,sessionId;
    const current=()=>monitor.read({id:'fixture',tool:'claude',root:config,transcriptPath,sessionId});
    const responder=new QuestionResponder({entry:()=>entry,current,snapshot:()=>screen.viewportText()});
    for(phase=0;phase<cases.length;phase++){
      if(cases[phase].name==='long-korean') { child.resize(76, 24); screen.resize(76, 24); }
      child.write(`Ask fixture questions ${phase}.`);await pause(300);child.write('\r');
      await until(()=>!!claudeQuestionFrame(screen.viewportText()),cases[phase].name+' form');
      const transcripts=(await fs.readdir(config,{recursive:true})).filter(file=>/[0-9a-f-]{36}\.jsonl$/i.test(file));
      assert.equal(transcripts.length,1,'Unexpected user or peer transcript in fixture');
      transcriptPath=path.join(config,transcripts[0]);debugTranscript=transcriptPath;sessionId=path.basename(transcriptPath,'.jsonl');
      await until(async()=>(await current())?.question?.id===toolId(),'transcript call identity');
      const request={sessionId,questionId:toolId(),answers:cases[phase].answers};
      assert.deepEqual(await responder.answer('fixture',request),{status:'sent'});
      await until(()=>answered.has(toolId()),cases[phase].name+' tool result');
      const result=JSON.stringify(answered.get(toolId()));
      for(const expected of cases[phase].expected)assert.ok(result.includes(expected),'Missing native Claude answer: '+expected);
      await until(async()=>(await current())?.question===null,'native question cleared');
      assert.deepEqual(await responder.answer('fixture',request),{status:'sent'});
      await until(()=>screen.viewportText().includes('auto mode on')&&!claudeQuestionFrame(screen.viewportText()),'resumed composer');
      console.log('NATIVE_CLAUDE_CHAT_ANSWER_AND_RESUME_OK '+JSON.stringify({case:cases[phase].name,fields:cases[phase].answers.length}));
    }
  }catch(error){
    const directory=path.resolve(import.meta.dirname,'../../output/claude-question-cli-smoke');await fs.mkdir(directory,{recursive:true});
    await fs.writeFile(path.join(directory,'screen.txt'),screen.viewportText());await fs.writeFile(path.join(directory,'raw.txt'),raw);
    if(debugTranscript)await fs.copyFile(debugTranscript,path.join(directory,'transcript.jsonl'));throw error;
  }finally{
    if(child&&!childExited&&deliveryComposerReady(launchEntry)){
      await submitPtyMessage({ptyProcess:child,message:'/exit'}).catch(()=>{});
      for(let i=0;i<20&&!childExited;i++)await pause(100);
    }
    if(child&&!childExited){child.write('\x03');await pause(200);if(!childExited)child.write('\x03');await pause(300);if(!childExited)try{child.kill();}catch{}}
    screen.dispose();server.closeAllConnections();await new Promise(resolve=>server.close(resolve));
  }
}
if(process.versions.electron){
  const {app}=require('electron'),root=process.argv[2];app.setPath('userData',path.join(root,'electron'));
  void app.whenReady().then(async()=>{try{await exercise(root);app.exit(0);}catch(error){console.error(error);app.exit(1);}});
}else{
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'acedia-claude-question-cli-'));
  try{
    const env=devElectronEnvironment(process.env);delete env.ELECTRON_RUN_AS_NODE;
    await new Promise((resolve,reject)=>{const child=spawn(require('electron'),[fileURLToPath(import.meta.url),root],{env,windowsHide:true,stdio:'inherit'});
      const timer=setTimeout(()=>child.kill(),90000);child.once('error',reject);child.once('exit',code=>{clearTimeout(timer);code===0?resolve():reject(Error('Claude question smoke failed: '+code));});});
  }finally{assert.equal(path.dirname(root),path.resolve(os.tmpdir()));assert.ok(path.basename(root).startsWith('acedia-claude-question-cli-'));await fs.rm(root,{recursive:true,maxRetries:5,retryDelay:100});}
}
