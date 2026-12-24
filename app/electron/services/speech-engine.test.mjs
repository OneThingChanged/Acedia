import { EventEmitter } from 'node:events';
import { afterEach, expect, it, vi } from 'vitest';
import { SpeechEngine } from './speech-engine.mjs';

afterEach(()=>vi.useRealTimers());
const request={model:'base',pcm:Buffer.alloc(3840).toString('base64')};
function setup() {
  vi.useFakeTimers();
  const children=[];
  const engine=new SpeechEngine(()=>{
    const child=Object.assign(new EventEmitter(),{kill:vi.fn(),postMessage:vi.fn()});
    children.push(child);
    return child;
  },{idleMs:100,timeoutMs:500});
  return {engine,children};
}

it('rejects invalid models and malformed or excessive audio before spawning',async()=>{
  const {engine,children}=setup();
  for(const invalid of [{model:'other'}, {pcm:'aa'}, {pcm:'x'.repeat(641000)}, {pcm:'='.repeat(5120)}, {pcm:'A'.repeat(5119)+'='}])
    await expect(engine.transcribe({...request,...invalid})).rejects.toMatchObject({statusCode:400});
  expect(children).toHaveLength(0);
});

it('serializes concurrent callers, isolates replies and releases an idle worker',async()=>{
  const {engine,children}=setup();
  const a=engine.transcribe(request), b=engine.transcribe({...request,model:'small'});
  const [child]=children;
  expect(child.postMessage).toHaveBeenCalledOnce();
  child.emit('message',{id:2,text:'too early'});
  child.emit('message',{id:1,text:'one'});
  expect(child.postMessage).toHaveBeenLastCalledWith({...request,model:'small',id:2});
  child.emit('message',{id:1,text:'late'});
  child.emit('message',{id:2,text:'two'});
  expect(await Promise.all([a,b])).toEqual([{text:'one'},{text:'two'}]);
  vi.advanceTimersByTime(101);
  expect(child.kill).toHaveBeenCalledOnce();
});

it('recovers from a timeout or crash without leaking results to the next caller',async()=>{
  const {engine,children}=setup();
  const a=engine.transcribe(request), b=engine.transcribe(request), c=engine.transcribe(request);
  vi.advanceTimersByTime(501);
  await expect(a).rejects.toMatchObject({statusCode:503});
  children[0].emit('message',{id:2,text:'wrong worker'});
  children[1].emit('exit',1);
  await expect(b).rejects.toMatchObject({statusCode:503});
  children[2].emit('message',{id:3,text:'three'});
  expect(await c).toEqual({text:'three'});
  engine.close();
});

it('limits pending work and settles outstanding callers on shutdown',async()=>{
  const {engine}=setup();
  const pending=Array.from({length:7},()=>engine.transcribe(request));
  await expect(engine.transcribe(request)).rejects.toMatchObject({statusCode:429});
  engine.close();
  expect((await Promise.allSettled(pending)).every(result=>result.status==='rejected')).toBe(true);
  await expect(engine.transcribe(request)).rejects.toMatchObject({statusCode:503});
});
