import { speechSegments, encodePCM, correctTerms } from './speech-segments.js';

// Per-composer browser fallback. Reuse weights while dictating, never keep a mic open.
function browserDecoder(url) {
  let worker, ready, pending, timer;
  function close(error=new Error('받아쓰기가 취소됐습니다.')) {
    clearTimeout(timer);
    worker?.terminate();
    worker=null; ready=false;
    pending?.reject(error); pending=null;
  }
  function send() {
    if (ready && pending) worker.postMessage(pending.samples); // keep the original for retry
  }
  function decode(samples, progress) {
    return new Promise((resolve,reject)=>{
      clearTimeout(timer);
      pending={resolve,reject,samples,progress};
      timer=setTimeout(()=>close(new Error('음성 인식 시간이 초과됐습니다.')),180000);
      if (!worker) {
        let instance;
        try { instance=worker=new Worker(url,{type:'module'}); }
        catch { close(new Error('기기 모델을 시작할 수 없습니다.')); return; }
        const failed=()=>close(new Error('기기 모델 준비 실패 · 네트워크와 메모리를 확인하세요.'));
        instance.onerror=()=>{if (instance===worker) failed();};
        instance.onmessage=({data})=>{
          if (instance!==worker || !pending) return;
          if (data.ready) { ready=true; pending.progress('받아쓰기'); send(); }
          else if (data.loading!=null) pending.progress('모델 다운로드 '+data.loading+'%');
          else if (data.error==='infer') close(new Error('기기에서 음성을 변환하지 못했습니다.'));
          else if (data.error) failed();
          else {
            clearTimeout(timer);
            pending.resolve(data.text); pending=null;
            timer=setTimeout(()=>close(),60000);
          }
        };
      } else send();
    });
  }
  return {decode,close};
}

export function createDictation(workerUrl, status, insert, {settings,transcribe,limitSeconds=300}={}) {
  const limit=Math.min(300,Math.max(1,Math.floor(limitSeconds)||300));
  const maxClock=Math.floor(limit/60)+':'+String(limit%60).padStart(2,'0');
  const local=browserDecoder(workerUrl);
  let current;
  function release(job) {
    clearInterval(job.tick);
    clearTimeout(job.flushTimer);
    if (job.node) {
      job.node.port.onmessage=null;
      job.node.disconnect();
      job.node=null;
    }
    job.stream?.getTracks().forEach(track=>track.stop());
    job.stream=null;
    job.context?.close().catch(()=>{});
    job.context=null;
  }
  function finish(job, message='', accept=false) {
    if (!job || current!==job) return;
    current=null;
    release(job);
    if (!accept) local.close();
    document.removeEventListener('visibilitychange', hidden);
    window.removeEventListener('pagehide', cancel);
    status('idle',message);
    if (accept && job.text) insert(job.text);
    job.queue.length=0;
  }
  const cancel=()=>finish(current);
  const hidden=()=>{if (document.hidden) cancel();};
  function display(job) {
    if (current!==job) return;
    const seconds=Math.floor((Date.now()-job.start)/1000);
    const clock=Math.floor(seconds/60)+':'+String(seconds%60).padStart(2,'0');
    const label=job.error || (job.ended?'변환 중':'녹음 중 · '+clock+' / '+maxClock)+
      (job.queue.length?' · '+(job.progress || '받아쓰기')+' '+job.queue.length+'구간':'');
    status(job.error?'failed':job.ended?'processing':'recording',label,job.text,job.level);
    job.level=0;
  }
  function endCapture(job) {
    if (job.ended || current!==job) return;
    job.ended=true;
    release(job);
    job.segmenter.finish();
    display(job);
    void drain(job);
  }
  function stop(job) {
    if (current!==job || job.stopping || job.ended) return;
    if (!job.node) return cancel();
    job.stopping=true;
    job.node.port.postMessage('finish');
    job.flushTimer=setTimeout(()=>endCapture(job),300);
  }
  async function drain(job) {
    if (job.running || job.error || current!==job) return;
    job.running=true;
    try {
      while (current===job && job.queue.length) {
        const samples=job.queue[0];
        const text=job.mode==='device'
          ? await local.decode(samples,msg=>{job.progress=msg; display(job);})
          : (await transcribe({model:job.mode,pcm:encodePCM(samples)})).text;
        if (job!==current) return;
        job.queue.shift();
        job.progress='';
        if (text?.trim()) {
          const part=job.terms ? correctTerms(text.trim(),job.dictionary) : text.trim();
          job.text=job.text ? job.text+' '+part : part;
        }
        display(job);
      }
      if (job.ended) finish(job,job.warning || (job.text ? '' : '목소리를 인식하지 못했습니다. 마이크 입력을 확인해 주세요.'),true);
    } catch (e) {
      if (current!==job) return;
      job.error=e.message || '받아쓰기 실패';
      endCapture(job);
      display(job);
    } finally { job.running=false; }
  }

  async function toggle() {
    if (current) {
      if (current.error) retry();
      else if (current.ended || !current.node) cancel();
      else stop(current);
      return;
    }
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
      status('idle','마이크는 HTTPS 또는 localhost에서 사용하세요.');
      return;
    }
    const job=current={mode:'device',terms:true,...settings?.(),queue:[],text:'',level:0};
    window.addEventListener('pagehide', cancel);
    document.addEventListener('visibilitychange', hidden);
    status('starting','마이크 권한 확인 중');
    try {
      const ctx=job.context=new AudioContext({sampleRate:16000});
      if (!ctx.audioWorklet || ctx.sampleRate!==16000) throw new Error('unsupported');
      // Resume during the user gesture, including on mobile browsers.
      const mic=navigator.mediaDevices.getUserMedia({audio:{channelCount:1,echoCancellation:true,noiseSuppression:true}});
      await Promise.all([ctx.resume(),ctx.audioWorklet.addModule(new URL('voice-capture.js',new URL(workerUrl,document.baseURI))),
        mic.then(stream=>{job.stream=stream; if (current!==job) release(job);})]);
      if (current!==job) return;
      job.start=Date.now();
      job.segmenter=speechSegments(samples=>{
        if (!job.queue.length && !job.text) job.progress='모델 준비 및 인식';
        job.queue.push(samples);
        if (job.queue.length>=6) {
          job.warning='변환할 구간이 많아 녹음을 마쳤습니다.';
          stop(job);
        }
        void drain(job);
      });
      const node=job.node=new AudioWorkletNode(ctx,'acedia-voice',{numberOfInputs:1,numberOfOutputs:1,outputChannelCount:[1]});
      node.port.onmessage=({data})=>{
        if (current!==job || job.ended) return;
        if (!data) return endCapture(job);
        job.level=Math.max(job.level,job.segmenter.frame(data));
      };
      node.onprocessorerror=()=>{
        job.warning='마이크 입력이 끊겼습니다.';
        endCapture(job);
      };
      job.stream.getTracks().forEach(track=>{track.onended=()=>stop(job);});
      ctx.createMediaStreamSource(job.stream).connect(node);
      node.connect(ctx.destination);
      job.tick=setInterval(()=>{
        if (Date.now()-job.start>=limit*1000) stop(job);
        else display(job);
      },200);
      display(job);
    } catch (e) {
      finish(job,e.name==='NotAllowedError'?'마이크 권한을 허용해 주세요.':e.name==='NotFoundError'?'연결된 마이크가 없습니다.':'마이크를 시작할 수 없습니다. 기기와 브라우저를 확인하세요.');
    }
  }
  function retry() {
    if (!current?.error) return;
    current.error='';
    display(current);
    void drain(current);
  }
  return {
    toggle,cancel,retry,
    partial:()=>{if(current?.error) finish(current,'',true);},
    stop:()=>{if(current) stop(current);},
    destroy:()=>{cancel();local.close();},
    get busy(){return !!current;},
  };
}
