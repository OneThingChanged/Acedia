import type { SidebarFilter } from "./sidebarNavigation";

type Session = { id: string; projectId: string; name: string; sidebarArchived?: boolean; aiToolId: string };
export type VoiceAction =
  | { kind: "settings" | "board" | "attention" | "new-session" | "working" }
  | { kind: "filter"; filter: SidebarFilter }
  | { kind: "open"; id: string }
  | { kind: "draft"; id: string; message: string };

export type VoiceResult =
  | { state: "ready"; label: string; action: VoiceAction }
  | { state: "blocked"; label: string; candidates?: string[] };

const views: [RegExp, string, VoiceAction][] = [
  [/^(?:앱)?설정(?:창|화면)?$/, "설정 열기", {kind:"settings"}],
  [/^(?:프로젝트|작업)보드$/, "프로젝트 보드 열기", {kind:"board"}],
  [/^알림(?:센터|목록|창)?$/, "알림 열기", {kind:"attention"}],
  [/^(?:새(?:로운)?|신규)(?:세션|대화)(?:창)?$/, "새 세션 설정 열기", {kind:"new-session"}],
  [/^(?:지금)?(?:작업중인?|일하고있는|실행중인?)세션(?:들)?$/, "작업 중인 세션 보기", {kind:"working"}],
  [/^(?:활성|액티브|active)(?:화된)?(?:세션|탭)?$/, "활성 세션 보기", {kind:"filter",filter:"active"}],
  [/^(?:수면|잠자는|잠든|슬리핑|sleeping)(?:세션|탭)?$/, "수면 세션 보기", {kind:"filter",filter:"sleeping"}],
  [/^즐겨찾기(?:세션|목록|탭)?$/, "즐겨찾기 보기", {kind:"filter",filter:"favorites"}],
  [/^(?:전체|모든)세션(?:들)?$/, "전체 세션 보기", {kind:"filter",filter:"all"}],
];

function spoken(s: string) {
  return s.normalize("NFKC").toLowerCase().replace(/[\s_.·-]+/gu, "")
    .replace(/피아이/g,"pi").replace(/피엘/g,"pl").replace(/큐에이/g,"qa")
    .replace(/유니티/g,"unity").replace(/아케디아/g,"acedia").replace(/에이아이허브/g,"aihub")
    .replace(/코덱스/g,"codex").replace(/클로드/g,"claude");
}

function resolveTarget(prefix: string, sessions: Session[], body?: string): VoiceResult {
  const key = spoken(prefix).replace(/세션$/, "");
  if (!key || key.length>80) return {state:"blocked",label:"세션 이름을 확인하세요."};
  const available = sessions.filter(s=>!s.sidebarArchived);
  const exact = available.filter(s=>spoken(s.name)===key);
  const matches = exact.length ? exact : available.filter(s=>spoken(s.name).replace(/^(?:pi|pl)/, "")===key);
  if (!matches.length) return {state:"blocked",label:"일치하는 세션이 없습니다. 이름을 확인하세요."};
  if (matches.length>1) return {state:"blocked",label:"이름이 겹칩니다. 대상 세션을 하나로 좁혀 주세요.",candidates:matches.map(s=>s.id)};
  const {id,name,aiToolId} = matches[0];
  if (body === undefined) return {state:"ready",label:name+" 열기",action:{kind:"open",id}};
  if (!body || !["codex","claude","qwen"].includes(aiToolId)) return {state:"blocked",label:"대상 채팅과 메시지를 확인하세요."};
  return {state:"ready",label:name+" 채팅 초안에 추가",action:{kind:"draft",id,message:body}};
}

// One explicit command. No shell strings, fuzzy first match or execution on transcription.
export function parseVoiceCommand(transcript: string, sessions: Session[]): VoiceResult {
  const text = transcript.normalize("NFKC").trim().replace(/[.!?。…]+$/u,"").trim();
  const compact = spoken(text);
  if (!compact) return {state:"blocked",label:"음성 명령을 말하거나 입력해 보세요."};
  if (/(?:하지마|열지마|말고|취소|보내지마|하지않|지마세요|필요없|열지않)/.test(compact))
    return {state:"blocked",label:"취소 또는 부정 표현이 있어 실행하지 않습니다."};

  // Keep the message intact. Only strip an explicit outer delivery instruction.
  const delivery = /^(.{1,80}?)(?:에게|한테|에다가)\s*[,，:]?\s*(.+?)\s*(?:전달해|보내)\s*(?:줘요?|주세요)$/u.exec(text);
  if (delivery) return resolveTarget(delivery[1],sessions,delivery[2].trim());
  if (/(?:재시작|다시시작|리스타트|강제종료|강종|삭제|종료|초기화|꺼줘|켜줘|비워줘)/.test(compact))
    return {state:"blocked",label:"재시작·삭제·설정 변경은 음성 테스트에서 실행하지 않습니다."};

  const navigation = /^(.*?)(?:으로이동해|로이동해|열어|보여|띄워|찾아|만들어)(?:줘요?|주세요|봐)?$/.exec(compact);
  if (navigation) {
    const key = navigation[1].replace(/좀$/,"").replace(/[을를]$/,"");
    if (compact.includes("만들어") && !/^새(?:로운)?(?:세션|대화)$/.test(key))
      return {state:"blocked",label:"새 세션 설정만 열 수 있습니다."};
    for (const [pattern,label,action] of views) {
      if (pattern.test(key)) return {state:"ready",label,action};
    }
    return resolveTarget(key,sessions);
  }
  return {state:"blocked",label:"지원하는 명령과 일치하지 않습니다. 한 번에 한 가지를 말씀하세요."};
}

/** Compare a trial with the reference command, independent of spacing or model punctuation. */
export function compareVoiceCommand(reference: string, observed: string, sessions: Session[]) {
  const expected = parseVoiceCommand(reference,sessions);
  const actual = parseVoiceCommand(observed,sessions);
  if (expected.state !== "ready") return "기준 명령의 대상과 문장을 확인하세요.";
  if (actual.state !== "ready") return "명령 인식 실패";
  const a = expected.action, b = actual.action;
  if (a.kind !== b.kind) return "동작 불일치";
  if ("id" in a && "id" in b && a.id !== b.id) return "대상 불일치";
  if (a.kind==="filter" && b.kind==="filter" && a.filter!==b.filter) return "필터 불일치";
  if (a.kind==="draft" && b.kind==="draft" && a.message!==b.message) return "대상 일치 · 본문 차이";
  return "명령 일치";
}
