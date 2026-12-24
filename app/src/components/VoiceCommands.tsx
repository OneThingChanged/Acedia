import { useEffect, useRef, useState } from "react";
import type { Agent, Project } from "../types";
import { invoke } from "../platform/runtime";
import { useNativeViewOcclusion } from "../hooks/useNativeViewOcclusion";
import { compareVoiceCommand, parseVoiceCommand, type VoiceAction } from "../lib/voiceCommands";
import { createDictation } from "../../electron/remote-pwa/dictation.js";
import "./VoiceCommands.css";

type Model = "base" | "small";
type Take = { model: Model | "device"; text: string; ms: number };
const names = { base: "Base", small: "Small", device: "기기 Base" };
const examples = ["프로젝트 보드 열어줘","작업 중인 세션 보여줘","유니티 개발 열어줘","큐에이한테 전투 테스트 부탁해 전달해 줘"];

type Props = {
  agents: Agent[];
  projects: Project[];
  activeId?: string | null;
  apply: (action: VoiceAction, current: () => boolean) => Promise<boolean>;
};

// The shortcut belongs to the focused Acedia window. Chat keeps its dictation shortcut.
export function VoiceCommands({agents,projects,activeId,apply}: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [visible,setVisible] = useState(false);
  const [model,setModel] = useState<Model>("base");
  const [phrase,setPhrase] = useState("");
  const [reference,setReference] = useState("");
  const [takes,setTakes] = useState<Take[]>([]);
  const [phase,setPhase] = useState("idle");
  const [info,setInfo] = useState("");
  const [level,setLevel] = useState(0);
  const [preview,setPreview] = useState("");
  const [busy,setBusy] = useState(false);
  const mic = useRef<ReturnType<typeof createDictation> | null>(null);
  const held = useRef(false);
  const takeId = useRef(0);
  const segments = useRef<string[]>([]);
  const source = useRef("");
  const runMs = useRef(0);
  const session = agents.find(a => a.id === activeId) ?? agents[0];
  useNativeViewOcclusion(visible);

  const result = visible ? parseVoiceCommand(phrase,agents) : null;
  const locked = busy || phase !== "idle";
  const target = result?.state === "ready" && "id" in result.action ? result.action.id : "";
  const projectName = (id: string) => projects.find(p=>p.id===agents.find(a=>a.id===id)?.projectId)?.name;
  const working = visible && result?.state === "ready" && result.action.kind === "working"
    ? agents.filter(a=>!a.sidebarArchived && a.status==="working") : [];

  function release() {
    takeId.current++;
    held.current=false;
    mic.current?.destroy();
    mic.current=null;
    segments.current=[];
    source.current="";
  }
  function reset() {
    release();
    setTakes([]); setPreview(""); setPhrase(""); setInfo(""); setLevel(0);
    setPhase("idle"); setBusy(false);
  }
  function close() {
    reset();
    setReference("");
    dialog.current?.close();
    setVisible(false);
  }
  function open() {
    if (!dialog.current?.open) dialog.current?.showModal();
    setVisible(true);
  }
  function start(hold=false) {
    if (locked || mic.current?.busy) return;
    open();
    reset();
    held.current=hold;
    const token=takeId.current;
    const id=source.current=session?.id ?? "";
    const mode=id ? model : "device";
    runMs.current=0;
    const started=performance.now();
    const control=createDictation(new URL("./voice/dictation-worker.js",document.baseURI).href,
      (state,message,partial="",rms=0)=>{
        if(token!==takeId.current) return;
        setPhase(state); setInfo(message); setPreview(partial); setLevel(Math.min(1,rms*8));
      },
      text=>{
        if(token!==takeId.current) return;
        setPhrase(text);
        setTakes([{model:mode,text,ms:id?runMs.current:performance.now()-started}]);
      },
      {
        limitSeconds:20,
        settings:()=>({mode,terms:false,dictionary:""}),
        transcribe:async payload=>{
          const t=performance.now();
          const reply=await invoke<{text:string}>("voice_transcribe",{id,...payload});
          if(token===takeId.current) {
            segments.current.push(payload.pcm);
            runMs.current+=performance.now()-t;
          }
          return reply;
        },
      });
    mic.current=control;
    void control.toggle();
  }
  const startRef=useRef(start);
  startRef.current=start;
  useEffect(()=>{
    const key=(e:KeyboardEvent)=>{
      if(e.code!=="KeyV" || !e.altKey || e.metaKey || e.ctrlKey || e.isComposing) return;
      if(!e.shiftKey && (e.target as HTMLElement)?.closest?.(".chat-composer-area")) return;
      if(!dialog.current?.open && document.querySelector('dialog[open], [role="dialog"][aria-modal="true"], .voice-mic[aria-pressed="true"]')) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if(!e.repeat) startRef.current(true);
    };
    const up=(e:KeyboardEvent | Event)=>{
      if(held.current && (e.type==="blur" || (e as KeyboardEvent).code==="KeyV" || (e as KeyboardEvent).key==="Alt")){
        held.current=false;
        mic.current?.stop();
      }
    };
    const hide=()=>{if(document.hidden) close();};
    window.addEventListener("keydown",key,true);
    window.addEventListener("keyup",up,true);
    window.addEventListener("blur",up);
    document.addEventListener("visibilitychange",hide);
    return ()=>{
      window.removeEventListener("keydown",key,true);
      window.removeEventListener("keyup",up,true);
      window.removeEventListener("blur",up);
      document.removeEventListener("visibilitychange",hide);
      release();
    };
  },[]);

  async function compare() {
    if(locked || !segments.current.length || takes.length!==1) return;
    const token=takeId.current;
    const other=takes[0].model==="base" ? "small" : "base";
    setBusy(true); setInfo(names[other]+" · 같은 녹음으로 인식 중");
    const t=performance.now();
    try {
      const parts:string[]=[];
      for (const pcm of segments.current) {
        const r=await invoke<{text:string}>("voice_transcribe",{id:source.current,model:other,pcm});
        if (token!==takeId.current) return;
        if (r.text.trim()) parts.push(r.text.trim());
      }
      setTakes([...takes,{model:other,text:parts.join(" "),ms:performance.now()-t}]);
      setInfo("두 결과 중 사용할 문장을 선택하세요.");
    } catch {
      if(token===takeId.current) setInfo("비교 실패 · 모델 다운로드와 세션 상태를 확인하세요.");
    } finally { if(token===takeId.current) setBusy(false); }
  }

  async function confirm(action:VoiceAction) {
    if(locked) return;
    const token=takeId.current;
    // The normal session opener may show an account picker in the workspace.
    // A modal dialog above it would make that prompt unreachable.
    dialog.current?.close();
    segments.current=[];
    setVisible(false);
    setBusy(true);
    try {
      if (await apply(action,()=>token===takeId.current)) {
        if(token===takeId.current) close();
        return;
      }
    } catch { /* Preserve the transcript on failed selection. */ }
    if(token===takeId.current) { open(); setBusy(false); setInfo("열지 못했습니다. 대상 세션 상태를 확인하세요."); }
  }
  return <>
    <button type="button" className="acmd-trigger" title="음성 명령 테스트 · Alt+Shift+V" aria-label="음성 명령 테스트" aria-haspopup="dialog" disabled={busy && !visible} onClick={open}>
      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><rect x="9" y="2" width="6" height="13" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v4M8 22h8"/></svg>
      <span>음성 명령</span>
    </button>
    {/* showModal uses the top layer and keeps the app theme inherited from the workspace. */}
    <dialog ref={dialog} aria-label="음성 명령 테스트" className="acmd"
      onCancel={e=>{e.preventDefault();close();}} onKeyDown={e=>e.stopPropagation()}>
      <header><strong>음성 명령 테스트</strong><span>로컬 Whisper</span><button type="button" onClick={close} aria-label="닫기">×</button></header>
      <div className="acmd-body">
        <div className="acmd-tools">
          {session && <select aria-label="인식 모델" value={model} disabled={locked} onChange={e=>setModel(e.target.value as Model)}>
            <option value="base">Base · 약 80 MB</option><option value="small">Small · 약 250 MB</option>
          </select>}
          {phase==="idle" ? <button className="primary" disabled={busy} onClick={()=>start()}>● 명령 녹음</button> :
            phase==="recording" ? <><button className="primary" onClick={()=>mic.current?.stop()}>■ 녹음 완료</button><meter min={0} max={1} value={level} aria-label="입력 음량"/></> :
            phase==="failed" && <button onClick={()=>mic.current?.retry()}>다시 시도</button>}
          {phase!=="idle" && <button onClick={reset}>취소</button>}
          {!locked && takes.length===1 && !!segments.current.length && <button onClick={compare}>같은 녹음으로 {takes[0].model==="base"?"Small":"Base"} 비교</button>}
        </div>
        <label>비교할 예문
          <select disabled={locked} value={reference} onChange={e=>setReference(e.target.value)}>
            <option value="">자유 명령</option>
            {examples.map(t=><option key={t} value={t}>{t}</option>)}
          </select>
        </label>
        <small role="status">{info || "Alt+Shift+V를 누른 채 말하세요. 최대 20초 · 첫 사용 시 모델 다운로드"}</small>
        {preview && <div className="acmd-preview">{preview}</div>}
        {takes.map(t=>{
          const interpretation=parseVoiceCommand(t.text,agents);
          return <button key={t.model} disabled={locked} className="acmd-take" aria-pressed={t.text===phrase} onClick={()=>setPhrase(t.text)}>
            <b>{names[t.model]} · {(t.ms/1000).toFixed(2)}초</b> {t.text || "인식 결과 없음"}
            <small>{interpretation.label}{reference && " · "+compareVoiceCommand(reference,t.text,agents)}</small>
          </button>;
        })}
        <label>명령 확인 및 수정
          <textarea rows={2} maxLength={400} placeholder="명령을 말하거나 직접 입력하세요" disabled={locked}
            value={phrase} onChange={e=>setPhrase(e.target.value)}/>
        </label>
        {reference && !locked && <button onClick={()=>setPhrase(reference)}>예문을 글로 테스트</button>}
        {!!phrase && result && <section>
          {target && <small>{projectName(target)}</small>}
          <strong>{result.label}</strong>
          {result.state==="blocked" && result.candidates?.map(id=><div key={id}>{projectName(id)} · {agents.find(a=>a.id===id)?.name}</div>)}
          {result.state==="ready" && result.action.kind==="draft" && <p>{result.action.message}</p>}
          {result.state==="ready" && (result.action.kind==="working" ?
            (working.length ? working.map(a=><button key={a.id} disabled={locked} onClick={()=>confirm({kind:"open",id:a.id})}>{projectName(a.id)} · {a.name} 열기</button>) :
            <small>현재 작업 중인 세션이 없습니다.</small>) :
            <button className="primary" disabled={locked} onClick={()=>confirm(result.action)}>{result.action.kind==="draft"?"초안 열기":"확인 후 열기"}</button>)}
        </section>}
        <small>명령은 직접 확인한 뒤 실행합니다. 녹음은 비교용으로 메모리에 보관하고 창을 닫으면 버립니다.</small>
      </div>
    </dialog>
  </>;
}
