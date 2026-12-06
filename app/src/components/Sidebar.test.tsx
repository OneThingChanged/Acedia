import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SidebarProjectTree as Sidebar } from "./SidebarProjectTree";
import { Sidebar as WorkspaceSidebar } from "./Sidebar";
import type { Agent, Group, Project, ProjectFolder } from "../types";

function renderSidebar(
  projects: Project[],
  agents: Agent[] = [],
  groups: Group[] = [],
  activeGroupId: string | null = null,
  options: {
    detachedAgentIds?: Set<string>;
    unreadCompletedAgentIds?: Set<string>;
    sessionPickerMode?: boolean;
    detachedLabel?: string;
    projectFolders?: ProjectFolder[];
    browserHub?: boolean;
    workspace?: boolean;
  } = {}
) {
  const Component = options.workspace ? WorkspaceSidebar : Sidebar;
  return renderToStaticMarkup(
    <Component
      projects={projects}
      projectFolders={options.projectFolders ?? []}
      agents={agents}
      groups={groups}
      activeProjectId={projects[0]?.id ?? null}
      activeGroupId={activeGroupId}
      activeAgentId={null}
      inGroupAgentIds={new Set()}
      detachedAgentIds={options.detachedAgentIds ?? new Set()}
      unreadCompletedAgentIds={options.unreadCompletedAgentIds ?? new Set()}
      dragState={null}
      browserHubActive={options.browserHub}
      browserCount={options.browserHub ? 2 : 0}
      onOpenBrowserHub={options.browserHub ? () => {} : undefined}
      onSelectProject={() => {}}
      onSelect={() => {}}
      onSelectScreen={() => {}}
      onRenameSession={() => {}}
      onContextMenu={() => {}}
      onNewProject={() => {}}
      onNewProjectFolder={() => {}}
      onNewSessionForProject={() => {}}
      onDeactivate={() => {}}
      onDragStart={() => {}}
      onDragEnd={() => {}}
      onMoveProject={() => {}}
      onReorderProjectFolder={() => {}}
      onProjectContextMenu={() => {}}
      onProjectFolderContextMenu={() => {}}
      sessionPickerMode={options.sessionPickerMode}
      detachedLabel={options.detachedLabel}
    />
  );
}

function agent(id: string, projectId: string): Agent {
  return {
    id,
    projectId,
    name: id.toUpperCase(),
    folder: `K:\\AI\\${projectId}`,
    aiToolId: "codex",
    aiLabel: "Codex",
    dangerous: false,
    status: "idle",
    createdAt: 1,
  };
}

function stubSidebarState(values: Record<string, string>) {
  const state = new Map(Object.entries(values));
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => state.get(key) ?? null,
    setItem: (key: string, value: string) => state.set(key, value),
  });
}

describe("Sidebar", () => {
  it("classifies restored blue sessions as Sleeping and excludes them from Active", () => {
    const projects = [{ id: "p", name: "Project", folder: "C:/p", createdAt: 1 }];
    const sleeping = [{ ...agent("dormant", "p"), deferredStart: true, resumeEligible: true }];
    stubSidebarState({ "multiagent.sessionFilter.v1": "sleeping" });
    const html = renderSidebar(projects, sleeping);
    expect(html).toContain("DORMANT");
    expect(html).toContain("status-sleeping");
    expect(html).toContain('title="Sleeping · 클릭하면 시작"');
    expect(html).toContain('data-session-filter="sleeping" aria-pressed="true"');
    stubSidebarState({ "multiagent.sessionFilter.v1": "active" });
    expect(renderSidebar(projects, sleeping)).not.toContain("DORMANT");
  });

  it("shows never-started and deactivated sessions only in All without blue markers", () => {
    const projects = [{ id: "p", name: "Project", folder: "C:/p", createdAt: 1 }];
    const inactive = { ...agent("never-started", "p"), deferredStart: true, resumeEligible: false };
    stubSidebarState({ "multiagent.activeOnly.v1": "1" });
    expect(renderSidebar(projects, [inactive])).not.toContain("NEVER-STARTED");
    stubSidebarState({ "multiagent.sessionFilter.v1": "sleeping" });
    expect(renderSidebar(projects, [inactive])).not.toContain("NEVER-STARTED");
    stubSidebarState({ "multiagent.activeOnly.v1": "0" });
    const html = renderSidebar(projects, [inactive]);
    expect(html).toContain("NEVER-STARTED");
    expect(html).toContain("status-idle");
    expect(html).not.toContain("status-sleeping");
  });

  it("keeps starting, recovering and live work states in Active, including questions", () => {
    const projects = [{ id: "p", name: "Project", folder: "C:/p", createdAt: 1 }];
    const active: Agent[] = ["starting", "recovering", "running", "working", "waiting", "blocked"].map((status) => ({
      ...agent(status, "p"), status: status as Agent["status"],
    }));
    const inactive: Agent[] = ["idle", "exited", "unreachable"].map((status) => ({
      ...agent(status, "p"), status: status as Agent["status"], resumeEligible: true,
    }));
    stubSidebarState({ "multiagent.sessionFilter.v1": "active" });
    const html = renderSidebar(projects, [...active, ...inactive]);
    for (const entry of active) expect(html).toContain(entry.name);
    for (const entry of inactive) expect(html).not.toContain(`>${entry.name}<`);
    expect(html).not.toContain("status-sleeping");
  });

  it("surfaces a working child ahead of idle sessions even when its parent is old and stopped", () => {
    const projects = [{ id: "p", name: "Project", folder: "C:/p", createdAt: 1 }];
    const parent = agent("old-parent", "p");
    const child = { ...agent("working-child", "p"), status: "working" as const, sessionHierarchy: { parentId: parent.id } };
    const ready = { ...agent("recent-idle", "p"), status: "running" as const, lastOpenedAt: Date.now() };
    const options = { workspace: true };
    const renderRows = (rows: Agent[]) => renderSidebar(projects, rows, [], null, options);

    stubSidebarState({ "multiagent.sessionFilter.v1": "active" });
    const active = renderRows([ready, parent, child]);
    expect([...active.matchAll(/data-sidebar-agent-id="([^"]+)"/g)].map(([, id]) => id)).toEqual([
      parent.id, child.id, ready.id,
    ]);
    expect(active).toContain(`data-sidebar-parent-id="${parent.id}"`);

    const idle = renderRows([ready, parent, { ...child, status: "running" }]);
    expect(idle.indexOf(`data-sidebar-agent-id="${ready.id}"`)).toBeLessThan(idle.indexOf(`data-sidebar-agent-id="${child.id}"`));

    stubSidebarState({ "multiagent.sessionFilter.v1": "all" });
    const all = renderRows([ready, parent, child]);
    expect(all.indexOf(`data-sidebar-agent-id="${ready.id}"`)).toBeLessThan(all.indexOf(`data-sidebar-agent-id="${child.id}"`));
  });

  it("uses the saved Sleeping filter ahead of the old active-only preference", () => {
    stubSidebarState({ "multiagent.sessionFilter.v1": "sleeping", "multiagent.activeOnly.v1": "1" });
    const html = renderSidebar(
      [{ id: "p", name: "Project", folder: "C:/p", createdAt: 1 }],
      [
        { ...agent("awake", "p"), status: "running" },
        { ...agent("suspended", "p"), deferredStart: true, resumeEligible: true, idleResumeSessionId: "original" },
      ],
    );
    expect(html).toContain("SUSPENDED");
    expect(html).not.toContain("AWAKE");
    expect(html).toContain("Sleeping · 유휴 자동 중지 · 클릭하면 원래 대화 복원");
    const counts = [...html.matchAll(/sidebar-session-filter-count">(\d+)/g)].map(([, count]) => Number(count));
    expect(counts).toEqual([2, 1, 1]);
  });

  it("migrates the old active-only preference when the new value is absent or invalid", () => {
    const projects = [{ id: "p", name: "Project", folder: "C:/p", createdAt: 1 }];
    for (const saved of [undefined, "invalid"]) {
      stubSidebarState({ "multiagent.activeOnly.v1": "1", ...(saved ? { "multiagent.sessionFilter.v1": saved } : {}) });
      const html = renderSidebar(projects, [{ ...agent("awake", "p"), status: "running" }]);
      expect(html).toContain("AWAKE");
      expect(html).toContain('data-session-filter="active" aria-pressed="true"');
    }
  });

  it("hides projects and virtual folders without sessions in the selected state", () => {
    stubSidebarState({ "multiagent.sessionFilter.v1": "sleeping" });
    const html = renderSidebar(
      [
        { id: "awake-p", name: "Awake project", folder: "C:/awake", createdAt: 1, projectFolderId: "awake-f" },
        { id: "sleep-p", name: "Sleeping project", folder: "C:/sleep", createdAt: 1, projectFolderId: "sleep-f" },
      ],
      [
        { ...agent("awake", "awake-p"), status: "running" },
        { ...agent("dormant", "sleep-p"), deferredStart: true, resumeEligible: true },
      ], [], null,
      { projectFolders: [
        { id: "awake-f", name: "Awake folder", machineKey: "local", createdAt: 1 },
        { id: "sleep-f", name: "Sleeping folder", machineKey: "local", createdAt: 1 },
      ] },
    );
    expect(html).toContain("Sleeping folder");
    expect(html).toContain("Sleeping project");
    expect(html).not.toContain("Awake folder");
    expect(html).not.toContain("Awake project");
  });

  it("offers a way back to All when there are no Sleeping sessions", () => {
    stubSidebarState({ "multiagent.sessionFilter.v1": "sleeping" });
    const html = renderSidebar(
      [{ id: "p", name: "Project", folder: "C:/p", createdAt: 1 }],
      [{ ...agent("awake", "p"), status: "running" }],
    );
    expect(html).toContain("Sleeping 세션 없음");
    expect(html).toContain("필터 초기화 · 전체 보기");
    expect(html).not.toContain("project-node");
  });

  afterEach(() => vi.unstubAllGlobals());

  it("shows projects that do not have sessions yet", () => {
    const html = renderSidebar([
      {
        id: "project-empty",
        name: "Empty Project",
        folder: "K:\\AI\\Empty",
        createdAt: 1,
      },
    ]);

    expect(html).toContain("Empty Project");
    expect(html).toContain("프로젝트 행의 + 버튼으로 세션을 시작하세요");
  });

  it("places the global browser hub above the project section", () => {
    const html = renderSidebar([], [], [], null, { browserHub: true });

    expect(html).toContain("브라우저 모아보기");
    expect(html).toContain("browser-hub-sidebar-count\">2");
    expect(html.indexOf("브라우저 모아보기")).toBeLessThan(html.indexOf("Projects"));
  });

  it("shows split groups above projects as colored screens", () => {
    const projects: Project[] = [
      { id: "project-a", name: "Project A", folder: "K:\\AI\\A", createdAt: 1 },
      { id: "project-b", name: "Project B", folder: "K:\\AI\\B", createdAt: 1 },
    ];
    const agents = [
      agent("a", "project-a"),
      agent("b", "project-b"),
      agent("c", "project-a"),
      agent("d", "project-b"),
    ];
    const groups: Group[] = [
      {
        id: "screen-ab",
        layout: {
          type: "split",
          id: "split-ab",
          direction: "h",
          sizes: [0.5, 0.5],
          children: [
            { type: "leaf", id: "leaf-a", tabs: ["a"], activeIndex: 0 },
            { type: "leaf", id: "leaf-b", tabs: ["b"], activeIndex: 0 },
          ],
        },
      },
      {
        id: "screen-cd",
        layout: {
          type: "split",
          id: "split-cd",
          direction: "v",
          sizes: [0.5, 0.5],
          children: [
            { type: "leaf", id: "leaf-c", tabs: ["c"], activeIndex: 0 },
            { type: "leaf", id: "leaf-d", tabs: ["d"], activeIndex: 0 },
          ],
        },
      },
    ];

    const html = renderSidebar(projects, agents, groups, "screen-ab");

    expect(html).toContain("SCREENS");
    expect(html).toContain("Screen 1");
    expect(html).toContain("(A + B)");
    expect(html).toContain("Screen 2");
    expect(html).toContain("(C + D)");
    expect(html.match(/>S1<\/span>/g)).toHaveLength(2);
    expect(html.match(/>S2<\/span>/g)).toHaveLength(2);
    expect(html).toContain("screen-group-row-active");
  });

  it("does not promote a tab-only group to a screen", () => {
    const projects: Project[] = [
      { id: "project-a", name: "Project A", folder: "K:\\AI\\A", createdAt: 1 },
    ];
    const agents = [agent("a", "project-a"), agent("b", "project-a")];
    const groups: Group[] = [
      {
        id: "tabs-ab",
        layout: {
          type: "leaf",
          id: "leaf-ab",
          tabs: ["a", "b"],
          activeIndex: 0,
        },
      },
    ];

    const html = renderSidebar(projects, agents, groups);

    expect(html).not.toContain("SCREENS");
    expect(html).not.toContain(">S1</span>");
  });

  it("shows management controls and unavailable sessions in picker mode", () => {
    const projects: Project[] = [
      { id: "project-a", name: "Project A", folder: "K:\\AI\\A", createdAt: 1 },
    ];
    const html = renderSidebar(
      projects,
      [agent("available", "project-a"), agent("busy", "project-a")],
      [],
      null,
      {
        detachedAgentIds: new Set(["busy"]),
        sessionPickerMode: true,
        detachedLabel: "사용 중",
      }
    );

    expect(html).toContain("Projects · 세션 선택");
    expect(html).toContain("AVAILABLE");
    expect(html).toContain("BUSY");
    expect(html).toContain("사용 중");
    expect(html).toContain('title="New project"');
    expect(html).toContain('title="활성 세션만 보기"');
    expect(html).not.toContain('title="Remove session"');
  });

  it("marks sessions with unread completed work", () => {
    const projects: Project[] = [
      { id: "project-a", name: "Project A", folder: "K:\\AI\\A", createdAt: 1 },
    ];
    const html = renderSidebar(
      projects,
      [agent("done", "project-a"), agent("read", "project-a")],
      [],
      null,
      { unreadCompletedAgentIds: new Set(["done"]) }
    );

    expect(html).toContain("agent-completion-unread");
    expect(html).toContain("읽지 않은 작업 완료");
    expect(html.match(/aria-label="[^"]+ · 읽지 않은 작업 완료"/g)).toHaveLength(1);
    expect(html).not.toContain('agent-completion-badge');
  });

  it("uses the sidebar x action only to deactivate a session", () => {
    const projects: Project[] = [
      { id: "project-a", name: "Project A", folder: "K:\\AI\\A", createdAt: 1 },
    ];
    const html = renderSidebar(projects, [agent("session-a", "project-a")]);

    expect(html).toContain('title="세션 비활성화"');
    expect(html).toContain('aria-label="SESSION-A 세션 비활성화"');
    expect(html).not.toContain("Remove session");
  });

  it("groups projects in one-level virtual folders and keeps uncategorized projects", () => {
    const projects: Project[] = [
      {
        id: "project-a",
        name: "Project A",
        folder: "K:\\AI\\A",
        projectFolderId: "folder-work",
        createdAt: 1,
      },
      {
        id: "project-b",
        name: "Project B",
        folder: "K:\\AI\\B",
        createdAt: 1,
      },
    ];
    const html = renderSidebar(projects, [], [], null, {
      projectFolders: [
        {
          id: "folder-work",
          name: "업무",
          machineKey: "local",
          createdAt: 1,
        },
        {
          id: "folder-empty",
          name: "빈 폴더",
          machineKey: "local",
          createdAt: 2,
        },
      ],
    });

    expect(html).toContain("업무");
    expect(html).toContain("미분류");
    expect(html).toContain("빈 폴더");
    expect(html).toContain("Project A");
    expect(html).toContain("Project B");
    expect(html).toContain("프로젝트를 여기로 끌어오세요");
  });

  it("keeps projects collapsible while active-only filtering is enabled", () => {
    stubSidebarState({
      "multiagent.activeOnly.v1": "1",
      "multiagent.expandedProjects.v1": "[]",
    });
    const runningAgent = {
      ...agent("active-session", "project-a"),
      status: "recovering" as const,
      runtimeStatus: "recovering" as const,
    };

    const html = renderSidebar(
      [{ id: "project-a", name: "Project A", folder: "K:\\AI\\A", createdAt: 1 }],
      [runningAgent]
    );

    expect(html).toContain('title="Expand project"');
    expect(html).toContain("Project A");
    expect(html).not.toContain("ACTIVE-SESSION");
  });

  it("keeps project folders collapsible while active-only filtering is enabled", () => {
    stubSidebarState({
      "multiagent.activeOnly.v1": "1",
      "multiagent.expandedProjects.v1": '["project-a"]',
      "multiagent.collapsedProjectFolders.v1": '["folder-work"]',
    });
    const runningAgent = {
      ...agent("active-session", "project-a"),
      status: "running" as const,
    };
    const projects: Project[] = [
      {
        id: "project-a",
        name: "Project A",
        folder: "K:\\AI\\A",
        projectFolderId: "folder-work",
        createdAt: 1,
      },
    ];

    const html = renderSidebar(projects, [runningAgent], [], null, {
      projectFolders: [
        { id: "folder-work", name: "업무", machineKey: "local", createdAt: 1 },
      ],
    });

    expect(html).toContain('title="폴더 펼치기"');
    expect(html).toContain("업무");
    expect(html).not.toContain("Project A");
    expect(html).not.toContain("ACTIVE-SESSION");
  });
});
