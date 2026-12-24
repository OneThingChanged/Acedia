import { createDictation } from './dictation.js';
import { voiceRecipient } from './speech-segments.js';

const key='acedia.voice.preferences.v1';
function preferences(remote) {
  let saved={};
  try { saved=JSON.parse(localStorage.getItem(key)) || {}; } catch {}
  return {
    mode:remote?'device':(['small','device'].includes(saved.mode)?saved.mode:'base'),
    terms:saved.terms!==false,
    dictionary:typeof saved.dictionary==='string'?saved.dictionary.slice(0,2000):'',
  };
}

export function mountVoicePanel({root,button,input,workerUrl,remote=false,insert,changed,transcribe,peers,draft}) {
  root.classList.add('acedia-voice');
  root.hidden=true;
  root.innerHTML=`
    <div data-settings hidden>
      <b>한국어 받아쓰기</b>
      <label>인식 엔진<select data-engine>
        <option value="base">Acedia PC · 빠르게 · Base (약 80 MB)</option>
        <option value="small">Acedia PC · 정밀 · Small (약 250 MB)</option>
        <option value="device">현재 기기 · 브라우저 (약 80 MB)</option>
      </select></label>
      <small data-privacy></small>
      <label><input type="checkbox" data-terms> 개발 용어 보정 · Unity, Unreal, Acedia, Codex, MCP</label>
      <label>내 용어 · 한 줄에 하나<textarea data-dict rows="2" maxlength="2000" placeholder="피아이 = PI"></textarea></label>
      <small>마이크를 눌러 시작하고 다시 눌러 마칩니다. 입력창에서 Alt+V를 누른 채 말해도 됩니다. 최대 5분입니다.</small>
      <small>“피아이 유니티 개발한테 테스트 부탁해”처럼 말하면 같은 프로젝트의 세션에 보낼 초안을 확인할 수 있습니다.</small>
      <div><button type="button" data-close>취소</button> <button type="button" data-save>설정 저장</button></div>
    </div>
    <div data-live hidden>
      <div class="av-line"><meter min="0" max="1" aria-label="마이크 입력 크기"></meter>
        <span data-label role="status"></span>
        <button type="button" data-stop>입력 완료</button>
        <button type="button" data-retry>다시 시도</button>
        <button type="button" data-part>인식된 부분만 입력</button>
        <button type="button" data-cancel>취소</button>
      </div>
      <div data-preview></div>
    </div>
    <div data-route hidden>
      <b data-target></b>
      <textarea rows="2" aria-label="전달할 초안"></textarea>
      <small>대상 세션의 초안에 추가합니다. 전송 전에 확인하세요.</small>
      <div><button type="button" data-here>여기에 입력</button> <button type="button" data-draft>대상 초안 열기</button> <button type="button" data-discard>취소</button></div>
    </div>`;
  const get=s=>root.querySelector(s);
  const settings=get('[data-settings]'), live=get('[data-live]'), route=get('[data-route]');
  const engine=get('[data-engine]'), edit=get('[data-route] textarea');
  const prefs=preferences(remote);
  function refreshPreferences() {
    const saved=preferences(remote);
    if (remote) saved.mode=prefs.mode;
    Object.assign(prefs,saved);
  }
  let target, peersPromise, generation=0, held=false, active=false;
  const display=section=>{
    root.hidden=!section;
    for (const el of [settings,live,route]) el.hidden=el!==section;
  };
  function label(phase='idle') {
    const name=phase==='recording'?'음성 입력 완료':phase==='failed'?'다시 시도':phase==='idle'?
      '한국어 음성 입력 · '+(prefs.mode==='device'?'현재 기기':remote?'연결된 PC':'Acedia PC')+' · Alt+V · 첫 사용 시 모델 다운로드':'받아쓰기 취소';
    button.title=name;
    button.setAttribute('aria-label',name);
    button.setAttribute('aria-pressed',String(phase!=='idle'));
  }
  function setActive(value) {
    if (active===value) return;
    active=value;
    changed(value);
  }
  function status(phase,message,text='',level=0) {
    label(phase);
    display(message?live:null);
    const meter=get('meter');
    meter.hidden=phase!=='recording';
    meter.value=Math.min(1,level*8);
    const info=get('[data-label]');
    if (info.textContent!==message) info.textContent=message;
    get('[data-cancel]').textContent=phase==='idle'?'닫기':'취소';
    get('[data-stop]').hidden=phase!=='recording';
    get('[data-retry]').hidden=phase!=='failed';
    get('[data-part]').hidden=phase!=='failed'||!text;
    const preview=get('[data-preview]');
    if (preview.textContent!==text) { preview.textContent=text; preview.scrollTop=preview.scrollHeight; }
    setActive(phase!=='idle');
  }
  function put(text) {
    target=null;
    edit.value='';
    const error=insert(text);
    status('idle',error||'');
  }
  async function recognized(text) {
    const token=generation;
    status('processing','대상 세션 확인 중',text);
    let timeout;
    const sessions=await Promise.race([
      peersPromise, new Promise(resolve=>{timeout=setTimeout(()=>resolve([]),1000);}),
    ]);
    clearTimeout(timeout);
    if (token!==generation) return;
    target=voiceRecipient(text,Array.isArray(sessions)?sessions:[]);
    if (!target) return put(text);
    label();
    display(route);
    get('[data-route] small').textContent='대상 세션의 초안에 추가합니다. 전송 전에 확인하세요.';
    get('[data-draft]').disabled=edit.disabled=get('[data-here]').disabled=false;
    get('[data-target]').textContent='받는 세션 · '+target.name;
    edit.value=target.message;
    edit.focus();
  }
  const mic=createDictation(workerUrl,status,recognized,{settings:()=>prefs,transcribe});
  function cancel() {
    generation++;
    held=false;
    target=null;
    edit.value='';
    mic.cancel();
    status('idle','');
  }
  function toggle() {
    if (button.disabled) return;
    if (target) {edit.focus();return;}
    if (!mic.busy) {
      if (active) return cancel();
      refreshPreferences();
      generation++;
      peersPromise=Promise.resolve().then(peers).catch(()=>[]);
    }
    void mic.toggle();
  }
  function privacy() {
    get('[data-privacy]').textContent=remote && engine.value!=='device'
      ? '이 탭에서만 녹음 구간을 연결된 Acedia PC로 보내 인식합니다. PC는 음성을 파일로 저장하지 않습니다.'
      : '음성은 현재 기기에서 처리합니다. 최초 사용 시 모델을 다운로드합니다.';
  }
  engine.onchange=privacy;
  function configure() {
    if (active) return;
    if (!settings.hidden) return display(null);
    refreshPreferences();
    engine.value=prefs.mode;
    get('[data-terms]').checked=prefs.terms;
    get('[data-dict]').value=prefs.dictionary;
    privacy();
    display(settings);
  }
  get('[data-save]').onclick=()=>{
    prefs.mode=engine.value;
    prefs.terms=get('[data-terms]').checked;
    prefs.dictionary=get('[data-dict]').value;
    try { localStorage.setItem(key,JSON.stringify({...prefs,mode:remote?'device':prefs.mode})); } catch {}
    label();
    display(null);
    input.focus();
  };
  get('[data-close]').onclick=()=>display(null);
  get('[data-cancel]').onclick=get('[data-discard]').onclick=cancel;
  get('[data-stop]').onclick=mic.stop;
  get('[data-retry]').onclick=mic.retry;
  get('[data-part]').onclick=mic.partial;
  get('[data-here]').onclick=()=>put(edit.value);
  get('[data-draft]').onclick=async()=>{
    const message=edit.value.trim();
    if (!message || !target) return;
    const token=generation;
    const current=()=>generation===token;
    get('[data-draft]').disabled=edit.disabled=get('[data-here]').disabled=true;
    let accepted=false;
    try { accepted=await draft(target.id,message,current); } catch { /* keep the editable draft */ }
    if (!current()) return;
    if (accepted) return cancel();
    get('[data-draft]').disabled=edit.disabled=get('[data-here]').disabled=false;
    get('[data-route] small').textContent='세션을 열지 못했습니다. 대상과 입력 길이를 확인하세요. 초안은 유지됩니다.';
  };
  root.onkeydown=e=>{
    if (e.key==='Escape') {e.preventDefault();cancel();}
    e.stopPropagation();
  };
  function down(e) {
    if (!e.altKey || e.ctrlKey || e.metaKey || e.code!=='KeyV' || e.isComposing) return;
    e.preventDefault();
    if (!e.repeat && !active && !button.disabled) {held=true; toggle();}
  }
  function up(e) {
    if (held && (e.type==='blur' || e.code==='KeyV' || e.key==='Alt')) {held=false;mic.stop();}
  }
  function hidden() { if (document.hidden && active) cancel(); }
  document.addEventListener('visibilitychange',hidden);
  window.addEventListener('pagehide',cancel);
  input.addEventListener('keydown',down);
  window.addEventListener('keyup',up);
  window.addEventListener('blur',up);
  label();
  return {
    toggle,configure,cancel,
    get busy(){return active;},
    destroy() {
      document.removeEventListener('visibilitychange',hidden);
      window.removeEventListener('pagehide',cancel);
      input.removeEventListener('keydown',down);
      window.removeEventListener('keyup',up);
      window.removeEventListener('blur',up);
      cancel();
      mic.destroy();
      root.replaceChildren();
      root.onkeydown=null;
    },
  };
}
