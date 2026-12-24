import {
  IMAGE_EXT_SET,
  CODE_EXT_SET,
  parentPath,
  nativeAbsolutePath,
  baseName,
  fileIconClass,
} from "./fileTreePaths";
import { SourceControlView } from "./SourceControlView";
export { shouldDiffGitChangeOnDoubleClick } from "./fileTreePaths";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
} from "react";
import { invoke, listen } from "../platform/runtime";
import type { Agent, Project } from "../types";
import { fileTreeWorkspace, fileTreeDocumentReference, fileTreeRepositoryPath } from '../lib/fileTreeWorkspace';
import type { AppThemeId } from "../lib/appTheme";
import type {
  DirectoryEntry,
  GitStatusLetter,
  GitStatusResult,
  GitSubmoduleEntry,
} from "../platform/ipcContract";
import { useAppLanguage } from "../lib/appLanguage";

// Lazy file explorer: one list_directory call per expanded folder,
// cached in dirCache (key "" = project root). Expanded state persists per
// project, the shown project can be pinned, and git status paints M/A/U/D
// badges like an IDE.
type FileTreeEntry = {
  name: string;
  relativePath: string;
  isDir: boolean;
};

type VisibleRow = {
  entry: FileTreeEntry;
  depth: number;
};

type FilterResult = {
  entries: FileTreeEntry[];
  truncated: boolean;
};

type KindFilterResult = {
  matchingFiles: Set<string>;
  visibleDirs: Set<string>;
  truncated: boolean;
};

type TreeEditing = {
  kind: "rename" | "new-file" | "new-dir";
  parentPath: string;
  targetPath?: string;
  initial: string;
};

type CtxMenuState = {
  x: number;
  y: number;
  entry: FileTreeEntry | null; // null = tree background (project root)
};

const LS_TREE_PIN = "multiagent.fileTreePin.v1";
const LS_TREE_EXPANDED = "multiagent.fileTreeExpanded.v1";
const LS_TREE_SCOPE = "multiagent.fileTreeScope.v1";
const FILTER_MAX_DIRS = 400;
const FILTER_MAX_RESULTS = 200;
const FILTER_DEBOUNCE_MS = 150;
const EXPAND_ALL_MAX_DIRS = 400;
const GIT_RANK: Record<GitStatusLetter, number> = {
  D: 5,
  M: 4,
  A: 3,
  U: 2,
  R: 1,
};

function toEntry(raw: DirectoryEntry): FileTreeEntry {
  return {
    name: raw.name,
    relativePath: raw.relative_path,
    isDir: raw.is_dir,
  };
}

type FileKind = "md" | "image" | "code" | "html";

const FILE_KINDS: { id: FileKind; label: string; labelEn: string; title: string; titleEn: string }[] = [
  { id: "md", label: "MD", labelEn: "MD", title: "마크다운", titleEn: "Markdown" },
  { id: "image", label: "이미지", labelEn: "Image", title: "이미지", titleEn: "Images" },
  { id: "code", label: "코드", labelEn: "Code", title: "코드", titleEn: "Code" },
  { id: "html", label: "HTML", labelEn: "HTML", title: "HTML", titleEn: "HTML" },
];

export function fileKindOf(name: string): FileKind | null {
  const dot = name.lastIndexOf(".");
  const ext = dot >= 0 ? name.slice(dot + 1).toLowerCase() : "";
  if (ext === "md" || ext === "markdown") return "md";
  if (ext === "html" || ext === "htm") return "html";
  if (IMAGE_EXT_SET.has(ext)) return "image";
  if (CODE_EXT_SET.has(ext)) return "code";
  return null;
}

export function collectKindFilterPaths(
  entriesByDir: ReadonlyMap<string, readonly FileTreeEntry[]>,
  selectedKinds: ReadonlySet<FileKind>
) {
  const matchingFiles = new Set<string>();
  const visibleDirs = new Set<string>();
  if (selectedKinds.size === 0) return { matchingFiles, visibleDirs };

  for (const entries of entriesByDir.values()) {
    for (const entry of entries) {
      if (entry.isDir) continue;
      const kind = fileKindOf(entry.name);
      if (kind === null || !selectedKinds.has(kind)) continue;
      matchingFiles.add(entry.relativePath);
      let dir = parentPath(entry.relativePath);
      while (dir) {
        visibleDirs.add(dir);
        dir = parentPath(dir);
      }
    }
  }
  return { matchingFiles, visibleDirs };
}

function loadPinState(): { pinned: boolean; projectId: string | null; sessionId?: string | null } {
  try {
    const raw = localStorage.getItem(LS_TREE_PIN);
    if (!raw) return { pinned: false, projectId: null };
    const parsed = JSON.parse(raw) as { pinned?: boolean; projectId?: string; sessionId?: string };
    return {
      pinned: !!parsed.pinned,
      projectId: typeof parsed.projectId === "string" ? parsed.projectId : null,
      sessionId: typeof parsed.sessionId === 'string' ? parsed.sessionId : null,
    };
  } catch {
    return { pinned: false, projectId: null };
  }
}

function savePinState(pinned: boolean, projectId: string | null, sessionId?: string | null) {
  try {
    localStorage.setItem(LS_TREE_PIN, JSON.stringify({ pinned, projectId, ...(sessionId ? { sessionId } : {}) }));
  } catch {}
}

function loadExpandedFor(projectId: string): Set<string> {
  try {
    const raw = localStorage.getItem(LS_TREE_EXPANDED);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw) as Record<string, string[]>;
    const list = parsed[projectId];
    return Array.isArray(list)
      ? new Set(list.filter((p) => typeof p === "string"))
      : new Set();
  } catch {
    return new Set();
  }
}

function saveExpandedFor(projectId: string, expanded: Set<string>) {
  try {
    const raw = localStorage.getItem(LS_TREE_EXPANDED);
    const parsed = raw ? (JSON.parse(raw) as Record<string, string[]>) : {};
    parsed[projectId] = [...expanded];
    localStorage.setItem(LS_TREE_EXPANDED, JSON.stringify(parsed));
  } catch {}
}

function loadScopeFor(projectId: string): string {
  try {
    const raw = localStorage.getItem(LS_TREE_SCOPE);
    if (!raw) return "";
    const parsed = JSON.parse(raw) as Record<string, string>;
    return typeof parsed[projectId] === "string" ? parsed[projectId] : "";
  } catch {
    return "";
  }
}

function saveScopeFor(projectId: string, relativePath: string) {
  try {
    const raw = localStorage.getItem(LS_TREE_SCOPE);
    const parsed = raw ? (JSON.parse(raw) as Record<string, string>) : {};
    parsed[projectId] = relativePath;
    localStorage.setItem(LS_TREE_SCOPE, JSON.stringify(parsed));
  } catch {}
}

export function projectRelativeFromScope(
  scopePath: string,
  relativePath: string
) {
  const scope = scopePath.replace(/\\/g, "/").replace(/^\/+|\/+$/g, "");
  const relative = relativePath
    .replace(/\\/g, "/")
    .replace(/^\/+/, "");
  return scope ? `${scope}/${relative}` : relative;
}

export function shouldRefreshGitForHook(event?: string): boolean {
  return event === "done";
}

export function FileTreePanel({
  projects,
  activeProject,
  agents = [],
  activeSessionId,
  width,
  theme,
  onOpenFile,
  onOpenGitHistory,
  onClose,
  activeView,
  onViewChange,
}: {
  projects: Project[];
  activeProject: Project | null;
  agents?: Agent[];
  activeSessionId?: string | null;
  width: number;
  theme: AppThemeId;
  onOpenFile: (projectId: string, relativePath: string, rootFolder?: string, sessionId?: string) => void;
  onOpenGitHistory: (
    projectId: string,
    relativePath?: string | null,
    repositoryPath?: string | null,
    sessionId?: string
  ) => void;
  onClose: () => void;
  activeView?: 'files' | 'scm';
  onViewChange?: (view: 'files' | 'scm') => void;
}) {
  const { text } = useAppLanguage();
  // ---- Shown project: follows the active project unless pinned ----
  const initialPin = useRef(loadPinState());
  const [pinned, setPinned] = useState(initialPin.current.pinned);
  const [pinnedSessionId, setPinnedSessionId] = useState(initialPin.current.sessionId || null);
  const [followSession, setFollowSession] = useState(true);
  const [shownProjectId, setShownProjectId] = useState<string | null>(() => {
    const stored = initialPin.current;
    if (stored.pinned && stored.projectId) return stored.projectId;
    return activeProject?.id ?? null;
  });
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const dropdownRef = useRef<HTMLDivElement | null>(null);

  const shownProject = useMemo(
    () => projects.find((p) => p.id === shownProjectId) ?? null,
    [projects, shownProjectId]
  );
  const projectId = shownProject?.id ?? null;
  const target = useMemo(() => shownProject ? fileTreeWorkspace(shownProject, projects, agents,
    pinned ? pinnedSessionId : followSession && shownProject.id === activeProject?.id ? activeSessionId : null) : null,
    [shownProject, projects, agents, pinned, pinnedSessionId, followSession, activeProject?.id, activeSessionId]);
  const projectFolder = target?.folder || '';
  const rootKey = target?.cacheKey || null;
  const [scopeState, setScopeState] = useState<{
    projectId: string | null;
    relativePath: string;
  }>({ projectId: null, relativePath: "" });
  const [submodules, setSubmodules] = useState<GitSubmoduleEntry[]>([]);
  const [submodulesLoading, setSubmodulesLoading] = useState(false);
  const scopePath =
    scopeState.projectId === rootKey ? scopeState.relativePath : "";
  const folder =
    projectFolder && scopePath
      ? nativeAbsolutePath(projectFolder, scopePath)
      : projectFolder;
  const scopeStorageKey = rootKey
    ? scopePath
      ? `${rootKey}::${scopePath}`
      : rootKey
    : "";
  const toProjectRelative = useCallback(
    (relativePath: string) =>
      projectRelativeFromScope(scopePath, relativePath),
    [scopePath]
  );
  const openFile = (path: string) => {
    if (!shownProject || !projectFolder) return;
    const ref = fileTreeDocumentReference(shownProject.folder, projectFolder, toProjectRelative(path));
    onOpenFile(shownProject.id, ref.relativePath, ref.rootFolder, target?.session?.id);
  };
  const openHistory = (path?: string | null) => {
    if (!shownProject || !folder) return;
    onOpenGitHistory(shownProject.id, path ?? null, fileTreeRepositoryPath(shownProject.folder, folder), target?.session?.id);
  };

  useEffect(() => {
    let cancelled = false;
    setScopeState({ projectId: rootKey, relativePath: "" });
    setSubmodules([]);
    if (!projectId || !projectFolder) {
      setSubmodulesLoading(false);
      return;
    }
    setSubmodulesLoading(true);
    void invoke<GitSubmoduleEntry[]>("list_git_submodules", {
      folder: projectFolder,
    })
      .then((entries) => {
        if (cancelled) return;
        setSubmodules(entries);
        const storedScope = loadScopeFor(rootKey!);
        if (
          entries.some(
            (entry) =>
              entry.initialized && entry.relative_path === storedScope
          )
        ) {
          setScopeState({ projectId: rootKey, relativePath: storedScope });
        }
      })
      .catch(() => {
        if (!cancelled) setSubmodules([]);
      })
      .finally(() => {
        if (!cancelled) setSubmodulesLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [projectFolder, projectId, rootKey]);

  const selectScope = useCallback(
    (relativePath: string) => {
      if (!rootKey) return;
      setScopeState({ projectId: rootKey, relativePath });
      saveScopeFor(rootKey, relativePath);
    },
    [rootKey]
  );

  // Follow the active project when unpinned.
  useEffect(() => {
    if (!pinned) { setShownProjectId(activeProject?.id ?? null); setFollowSession(true); }
  }, [activeProject?.id, activeSessionId, pinned]);

  // Shown project disappeared (deleted) → fall back to the active one.
  useEffect(() => {
    if (shownProjectId && (!projects.some((p) => p.id === shownProjectId)
      || (pinned && pinnedSessionId && !agents.some(a => a.id === pinnedSessionId && a.projectId === shownProjectId)))) {
      setShownProjectId(activeProject?.id ?? null);
      if (pinned) {
        setPinned(false);
        setPinnedSessionId(null);
        savePinState(false, null);
      }
    }
  }, [activeProject?.id, pinned, pinnedSessionId, agents, projects, shownProjectId]);

  const togglePin = useCallback(() => {
    const next = !pinned;
    const sessionId = next ? target?.session?.id || null : null;
    setPinnedSessionId(sessionId); setPinned(next);
    savePinState(next, next ? shownProjectId : null, sessionId);
  }, [pinned, shownProjectId, target?.session?.id]);

  const selectProject = useCallback(
    (id: string) => {
      setShownProjectId(id);
      setFollowSession(false);
      setPinnedSessionId(null);
      setDropdownOpen(false);
      if (pinned) savePinState(true, id);
    },
    [pinned]
  );

  useEffect(() => {
    if (!dropdownOpen) return;
    const onDown = (event: MouseEvent) => {
      if (!dropdownRef.current?.contains(event.target as Node)) {
        setDropdownOpen(false);
      }
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [dropdownOpen]);

  // ---- Tree data ----
  const [dirCache, setDirCache] = useState<Map<string, FileTreeEntry[]>>(
    () => new Map()
  );
  const dirCacheRef = useRef(dirCache);
  useEffect(() => {
    dirCacheRef.current = dirCache;
  }, [dirCache]);
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());
  // Single-click selects (highlights) a file row; double-click opens it.
  const [selectedPath, setSelectedPath] = useState<string | null>(null);
  const [loadingDirs, setLoadingDirs] = useState<Set<string>>(() => new Set());
  const [expandingAll, setExpandingAll] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [opError, setOpError] = useState<string | null>(null);
  const [filter, setFilter] = useState("");
  const [filterResult, setFilterResult] = useState<FilterResult | null>(null);
  const [filterLoading, setFilterLoading] = useState(false);
  const filterRunRef = useRef(0);
  const [kindFilterResult, setKindFilterResult] =
    useState<KindFilterResult | null>(null);
  const [kindFilterLoading, setKindFilterLoading] = useState(false);
  const kindFilterRunRef = useRef(0);

  // File-type filter chips (empty set = show everything).
  const [kindFilter, setKindFilter] = useState<Set<FileKind>>(() => new Set());
  const kindFiltering = kindFilter.size > 0;
  const matchesKind = useCallback(
    (entry: FileTreeEntry) => {
      if (!kindFiltering) return true;
      if (entry.isDir) return true;
      const kind = fileKindOf(entry.name);
      return kind !== null && kindFilter.has(kind);
    },
    [kindFilter, kindFiltering]
  );
  const toggleKind = useCallback((kind: FileKind) => {
    setKindFilter((current) => {
      const next = new Set(current);
      if (next.has(kind)) next.delete(kind);
      else next.add(kind);
      return next;
    });
  }, []);

  // ---- Git status ----
  const [gitFiles, setGitFiles] = useState<Map<string, GitStatusLetter>>(
    () => new Map()
  );
  const [gitFolders, setGitFolders] = useState<Map<string, GitStatusLetter>>(
    () => new Map()
  );
  const gitRefreshRunningRef = useRef(false);
  const gitRefreshPendingRef = useRef(false);
  const gitFolderRef = useRef(folder);
  gitFolderRef.current = folder;

  // ---- Context menu & inline editing ----
  const [ctxMenu, setCtxMenu] = useState<CtxMenuState | null>(null);
  const [editing, setEditing] = useState<TreeEditing | null>(null);

  // ---- View tab: Files / Source Control ----
  const [localView, setLocalView] = useState<"files" | "scm">("files");
  const view = activeView ?? localView;
  const setView = (next: 'files' | 'scm') => { setLocalView(next); onViewChange?.(next); };

  const showOpError = useCallback((err: unknown) => {
    setOpError(String(err));
    window.setTimeout(() => setOpError(null), 5000);
  }, []);

  const loadDir = useCallback(
    async (relative: string) => {
      if (!folder) return;
      setLoadingDirs((current) => {
        const next = new Set(current);
        next.add(relative);
        return next;
      });
      try {
        const entries = await invoke<DirectoryEntry[]>("list_directory", {
          folder,
          relative,
        });
        if (gitFolderRef.current !== folder) return;
        setDirCache((current) => {
          const next = new Map(current);
          next.set(relative, entries.map(toEntry));
          return next;
        });
        if (relative === "") setError(null);
      } catch (err) {
        if (gitFolderRef.current === folder && relative === "") setError(String(err));
      } finally {
        if (gitFolderRef.current === folder) setLoadingDirs((current) => {
          const next = new Set(current);
          next.delete(relative);
          return next;
        });
      }
    },
    [folder]
  );

  const refreshGit = useCallback(async () => {
    if (gitRefreshRunningRef.current) {
      gitRefreshPendingRef.current = true;
      return;
    }
    gitRefreshRunningRef.current = true;
    try {
      do {
        gitRefreshPendingRef.current = false;
        const targetFolder = gitFolderRef.current;
        if (!targetFolder) {
          setGitFiles(new Map());
          setGitFolders(new Map());
          continue;
        }
        try {
          const result = await invoke<GitStatusResult>("git_status", {
            folder: targetFolder,
          });
          if (gitFolderRef.current !== targetFolder) {
            gitRefreshPendingRef.current = true;
            continue;
          }
          const files = new Map<string, GitStatusLetter>();
          const folders = new Map<string, GitStatusLetter>();
          if (result.is_repo) {
            for (const entry of result.entries) {
              files.set(entry.relative_path, entry.status);
              // Propagate the dominant status up the folder chain (D > M > A > U).
              let dir = parentPath(entry.relative_path);
              while (dir) {
                const current = folders.get(dir);
                if (!current || GIT_RANK[entry.status] > GIT_RANK[current]) {
                  folders.set(dir, entry.status);
                }
                dir = parentPath(dir);
              }
            }
          }
          setGitFiles(files);
          setGitFolders(folders);
        } catch (err) {
          if (gitFolderRef.current === targetFolder) showOpError(err);
          else gitRefreshPendingRef.current = true;
        }
      } while (gitRefreshPendingRef.current);
    } finally {
      gitRefreshRunningRef.current = false;
    }
  }, [showOpError]);

  // Reset + load root + restore expanded dirs whenever the shown folder changes.
  useEffect(() => {
    setDirCache(new Map());
    dirCacheRef.current = new Map();
    setLoadingDirs(new Set());
    setError(null);
    setOpError(null);
    setFilter("");
    setFilterResult(null);
    setCtxMenu(null);
    setEditing(null);
    setSelectedPath(null);
    const restored = scopeStorageKey
      ? loadExpandedFor(scopeStorageKey)
      : new Set<string>();
    setExpanded(restored);
    if (folder) {
      void loadDir("");
      for (const dir of restored) void loadDir(dir);
      void refreshGit();
    } else {
      setGitFiles(new Map());
      setGitFolders(new Map());
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [folder, scopeStorageKey, loadDir, refreshGit]);

  // Persist expanded state per project + selected repository scope.
  useEffect(() => {
    if (scopeStorageKey) saveExpandedFor(scopeStorageKey, expanded);
  }, [expanded, scopeStorageKey]);

  const toggleDir = useCallback(
    (relativePath: string) => {
      setExpanded((current) => {
        const next = new Set(current);
        if (next.has(relativePath)) {
          next.delete(relativePath);
        } else {
          next.add(relativePath);
        }
        return next;
      });
      if (!dirCacheRef.current.has(relativePath)) void loadDir(relativePath);
    },
    [loadDir]
  );

  const refreshDir = useCallback(
    async (relative: string) => {
      setDirCache((current) => {
        const next = new Map(current);
        next.delete(relative);
        return next;
      });
      await loadDir(relative);
    },
    [loadDir]
  );

  const [scmRefreshToken, setScmRefreshToken] = useState(0);
  const refreshTree = useCallback(() => {
    setDirCache(new Map());
    setError(null);
    if (folder) {
      void loadDir("");
      for (const dir of expanded) void loadDir(dir);
      void refreshGit();
    }
  }, [expanded, folder, loadDir, refreshGit]);
  const refresh = useCallback(() => {
    refreshTree();
    setScmRefreshToken((current) => current + 1);
  }, [refreshTree]);

  // Refresh once when the agent's answer finishes. Tool-level events can be
  // extremely frequent and are intentionally ignored for large repositories.
  const refreshRef = useRef(refresh);
  useEffect(() => {
    refreshRef.current = refresh;
  }, [refresh]);
  useEffect(() => {
    let cancelled = false;
    let unlisten = () => {};
    let timer: number | undefined;
    void listen<{ event?: string }>("agent:hook-event", (e) => {
      const ev = e.payload?.event;
      if (!shouldRefreshGitForHook(ev)) return;
      window.clearTimeout(timer);
      timer = window.setTimeout(() => refreshRef.current(), 400);
    }).then((fn) => {
      if (cancelled) fn();
      else unlisten = fn;
    });
    return () => {
      cancelled = true;
      unlisten();
      window.clearTimeout(timer);
    };
  }, []);

  // External editors and terminals do not emit agent hooks. Refresh once when
  // the app window regains focus; the in-flight guard coalesces repeated focus.
  useEffect(() => {
    const onFocus = () => refreshRef.current();
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, []);

  const collapseAll = useCallback(() => {
    setExpanded(new Set());
  }, []);

  const expandAll = useCallback(async () => {
    if (!folder || expandingAll) return;
    setExpandingAll(true);
    try {
      const discovered = new Set<string>();
      const queue: string[] = [""];
      const localCache = new Map(dirCacheRef.current);
      let visited = 0;
      while (queue.length > 0 && visited < EXPAND_ALL_MAX_DIRS) {
        const relative = queue.shift()!;
        visited += 1;
        let entries = localCache.get(relative);
        if (!entries) {
          try {
            const raw = await invoke<DirectoryEntry[]>("list_directory", {
              folder,
              relative,
            });
            entries = raw.map(toEntry);
            localCache.set(relative, entries);
          } catch {
            continue;
          }
        }
        for (const entry of entries) {
          if (entry.isDir) {
            discovered.add(entry.relativePath);
            queue.push(entry.relativePath);
          }
        }
      }
      if (gitFolderRef.current !== folder) return;
      setDirCache(localCache);
      setExpanded(discovered);
    } finally {
      setExpandingAll(false);
    }
  }, [expandingAll, folder]);

  // Flat visible-row projection over the cached expanded dirs.
  const visibleRows = useMemo<VisibleRow[]>(() => {
    const rows: VisibleRow[] = [];
    const walk = (relative: string, depth: number) => {
      const entries = dirCache.get(relative);
      if (!entries) return;
      for (const entry of entries) {
        if (kindFiltering) {
          if (!kindFilterResult) continue;
          if (
            entry.isDir
              ? !kindFilterResult.visibleDirs.has(entry.relativePath)
              : !kindFilterResult.matchingFiles.has(entry.relativePath)
          ) {
            continue;
          }
        }
        rows.push({ entry, depth });
        if (entry.isDir && expanded.has(entry.relativePath)) {
          walk(entry.relativePath, depth + 1);
        }
      }
    };
    walk("", 0);
    return rows;
  }, [dirCache, expanded, kindFilterResult, kindFiltering]);

  // Type chips keep the normal tree shape, but prune any folder that has no
  // matching descendant. Scan collapsed directories too so visibility does not
  // depend on which folders happened to be opened before filtering.
  useEffect(() => {
    const hasTextQuery = filter.trim().length > 0;
    if (!kindFiltering || !folder || hasTextQuery) {
      kindFilterRunRef.current += 1;
      setKindFilterResult(null);
      setKindFilterLoading(false);
      return;
    }

    const runId = ++kindFilterRunRef.current;
    setKindFilterLoading(true);
    const timer = window.setTimeout(async () => {
      const queue: string[] = [""];
      const localCache = new Map(dirCache);
      let visitedDirs = 0;
      let cacheChanged = false;
      let truncated = false;

      while (queue.length > 0) {
        if (kindFilterRunRef.current !== runId) return;
        if (visitedDirs >= FILTER_MAX_DIRS) {
          truncated = true;
          break;
        }
        const relative = queue.shift()!;
        visitedDirs += 1;
        let entries = localCache.get(relative);
        if (!entries) {
          try {
            const raw = await invoke<DirectoryEntry[]>("list_directory", {
              folder,
              relative,
            });
            entries = raw.map(toEntry);
            localCache.set(relative, entries);
            cacheChanged = true;
          } catch {
            continue;
          }
        }
        for (const entry of entries) {
          if (entry.isDir) queue.push(entry.relativePath);
        }
      }

      if (kindFilterRunRef.current !== runId) return;
      const paths = collectKindFilterPaths(localCache, kindFilter);

      // At the scan cap, queued folders are unknown rather than confirmed
      // empty. Keep those paths visible so a large tree never loses content
      // merely because the bounded scan stopped early.
      for (const pendingDir of queue) {
        let dir = pendingDir;
        while (dir) {
          paths.visibleDirs.add(dir);
          dir = parentPath(dir);
        }
      }

      if (cacheChanged) setDirCache(localCache);
      setKindFilterResult({ ...paths, truncated });
      setKindFilterLoading(false);
    }, FILTER_DEBOUNCE_MS);

    return () => {
      window.clearTimeout(timer);
      if (kindFilterRunRef.current === runId) {
        kindFilterRunRef.current += 1;
      }
    };
  }, [dirCache, filter, folder, kindFilter, kindFiltering]);

  // "Find files" — debounced client-side BFS reusing/filling dirCache.
  useEffect(() => {
    const query = filter.trim().toLowerCase();
    if (!query || !folder) {
      setFilterResult(null);
      setFilterLoading(false);
      return;
    }
    const runId = ++filterRunRef.current;
    setFilterLoading(true);
    const timer = window.setTimeout(async () => {
      const matches: FileTreeEntry[] = [];
      let truncated = false;
      const queue: string[] = [""];
      let visitedDirs = 0;
      const localCache = new Map(dirCacheRef.current);
      while (queue.length > 0) {
        if (filterRunRef.current !== runId) return;
        if (visitedDirs >= FILTER_MAX_DIRS || matches.length >= FILTER_MAX_RESULTS) {
          truncated = true;
          break;
        }
        const relative = queue.shift()!;
        visitedDirs += 1;
        let entries = localCache.get(relative);
        if (!entries) {
          try {
            const raw = await invoke<DirectoryEntry[]>("list_directory", {
              folder,
              relative,
            });
            entries = raw.map(toEntry);
            localCache.set(relative, entries);
            const fetched = entries;
            setDirCache((current) => {
              if (current.has(relative)) return current;
              const next = new Map(current);
              next.set(relative, fetched);
              return next;
            });
          } catch {
            continue;
          }
        }
        for (const entry of entries) {
          if (entry.isDir) {
            queue.push(entry.relativePath);
          } else if (
            entry.name.toLowerCase().includes(query) &&
            matchesKind(entry)
          ) {
            matches.push(entry);
            if (matches.length >= FILTER_MAX_RESULTS) break;
          }
        }
      }
      if (filterRunRef.current !== runId) return;
      setFilterResult({ entries: matches, truncated });
      setFilterLoading(false);
    }, FILTER_DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [dirCache, filter, folder, matchesKind]);

  // ---- Context menu actions ----

  useEffect(() => {
    if (!ctxMenu) return;
    const onDown = () => setCtxMenu(null);
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setCtxMenu(null);
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [ctxMenu]);

  const openCtxMenu = useCallback(
    (event: ReactMouseEvent, entry: FileTreeEntry | null) => {
      event.preventDefault();
      event.stopPropagation();
      setCtxMenu({ x: event.clientX, y: event.clientY, entry });
    },
    []
  );

  const copyText = useCallback(
    (text: string) => {
      invoke("clipboard_write_text", { text }).catch(showOpError);
    },
    [showOpError]
  );

  const startCreate = useCallback(
    (kind: "new-file" | "new-dir", parent: string) => {
      setCtxMenu(null);
      if (parent) {
        setExpanded((current) => {
          if (current.has(parent)) return current;
          const next = new Set(current);
          next.add(parent);
          return next;
        });
        if (!dirCacheRef.current.has(parent)) void loadDir(parent);
      }
      setEditing({ kind, parentPath: parent, initial: "" });
    },
    [loadDir]
  );

  const startRename = useCallback((entry: FileTreeEntry) => {
    setCtxMenu(null);
    setEditing({
      kind: "rename",
      parentPath: parentPath(entry.relativePath),
      targetPath: entry.relativePath,
      initial: entry.name,
    });
  }, []);

  const commitEditing = useCallback(
    async (name: string) => {
      const edit = editing;
      setEditing(null);
      if (!edit || !folder) return;
      const trimmed = name.trim();
      if (!trimmed) return;
      try {
        if (edit.kind === "rename" && edit.targetPath) {
          const target = edit.targetPath;
          if (trimmed === baseName(target)) return;
          const newRel = await invoke<string>("rename_path", {
            folder,
            relativePath: target,
            newName: trimmed,
          });
          // Keep expansion for a renamed dir subtree.
          setExpanded((current) => {
            const next = new Set<string>();
            for (const p of current) {
              if (p === target) next.add(newRel);
              else if (p.startsWith(`${target}/`)) {
                next.add(newRel + p.slice(target.length));
              } else next.add(p);
            }
            return next;
          });
        } else {
          const rel = edit.parentPath
            ? `${edit.parentPath}/${trimmed}`
            : trimmed;
          await invoke(
            edit.kind === "new-file" ? "create_file" : "create_directory",
            { folder, relativePath: rel }
          );
        }
        await refreshDir(edit.parentPath);
        void refreshGit();
      } catch (err) {
        showOpError(err);
      }
    },
    [editing, folder, refreshDir, refreshGit, showOpError]
  );

  const duplicateEntry = useCallback(
    async (entry: FileTreeEntry) => {
      setCtxMenu(null);
      if (!folder) return;
      try {
        await invoke<string>("duplicate_path", {
          folder,
          relativePath: entry.relativePath,
        });
        await refreshDir(parentPath(entry.relativePath));
        void refreshGit();
      } catch (err) {
        showOpError(err);
      }
    },
    [folder, refreshDir, refreshGit, showOpError]
  );

  const deleteEntry = useCallback(
    async (entry: FileTreeEntry) => {
      setCtxMenu(null);
      if (!folder) return;
      try {
        await invoke("delete_path", {
          folder,
          relativePath: entry.relativePath,
        });
        if (entry.isDir) {
          setExpanded((current) => {
            const next = new Set(
              [...current].filter(
                (p) =>
                  p !== entry.relativePath &&
                  !p.startsWith(entry.relativePath + "/")
              )
            );
            return next;
          });
        }
        await refreshDir(parentPath(entry.relativePath));
        void refreshGit();
      } catch (err) {
        showOpError(err);
      }
    },
    [folder, refreshDir, refreshGit, showOpError]
  );

  // ---- Render helpers ----

  const rootLoading = loadingDirs.has("");
  const filtering = filter.trim().length > 0;

  const gitClassFor = (entry: FileTreeEntry) => {
    const status = entry.isDir
      ? gitFolders.get(entry.relativePath)
      : gitFiles.get(entry.relativePath);
    return status ? ` git-${status}` : "";
  };

  const gitBadgeFor = (entry: FileTreeEntry) => {
    const status = entry.isDir
      ? gitFolders.get(entry.relativePath)
      : gitFiles.get(entry.relativePath);
    return status ? (
      <span className="file-tree-badge">{status}</span>
    ) : null;
  };

  const editorRow = (depth: number) => (
    <InlineNameInput
      key="__editor__"
      depth={depth}
      initial={editing?.initial ?? ""}
      isDir={editing?.kind === "new-dir"}
      onCommit={(value) => void commitEditing(value)}
      onCancel={() => setEditing(null)}
    />
  );

  const renderTreeRows = () => {
    const items: ReactNode[] = [];
    // New-entry editor at project root goes first.
    if (editing && editing.kind !== "rename" && editing.parentPath === "") {
      items.push(editorRow(0));
    }
    for (const { entry, depth } of visibleRows) {
      if (editing?.kind === "rename" && editing.targetPath === entry.relativePath) {
        items.push(editorRow(depth));
        continue;
      }
      const isExpanded = entry.isDir && expanded.has(entry.relativePath);
      const isLoading = entry.isDir && loadingDirs.has(entry.relativePath);
      items.push(
        <button
          key={entry.relativePath}
          className={`file-tree-row ${entry.isDir ? "file-tree-row-dir" : "file-tree-row-file"}${gitClassFor(entry)}${
            !entry.isDir && selectedPath === entry.relativePath
              ? " file-tree-row-selected"
              : ""
          }`}
          style={{ paddingLeft: 8 + depth * 16 }}
          onClick={() => {
            // Folder: single click toggles. File: single click selects /
            // deselects; double click (below) opens it.
            if (entry.isDir) {
              toggleDir(entry.relativePath);
            } else {
              setSelectedPath((current) =>
                current === entry.relativePath ? null : entry.relativePath
              );
            }
          }}
          onDoubleClick={() => {
            if (!entry.isDir && projectId) {
              openFile(entry.relativePath);
            }
          }}
          onContextMenu={(event) => openCtxMenu(event, entry)}
          title={entry.relativePath}
        >
          {entry.isDir ? (
            <span
              className={`file-tree-caret ${isExpanded ? "file-tree-caret-open" : ""}`}
            >
              ▸
            </span>
          ) : (
            <span className="file-tree-caret file-tree-caret-spacer" />
          )}
          <span
            className={`file-tree-icon ${
              entry.isDir
                ? isLoading
                  ? "file-tree-icon-loading"
                  : "file-tree-icon-folder"
                : fileIconClass(entry.name)
            }`}
          />
          <span className="file-tree-name">{entry.name}</span>
          {gitBadgeFor(entry)}
        </button>
      );
      // New-entry editor inside this dir goes right below its row.
      if (
        editing &&
        editing.kind !== "rename" &&
        entry.isDir &&
        editing.parentPath === entry.relativePath
      ) {
        items.push(editorRow(depth + 1));
      }
    }
    return items;
  };

  const changedCount = gitFiles.size;

  return (
    <div className={`file-tree-panel docs-theme-${theme}`} style={{ width }}>
      <div className="file-tree-tabs">
        <button
          className={`file-tree-tab ${view === "files" ? "file-tree-tab-active" : ""}`}
          onClick={() => setView("files")}
          title="Files"
        >
          🗀
        </button>
        <button
          className={`file-tree-tab ${view === "scm" ? "file-tree-tab-active" : ""}`}
          onClick={() => setView("scm")}
          title="Source Control"
        >
          <span className="file-tree-tab-icon">
            ⎇
            {changedCount > 0 && (
              <span className="file-tree-tab-count">
                {changedCount > 99 ? "99+" : changedCount}
              </span>
            )}
          </span>
        </button>
      </div>
      <div className="file-tree-header">
        <div
          className="file-tree-project"
          ref={dropdownRef}
          onClick={() => setDropdownOpen((open) => !open)}
          title={folder || shownProject?.name || ""}
        >
          <span className="file-tree-project-name">
            {target?.label || shownProject?.name || 'Files'}
          </span>
          <span className="file-tree-project-chev">▾</span>
          {dropdownOpen && (
            <div className="file-tree-dropdown">
              {projects.map((p) => (
                <button
                  key={p.id}
                  className={p.id === shownProjectId ? "file-tree-dropdown-sel" : ""}
                  onClick={(event) => {
                    event.stopPropagation();
                    selectProject(p.id);
                  }}
                >
                  <span className="file-tree-dropdown-name">{p.name}</span>
                  <span className="file-tree-dropdown-path">{p.folder}</span>
                </button>
              ))}
              {projects.length === 0 && (
                <div className="file-tree-dropdown-empty">{text("프로젝트가 없습니다", "No projects")}</div>
              )}
            </div>
          )}
        </div>
        <button
          className={`docs-icon-btn file-tree-pin ${pinned ? "file-tree-pin-on" : ""}`}
          onClick={togglePin}
          title={
            pinned
              ? text(`${target?.label || shownProject?.name || ''}에 고정됨 — 클릭하여 해제`, `Pinned to ${target?.label || shownProject?.name || ''} — click to unpin`)
              : text("트리를 이 작업 폴더에 고정", "Pin the tree to this working folder")
          }
        >
          📌
        </button>
        <button className="docs-icon-btn" onClick={onClose} title={text("닫기", "Close")}>
          ×
        </button>
      </div>

      {shownProject && <div className="file-tree-working-folder" data-file-tree-session={target?.session?.id || ''} title={shownProject.sshHostId ? target?.remoteFolder : projectFolder}>
        <span>{text('작업 폴더', 'Working folder')}</span><code>{shownProject.sshHostId ? target?.remoteFolder : projectFolder}</code>
      </div>}
      {(submodulesLoading || submodules.length > 0) && (
        <label className="file-tree-scope">
          <span className="file-tree-scope-label">Repository</span>
          <select
            value={scopePath}
            onChange={(event) => selectScope(event.target.value)}
            disabled={submodulesLoading}
            title={text("파일 트리와 Source Control에 표시할 저장소", "Repository shown in the file tree and Source Control")}
          >
            <option value="">
              {submodulesLoading
                ? text("저장소 확인 중…", "Checking repositories…")
                : target?.session ? text(`세션 · ${target.label}`, `Session · ${target.label}`) : text(`프로젝트 · ${shownProject?.name ?? "Project"}`, `Project · ${shownProject?.name ?? "Project"}`)}
            </option>
            {submodules.length > 0 && (
              <optgroup label={text("하위 Git 저장소", "Child Git repositories")}>
                {submodules.map((entry) => (
                  <option
                    key={entry.relative_path}
                    value={entry.relative_path}
                    disabled={!entry.initialized}
                  >
                    {entry.relative_path}
                    {entry.initialized ? "" : text(" (초기화 안 됨)", " (not initialized)")}
                  </option>
                ))}
              </optgroup>
            )}
          </select>
        </label>
      )}

      {view === "files" && (
        <div className="file-tree-search">
          <input
            type="text"
            value={filter}
            placeholder="Find files"
            onChange={(event) => setFilter(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Escape" && filter) {
                event.preventDefault();
                event.stopPropagation();
                setFilter("");
              }
            }}
          />
        </div>
      )}

      {view === "files" && (
        <div className="file-tree-kindfilter">
          {FILE_KINDS.map((kind) => {
            const on = kindFilter.has(kind.id);
            return (
              <button
                key={kind.id}
                type="button"
                className={`file-tree-kind-chip file-tree-kind-${kind.id}${
                  on ? " file-tree-kind-chip-on" : ""
                }`}
                onClick={() => toggleKind(kind.id)}
                title={on
                  ? text(`${kind.title} 필터 해제`, `Clear ${kind.titleEn} filter`)
                  : text(`${kind.title}만 보기`, `Show ${kind.titleEn} only`)}
                aria-pressed={on}
              >
                <span className="file-tree-kind-dot" />
                <span className="file-tree-kind-label">{text(kind.label, kind.labelEn)}</span>
              </button>
            );
          })}
          {kindFilter.size > 0 && (
            <button
              type="button"
              className="file-tree-kind-clear"
              onClick={() => setKindFilter(new Set())}
              title={text("필터 모두 해제", "Clear all filters")}
            >
              ×
            </button>
          )}
        </div>
      )}

      {view === "files" && (
        <div className="file-tree-toolbar">
          <span className="file-tree-toolbar-label">Files</span>
          <button
            className="docs-icon-btn"
            onClick={() => void expandAll()}
            title={text("모두 펼치기", "Expand all")}
            disabled={!folder || expandingAll}
          >
            ⊞
          </button>
          <button
            className="docs-icon-btn"
            onClick={collapseAll}
            title={text("모두 접기", "Collapse all")}
            disabled={!folder}
          >
            ⊟
          </button>
          <button
            className="docs-icon-btn"
            onClick={refresh}
            title={text("새로고침", "Refresh")}
            disabled={!folder || rootLoading}
          >
            ⟳
          </button>
        </div>
      )}

      {opError && <div className="file-tree-op-error">{opError}</div>}

      {view === "scm" && (
        <SourceControlView
          folder={folder}
          sshProject={!!shownProject?.sshHostId}
          refreshToken={scmRefreshToken}
          onOpenFile={openFile}
          onOpenHistory={openHistory}
          onMutated={refreshTree}
          onError={showOpError}
        />
      )}

      {view === "files" && (
      <>
      <div
        className="file-tree-body"
        onContextMenu={(event) => {
          // Background right-click → root-level new file/folder menu.
          if (!(event.target as HTMLElement).closest(".file-tree-row")) {
            openCtxMenu(event, null);
          }
        }}
      >
        {!shownProject && (
          <div className="docs-empty">{text("프로젝트를 선택하면 파일을 볼 수 있습니다.", "Select a project to view its files.")}</div>
        )}
        {shownProject && !folder && (
          <div className="docs-empty">
            {shownProject.sshHostId
              ? text("SSH 프로젝트는 파일 트리를 지원하지 않습니다.", "The file tree does not support SSH projects.")
              : text("선택된 프로젝트에 폴더가 없습니다.", "The selected project has no folder.")}
          </div>
        )}
        {folder && error && (
          <div className="docs-error">
            {error}
            <button className="docs-tool-btn" onClick={refresh}>
              Retry
            </button>
          </div>
        )}
        {folder && !error && rootLoading && visibleRows.length === 0 && (
          <div className="docs-empty">Loading...</div>
        )}

        {folder && !error && !filtering && (
          <div className="file-tree-rows">
            {kindFilterLoading ? (
              <div className="docs-empty">Filtering...</div>
            ) : (
              renderTreeRows()
            )}
            {!kindFilterLoading && visibleRows.length === 0 && !rootLoading && (
              <div className="docs-empty">
                {kindFiltering
                  ? text("선택한 형식의 파일이 없습니다.", "No files match the selected types.")
                  : text("파일이 없습니다.", "No files.")}
              </div>
            )}
            {!kindFilterLoading && kindFilterResult?.truncated && (
              <div className="file-tree-truncated">
                {text("폴더가 많아 확인하지 못한 경로는 그대로 표시합니다.", "Paths that could not be checked because there are many folders remain visible.")}
              </div>
            )}
          </div>
        )}

        {folder && !error && filtering && (
          <div className="file-tree-rows">
            {filterLoading && <div className="docs-empty">Searching...</div>}
            {!filterLoading &&
              filterResult?.entries.map((entry) => (
                <button
                  key={entry.relativePath}
                  className={`file-tree-row file-tree-row-file${gitClassFor(entry)}`}
                  style={{ paddingLeft: 8 }}
                  onClick={() => {
                    if (projectId) {
                      openFile(entry.relativePath);
                    }
                  }}
                  onContextMenu={(event) => openCtxMenu(event, entry)}
                  title={entry.relativePath}
                >
                  <span className={`file-tree-icon ${fileIconClass(entry.name)}`} />
                  <span className="file-tree-name">{entry.name}</span>
                  <span className="file-tree-parent">
                    {parentPath(entry.relativePath)}
                  </span>
                </button>
              ))}
            {!filterLoading && filterResult && filterResult.entries.length === 0 && (
              <div className="docs-empty">{text("일치하는 파일이 없습니다.", "No matching files.")}</div>
            )}
            {!filterLoading && filterResult?.truncated && (
              <div className="file-tree-truncated">
                {text("결과가 많아 일부만 표시합니다.", "Only some results are shown because there are many matches.")}
              </div>
            )}
          </div>
        )}
      </div>
      </>
      )}

      {ctxMenu && folder && (
        <FileTreeContextMenu
          state={ctxMenu}
          onOpenDoc={(entry) => {
            setCtxMenu(null);
            if (projectId) {
              openFile(entry.relativePath);
            }
          }}
          onOpenOs={(entry) => {
            setCtxMenu(null);
            invoke("open_local_path", {
              path: nativeAbsolutePath(folder, entry.relativePath),
            }).catch(showOpError);
          }}
          onCopyPath={(entry) => {
            setCtxMenu(null);
            copyText(nativeAbsolutePath(folder, entry.relativePath));
          }}
          onCopyRelative={(entry) => {
            setCtxMenu(null);
            copyText(toProjectRelative(entry.relativePath));
          }}
          onDuplicate={(entry) => void duplicateEntry(entry)}
          onReveal={(entry) => {
            setCtxMenu(null);
            invoke("reveal_local_path", {
              path: nativeAbsolutePath(folder, entry.relativePath),
            }).catch(showOpError);
          }}
          onRename={startRename}
          onDelete={(entry) => void deleteEntry(entry)}
          onNewFile={(parent) => startCreate("new-file", parent)}
          onNewDir={(parent) => startCreate("new-dir", parent)}
          onOpenHistory={(entry) => {
            setCtxMenu(null);
            if (projectId) {
              openHistory(entry.relativePath);
            }
          }}
        />
      )}
    </div>
  );
}

function InlineNameInput({
  depth,
  initial,
  isDir,
  onCommit,
  onCancel,
}: {
  depth: number;
  initial: string;
  isDir: boolean;
  onCommit: (value: string) => void;
  onCancel: () => void;
}) {
  const [value, setValue] = useState(initial);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const doneRef = useRef(false);

  useEffect(() => {
    const input = inputRef.current;
    if (!input) return;
    input.focus();
    const dot = initial.lastIndexOf(".");
    input.setSelectionRange(0, dot > 0 ? dot : initial.length);
  }, [initial]);

  const finish = (commit: boolean) => {
    if (doneRef.current) return;
    doneRef.current = true;
    if (commit) onCommit(value);
    else onCancel();
  };

  const onKeyDown = (event: ReactKeyboardEvent<HTMLInputElement>) => {
    event.stopPropagation();
    if (event.key === "Enter") {
      event.preventDefault();
      finish(true);
    } else if (event.key === "Escape") {
      event.preventDefault();
      finish(false);
    }
  };

  return (
    <div
      className="file-tree-row file-tree-editing"
      style={{ paddingLeft: 8 + depth * 16 }}
    >
      <span className="file-tree-caret file-tree-caret-spacer" />
      <span
        className={`file-tree-icon ${isDir ? "file-tree-icon-folder" : "file-tree-icon-file"}`}
      />
      <input
        ref={inputRef}
        value={value}
        onChange={(event) => setValue(event.target.value)}
        onKeyDown={onKeyDown}
        onBlur={() => finish(false)}
        spellCheck={false}
      />
    </div>
  );
}

function FileTreeContextMenu({
  state,
  onOpenDoc,
  onOpenOs,
  onCopyPath,
  onCopyRelative,
  onDuplicate,
  onReveal,
  onRename,
  onDelete,
  onNewFile,
  onNewDir,
  onOpenHistory,
}: {
  state: CtxMenuState;
  onOpenDoc: (entry: FileTreeEntry) => void;
  onOpenOs: (entry: FileTreeEntry) => void;
  onCopyPath: (entry: FileTreeEntry) => void;
  onCopyRelative: (entry: FileTreeEntry) => void;
  onDuplicate: (entry: FileTreeEntry) => void;
  onReveal: (entry: FileTreeEntry) => void;
  onRename: (entry: FileTreeEntry) => void;
  onDelete: (entry: FileTreeEntry) => void;
  onNewFile: (parent: string) => void;
  onNewDir: (parent: string) => void;
  onOpenHistory: (entry: FileTreeEntry) => void;
}) {
  const { text } = useAppLanguage();
  const menuRef = useRef<HTMLDivElement | null>(null);
  const [pos, setPos] = useState({ x: state.x, y: state.y });

  useEffect(() => {
    const menu = menuRef.current;
    if (!menu) return;
    const rect = menu.getBoundingClientRect();
    setPos({
      x: Math.min(state.x, window.innerWidth - rect.width - 8),
      y: Math.min(state.y, window.innerHeight - rect.height - 8),
    });
  }, [state]);

  const entry = state.entry;
  const item = (
    label: string,
    action: () => void,
    options?: { danger?: boolean }
  ) => (
    <button
      key={label}
      className={options?.danger ? "file-tree-ctx-danger" : ""}
      onMouseDown={(event) => event.stopPropagation()}
      onClick={(event) => {
        event.stopPropagation();
        action();
      }}
    >
      {label}
    </button>
  );

  return (
    <div
      ref={menuRef}
      className="file-tree-ctx"
      style={{ left: pos.x, top: pos.y }}
      onContextMenu={(event) => event.preventDefault()}
      onMouseDown={(event) => event.stopPropagation()}
    >
      {!entry && (
        <>
          {item(text("새 파일", "New file"), () => onNewFile(""))}
          {item(text("새 폴더", "New folder"), () => onNewDir(""))}
        </>
      )}
      {entry && entry.isDir && (
        <>
          {item(text("새 파일", "New file"), () => onNewFile(entry.relativePath))}
          {item(text("새 폴더", "New folder"), () => onNewDir(entry.relativePath))}
          <hr />
          {item(text("경로 복사", "Copy path"), () => onCopyPath(entry))}
          {item(text("상대 경로 복사", "Copy relative path"), () => onCopyRelative(entry))}
          <hr />
          {item(text("탐색기에서 보기", "Reveal in File Explorer"), () => onReveal(entry))}
          <hr />
          {item(text("이 경로 히스토리", "Path history"), () => onOpenHistory(entry))}
          <hr />
          {item(text("이름 변경", "Rename"), () => onRename(entry))}
          {item(text("삭제 (휴지통)", "Delete (Recycle Bin)"), () => onDelete(entry), { danger: true })}
        </>
      )}
      {entry && !entry.isDir && (
        <>
          {item(text("열기 (문서 탭)", "Open in document tab"), () => onOpenDoc(entry))}
          {item(text("OS 기본 앱으로 열기", "Open with default app"), () => onOpenOs(entry))}
          <hr />
          {item(text("경로 복사", "Copy path"), () => onCopyPath(entry))}
          {item(text("상대 경로 복사", "Copy relative path"), () => onCopyRelative(entry))}
          {item(text("복제", "Duplicate"), () => onDuplicate(entry))}
          <hr />
          {item(text("탐색기에서 보기", "Reveal in File Explorer"), () => onReveal(entry))}
          <hr />
          {item(text("이 경로 히스토리", "Path history"), () => onOpenHistory(entry))}
          <hr />
          {item(text("이름 변경", "Rename"), () => onRename(entry))}
          {item(text("삭제 (휴지통)", "Delete (Recycle Bin)"), () => onDelete(entry), { danger: true })}
        </>
      )}
    </div>
  );
}
