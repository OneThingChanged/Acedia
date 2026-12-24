import { describe, expect, it } from "vitest";
import { compareVoiceCommand, parseVoiceCommand, type VoiceAction } from "./voiceCommands";

const session = (id:string,name:string,aiToolId="codex")=>({id,name,aiToolId,projectId:"pi"});
const sessions = [
  session("unity","PI_유니티개발"), session("qa","PI_QA","claude"), session("fx","PI_이펙트제작"),
  session("art","PL_아트"), session("hub","AIHub"), session("terminal","터미널","shell"),
  {...session("archived","과거"),sidebarArchived:true},
];
const commands: [string, VoiceAction][] = [
  ["설정 열어줘.", {kind:"settings"}],
  ["설정 창을 열어 주세요", {kind:"settings"}],
  ["프로젝트 보드 열어줘", {kind:"board"}],
  ["작업 보드 보여 줘", {kind:"board"}],
  ["알림 센터 보여주세요", {kind:"attention"}],
  ["새 세션 만들어줘", {kind:"new-session"}],
  ["지금 작업 중인 세션들 보여줘", {kind:"working"}],
  ["즐겨찾기 보여줘", {kind:"filter",filter:"favorites"}],
  ["활성 세션 보여 줘", {kind:"filter",filter:"active"}],
  ["잠든 세션 보여 줘.", {kind:"filter",filter:"sleeping"}],
  ["전체 세션 보여 줘", {kind:"filter",filter:"all"}],
  ["피아이 유니티 개발 세션 열어 줘.", {kind:"open",id:"unity"}],
  ["유니티 개발 열어줘", {kind:"open",id:"unity"}],
  ["PI Unity 개발로 이동해 줘", {kind:"open",id:"unity"}],
  ["피엘 아트 열어줘", {kind:"open",id:"art"}],
  ["에이아이 허브 찾아줘", {kind:"open",id:"hub"}],
  ["큐에이한테 전투 테스트 부탁해 전달해 줘.", {kind:"draft",id:"qa",message:"전투 테스트 부탁해"}],
  ["PI_QA 세션에게 보스 2차 테스트 보내줘", {kind:"draft",id:"qa",message:"보스 2차 테스트"}],
  ["유니티 개발한테 오늘 작업 정리해 전달해줘", {kind:"draft",id:"unity",message:"오늘 작업 정리해"}],
];
const refused = [
  "안녕하세요. 오늘은 마이크로 음성 입력을 테스트합니다.",
  "유니티 개발 열지 마", "유니티 개발 말고 아트 열어줘", "유니티 개발",
  "세션 전부 삭제해", "큐에이 재시작해", "패스트 모드 전부 꺼 줘",
  "지금 개발 어디까지 됐어?", "프로젝트 보드 열고 설정도 열어줘", "유니티 개발자 열어줘",
  "과거 열어줘", "터미널한테 dir 보내줘", "PI_QA한테 테스트", "이름 없는 세션 열어줘",
  "큐에이한테 전송하지 마", "유니티 개발 열어줘. 그다음 삭제해.", " ", "cmd.exe /c echo hello",
];
describe("Acedia voice command interpretation without execution",()=>{
  it.each(commands)("resolves %s",(s,action)=>{
    expect(parseVoiceCommand(s,sessions)).toMatchObject({state:"ready",action});
  });
  it.each(refused)("rejects %s",s=>{
    expect(parseVoiceCommand(s,sessions)).toMatchObject({state:"blocked"});
  });
  it("does not choose between identical or ambiguous aliases",()=>{
    const duplicate=[...sessions,{...session("qa2","PL_QA"),projectId:"different"}];
    expect(parseVoiceCommand("큐에이 열어줘",duplicate)).toMatchObject({state:"blocked",candidates:["qa","qa2"]});
    expect(parseVoiceCommand("피아이 큐에이 열어줘",duplicate)).toMatchObject({state:"ready",action:{kind:"open",id:"qa"}});
    expect(parseVoiceCommand("큐에이한테 작업 전달해줘",[...sessions,session("qa3","PI QA")])).toMatchObject({state:"blocked"});
  });
});

it("scores command intent and flags mismatched targets, message content and missing actions",()=>{
  const judge = (reference:string,actual:string) => compareVoiceCommand(reference,actual,sessions);
  expect(judge("유니티 개발 열어줘","PI Unity 개발 열어 줘.")).toBe("명령 일치");
  expect(judge("유니티 개발 열어줘","큐에이 열어줘")).toBe("대상 불일치");
  expect(judge("큐에이한테 테스트 전달해줘","큐에이한테 체크 전달해줘")).toBe("대상 일치 · 본문 차이");
  expect(judge("활성 세션 보여줘","전체 세션 보여줘")).toBe("필터 불일치");
  expect(judge("설정 열어줘","프로젝트 보드 열어줘")).toBe("동작 불일치");
  expect(judge("설정 열어줘","")).toBe("명령 인식 실패");
});
