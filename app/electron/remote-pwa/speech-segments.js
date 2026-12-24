// 16 kHz mono, 20 ms frames. A short pre-roll keeps soft initial consonants.
export function speechSegments(emit) {
  let frames=[], voiced=0, quiet=0, floor=.0015, continuing=false;
  function flush(split=false) {
    const keep=voiced>=6 || (continuing && voiced>0);
    if (keep) {
      const count=frames.length-Math.max(0,quiet-10);
      const pcm=new Float32Array(Math.max(6, count)*320);
      for (let i=0;i<count;i++) pcm.set(frames[i],i*320);
      emit(pcm);
    }
    frames=[]; voiced=quiet=0; continuing=split && keep;
  }
  return {
    frame(samples) {
      let power=0;
      for (const x of samples) power+=x*x;
      const rms=Math.sqrt(power/samples.length);
      const speaking=rms>Math.max(.004, floor*2.6);
      if (!speaking) floor=floor*.96+Math.min(.009,rms)*.04;
      frames.push(samples);
      if (speaking) { voiced++; quiet=0; }
      else quiet++;
      if (!voiced && frames.length>12) frames.shift();
      if (quiet>=34 && voiced) flush();
      else if (frames.length>=700) flush(true);
      return rms;
    },
    finish:()=>flush(),
  };
}

export function encodePCM(samples) {
  const buf=new DataView(new ArrayBuffer(samples.length*2));
  for (let i=0;i<samples.length;i++) buf.setInt16(i*2,Math.max(-32768,Math.min(32767,Math.round(samples[i]*32768))),true);
  const bytes=new Uint8Array(buf.buffer);
  let binary='';
  for (let i=0;i<bytes.length;i+=8192) binary+=String.fromCharCode(...bytes.subarray(i,i+8192));
  return btoa(binary);
}

const defaults = [['아케디아','Acedia'],['코덱스','Codex'],['유니티','Unity'],['언리얼 엔진','Unreal Engine'],['언리얼','Unreal'],['엠씨피','MCP']];
export function correctTerms(text, dictionary='') {
  const terms=new Map(defaults);
  for (const line of dictionary.split('\n').slice(0,100)) {
    const [from,to]=line.split('=').map(s=>s.trim());
    if (from && to && from.length<=50 && to.length<=80) terms.set(from,to);
  }
  // One pass over literal words. No user-supplied regex or cascading replacements.
  const keys=[...terms.keys()].sort((a,b)=>b.length-a.length).map(k=>k.replace(/[.*+?^${}()|[\]\\]/g,'\\$&'));
  return text.replace(new RegExp('(?<![가-힣a-zA-Z0-9])('+keys.join('|')+')(?=$|[^가-힣a-zA-Z0-9]|(?:에서|으로|에게|한테|의|로|을|를|이|가|은|는|에|와|과|도)(?=$|[^가-힣a-zA-Z0-9]))','gu'),m=>terms.get(m));
}

function spoken(value) {
  return value.toLowerCase().replace(/피\s*아이/g,'pi').replace(/유니티/g,'unity').replace(/언리얼/g,'unreal')
    .replace(/에이씨디아|아케디아/g,'acedia').replace(/[\s_.·-]/g,'');
}

// Only an explicit recipient at the beginning can offer a draft. Never execute a command.
export function voiceRecipient(text, sessions) {
  const match=/^(.{1,80}?)(?:한테|에게|에다가)\s*[,，:]?\s*([\s\S]+)$/u.exec(text);
  if (!match) return null;
  const key=spoken(match[1].replace(/세션\s*$/,''));
  const targets=sessions.filter(s=>s.name && spoken(s.name)===key);
  const message=match[2].replace(/\s+전달해\s*줘[.!?。]*$/u,'').trim();
  return key && targets.length===1 && message ? { ...targets[0], message } : null;
}
