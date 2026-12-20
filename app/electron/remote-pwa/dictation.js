// A single, short utterance. No recording or raw audio leaves this device.
export function createDictation(workerUrl, status, insert) {
  let current;
  const release = job => {
    clearInterval(job.timer);
    clearTimeout(job.limit);
    if (job.recorder?.state === 'recording') job.recorder.stop();
    job.stream?.getTracks().forEach(track => track.stop());
    job.stream = null;
  };
  function finish(job, message = '') {
    if (!job || current !== job) return;
    current = null;
    release(job);
    job.worker?.terminate();
    document.removeEventListener('visibilitychange', hidden);
    window.removeEventListener('pagehide', cancel);
    status('idle', message);
  }
  const cancel = () => finish(current);
  const hidden = () => { if (document.hidden) cancel(); };
  async function toggle() {
    if (current) {
      if (current.recorder?.state === 'recording') {
        release(current);
        status('processing', '음성을 글자로 변환 중 · 마이크를 누르면 취소');
      } else cancel();
      return;
    }
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) {
      status('idle', '마이크는 HTTPS 또는 localhost에서 최신 브라우저로 사용해 주세요.');
      return;
    }
    const job = current = {};
    window.addEventListener('pagehide', cancel);
    document.addEventListener('visibilitychange', hidden);
    status('starting', '마이크 권한 확인 중');
    try {
      job.stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (current !== job) return release(job);
      const recorder = job.recorder = new MediaRecorder(job.stream);
      const chunks = [];
      recorder.ondataavailable = e => { if (e.data.size) chunks.push(e.data); };
      recorder.onerror = () => finish(job, '녹음에 실패했습니다.');
      recorder.onstop = async () => {
        if (current !== job) return;
        release(job);
        try {
          const bytes = await new Blob(chunks, { type: recorder.mimeType }).arrayBuffer();
          const audio = await new OfflineAudioContext(1, 1, 16000).decodeAudioData(bytes);
          if (current !== job) return;
          const pcm = audio.getChannelData(0).slice(0, 480000);
          if (pcm.length < 4000 || !pcm.some(x => Math.abs(x) > 0.006))
            return finish(job, '목소리가 들리지 않습니다. 다시 녹음해 주세요.');
          status('processing', '한국어 모델 준비 중 · 처음에는 약 80 MB 다운로드');
          const worker = job.worker = new Worker(workerUrl, { type: 'module' });
          const failed = () => finish(job, '음성 모델을 불러오지 못했습니다. 네트워크와 기기 메모리를 확인해 주세요.');
          worker.onerror = failed;
          job.timer = setTimeout(failed, 180000);
          worker.onmessage = ({ data }) => {
            if (current !== job) return;
            if (data.ready) {
              status('processing', '한국어 받아쓰기 중 · 마이크를 누르면 취소');
              worker.postMessage(pcm, [pcm.buffer]);
            } else if (data.loading != null) {
              status('processing', '한국어 모델 다운로드 · ' + (data.decoder ? '54' : '23') + ' MB · ' + data.loading + '%');
            } else if (data.error) failed();
            else {
              finish(job, data.text ? '' : '음성을 인식하지 못했습니다.');
              if (data.text) insert(data.text);
            }
          };
        } catch { finish(job, '녹음을 처리하지 못했습니다. 다시 시도해 주세요.'); }
      };
      recorder.start();
      let seconds = 0;
      const tick = () => status('recording', '녹음 중 · ' + seconds + '/30초 · 마이크를 누르면 입력');
      tick();
      job.limit = setTimeout(() => { if (current === job && recorder.state === 'recording') void toggle(); }, 30000);
      job.timer = setInterval(() => { seconds++; tick(); }, 1000);
    } catch { finish(job, '마이크를 시작할 수 없습니다. 연결과 마이크 권한을 확인해 주세요.'); }
  }
  return { toggle, cancel, get busy() { return !!current; } };
}
