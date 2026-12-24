// Runs outside Electron's UI process. Only model files are cached on disk.
import { env, pipeline } from '@huggingface/transformers';

const models = {
  base: ['Xenova/whisper-base', '64da57285918e20ea79ea5c88eed7197933abaa8'],
  small: ['Xenova/whisper-small', '2d67713f236afa48a18992566e7647f6ca848e13'],
};
env.allowLocalModels = false;
env.cacheDir = process.argv[2];
let engine, loaded;

async function handle({id, model, pcm}) {
  try {
    if (model !== loaded) {
      await engine?.dispose();
      loaded = engine = null;
      const [repo, revision] = models[model];
      engine = await pipeline('automatic-speech-recognition', repo, {
        revision, device:'cpu', dtype:'q8',
        session_options:{ intraOpNumThreads:4, interOpNumThreads:1 },
      });
      loaded = model;
    }
    if (!pcm) return { id, text:'' };
    const bytes = Buffer.from(pcm, 'base64');
    const input = new Float32Array(bytes.length/2);
    for (let i=0; i<input.length; i++) input[i] = bytes.readInt16LE(i*2)/32768;
    const result = await engine(input, {language:'ko', task:'transcribe', max_new_tokens:320});
    return { id, text:result.text.trim() };
  } catch {
    return { id, error: loaded ? 'infer' : 'load' };
  }
}

// The node fork path is used for non-GUI integration checks.
if (process.parentPort) process.parentPort.on('message', async ({data}) => process.parentPort.postMessage(await handle(data)));
else process.on('message', async data => process.send(await handle(data)));
