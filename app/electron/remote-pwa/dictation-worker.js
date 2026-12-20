import { env, pipeline } from './transformers.min.js';

// Only model weights and tokenizer data are fetched. Audio stays in this worker.
env.allowLocalModels = false;
env.backends.onnx.wasm.numThreads = 1;
env.backends.onnx.wasm.wasmPaths = new URL('./', import.meta.url).href;
// Emscripten skips fetch on file: URLs. Supply the packaged binary directly.
if (import.meta.url.startsWith('file:')) {
  const binary = await fetch(new URL('./ort-wasm-simd-threaded.jsep.wasm', import.meta.url));
  env.backends.onnx.wasm.wasmBinary = new Uint8Array(await binary.arrayBuffer());
}
const recognizer = pipeline('automatic-speech-recognition', 'Xenova/whisper-base', {
  revision: '64da57285918e20ea79ea5c88eed7197933abaa8',
  device: 'wasm', dtype: 'q8',
  progress_callback: event => {
    if (event.status === 'progress' && event.total > 1000000)
      self.postMessage({ loading: Math.floor(event.progress), decoder: event.file.includes('decoder') });
  },
});
recognizer.then(() => self.postMessage({ ready: true }), () => self.postMessage({ error: 'load' }));
self.onmessage = async ({ data }) => {
  try {
    const transcribe = await recognizer;
    const result = await transcribe(data, { language: 'ko', task: 'transcribe', max_new_tokens: 320 });
    self.postMessage({ text: result.text.trim() });
  } catch { self.postMessage({ error: 'infer' }); }
};
