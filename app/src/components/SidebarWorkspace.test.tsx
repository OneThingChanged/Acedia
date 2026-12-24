import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Sidebar } from "./Sidebar";
import type { Agent } from "../types";
import { useDelegatedWait } from '../hooks/useDelegatedWait';
import { useCodexContextUsage } from "../hooks/useCodexContextUsage";
import { useSidebarSessionModels } from "../hooks/useSidebarSessionModels";
import { LS_SIDEBAR_FAVORITES, LS_SIDEBAR_FILTER, LS_SIDEBAR_SHOW_IDLE, LS_SIDEBAR_SHOW_SLEEPING } from "../lib/sidebarNavigation";
vi.mock('../hooks/useDelegatedWait', () => ({ useDelegatedWait: vi.fn(() => ({})) }));
vi.mock("../hooks/useCodexContextUsage", () => ({ useCodexContextUsage: vi.fn(() => ({})) }));
vi.mock("../hooks/useSidebarSessionModels", () => ({ useSidebarSessionModels: vi.fn(() => ({})) }));

const project = { id: "p", name: "Acedia", folder: "C:/Acedia", createdAt: 1 };
const agent = (id: string, extra: Partial<Agent> = {}): Agent => ({ id, projectId: "p", name: id, folder: project.folder, aiToolId: "codex", aiLabel: "Codex", dangerous: false, status: "idle", createdAt: 1, ...extra });
const callbacks = { onSelectProject: vi.fn(), onSelect: vi.fn(), onSelectScreen: vi.fn(), onRenameSession: vi.fn(), onContextMenu: vi.fn(), onNewProject: vi.fn(), onNewProjectFolder: vi.fn(), onNewSessionForProject: vi.fn(), onDeactivate: vi.fn(), onDragStart: vi.fn(), onDragEnd: vi.fn(), onMoveProject: vi.fn(), onReorderProjectFolder: vi.fn(), onProjectContextMenu: vi.fn(), onProjectFolderContextMenu: vi.fn() };
function render(agents: Agent[], extra: Partial<Parameters<typeof Sidebar>[0]> = {}) {
  return renderToStaticMarkup(<Sidebar {...callbacks} projects={[project]} projectFolders={[]} agents={agents} groups={[]} activeProjectId="p" activeGroupId={null} activeAgentId={null} inGroupAgentIds={new Set()} detachedAgentIds={new Set()} unreadCompletedAgentIds={new Set()} dragState={null} {...extra} />);
}

describe("workspace sidebar", () => {
  it("restores a fourth tab with only starred sessions regardless of idle and sleeping visibility", () => {
    const stored: Record<string,string> = {
      [LS_SIDEBAR_FILTER]: "favorites", [LS_SIDEBAR_SHOW_IDLE]: "false", [LS_SIDEBAR_SHOW_SLEEPING]: "false",
      "multiagent.sidebarExpandedProjects.v1": '["p"]',
      [LS_SIDEBAR_FAVORITES]: JSON.stringify(["star", "nap", "archived", "gone", "star"]),
    };
    vi.stubGlobal("localStorage", { getItem: (key: string) => stored[key] ?? null, setItem: vi.fn() });
    const html = render([agent("parent", { sidebarPinned: true }), agent("star", { sessionHierarchy: { parentId: "parent" } }),
      agent("nap", { deferredStart: true, resumeEligible: true }), agent("archived", { sidebarArchived: true })]);
    expect(html.match(/data-session-filter="/g)).toHaveLength(4);
    expect(html).toMatch(/data-session-filter="favorites" aria-pressed="true"[^]*?sidebar-session-filter-count">2</);
    expect(html.match(/data-sidebar-agent-id="star"/g)).toHaveLength(2);
    expect(html).toContain('data-sidebar-agent-id="nap"');
    expect(html).not.toContain('data-sidebar-agent-id="parent"');
    expect(html).toContain('aria-label="즐겨찾기 해제 · star"');
  });
  it("offers a separate favorite action on an unstarred session", () => {
    vi.stubGlobal("localStorage", { getItem: (key: string) => key === LS_SIDEBAR_FILTER ? "all" : null, setItem: vi.fn() });
    expect(render([agent("test")])).toContain('aria-label="즐겨찾기 추가 · test"');
  });
  it("keeps large Codex input counts in row details and removes them after compaction", () => {
    vi.stubGlobal("localStorage", { getItem: (key: string) => key === "multiagent.sidebarExpandedProjects.v1" ? '["p"]' : null, setItem: vi.fn() });
    const agents = [
      agent("large", { status: "working", runtimeStatus: "running" }),
      agent("small", { status: "working", runtimeStatus: "running" }),
      agent("offline", { status: "exited", runtimeStatus: "exited" }),
    ];
    vi.mocked(useCodexContextUsage).mockReturnValueOnce({ large: 430_449, small: 199_999, offline: 400_000 });
    const before = render(agents);
    expect(before).not.toContain("sidebar-context-tokens");
    expect(before).toContain("최근 Codex 요청의 입력 토큰 430,449개 (캐시 포함)");

    vi.mocked(useCodexContextUsage).mockReturnValueOnce({ large: 23_799, small: 199_999, offline: 400_000 });
    expect(render(agents)).not.toContain("최근 Codex 요청의 입력 토큰");
  });
  it("shows current models and Fast icons in both sidebar lists, with saved models as the fallback", () => {
    vi.stubGlobal("localStorage", { getItem: (key: string) => key === "multiagent.sidebarExpandedProjects.v1" ? '["p"]' : null, setItem: vi.fn() });
    vi.mocked(useSidebarSessionModels).mockReturnValueOnce({
      current: { model: "gpt-6.2-sol", serviceTier: "priority" },
      standard: { model: "gpt-6.2-sol", serviceTier: "default" },
    });
    const html = render([
      agent("current", { status: "running", modelSettings: { model: "gpt-6.1-sol" } }),
      agent("standard", { status: "running", modelSettings: { model: "gpt-6.1-sol", serviceTier: "fast" } }),
      agent("child", { sessionHierarchy: { parentId: "current", inheritModel: true } }),
      agent("review", { aiToolId: "claude", modelSettings: { model: "fable" } }),
      agent("unknown"),
    ]);
    expect(html.match(/sidebar-session-model-name">GPT-6\.2-Sol</g)).toHaveLength(4);
    expect(html.match(/sidebar-session-model-name">GPT-6\.1-Sol</g)).toHaveLength(2);
    expect(html.match(/sidebar-session-model-name">Claude Fable</g)).toHaveLength(2);
    expect(html.match(/sidebar-session-model-name">모델 미확인</g)).toHaveLength(2);
    expect(html.match(/class="sidebar-session-fast" title="Fast 모드"/g)).toHaveLength(2);
  });
  it('shows the same purple waiting border and count in project and recent rows while preserving unread results', () => {
    vi.stubGlobal('localStorage', { getItem: (key: string) => key === 'multiagent.sidebarExpandedProjects.v1' ? '["p"]' : null, setItem: vi.fn() });
    vi.mocked(useDelegatedWait).mockReturnValueOnce({ leader: { count: 1, childIds: ['child'], observedAt: 1000 } });
    const html = render([agent('leader', { status: 'running', runtimeStatus: 'running' }), agent('child', { status: 'working', runtimeStatus: 'running', sessionHierarchy: { parentId: 'leader' } })],
      { unreadCompletedAgentIds: new Set(['leader']) });
    expect(html.match(/data-delegated-wait="1"/g)).toHaveLength(2);
    expect(html.match(/data-child-wait="true"/g)).toHaveLength(2);
    expect(html.match(/status-background/g)).toHaveLength(2);
    expect(html).toContain('자식 작업 1개 대기'); expect(html).toContain('agent-completion-unread');
    expect(html).toContain('leader · 자식 작업 1개 대기 · 읽지 않은 작업 완료');
  });
  it('gives background waiting its own outline, count and accessible reason without hiding earlier completion evidence', () => {
    const html = render([agent('Claude', { aiToolId: 'claude', status: 'background', runtimeStatus: 'running',
      activity: { workStatus: 'background', source: 'terminal', receivedAt: 1, stateStartedAt: 1, backgroundCount: 2 } })], { unreadCompletedAgentIds: new Set(['Claude']) });
    expect(html).toContain('data-background-wait="true"'); expect(html).toContain('has-background-work');
    expect(html).not.toContain('data-child-wait');
    expect(html).toContain('status-background'); expect(html).toContain('백그라운드 2개 대기');
    expect(html).toContain('agent-completion-unread'); expect(html).not.toContain('sidebar-question-label');
  });
  it('keeps the child’s effective folder in its tooltip details', () => {
    const html = render([agent('parent'), agent('child', { folder: 'C:/stale', sessionHierarchy: { parentId: 'parent', inheritFolder: false, folderOverride: 'D:/AI2/PCGLab' } })]);
    expect(html).toMatch(/title="child\n[^\n]+D:\/AI2\/PCGLab/);
    expect(html).not.toContain('.../AI2/PCGLab'); expect(html).not.toContain('C:/stale');
    expect(html).toContain('상위 세션: parent');
  });
  it('defaults to hiding sleeping and stopped children in both Active lists while preserving active children and counts', () => {
    vi.stubGlobal('localStorage', { getItem: (key: string) => key === 'multiagent.sessionFilter.v1' ? 'active' : key === 'multiagent.sidebarExpandedProjects.v1' ? '["p"]' : null, setItem: vi.fn() });
    const parent = agent('parent', { status: 'working', runtimeStatus: 'running' });
    const sleeping = agent('sleep', { deferredStart: true, resumeEligible: true, sessionHierarchy: { parentId: 'parent' } });
    const stopped = agent('stopped', { status: 'exited', runtimeStatus: 'exited', sessionHierarchy: { parentId: 'parent' } });
    const active = agent('active', { status: 'working', runtimeStatus: 'running', sessionHierarchy: { parentId: 'parent' } });
    const html = render([parent, sleeping, stopped, active]);
    expect(html).not.toContain('data-sidebar-agent-id="sleep"'); expect(html).not.toContain('data-sidebar-agent-id="stopped"');
    expect(html.match(/data-sidebar-agent-id="active"/g)).toHaveLength(2);
    expect(html).toMatch(/data-session-filter="active" aria-pressed="true"[^]*?sidebar-session-filter-count">2</);
    expect(html).toMatch(/data-session-filter="sleeping" aria-pressed="false"[^]*?sidebar-session-filter-count">1</);
  });
  it('keeps stopped children and their sleeping descendants visible in both Active trees without starting or counting them as active', () => {
    const saved:Record<string,string>={'multiagent.sessionFilter.v1':'active','multiagent.sidebarExpandedProjects.v1':'["p"]'};
    vi.stubGlobal('localStorage',{getItem:(key:string)=>saved[key]??null,setItem:vi.fn()});
    const parent=agent('parent',{status:'working',runtimeStatus:'running',sidebarShowInactiveChildren:true});
    const child=agent('stopped',{deferredStart:true,resumeEligible:false,sessionHierarchy:{parentId:parent.id}});
    const sleeping=agent('sleep',{deferredStart:true,resumeEligible:true,sessionHierarchy:{parentId:child.id}});
    const html=render([parent,child,sleeping,agent('unrelated')]);
    for(const id of ['stopped','sleep']) expect(html.match(new RegExp(`data-sidebar-agent-id="${id}"`,'g'))).toHaveLength(2);
    expect(html.match(/data-sidebar-parent-id="stopped"/g)).toHaveLength(2);
    expect(html).not.toContain('data-sidebar-agent-id="unrelated"');
    expect(html).toMatch(/data-session-filter="active" aria-pressed="true"[^]*?sidebar-session-filter-count">1</);
    expect(html).toMatch(/data-session-filter="sleeping" aria-pressed="false"[^]*?sidebar-session-filter-count">1</);
  });
  it('shows sleeping children of an active parent in both lists, keeping their status and runtime-only counts', () => {
    const saved:Record<string,string>={'multiagent.sessionFilter.v1':'active','multiagent.sidebarExpandedProjects.v1':'["p"]'};
    vi.stubGlobal('localStorage',{getItem:(key:string)=>saved[key]??null,setItem:vi.fn()});
    const parent=agent('RnDHub',{status:'working',runtimeStatus:'running',sidebarShowInactiveChildren:true});
    const child=agent('Shader',{deferredStart:true,resumeEligible:true,sessionHierarchy:{parentId:'RnDHub',createdById:'AIHub'}});
    const unrelated=agent('unrelated',{deferredStart:true,resumeEligible:true});
    const html=render([parent,child,unrelated]);
    expect(html.match(/data-sidebar-agent-id="Shader"/g)).toHaveLength(2);
    expect(html.match(/data-sidebar-parent-id="RnDHub"/g)).toHaveLength(2);
    expect(html).toContain('status-sleeping');expect(html).toContain('Sleeping');
    expect(html).not.toContain('data-sidebar-agent-id="unrelated"');
    expect(html).toMatch(/data-session-filter="active" aria-pressed="true"[^]*?sidebar-session-filter-count">1</);
    expect(html).toMatch(/data-session-filter="sleeping" aria-pressed="false"[^]*?sidebar-session-filter-count">2</);
  });
  it.each([[false, true], [true, false], [false, false]])('restores independent Sleeping (%s) and Idle (%s) icon choices in both lists', (sleeping, idle) => {
    const saved: Record<string, string> = { [LS_SIDEBAR_SHOW_SLEEPING]: String(sleeping), [LS_SIDEBAR_SHOW_IDLE]: String(idle), 'multiagent.sidebarExpandedProjects.v1': '["p"]' };
    vi.stubGlobal('localStorage', { getItem: (key: string) => saved[key] ?? null, setItem: vi.fn() });
    const html = render([
      agent('sleep', { deferredStart: true, resumeEligible: true }), agent('idle'),
      agent('live-idle', { status: 'running', runtimeStatus: 'running' }),
      agent('stopped', { status: 'exited', runtimeStatus: 'exited' }),
      agent('working', { status: 'working', runtimeStatus: 'running' }),
      agent('question', { status: 'question', runtimeStatus: 'running' }),
    ]);
    expect(html).toMatch(new RegExp(`최근 대화</span><button[^>]+aria-pressed="${sleeping}" aria-label="휴면 세션 표시"`));
    expect(html).toContain(`aria-pressed="${idle}" aria-label="대기 세션 표시"`);
    const count = (id: string) => html.split(`data-sidebar-agent-id="${id}"`).length - 1;
    expect(count('sleep')).toBe(sleeping ? 2 : 0);
    expect(count('idle')).toBe(idle ? 2 : 0);
    for (const id of ['live-idle', 'stopped', 'working', 'question']) expect(count(id)).toBe(2);
  });
  it.each(['all', 'active'])('keeps green terminals in both %s trees when idle sessions are hidden', filter => {
    const saved: Record<string, string> = { [LS_SIDEBAR_FILTER]: filter, [LS_SIDEBAR_SHOW_IDLE]: 'false',
      [LS_SIDEBAR_SHOW_SLEEPING]: 'false', 'multiagent.sidebarExpandedProjects.v1': '["p"]' };
    vi.stubGlobal('localStorage', { getItem: (key: string) => saved[key] ?? null, setItem: vi.fn() });
    const html = render([
      agent('lead', { status: 'running', runtimeStatus: 'running' }),
      ...(['idle', 'unknown', 'done'] as const).map(workStatus => agent('child-' + workStatus, {
        status: 'running', runtimeStatus: 'running', sessionHierarchy: { parentId: 'lead' },
        activity: { source: 'hook', workStatus, receivedAt: 1, stateStartedAt: 1 },
      })),
      agent('legacy', { status: 'running' }), agent('inactive', { runtimeStatus: 'idle' }),
      agent('sleeping', { deferredStart: true, resumeEligible: true }),
    ]);
    for (const id of ['lead', 'child-idle', 'child-unknown', 'child-done', 'legacy']) {
      expect(html.split(`data-sidebar-agent-id="${id}"`).length - 1).toBe(2);
    }
    expect(html.match(/class="status status-running"/g)).toHaveLength(10);
    expect(html).not.toContain('data-sidebar-agent-id="inactive"');
    expect(html).not.toContain('data-sidebar-agent-id="sleeping"');
  });
  it('keeps the ancestors of visible work but filters out other inactive children in Active', () => {
    const saved: Record<string, string> = { [LS_SIDEBAR_FILTER]: 'active', [LS_SIDEBAR_SHOW_SLEEPING]: 'false', [LS_SIDEBAR_SHOW_IDLE]: 'false' };
    vi.stubGlobal('localStorage', { getItem: (key: string) => saved[key] ?? null, setItem: vi.fn() });
    const html = render([
      agent('lead', { status: 'working', runtimeStatus: 'running', sidebarShowInactiveChildren: true }),
      agent('sleep-with-work', { deferredStart: true, resumeEligible: true, sessionHierarchy: { parentId: 'lead' } }),
      agent('active-child', { status: 'working', runtimeStatus: 'running', sessionHierarchy: { parentId: 'sleep-with-work' } }),
      agent('sleep-without-work', { deferredStart: true, resumeEligible: true, sessionHierarchy: { parentId: 'lead' } }),
      agent('idle-child', { sessionHierarchy: { parentId: 'lead' } }),
    ]);
    expect(html).toContain('data-sidebar-parent-id="sleep-with-work"');
    expect(html).toContain('data-sidebar-agent-id="active-child"');
    expect(html).not.toContain('data-sidebar-agent-id="sleep-without-work"');
    expect(html).not.toContain('data-sidebar-agent-id="idle-child"');
  });
  it('restores a usable tab and reset action when saved visibility hides the Sleeping tab results', () => {
    const saved: Record<string, string> = { [LS_SIDEBAR_FILTER]: 'sleeping', [LS_SIDEBAR_SHOW_SLEEPING]: 'false' };
    vi.stubGlobal('localStorage', { getItem: (key: string) => saved[key] ?? null, setItem: vi.fn() });
    const html = render([agent('sleep', { deferredStart: true, resumeEligible: true })]);
    expect(html).toContain('data-session-filter="all" aria-pressed="true"');
    expect(html).toContain('현재 표시 설정에 맞는 대화가 없습니다.');
    expect(html).toContain('필터 초기화 · 전체 보기');
  });
  it('renders reparented Shader sessions once under RnDHub with their current parent label', () => {
    const children=['ShaderLevelUp','ShaderNoiseBall','ShaderSkinner'].map(id=>agent(id,{sessionHierarchy:{parentId:'RnDHub',createdById:'AIHub'}}));
    const html=render([agent('RnDHub'),...children]);
    expect(html).toContain('data-sidebar-parent-id="RnDHub"');
    expect(html).toContain('aria-label="RnDHub 하위 세션 접기"');
    for(const child of children) {
      expect(html.match(new RegExp(`data-sidebar-agent-id="${child.id}"`,'g'))).toHaveLength(1);
      expect(html.indexOf(`data-sidebar-agent-id="${child.id}"`)).toBeGreaterThan(html.indexOf('data-sidebar-parent-id="RnDHub"'));
    }
    expect(html).toContain('상위 세션: RnDHub'); expect(html).not.toContain('↳ AIHub');
  });
  it('restores collapsed families while retaining their parent toggle and counts', () => {
    vi.stubGlobal('localStorage',{getItem:(key:string)=>key==='multiagent.sidebarCollapsedSessionFamilies.v1'?'["RnDHub"]':null,setItem:vi.fn()});
    const html=render([agent('RnDHub'),agent('Shader',{sessionHierarchy:{parentId:'RnDHub',createdById:'AIHub'}})]);
    expect(html).toContain('data-sidebar-agent-id="RnDHub"');
    expect(html).toContain('aria-expanded="false" aria-controls="sidebar-session-children-recent-RnDHub"');
    expect(html).not.toContain('data-sidebar-agent-id="Shader"');
    expect(html).toContain('하위 세션 1개');
  });
  it('keeps an inactive parent as tree context for active child results without counting it as active', () => {
    vi.stubGlobal('localStorage',{getItem:(key:string)=>key==='multiagent.sessionFilter.v1'?'active':null,setItem:vi.fn()});
    const html=render([agent('RnDHub'),agent('Shader',{status:'working',sessionHierarchy:{parentId:'RnDHub',createdById:'AIHub'}})]);
    expect(html).toContain('data-sidebar-agent-id="RnDHub"'); expect(html).toContain('data-sidebar-parent-id="RnDHub"');
    expect(html).toContain('data-sidebar-agent-id="Shader"');
    expect(html).toMatch(/data-session-filter="active" aria-pressed="true"[^]*?sidebar-session-filter-count">1</);
  });
  afterEach(() => vi.unstubAllGlobals());
  it("keeps recent conversations available even when their project folder is collapsed", () => {
    vi.stubGlobal("localStorage", { getItem: (key: string) => key === "multiagent.collapsedProjectFolders.v1" ? '["f"]' : null, setItem: vi.fn() });
    const html = render([agent("RECENT")], { projects: [{ ...project, projectFolderId: "f" }], projectFolders: [{ id: "f", name: "개발", machineKey: "local", createdAt: 1 }] });
    expect(html).toContain('data-sidebar-agent-id="RECENT"');
    expect(html).toContain("새 대화"); expect(html).toContain("최근 대화");
    expect(html).not.toContain("project-session-list");
  });
  it("starts projects folded independently of the session picker's saved expansion", () => {
    vi.stubGlobal("localStorage", { getItem: (key: string) => key === "multiagent.expandedProjects.v1" ? '["p"]' : null, setItem: vi.fn() });
    const html = render([agent("RECENT")]);
    expect(html).toContain('aria-expanded="false" aria-controls="sidebar-project-sessions-p"');
    expect(html).not.toContain('class="project-session-list"');
    expect(html).toContain('data-sidebar-agent-id="RECENT"');
  });
  it("restores only expanded projects, orders their conversations and excludes archived entries", () => {
    vi.stubGlobal("localStorage", { getItem: (key: string) => key === "multiagent.sidebarExpandedProjects.v1" ? '["p","deleted"]' : null, setItem: vi.fn() });
    const html = render([
      agent("old", { createdAt: 1 }), agent("recent", { lastOpenedAt: 20 }),
      agent("pinned", { sidebarPinned: true }), agent("archived", { sidebarArchived: true }),
      agent("other", { projectId: "q" }),
    ], { projects: [project, { ...project, id: "q", name: "Other project" }], detachedAgentIds: new Set(["recent"]) });
    const nested = html.match(/<ul class="project-session-list"[^>]*>([\s\S]*?)<\/ul>/)?.[1] || "";
    expect(nested.indexOf('data-sidebar-agent-id="pinned"')).toBeLessThan(nested.indexOf('data-sidebar-agent-id="recent"'));
    expect(nested.indexOf('data-sidebar-agent-id="recent"')).toBeLessThan(nested.indexOf('data-sidebar-agent-id="old"'));
    expect(nested).not.toContain('data-sidebar-agent-id="archived"');
    expect(nested).not.toContain('data-sidebar-agent-id="other"');
    expect(nested).toMatch(/data-sidebar-agent-id="recent"[^>]+tabindex="-1" aria-disabled="true"/);
    expect(nested).not.toContain('aria-label="recent 대화 메뉴"');
    expect(html).not.toContain('id="sidebar-project-sessions-q"');
    expect(nested).not.toContain("deactivate-btn");
  });
  it("applies the selected status to folded project sessions as well as recents", () => {
    const saved: Record<string, string> = { "multiagent.sidebarExpandedProjects.v1": '["p"]', "multiagent.sessionFilter.v1": "sleeping" };
    vi.stubGlobal("localStorage", { getItem: (key: string) => saved[key] ?? null, setItem: vi.fn() });
    const html = render([agent("sleeping", { deferredStart: true, resumeEligible: true }), agent("running", { status: "working", runtimeStatus: "running" })]);
    const nested = html.match(/<ul class="project-session-list"[^>]*>([\s\S]*?)<\/ul>/)?.[1] || "";
    expect(nested).toContain('data-sidebar-agent-id="sleeping"');
    expect(nested).not.toContain('data-sidebar-agent-id="running"');
  });
  it("offers archived restoration without rendering hidden conversations in navigation", () => {
    const html = render([agent("hidden", { sidebarArchived: true }), agent("visible", { sidebarPinned: true })]);
    expect(html).not.toContain('data-sidebar-agent-id="hidden"');
    expect(html).toContain('data-sidebar-agent-id="visible"');
    expect(html).toContain("고정"); expect(html).toContain("보관한 대화");
    expect(html).not.toContain("deactivate-btn");
  });
  it("highlights questions in both sidebar lists even while awaiting child work or carrying unread completion", () => {
    vi.stubGlobal("localStorage", { getItem: (key: string) => key === "multiagent.sidebarExpandedProjects.v1" ? '["p"]' : null, setItem: vi.fn() });
    vi.mocked(useDelegatedWait).mockReturnValueOnce({ question: { count: 1, childIds: ["child"], observedAt: 1000 } });
    const html = render([
      agent("question", { aiToolId: "claude", status: "question", runtimeStatus: "running" }),
      agent("child", { status: "working", runtimeStatus: "running", sessionHierarchy: { parentId: "question" } }),
      agent("foreign"),
    ], { activeAgentId: "question", detachedAgentIds: new Set(["foreign"]), unreadCompletedAgentIds: new Set(["question"]) });
    expect(html.match(/data-sidebar-agent-id="question" data-question-wait="true"/g)).toHaveLength(2);
    expect(html.match(/data-question-wait="true"/g)).toHaveLength(2);
    expect(html.match(/status-question/g)).toHaveLength(2);
    expect(html.match(/data-delegated-wait="1"/g)).toHaveLength(2);
    expect(html).not.toContain('data-background-wait="true"');
    expect(html).toContain("질문 · 답변 대기"); expect(html).toContain("읽지 않은 작업 완료");
    expect(html).not.toContain('agent-completion-badge');
    expect(html).toMatch(/data-sidebar-agent-id="foreign"[^>]+tabindex="-1" aria-disabled="true"/);
    expect(html).not.toContain('aria-label="foreign 대화 메뉴"');
  });
  it("retains configured keyboard hints and an accessible collapsed rail", () => {
    const html = render([], { collapsed: true, newSessionShortcut: "Ctrl+T", onToggleCollapsed: vi.fn() });
    expect(html).toContain("sidebar-workspace-collapsed"); expect(html).toContain('aria-label="사이드바 펼치기"');
    expect(html).toContain("Ctrl+T");
  });
  it("provides inline session/project search and notifications without duplicate search buttons or settings", () => {
    const html = render([], { onOpenAttention: vi.fn(), attentionUnreadCount: 7 });
    expect(html).not.toContain("sidebar-search-button"); expect(html).toContain("sidebar-notifications-unread");
    expect(html).toContain("읽지 않은 항목 7개"); expect(html).toContain('class="sidebar-notification-count"');
    expect(html).toContain('type="search"'); expect(html).toContain('aria-label="세션과 프로젝트 검색"'); expect(html).not.toContain('sidebar-settings');
    expect(html).not.toContain("sidebar-routing"); expect(html).not.toContain("sidebar-account");
  });
});
