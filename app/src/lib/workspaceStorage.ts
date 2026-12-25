import {
  type Project,
  type StoredProject,
  type ProjectFolder,
  type StoredProjectFolder,
  type Agent,
  type StoredAgent,
  toolForId,
} from "../types";
import { normalizeProjectHierarchy, normalizeBoardPosition } from "./projectHierarchy";
import { normalizeSessionHierarchy, repairSessionHierarchy } from "./sessionHierarchy";
import { normalizeLaunchOptions } from "./launchOptions";
import { normalizeSessionModel } from "../../electron/shared/session-model.mjs";
import { isAgentRuntimeActive } from "./agentActivity";
import { resetRemovedAccount } from "./removedAccounts";

export function readLocalStorageValue(key: string) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function writeLocalStorageIfChanged(
  lastValueRef: { current: string | null },
  key: string,
  value: string
) {
  if (lastValueRef.current === value) return;
  lastValueRef.current = value;
  try {
    localStorage.setItem(key, value);
  } catch {}
}

export function parseStoredArray<T>(raw: string | null): T[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as T[]) : [];
  } catch {
    return [];
  }
}

export function storedProjectFromProject(project: Project): StoredProject {
  return {
    hierarchy: normalizeProjectHierarchy(project.hierarchy),
    boardPosition: normalizeBoardPosition(project.boardPosition),
    id: project.id,
    name: project.name,
    folder: project.folder,
    createdAt: project.createdAt,
    lastOpenedAt: project.lastOpenedAt,
    sshHostId: project.sshHostId,
    remoteFolder: project.remoteFolder,
    projectFolderId: project.projectFolderId,
  };
}

export function storedProjectFolderFromProjectFolder(
  folder: ProjectFolder
): StoredProjectFolder {
  return {
    id: folder.id,
    name: folder.name,
    machineKey: folder.machineKey,
    createdAt: folder.createdAt,
  };
}

export function storedAgentFromAgent(agent: Agent): StoredAgent {
  return {
    sessionHierarchy: normalizeSessionHierarchy(agent.sessionHierarchy),
    id: agent.id,
    projectId: agent.projectId,
    name: agent.name,
    folder: agent.folder,
    aiToolId: agent.aiToolId,
    dangerous: agent.dangerous,
    useAltScreen: agent.useAltScreen || undefined,
    idleResumeSessionId: agent.idleResumeSessionId,
    shellCommand: agent.aiToolId === "none" ? agent.shellCommand : undefined,
    launchOptions: normalizeLaunchOptions(agent.launchOptions),
    modelSettings: normalizeSessionModel(agent.modelSettings),
    pinned: agent.pinned || undefined,
    tabColor: agent.tabColor || undefined,
    sidebarPinned: agent.sidebarPinned || undefined,
    sidebarArchived: agent.sidebarArchived || undefined,
    sidebarShowInactiveChildren: agent.sidebarShowInactiveChildren,
    lastOpenedAt: agent.lastOpenedAt,
    createdAt: agent.createdAt,
    codexAccountId: agent.codexAccountId,
    codexPoolAccountId: agent.codexPoolAccountId,
    claudeAccountId: agent.claudeAccountId,
    claudeAutoRoute: agent.claudeAutoRoute,
    codexAccountSessions: agent.codexAccountSessions,
    claudeAccountSessions: agent.claudeAccountSessions,
    pendingAccountHandoff: agent.pendingAccountHandoff,
    lastSessionId: agent.lastSessionId,
    resumeEligible: agent.resumeEligible ?? isAgentRuntimeActive(agent),
  };
}

export function mergeStoredByIdForWrite<T extends { id: string }>(
  local: T[],
  stored: T[],
  removedIds: Set<string>
) {
  const localIds = new Set(local.map((item) => item.id));
  const merged = local.filter((item) => !removedIds.has(item.id));
  for (const item of stored) {
    if (!item.id || localIds.has(item.id) || removedIds.has(item.id)) {
      continue;
    }
    merged.push(item);
  }
  return merged;
}

function sameJson(a: unknown, b: unknown) {
  return JSON.stringify(a) === JSON.stringify(b);
}

function projectFromStored(
  stored: StoredProject,
  existing?: Project
): Project | null {
  if (!stored.id) return null;
  if (!stored.folder && !stored.sshHostId) return null;
  const folder = stored.folder || "";
  return {
    hierarchy: normalizeProjectHierarchy(stored.hierarchy),
    boardPosition: normalizeBoardPosition(stored.boardPosition),
    id: stored.id,
    name: stored.name || existing?.name || "Project",
    folder,
    createdAt: stored.createdAt || existing?.createdAt || Date.now(),
    lastOpenedAt: stored.lastOpenedAt ?? existing?.lastOpenedAt,
    sshHostId: stored.sshHostId || undefined,
    remoteFolder: stored.remoteFolder || undefined,
    projectFolderId: stored.projectFolderId || undefined,
  };
}

function projectFolderFromStored(
  stored: StoredProjectFolder,
  existing?: ProjectFolder
): ProjectFolder | null {
  if (!stored.id || !stored.name?.trim()) return null;
  return {
    id: stored.id,
    name: stored.name.trim(),
    machineKey: stored.machineKey || existing?.machineKey || "local",
    createdAt: stored.createdAt || existing?.createdAt || Date.now(),
  };
}

export function mergeProjectFoldersFromStorage(
  current: ProjectFolder[],
  stored: StoredProjectFolder[],
  removedIds: Set<string>
) {
  const currentById = new Map(current.map((folder) => [folder.id, folder]));
  const merged = stored.flatMap((item) => {
    if (!item.id || removedIds.has(item.id)) return [];
    const folder = projectFolderFromStored(item, currentById.get(item.id));
    return folder ? [folder] : [];
  });
  return sameJson(
    current.map(storedProjectFolderFromProjectFolder),
    merged.map(storedProjectFolderFromProjectFolder)
  )
    ? current
    : merged;
}

export function mergeProjectsFromStorage(
  current: Project[],
  stored: StoredProject[],
  removedIds: Set<string>
) {
  const currentById = new Map(current.map((project) => [project.id, project]));
  const merged: Project[] = [];
  for (const item of stored) {
    if (!item.id || removedIds.has(item.id)) continue;
    const project = projectFromStored(item, currentById.get(item.id));
    if (!project) continue;
    merged.push(project);
  }
  // A storage event comes from a peer workspace after its synchronous write,
  // so the stored catalog is authoritative here. Re-appending missing local
  // rows would resurrect projects deleted in another window.
  return sameJson(
    current.map(storedProjectFromProject),
    merged.map(storedProjectFromProject)
  )
    ? current
    : merged;
}

function agentFromStored(
  stored: StoredAgent,
  projects: Project[],
  existing?: Agent
): Agent | null {
  if (!stored.id) return null;
  const byId = new Map(projects.map((project) => [project.id, project]));
  const byFolder = new Map(projects.map((project) => [project.folder, project]));
  const project =
    (stored.projectId && byId.get(stored.projectId)) ||
    byFolder.get(stored.folder);
  if (!project) return null;
  const aiToolId = stored.aiToolId || existing?.aiToolId || "none";
  return {
    id: stored.id,
    projectId: project.id,
    sessionHierarchy: normalizeSessionHierarchy(stored.sessionHierarchy),
    name: stored.name || existing?.name || "Session",
    folder: stored.sessionHierarchy ? stored.folder || project.folder : project.folder,
    aiToolId,
    aiLabel: toolForId(aiToolId).label,
    codexAccountId: stored.codexAccountId,
    codexPoolAccountId: stored.codexPoolAccountId,
    claudeAccountId: stored.claudeAccountId,
    claudeAutoRoute: stored.claudeAutoRoute,
    codexAccountSessions: stored.codexAccountSessions,
    claudeAccountSessions: stored.claudeAccountSessions,
    pendingAccountHandoff: stored.pendingAccountHandoff,
    dangerous: !!stored.dangerous,
    useAltScreen: stored.useAltScreen || undefined,
    idleResumeSessionId: stored.idleResumeSessionId,
    shellCommand: aiToolId === "none" ? stored.shellCommand : undefined,
    launchOptions: normalizeLaunchOptions(stored.launchOptions),
    modelSettings: normalizeSessionModel(stored.modelSettings),
    pinned: stored.pinned || undefined,
    tabColor: stored.tabColor || undefined,
    sidebarPinned: stored.sidebarPinned === true || undefined,
    sidebarArchived: stored.sidebarArchived === true || undefined,
    sidebarShowInactiveChildren: typeof stored.sidebarShowInactiveChildren === 'boolean' ? stored.sidebarShowInactiveChildren : undefined,
    lastOpenedAt: typeof stored.lastOpenedAt === "number" && Number.isFinite(stored.lastOpenedAt) && stored.lastOpenedAt > 0 ? stored.lastOpenedAt : undefined,
    createdAt: stored.createdAt || existing?.createdAt || Date.now(),
    lastSessionId:
      stored.lastSessionId ??
      stored.lastClaudeSessionId ??
      stored.lastResumeToken ??
      ((stored.codexAccountId || "default") === (existing?.codexAccountId || "default") && (stored.claudeAccountId || "default") === (existing?.claudeAccountId || "default") ? existing?.lastSessionId : undefined),
    status: existing?.status ?? "idle",
    terminalEpoch: existing?.terminalEpoch,
    runtimeStatus: existing?.runtimeStatus ?? "idle",
    deferredStart: existing?.deferredStart ?? (existing ? undefined : true),
    resumeEligible: typeof stored.resumeEligible === "boolean"
      ? stored.resumeEligible : existing?.resumeEligible ?? false,
    activity: existing?.activity,
    sshHostId: project.sshHostId,
    remoteFolder: project.remoteFolder,
  };
}

export function mergeAgentsFromStorage(
  current: Agent[],
  stored: StoredAgent[],
  projects: Project[],
  removedIds: Set<string>
) {
  const currentById = new Map(current.map((agent) => [agent.id, agent]));
  const merged: Agent[] = [];
  for (const item of stored) {
    if (!item.id || removedIds.has(item.id)) continue;
    const storedAgent = agentFromStored(item, projects, currentById.get(item.id));
    const agent = storedAgent ? resetRemovedAccount(storedAgent) : null;
    if (!agent) continue;
    merged.push(agent);
  }
  // As with projects, absence in the peer-written catalog represents deletion.
  return sameJson(
    current.map(storedAgentFromAgent),
    merged.map(storedAgentFromAgent)
  )
    ? current
    : repairSessionHierarchy(merged);
}
