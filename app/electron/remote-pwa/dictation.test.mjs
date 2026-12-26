import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { afterEach, expect, it, vi } from 'vitest';
import { createDictation } from './dictation.js';
import { mountVoicePanel } from './voice-panel.js';
import { correctTerms, encodePCM, speechSegments, voiceRecipient } from './speech-segments.js';

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function setup(mode='base',limitSeconds) {
  vi.useFakeTimers();
  const stop=vi.fn(), status=vi.fn(), insert=vi.fn();
  const getUserMedia=vi.fn(async()=>({getTracks:()=>[{stop}]}));
  let node, worker;
  vi.stubGlobal('window',Object.assign(new EventTarget(),{isSecureContext:true}));
  vi.stubGlobal('document',Object.assign(new EventTarget(),{baseURI:'https://example.test/'}));
  vi.stubGlobal('navigator',{mediaDevices:{getUserMedia}});
  vi.stubGlobal('AudioContext',class {
    sampleRate=16000;
    audioWorklet={addModule:vi.fn()};
    async resume() {}
    async close() {}
    createMediaStreamSource() { return {connect(){}}; }
  });
  vi.stubGlobal('AudioWorkletNode',class {
    constructor(){ node=this; }
    port={postMessage:()=>Promise.resolve().then(()=>this.port.onmessage?.({data:null}))};
    connect(){}
    disconnect(){}
  });
  vi.stubGlobal('Worker',class {
    constructor(){ worker=this; }
    postMessage=vi.fn();
    terminate=vi.fn();
  });
  const transcribe=vi.fn(async()=>({text:'유니티 테스트'}));
  const mic=createDictation('/pwa/voice/dictation-worker.js',status,insert,{settings:()=>({mode}),limitSeconds,transcribe});
  function feed(n,value=.1) {
    for (let i=0;i<n;i++) node.port.onmessage({data:new Float32Array(320).fill(value)});
  }
  return {mic,status,insert,stop,getUserMedia,transcribe,feed,get worker(){return worker;}};
}
const tick=()=>vi.advanceTimersByTimeAsync(0);

it.each([false,true])('leaves composer shortcuts alone and records via the mic button (remote=%s)',async remote=>{
  const {getUserMedia,stop}=setup();
  const input=new EventTarget(), button={setAttribute:vi.fn()};
  const root={classList:{add:vi.fn()},querySelector:()=>({}),replaceChildren:vi.fn()};
  const panel=mountVoicePanel({remote,input,button,root,workerUrl:'/voice/dictation-worker.js',
    changed:vi.fn(),peers:async()=>[],insert:vi.fn(),transcribe:vi.fn()});
  try {
    for (const shiftKey of [false,true]) {
      const event=Object.assign(new Event('keydown',{cancelable:true}),{code:'KeyV',altKey:true,shiftKey});
      expect(input.dispatchEvent(event)).toBe(true);
    }
    expect(getUserMedia).not.toHaveBeenCalled();
    expect(button.title+root.innerHTML).not.toContain('Alt+');
    panel.toggle();
    await tick();
    expect(getUserMedia).toHaveBeenCalledOnce();
    expect(panel.busy).toBe(true);
    panel.cancel();
    expect(stop).toHaveBeenCalledOnce();
  } finally { panel.destroy(); }
});

it('ignores impulse noise, streams completed phrases and only inserts once after the final flush',async()=>{
  const {mic,status,insert,stop,transcribe,feed}=setup();
  await mic.toggle();
  feed(1); feed(36,0);
  expect(transcribe).not.toHaveBeenCalled();
  feed(10); feed(34,0);
  await tick();
  expect(status).toHaveBeenLastCalledWith('recording',expect.any(String),'Unity 테스트',expect.any(Number));
  expect(insert).not.toHaveBeenCalled();
  feed(6); mic.stop(); await tick();
  expect(transcribe).toHaveBeenCalledTimes(2);
  expect(transcribe.mock.calls[1][0]).toMatchObject({model:'base',pcm:expect.any(String)});
  expect(insert.mock.calls).toEqual([['Unity 테스트 Unity 테스트']]);
  expect(stop).toHaveBeenCalledOnce();
  expect(mic.busy).toBe(false);
});

it('preserves the failed segment, allows retry without re-recording, and never repeats prior text',async()=>{
  const {mic,status,insert,stop,transcribe,feed}=setup('small');
  transcribe.mockResolvedValueOnce({text:'첫 문장'}).mockRejectedValueOnce(Error('offline'));
  await mic.toggle();
  feed(10); feed(34,0); feed(10); feed(34,0);
  await tick();
  expect(status).toHaveBeenLastCalledWith('failed','offline','첫 문장',expect.any(Number));
  expect(stop).toHaveBeenCalledOnce();
  mic.retry(); await tick();
  expect(transcribe.mock.calls[2][0]).toEqual(transcribe.mock.calls[1][0]);
  expect(transcribe.mock.calls[2][0].model).toBe('small');
  expect(insert.mock.calls).toEqual([['첫 문장 Unity 테스트']]);
});

it('can take just the successful phrases',async()=>{
  const {mic,insert,transcribe,feed}=setup();
  transcribe.mockResolvedValueOnce({text:'첫 문장'}).mockRejectedValueOnce(Error('offline'));
  await mic.toggle();
  feed(10); feed(34,0); feed(10); mic.stop(); await tick();
  mic.partial();
  expect(insert.mock.calls).toEqual([['첫 문장']]);
  expect(mic.busy).toBe(false);
});

it('uses the device worker exclusively, reuses it briefly, and discards a late reply',async()=>{
  const env=setup('device');
  const {mic,insert,stop,transcribe,feed}=env;
  await mic.toggle();
  feed(10); mic.stop(); await tick();
  const {worker}=env;
  worker.onmessage({data:{ready:true}});
  worker.onmessage({data:{text:'완료'}});
  await tick();
  await mic.toggle();
  feed(10); mic.stop(); await tick();
  expect(stop).toHaveBeenCalledTimes(2);
  expect(worker.postMessage).toHaveBeenCalledTimes(2);
  expect(transcribe).not.toHaveBeenCalled();
  mic.cancel();
  expect(worker.terminate).toHaveBeenCalledOnce();
  worker.onmessage({data:{text:'취소됨'}});
  expect(insert.mock.calls).toEqual([['완료']]);
});

it('automatically stops at five minutes and skips silent recordings',async()=>{
  const {mic,stop,transcribe,insert}=setup();
  await mic.toggle();
  await vi.advanceTimersByTimeAsync(299999);
  expect(stop).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(2);
  expect(stop).toHaveBeenCalledOnce();
  expect(mic.busy).toBe(false);
  expect(transcribe).not.toHaveBeenCalled();
  expect(insert).not.toHaveBeenCalled();
});

it('does not insert late PC results when hidden',async()=>{
  const {mic,insert,transcribe,feed}=setup();
  let reply;
  transcribe.mockImplementationOnce(()=>new Promise(resolve=>{reply=resolve;}));
  await mic.toggle();
  feed(10); feed(34,0);
  document.hidden=true;
  document.dispatchEvent(new Event('visibilitychange'));
  reply({text:'늦은 결과'}); await tick();
  expect(insert).not.toHaveBeenCalled();
  expect(mic.busy).toBe(false);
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

it('bounds long speech, pads a short tail and encodes signed little-endian PCM',()=>{
  const parts=[];
  const vad=speechSegments(samples=>parts.push(samples));
  for(let i=0;i<701;i++) vad.frame(new Float32Array(320).fill(.02));
  vad.finish();
  expect(parts.map(p=>p.length)).toEqual([224000,1920]);
  expect(Buffer.from(encodePCM([-1,0,1]),'base64').toString('hex')).toBe('00800000ff7f');
});

it('applies literal glossary entries once, with longer terms first and Korean word boundaries',()=>{
  expect(correctTerms('언리얼 엔진과 유니티에서 커뮤니티 코덱스 C++','C++=씨플플\n코덱스=유니티')).toBe('Unreal Engine과 Unity에서 커뮤니티 유니티 씨플플');
});

it('offers only one exact recipient and keeps ambiguous or unrelated text local',()=>{
  const agent={id:'a',name:'PI_유니티개발'};
  const phrase='피아이 유니티 개발 세션한테 전투 검토 부탁해 전달해 줘.';
  expect(voiceRecipient(phrase,[agent])).toEqual({...agent,message:'전투 검토 부탁해'});
  expect(voiceRecipient(phrase,[agent,{id:'b',name:'PI Unity 개발'}])).toBeNull();
  expect(voiceRecipient('개발한테 테스트',[agent])).toBeNull();
  expect(voiceRecipient('PI 유니티 개발 테스트',[agent])).toBeNull();
});

it('captures 20ms worklet frames without audio feedback, and flushes the short tail on stop',()=>{
  let Capture;
  const frames=[];
  runInNewContext(readFileSync(new URL('./voice-capture.js',import.meta.url),'utf8'),{
    AudioWorkletProcessor:class { port={postMessage:data=>frames.push(data)}; },
    registerProcessor:(name,processor)=>{expect(name).toBe('acedia-voice'); Capture=processor;},
  });
  const capture=new Capture();
  const output=new Float32Array(128);
  for (let i=0;i<3;i++) capture.process([[new Float32Array(128).fill(.25)]],[[output]]);
  capture.port.onmessage({data:'finish'});
  expect(frames.length).toBe(3);
  expect(frames[0].length).toBe(320);
  expect(frames[1][63]).toBe(.25);
  expect(frames[1][64]).toBe(0);
  expect(frames[2]).toBeNull();
  expect(output.every(value=>value===0)).toBe(true);
  expect(capture.process([])).toBe(false);
});

it('stops capture on backlog, processes in sequence and keeps the pending phrases',async()=>{
  const {mic,transcribe,stop,feed,insert}=setup();
  let resume;
  transcribe.mockImplementationOnce(()=>new Promise(resolve=>{resume=resolve;}));
  await mic.toggle();
  for (let i=0;i<6;i++) { feed(10); feed(34,0); }
  await tick();
  expect(stop).toHaveBeenCalledOnce();
  expect(transcribe).toHaveBeenCalledOnce();
  resume({text:'첫 문장'});
  await tick();
  expect(transcribe).toHaveBeenCalledTimes(6);
  expect(insert.mock.calls).toEqual([['첫 문장'+' Unity 테스트'.repeat(5)]]);
});

it('ends a command recording after 20 seconds without shortening chat dictation',async()=>{
  const {mic,stop,feed,insert}=setup('base',20);
  await mic.toggle();
  feed(10);
  await vi.advanceTimersByTimeAsync(19999);
  expect(stop).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(2);
  expect(stop).toHaveBeenCalledOnce();
  expect(insert).toHaveBeenCalledWith('Unity 테스트');
});
