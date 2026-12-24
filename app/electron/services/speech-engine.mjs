// One engine per app, serial requests. Never share audio, results or drafts across requests.
const failure = (message, statusCode=503) => Object.assign(new Error(message),{statusCode});

export class SpeechEngine {
  constructor(spawn, { idleMs=120000, timeoutMs=180000 }={}) {
    this.spawn=spawn;
    this.idleMs=idleMs;
    this.timeoutMs=timeoutMs;
    this.queue=[];
    this.sequence=0;
  }

  async transcribe({model,pcm}) {
    if (!['base','small'].includes(model) || typeof pcm !== 'string' || pcm.length>640000 ||
        pcm.length%4 || !/^[a-zA-Z0-9+/]*={0,2}$/.test(pcm) ||
        (pcm && (Buffer.byteLength(pcm,'base64')%2 || pcm.length<5120)))
      throw failure('올바른 음성 구간이 아닙니다.',400);
    if (this.closed) throw failure('음성 인식 종료 중');
    if (this.queue.length>=6) throw failure('음성 인식이 밀렸습니다. 잠시 후 다시 시도하세요.',429);
    return new Promise((resolve,reject)=>{
      this.queue.push({id:++this.sequence,model,pcm,resolve,reject});
      this.next();
    });
  }

  next() {
    if (this.active || this.closed) return;
    clearTimeout(this.idle);
    const job=this.active=this.queue.shift();
    if (!job) {
      this.idle=setTimeout(()=>this.stop(),this.idleMs);
      this.idle.unref?.();
      return;
    }
    try {
      if (!this.child) {
        const child=this.child=this.spawn();
        const lost=()=> {
          if (this.child!==child) return;
          this.child=null;
          if (this.active) this.finish(failure('음성 인식기가 종료됐습니다. 다시 시도해 주세요.'));
        };
        child.on('error',lost);
        child.on('exit',lost);
        child.on('message',reply=>{
          if (this.child!==child || !this.active || reply.id!==this.active.id) return;
          if (reply.error==='load') this.finish(failure('음성 모델 준비 실패 · 네트워크와 저장 공간을 확인하세요.'));
          else if (reply.error || typeof reply.text!=='string') this.finish(failure('음성 변환에 실패했습니다.'));
          else this.finish(null,reply.text);
        });
      }
      this.timeout=setTimeout(()=>{
        this.stop();
        this.finish(failure('음성 변환 시간이 초과됐습니다.'));
      },this.timeoutMs);
      const {id,model,pcm}=job;
      this.child.postMessage({id,model,pcm});
    } catch {
      this.stop();
      this.finish(failure('음성 인식기를 시작하지 못했습니다.'));
    }
  }

  finish(error,text) {
    clearTimeout(this.timeout);
    const job=this.active;
    this.active=null;
    if (error) job.reject(error);
    else job.resolve({text});
    this.next();
  }

  stop() {
    const child=this.child;
    this.child=null;
    child?.kill();
  }

  close() {
    this.closed=true;
    clearTimeout(this.idle);
    clearTimeout(this.timeout);
    this.stop();
    for (const job of [this.active,...this.queue]) job?.reject(failure('음성 인식 종료 중'));
    this.active=null;
    this.queue=[];
  }
}
