import type { Agent, Group, LayoutNode, Project, ProjectFolder } from "../types";
import { toolForId } from "../types";
import { collectAgentIdsInOrder } from "./layout";
import { isAgentRuntimeActive, runtimeStatusOf } from "./agentActivity";
import { isStandbySession } from "./sessionStandby";
import { matchesSessionSearch, normalizeSessionSearch } from "./sessionSearch";
import { repairSessionHierarchy } from './sessionHierarchy';

// The editable parent defines the navigation tree. Creation provenance must
// not stop a moved or manually organized session following its current parent.
// Searching remains flat so collapsed children stay independently findable.
export function sidebarInactiveChildrenVisible(agent: Agent, all: readonly Agent[]): boolean {
  return inactiveChildrenVisible(agent, new Map(all.map(item => [item.id, item])));
}

function inactiveChildrenVisible(agent: Agent, byId: ReadonlyMap<string, Agent>): boolean {
  const seen = new Set<string>();
  let current: Agent | undefined = agent;
  while (current && !seen.has(current.id)) {
    seen.add(current.id);
    if (typeof current.sidebarShowInactiveChildren === 'boolean') return current.sidebarShowInactiveChildren;
    const parent: Agent | undefined = current.sessionHierarchy?.parentId ? byId.get(current.sessionHierarchy.parentId) : undefined;
    current = parent && !parent.sidebarArchived && parent.projectId === current.projectId ? parent : undefined;
  }
  return false;
}

export function sidebarSessionFamilies(visible: Agent[], all: Agent[], options: { includeDescendants?: boolean; respectInactiveChildrenVisibility?: boolean; sortByName?: boolean; isVisible?: (agent: Agent) => boolean } = {}) {
  const catalog = repairSessionHierarchy(all), byId = new Map(catalog.map(a => [a.id, a]));
  const included = new Map(visible.map(a => [a.id, byId.get(a.id) || a]));
  if (options.includeDescendants) {
    const descendants = new Map<string, Agent[]>();
    for (const agent of catalog) {
      const parent = agent.sessionHierarchy?.parentId ? byId.get(agent.sessionHierarchy.parentId) : undefined;
      if (!parent || agent.sidebarArchived || parent.sidebarArchived || parent.projectId !== agent.projectId) continue;
      const children = descendants.get(parent.id) || []; children.push(agent); descendants.set(parent.id, children);
    }
    // Office views retain the whole family. The sidebar opts into remembered
    // visibility, including stopped/new nodes and inactive intermediate nodes.
    const pending = visible.filter(agent => matchesSidebarFilter(agent, 'active')).map(agent => agent.id);
    // A contextual parent with an explicit Show choice may reveal its other
    // inactive branches too. Required ancestors of active results always stay.
    if (options.respectInactiveChildrenVisibility) for (const agent of visible) {
      let current = byId.get(agent.id);
      const seen = new Set<string>();
      while (current?.sessionHierarchy?.parentId && !seen.has(current.id)) {
        seen.add(current.id);
        const parent = byId.get(current.sessionHierarchy.parentId);
        if (!parent || parent.sidebarArchived || parent.projectId !== agent.projectId) break;
        pending.push(parent.id); current = parent;
      }
    }
    const visited = new Set<string>();
    while (pending.length) {
      const id = pending.pop()!;
      if (visited.has(id)) continue;
      visited.add(id);
      const parent = byId.get(id);
      if (options.respectInactiveChildrenVisibility && (!parent || !inactiveChildrenVisible(parent, byId))) continue;
      for (const child of descendants.get(id) || []) {
        included.set(child.id, child); pending.push(child.id);
      }
    }
  }
  if (options.isVisible) {
    for (const [id, agent] of included) if (!options.isVisible(agent)) included.delete(id);
  }
  // Keep the actual parent chain of each remaining session, even when an
  // ancestor would be hidden on its own.
  for (const agent of options.isVisible ? [...included.values()] : visible) {
    let current = byId.get(agent.id);
    while (current?.sessionHierarchy?.parentId) {
      const parent = byId.get(current.sessionHierarchy.parentId);
      if (!parent || parent.sidebarArchived || parent.projectId !== agent.projectId || included.has(parent.id)) break;
      included.set(parent.id, parent); current = parent;
    }
  }
  const children = new Map<string, Agent[]>(), roots: Agent[] = [];
  for (const agent of included.values()) {
    const hierarchy = agent.sessionHierarchy;
    if (hierarchy?.parentId && included.has(hierarchy.parentId)) {
      const rows = children.get(hierarchy.parentId) || []; rows.push(agent); children.set(hierarchy.parentId, rows);
    } else roots.push(agent);
  }
  if (options.includeDescendants) for (const members of children.values()) members.sort((a, b) => compareSidebarSessions(a, b, options.sortByName));
  return { roots, children };
}

export type SidebarFilter = "all" | "active" | "sleeping" | "favorites";
export const LS_SIDEBAR_FAVORITES = "multiagent.sidebarFavorites.v1";

export function loadSidebarFavorites(): Set<string> {
  try {
    const ids: unknown = JSON.parse(localStorage.getItem(LS_SIDEBAR_FAVORITES) ?? "[]");
    if (Array.isArray(ids)) return new Set(ids.filter(id => typeof id === "string" && id.length > 0));
  } catch { /* Storage may be unavailable. */ }
  return new Set();
}
export type SidebarDateGroup = "pinned" | "today" | "yesterday" | "week" | "older";
export type SidebarRecentGroup = SidebarDateGroup | "active";
export const LS_SIDEBAR_WIDTH = "multiagent.sidebarWidth.v1";
export const LS_SIDEBAR_FILTER = "multiagent.sessionFilter.v1";
export const LS_SIDEBAR_SHOW_SLEEPING = "multiagent.sidebarShowSleeping.v1";
export const LS_SIDEBAR_SHOW_IDLE = "multiagent.sidebarShowIdle.v1";
export const LS_SIDEBAR_COLLAPSED_FAMILIES = "multiagent.sidebarCollapsedSessionFamilies.v1";
export const SIDEBAR_DEFAULT_WIDTH = 286;

export function loadSidebarCollapsedFamilies(): Set<string> {
  try {
    const value = JSON.parse(localStorage.getItem(LS_SIDEBAR_COLLAPSED_FAMILIES) || '[]');
    return new Set(Array.isArray(value) ? value.filter((id): id is string => typeof id === 'string' && id.length > 0 && id.length <= 128) : []);
  } catch { return new Set(); }
}

export function sidebarWidth(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value)
    ? Math.max(244, Math.min(360, Math.round(value))) : SIDEBAR_DEFAULT_WIDTH;
}

export function loadSidebarWidth(): number {
  try { const raw = localStorage.getItem(LS_SIDEBAR_WIDTH); return raw === null ? SIDEBAR_DEFAULT_WIDTH : sidebarWidth(Number(raw)); }
  catch { return SIDEBAR_DEFAULT_WIDTH; }
}

export function loadSidebarFilter(): SidebarFilter {
  try {
    const value = localStorage.getItem(LS_SIDEBAR_FILTER);
    if (value === "all" || value === "active" || value === "sleeping" || value === "favorites") return value;
    return localStorage.getItem("multiagent.activeOnly.v1") === "1" ? "active" : "all";
  } catch { return "all"; }
}

export function matchesSidebarFilter(agent: Agent, filter: SidebarFilter, favorites?: ReadonlySet<string>): boolean {
  if (filter === "favorites") return favorites?.has(agent.id) ?? false;
  return filter === "all" || (filter === "sleeping" ? isStandbySession(agent) : !isStandbySession(agent) && isAgentRuntimeActive(agent));
}

export function isSidebarIdleSession(agent: Agent): boolean {
  const runtime = runtimeStatusOf(agent);
  if (runtime === "idle") return true;
  if (runtime !== "running" || (agent.status !== "running" && agent.status !== "idle")) return false;
  const work = agent.activity?.workStatus;
  return !work || work === "idle" || work === "unknown";
}

export function sidebarSessionTime(agent: Agent): number {
  const opened = agent.lastOpenedAt;
  return typeof opened === "number" && Number.isFinite(opened) && opened > 0 ? opened : agent.createdAt;
}

export function recordSidebarSessionOpen(agents: Agent[], id: string, now: number): Agent[] {
  const index = agents.findIndex(agent => agent.id === id);
  if (index === -1) return agents;
  const agent = agents[index];
  if (new Date(sidebarSessionTime(agent)).toDateString() === new Date(now).toDateString()) return agents;
  const next = agents.slice();
  next[index] = { ...agent, lastOpenedAt: now };
  return next;
}

function compareSidebarSessions(a: Agent, b: Agent, sortByName = false): number {
  return Number(!!b.sidebarPinned) - Number(!!a.sidebarPinned)
    || (sortByName ? a.name.localeCompare(b.name) : sidebarSessionTime(b) - sidebarSessionTime(a))
    || a.id.localeCompare(b.id);
}

export function sidebarDateGroup(agent: Agent, now: number): SidebarDateGroup {
  if (agent.sidebarPinned) return "pinned";
  const today = new Date(now); today.setHours(0, 0, 0, 0);
  const yesterday = new Date(today); yesterday.setDate(yesterday.getDate() - 1);
  const week = new Date(today); week.setDate(week.getDate() - ((week.getDay() + 6) % 7));
  const timestamp = sidebarSessionTime(agent);
  if (timestamp >= today.getTime()) return "today";
  if (timestamp >= yesterday.getTime()) return "yesterday";
  if (timestamp >= week.getTime()) return "week";
  return "older";
}

export function sidebarRecentFamilyGroups(families: ReturnType<typeof sidebarSessionFamilies>, filter: SidebarFilter, now: number) {
  const groups = new Map<SidebarRecentGroup, Agent[]>([
    ["pinned", []], ["active", []], ["today", []], ["yesterday", []], ["week", []], ["older", []],
  ]);
  for (const root of families.roots) {
    const group = filter === "active" && !root.sidebarPinned ? "active" : sidebarDateGroup(root, now);
    groups.get(group)?.push(root);
  }
  return [...groups].filter(([, members]) => members.length > 0);
}

export function recentSidebarSessions(agents: Agent[], projects: Project[], folders: ProjectFolder[], options: {
  projectId: string | null; filter: SidebarFilter; favorites?: ReadonlySet<string>; query: string; sortByName?: boolean;
}): Agent[] {
  const projectById = new Map(projects.map(project => [project.id, project]));
  const folderById = new Map(folders.map(folder => [folder.id, folder]));
  const query = normalizeSessionSearch(options.query);
  return agents.filter(agent => {
    const project = projectById.get(agent.projectId);
    if (agent.sidebarArchived || !project || (options.projectId && agent.projectId !== options.projectId) || !matchesSidebarFilter(agent, options.filter, options.favorites)) return false;
    const folder = project.projectFolderId ? folderById.get(project.projectFolderId) : undefined;
    return !query || matchesSessionSearch(query, agent.name, agent.folder, agent.remoteFolder, project.name, project.folder, project.remoteFolder, folder?.name, toolForId(agent.aiToolId).label);
  }).sort((a, b) => compareSidebarSessions(a, b, options.sortByName));
}

// Inline search spans every project and non-archived session, independently of
// the current browse scope/filter. It searches metadata without loading chats.
export function searchSidebarItems(agents: Agent[], projects: Project[], folders: ProjectFolder[], query: string) {
  if (!normalizeSessionSearch(query)) return { projects: [], sessions: [] };
  const folderById = new Map(folders.map(folder => [folder.id, folder]));
  return {
    projects: projects.filter(project => matchesSessionSearch(query,
      project.name, project.folder, project.remoteFolder,
      project.projectFolderId ? folderById.get(project.projectFolderId)?.name : undefined)),
    sessions: recentSidebarSessions(agents, projects, folders, { projectId: null, filter: "all", query }),
  };
}

function leafCount(node: LayoutNode): number {
  return node.type === "leaf" ? 1 : node.children.reduce((total, child) => total + leafCount(child), 0);
}

export function sidebarScreens(groups: Group[], agents: Agent[], projects: Project[], activeAgentId: string | null) {
  const agentById = new Map(agents.map(agent => [agent.id, agent]));
  const projectById = new Map(projects.map(project => [project.id, project]));
  return groups.filter(group => group.layout.type === "split" && leafCount(group.layout) > 1).flatMap(group => {
    const members = collectAgentIdsInOrder(group.layout).map(id => agentById.get(id)).filter((agent): agent is Agent => !!agent);
    if (members.length < 2) return [];
    const projectNames = [...new Set(members.map(agent => projectById.get(agent.projectId)?.name).filter(Boolean))];
    return [{ group, members, name: group.name || `${projectNames.join(" + ")} · ${members.map(agent => agent.name).join(" / ")}`,
      targetAgentId: members.find(agent => agent.id === activeAgentId)?.id || members[0].id }];
  });
}

export const ACTIVE_ORDER_KEY = "multiagent.sidebarActiveOrder.v1";
export function loadActiveOrder(): string[] {
  try {
    const ids = JSON.parse(localStorage.getItem(ACTIVE_ORDER_KEY) || "[]");
    return Array.isArray(ids) ? ids.filter(id => typeof id === "string") : [];
  } catch { return []; }
}

export function activeOrderFor(agents: Agent[], saved: string[]) {
  if (!agents.length) return saved;
  const remaining = new Map(agents.map(a => [a.id, a]));
  const ids = saved.filter(id => remaining.delete(id));
  if (!remaining.size && ids.length === saved.length) return saved;
  return ids.concat([...remaining.values()].sort((a,b) => compareSidebarSessions(a,b)).map(a => a.id));
}

export function moveActiveSession(order: string[], source: string, target: string, after: boolean) {
  if (source === target || !order.includes(source) || !order.includes(target)) return order;
  const next = order.filter(id => id !== source);
  next.splice(next.indexOf(target) + Number(after), 0, source);
  return next;
}

export function retainSessionIds(previous: Set<string>, next: Set<string>) {
  if (previous.size !== next.size) return next;
  for (const id of next) if (!previous.has(id)) return next;
  return previous;
}
