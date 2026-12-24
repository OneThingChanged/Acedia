class VoiceCapture extends AudioWorkletProcessor {
  constructor() {
    super();
    this.frame=new Float32Array(320);
    this.pos=0;
    this.port.onmessage=()=>{
      if (this.pos) this.port.postMessage(this.frame);
      this.port.postMessage(null);
      this.done=true;
    };
  }
  process(inputs) {
    if (this.done) return false;
    const mono=inputs[0]?.[0];
    if (!mono) return true;
    for (const x of mono) {
      this.frame[this.pos++]=x;
      if (this.pos===320) {
        this.port.postMessage(this.frame,[this.frame.buffer]);
        this.frame=new Float32Array(320);
        this.pos=0;
      }
    }
    return true; // The output remains silent.
  }
}
registerProcessor('acedia-voice',VoiceCapture);
