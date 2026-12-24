import { useAppLanguage } from "../lib/appLanguage";
import { useState, useRef, useEffect, useCallback, type MouseEvent as ReactMouseEvent } from "react";
import { type GitChangesResult, type GitChangeEntry, type GitFileCommit } from "../platform/ipcContract";
import { invoke } from "../platform/runtime";
import { baseName, shouldDiffGitChangeOnDoubleClick, fileIconClass, parentPath, nativeAbsolutePath } from "./fileTreePaths";
import { loadDiffToolCommand } from "../lib/diffTool";

export function SourceControlView({
  folder,
  sshProject,
  refreshToken,
  onOpenFile,
  onOpenHistory,
  onMutated,
  onError,
}: {
  folder: string;
  sshProject: boolean;
  refreshToken: number;
  onOpenFile: (relativePath: string) => void;
  onOpenHistory: (relativePath?: string | null) => void;
  onMutated: () => void;
  onError: (err: unknown) => void;
}) {
  const { text } = useAppLanguage();
  const [snapshot, setSnapshot] = useState<{ folder: string; changes: GitChangesResult } | null>(null);
  const changes = snapshot?.folder === folder ? snapshot.changes : null;
  const [loadFailure, setLoadFailure] = useState<{ folder: string; message: string } | null>(null);
  const loadError = loadFailure?.folder === folder ? loadFailure.message : null;
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  // Multi-select for batch stage/unstage/discard (keyed by relative_path).
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const lastClickedRef = useRef<string | null>(null);
  const [branchOpen, setBranchOpen] = useState(false);
  const [branchList, setBranchList] = useState<
    { current: string; branches: string[] } | null
  >(null);
  const [ctx, setCtx] = useState<
    { x: number; y: number; entry: GitChangeEntry; staged: boolean } | null
  >(null);
  const [history, setHistory] = useState<
    { x: number; y: number; entry: GitChangeEntry; commits: GitFileCommit[] | null } | null
  >(null);
  const loadRunningRef = useRef(false);
  const loadPendingRef = useRef(false);
  const loadFolderRef = useRef(folder);
  loadFolderRef.current = folder;

  useEffect(() => {
    setSelected(new Set());
    lastClickedRef.current = null;
    setCtx(null);
    setHistory(null);
    setBranchOpen(false);
    setBranchList(null);
  }, [folder]);

  const load = useCallback(async () => {
    if (loadRunningRef.current) {
      loadPendingRef.current = true;
      return;
    }
    loadRunningRef.current = true;
    setLoading(true);
    try {
      do {
        loadPendingRef.current = false;
        const targetFolder = loadFolderRef.current;
        if (!targetFolder) {
          setSnapshot(null);
          setLoadFailure(null);
          continue;
        }
        try {
          const result = await invoke<GitChangesResult>("git_changes", {
            folder: targetFolder,
          });
          if (loadFolderRef.current !== targetFolder) {
            loadPendingRef.current = true;
            continue;
          }
          setSnapshot({ folder: targetFolder, changes: result });
          setLoadFailure(null);
          // Drop selections for paths that are no longer changed.
          setSelected((current) => {
            if (current.size === 0) return current;
            const live = new Set([
              ...result.staged.map((e) => e.relative_path),
              ...result.unstaged.map((e) => e.relative_path),
            ]);
            const next = new Set([...current].filter((p) => live.has(p)));
            return next.size === current.size ? current : next;
          });
        } catch (err) {
          if (loadFolderRef.current === targetFolder) {
            setSnapshot(null);
            setLoadFailure({ folder: targetFolder, message: err instanceof Error ? err.message : String(err) });
          }
          else loadPendingRef.current = true;
        }
      } while (loadPendingRef.current);
    } finally {
      setLoading(false);
      loadRunningRef.current = false;
    }
  }, []);

  useEffect(() => {
    void load();
  }, [folder, load, refreshToken]);

  const runGitOp = useCallback(
    async (op: () => Promise<unknown>) => {
      if (busy) return;
      setBusy(true);
      try {
        await op();
        await load();
        onMutated();
      } catch (err) {
        onError(err);
      } finally {
        setBusy(false);
      }
    },
    [busy, load, onError, onMutated]
  );

  const stage = (paths: string[]) => {
    if (paths.length === 0) return;
    void runGitOp(() => invoke("git_stage", { folder, paths }));
  };
  const unstage = (paths: string[]) => {
    if (paths.length === 0) return;
    void runGitOp(() => invoke("git_unstage", { folder, paths }));
  };
  const discard = (paths: string[]) => {
    if (paths.length === 0) return;
    const label =
      paths.length === 1
        ? text(`"${baseName(paths[0])}"의`, `changes to "${baseName(paths[0])}"`)
        : text(`${paths.length}개 파일의`, `changes to ${paths.length} files`);
    const ok = window.confirm(
      text(
        `${label} 변경을 되돌립니다.\n미추적 파일은 휴지통으로, 나머지는 마지막 커밋 상태로 복원됩니다.\n이 동작은 git으로 되돌릴 수 없습니다.`,
        `Discard ${label}?\nUntracked files will be moved to the Recycle Bin, and other files will be restored to the last commit.\nGit cannot undo this action.`,
      ),
    );
    if (!ok) return;
    void runGitOp(async () => {
      await invoke("git_discard", { folder, paths });
      setSelected(new Set());
    });
  };

  const openDiff = (relativePath: string, staged: boolean) => {
    const command = loadDiffToolCommand().trim();
    if (!command) {
      onError(
        new Error(
          text(
            "설정 → Version Control에서 외부 diff 프로그램을 먼저 지정하세요.",
            "Choose an external diff tool in Settings → Version Control first.",
          ),
        ),
      );
      return;
    }
    invoke("git_diff_tool", { folder, relativePath, staged, command }).catch(onError);
  };

  const toggleBranchMenu = async () => {
    if (branchOpen) {
      setBranchOpen(false);
      return;
    }
    setBranchOpen(true);
    setBranchList(null);
    try {
      const result = await invoke("git_branches", { folder });
      setBranchList(result);
    } catch (err) {
      onError(err);
      setBranchOpen(false);
    }
  };

  const switchBranch = (branch: string) => {
    setBranchOpen(false);
    if (branchList && branch === branchList.current) return;
    void runGitOp(() => invoke("git_checkout", { folder, branch }));
  };

  const commitFile = (relativePath: string) => {
    const msg = message.trim();
    if (!msg) {
      onError(new Error(text("커밋 메시지를 먼저 입력하세요.", "Enter a commit message first.")));
      return;
    }
    void runGitOp(async () => {
      // Stage (covers untracked), then path-limited commit so only this file
      // lands even if other files are already staged.
      await invoke("git_stage", { folder, paths: [relativePath] });
      await invoke("git_commit", { folder, message: msg, paths: [relativePath] });
      setMessage("");
    });
  };

  const openHistory = async (
    entry: GitChangeEntry,
    at: { x: number; y: number }
  ) => {
    setCtx(null);
    setHistory({ x: at.x, y: at.y, entry, commits: null });
    try {
      const result = await invoke("git_file_history", {
        folder,
        relativePath: entry.relative_path,
      });
      setHistory((current) =>
        current && current.entry === entry
          ? { ...current, commits: result.commits }
          : current
      );
    } catch (err) {
      onError(err);
      setHistory(null);
    }
  };

  const diffCommit = (entry: GitChangeEntry, ref: string) => {
    setHistory(null);
    const command = loadDiffToolCommand().trim();
    if (!command) {
      onError(
        new Error(
          text(
            "설정 → Version Control에서 외부 diff 프로그램을 먼저 지정하세요.",
            "Choose an external diff tool in Settings → Version Control first.",
          ),
        ),
      );
      return;
    }
    invoke("git_diff_tool", {
      folder,
      relativePath: entry.relative_path,
      staged: false,
      command,
      ref,
    }).catch(onError);
  };

  useEffect(() => {
    if (!ctx && !history) return;
    const close = () => {
      setCtx(null);
      setHistory(null);
    };
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape") close();
    };
    window.addEventListener("mousedown", close);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mousedown", close);
      window.removeEventListener("keydown", onKey);
    };
  }, [ctx, history]);
  // VS Code behavior: with nothing staged, Commit stages every change first
  // (commit-all), so the button isn't a dead end when the user just types a
  // message. With staged files, it commits only those (selective).
  const commit = (commitAll: boolean, unstagedPaths: string[]) =>
    void runGitOp(async () => {
      if (commitAll && unstagedPaths.length > 0) {
        await invoke("git_stage", { folder, paths: unstagedPaths });
      }
      await invoke("git_commit", { folder, message: message.trim() });
      setMessage("");
    });

  const toggleSelected = (relativePath: string) => {
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(relativePath)) next.delete(relativePath);
      else next.add(relativePath);
      return next;
    });
  };

  if (!folder) {
    return (
      <div className="file-tree-body">
        <div className="docs-empty">
          {sshProject
            ? text("SSH 프로젝트는 Source Control을 지원하지 않습니다.", "Source Control is not available for SSH projects.")
            : text("프로젝트를 선택하면 변경사항을 볼 수 있습니다.", "Select a project to view its changes.")}
        </div>
      </div>
    );
  }
  if (!changes) {
    return (
      <div className="file-tree-body scm-state" aria-busy={loading}>
        {loadError ? (
          <div className="scm-load-error" role="alert">
            <strong>{text("Git 변경사항을 불러오지 못했습니다.", "Could not load Git changes.")}</strong>
            <p>{loadError}</p>
          </div>
        ) : <div className="docs-empty" role="status">{text("Git 변경사항을 불러오는 중…", "Loading Git changes…")}</div>}
        <button className="scm-retry" type="button" disabled={loading} onClick={() => void load()}>
          {loading ? text("조회 중…", "Loading…") : text("새로고침", "Refresh")}
        </button>
      </div>
    );
  }
  if (!changes.is_repo) {
    return (
      <div className="file-tree-body">
        <div className="docs-empty">{text("git 저장소가 아닙니다.", "This is not a Git repository.")}</div>
      </div>
    );
  }

  const commitAll = changes.staged.length === 0;
  const unstagedPaths = changes.unstaged.map((entry) => entry.relative_path);
  const canCommit =
    (changes.staged.length > 0 || changes.unstaged.length > 0) &&
    !!message.trim() &&
    !busy;
  const doCommit = () => commit(commitAll, unstagedPaths);

  // Flat display order (staged then changes, deduped) for Shift+click ranges.
  const orderedPaths: string[] = [];
  const seenOrder = new Set<string>();
  for (const entry of [...changes.staged, ...changes.unstaged]) {
    if (!seenOrder.has(entry.relative_path)) {
      seenOrder.add(entry.relative_path);
      orderedPaths.push(entry.relative_path);
    }
  }

  const handleRowClick = (
    event: ReactMouseEvent<HTMLDivElement>,
    relativePath: string
  ) => {
    if (event.shiftKey && lastClickedRef.current) {
      const a = orderedPaths.indexOf(lastClickedRef.current);
      const b = orderedPaths.indexOf(relativePath);
      if (a >= 0 && b >= 0) {
        const [lo, hi] = a <= b ? [a, b] : [b, a];
        setSelected((current) => {
          const next = new Set(current);
          for (let i = lo; i <= hi; i += 1) next.add(orderedPaths[i]);
          return next;
        });
        return;
      }
    }
    toggleSelected(relativePath);
    lastClickedRef.current = relativePath;
  };

  const changeRow = (entry: GitChangeEntry, staged: boolean) => {
    const doubleClickDiff = shouldDiffGitChangeOnDoubleClick(entry.relative_path);
    return (
    <div
      key={`${staged ? "s" : "u"}:${entry.relative_path}`}
      className={`scm-row git-${entry.status} ${
        selected.has(entry.relative_path) ? "scm-row-selected" : ""
      }`}
      onClick={(event) => handleRowClick(event, entry.relative_path)}
      onDoubleClick={() => {
        if (doubleClickDiff) openDiff(entry.relative_path, staged);
        else onOpenFile(entry.relative_path);
      }}
      onContextMenu={(event) => {
        event.preventDefault();
        event.stopPropagation();
        setHistory(null);
        setCtx({ x: event.clientX, y: event.clientY, entry, staged });
      }}
      title={`${entry.relative_path}\n${text(
        `(클릭: 선택 · Shift+클릭: 범위 선택 · 더블클릭: ${doubleClickDiff ? "외부 diff" : "열기"} · 우클릭: 메뉴)`,
        `(Click: select · Shift+click: range · Double-click: ${doubleClickDiff ? "external diff" : "open"} · Right-click: menu)`,
      )}`}
    >
      <input
        type="checkbox"
        className="scm-check"
        checked={selected.has(entry.relative_path)}
        onClick={(event) => event.stopPropagation()}
        onChange={() => toggleSelected(entry.relative_path)}
      />
      <span className={`file-tree-icon ${fileIconClass(baseName(entry.relative_path))}`} />
      <span className="scm-name">{baseName(entry.relative_path)}</span>
      <span className="scm-dir">{parentPath(entry.relative_path)}</span>
      <span className="scm-stats">
        {entry.additions > 0 && (
          <span className="scm-plus">+{entry.additions}</span>
        )}
        {entry.deletions > 0 && (
          <span className="scm-minus">-{entry.deletions}</span>
        )}
        <span className="scm-letter">{entry.status}</span>
      </span>
      <span
        className="scm-act scm-act-diff"
        title={text("외부 diff 프로그램으로 비교", "Compare with external diff tool")}
        onClick={(event) => {
          event.stopPropagation();
          openDiff(entry.relative_path, staged);
        }}
      >
        ⇄
      </span>
      <span
        className="scm-act scm-act-discard"
        title={text("변경 되돌리기 (Discard)", "Discard changes")}
        onClick={(event) => {
          event.stopPropagation();
          discard([entry.relative_path]);
        }}
      >
        ↺
      </span>
      <span
        className="scm-act"
        title={staged ? "Unstage" : "Stage"}
        onClick={(event) => {
          event.stopPropagation();
          if (staged) unstage([entry.relative_path]);
          else stage([entry.relative_path]);
        }}
      >
        {staged ? "−" : "+"}
      </span>
    </div>
    );
  };

  const selectedPaths = [...selected];

  return (
    <div className="scm-view">
      <div className="scm-branchrow" title={changes.upstream ?? undefined}>
        <button
          className="scm-branch"
          onClick={toggleBranchMenu}
          disabled={busy || sshProject}
          title={text("브랜치 전환", "Switch branch")}
        >
          ⎇ {changes.branch || "(no branch)"} <span className="scm-branch-caret">▾</span>
        </button>
        {changes.ahead > 0 && <span className="scm-ahead">↑{changes.ahead}</span>}
        {changes.behind > 0 && <span className="scm-behind">↓{changes.behind}</span>}
        {changes.upstream && <span className="scm-upstream">vs {changes.upstream}</span>}
        <button
          className="docs-icon-btn scm-refresh"
          type="button"
          onClick={() => void load()}
          disabled={loading || busy}
          title={text("Git 상태 새로고침", "Refresh Git status")}
        >
          ⟳
        </button>
        {branchOpen && (
          <div
            className="scm-branch-backdrop"
            onClick={() => setBranchOpen(false)}
          />
        )}
        {branchOpen && (
          <div className="scm-branch-menu">
            {branchList === null && (
              <div className="scm-branch-empty">{text("불러오는 중…", "Loading…")}</div>
            )}
            {branchList?.branches.map((name) => (
              <button
                key={name}
                className={`scm-branch-item ${
                  name === branchList.current ? "scm-branch-item-current" : ""
                }`}
                onClick={() => switchBranch(name)}
              >
                <span className="scm-branch-dot">
                  {name === branchList.current ? "●" : ""}
                </span>
                {name}
              </button>
            ))}
            {branchList && branchList.branches.length === 0 && (
              <div className="scm-branch-empty">{text("브랜치 없음", "No branches")}</div>
            )}
          </div>
        )}
      </div>
      <div className="scm-msg">
        <textarea
          value={message}
          placeholder={text("Message (커밋 메시지)", "Commit message")}
          onChange={(event) => setMessage(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
              event.preventDefault();
              if (canCommit) doCommit();
            }
            event.stopPropagation();
          }}
          disabled={busy}
          spellCheck={false}
        />
      </div>
      <div className="scm-actions">
        <button
          onClick={() =>
            stage(changes.unstaged.map((entry) => entry.relative_path))
          }
          disabled={busy || changes.unstaged.length === 0}
        >
          + Stage All
        </button>
        <button
          className="scm-commit-btn"
          onClick={doCommit}
          disabled={!canCommit}
          title={
            commitAll
              ? text("스테이징된 항목이 없어 전체 변경을 커밋합니다 (Ctrl+Enter)", "No staged items; commit all changes (Ctrl+Enter)")
              : text("스테이징된 항목만 커밋합니다 (Ctrl+Enter)", "Commit staged items only (Ctrl+Enter)")
          }
        >
          {commitAll
            ? `Commit All${
                changes.unstaged.length > 0 ? ` (${changes.unstaged.length})` : ""
              }`
            : `Commit (${changes.staged.length})`}
        </button>
      </div>
      <div className={`scm-selbar${selectedPaths.length === 0 ? " scm-selbar-empty" : ""}`}>
        <span className="scm-selbar-count">
          {selectedPaths.length > 0
            ? text(`${selectedPaths.length}개 선택`, `${selectedPaths.length} selected`)
            : text("선택 없음", "None selected")}
        </span>
        <button
          onClick={() => stage(selectedPaths)}
          disabled={busy || selectedPaths.length === 0}
        >
          Stage
        </button>
        <button
          onClick={() => unstage(selectedPaths)}
          disabled={busy || selectedPaths.length === 0}
        >
          Unstage
        </button>
        <button
          className="scm-selbar-discard"
          onClick={() => discard(selectedPaths)}
          disabled={busy || selectedPaths.length === 0}
        >
          Discard
        </button>
        <button
          className="scm-selbar-clear"
          onClick={() => setSelected(new Set())}
          disabled={selectedPaths.length === 0}
          title={text("선택 해제", "Clear selection")}
        >
          ×
        </button>
      </div>
      <div className="file-tree-body">
        <div className="scm-section">
          Staged <span className="scm-count">{changes.staged.length}</span>
          {changes.staged.length > 0 && (
            <span
              className="scm-section-act"
              title={text("모두 언스테이지", "Unstage all")}
              onClick={() =>
                unstage(changes.staged.map((entry) => entry.relative_path))
              }
            >
              −
            </span>
          )}
        </div>
        <div className="scm-list">
          {changes.staged.map((entry) => changeRow(entry, true))}
          {changes.staged.length === 0 && (
            <div className="scm-empty">{text("스테이징된 변경 없음", "No staged changes")}</div>
          )}
        </div>
        <div className="scm-section">
          Changes <span className="scm-count">{changes.unstaged.length}</span>
        </div>
        <div className="scm-list">
          {changes.unstaged.map((entry) => changeRow(entry, false))}
          {changes.unstaged.length === 0 && (
            <div className="scm-empty">{text("변경 없음", "No changes")}</div>
          )}
        </div>
        <div className="scm-commits">
          <div className="scm-section">
            <span>Commits</span>
            <button
              type="button"
              className="scm-section-act"
              onClick={() => onOpenHistory(null)}
              title={text("전체 커밋 히스토리 자세히 보기", "View full commit history")}
              aria-label={text("커밋 히스토리 자세히 보기", "View commit history")}
            >
              🔍
            </button>
          </div>
          {changes.commits.map((commitEntry) => (
            <div className="scm-commit" key={commitEntry.hash}>
              <span className="scm-hash">{commitEntry.hash}</span>
              <span className="scm-subject" title={commitEntry.subject}>
                {commitEntry.subject}
              </span>
            </div>
          ))}
        </div>
      </div>
      {ctx && (
        <div
          className="file-tree-ctx scm-ctx"
          style={{
            left: Math.min(ctx.x, window.innerWidth - 210),
            top: Math.min(ctx.y, window.innerHeight - 240),
          }}
          onMouseDown={(event) => event.stopPropagation()}
          onContextMenu={(event) => event.preventDefault()}
        >
          <button onClick={() => { onOpenFile(ctx.entry.relative_path); setCtx(null); }}>
            {text("열기", "Open")}
          </button>
          <button onClick={() => { onOpenHistory(ctx.entry.relative_path); setCtx(null); }}>
            {text("이 경로 히스토리", "Path history")}
          </button>
          <button onClick={() => { openDiff(ctx.entry.relative_path, ctx.staged); setCtx(null); }}>
            {text("Diff (외부 프로그램)", "Diff (external tool)")}
          </button>
          <button onClick={() => {
            invoke("reveal_local_path", {
              path: nativeAbsolutePath(folder, ctx.entry.relative_path),
            }).catch(() => {});
            setCtx(null);
          }}>
            {text("탐색기에서 보기", "Reveal in File Explorer")}
          </button>
          <hr />
          <button
            onClick={() => {
              if (ctx.staged) unstage([ctx.entry.relative_path]);
              else stage([ctx.entry.relative_path]);
              setCtx(null);
            }}
          >
            {ctx.staged ? "Unstage" : "Stage"}
          </button>
          <button onClick={() => { commitFile(ctx.entry.relative_path); setCtx(null); }}>
            {text("커밋 (이 파일만)", "Commit this file")}
          </button>
          <button
            className="file-tree-ctx-danger"
            onClick={() => { discard([ctx.entry.relative_path]); setCtx(null); }}
          >
            {text("Discard (변경 되돌리기)", "Discard changes")}
          </button>
          <hr />
          <button onClick={() => void openHistory(ctx.entry, { x: ctx.x, y: ctx.y })}>
            File History…
          </button>
        </div>
      )}
      {history && (
        <div
          className="file-tree-ctx scm-history"
          style={{
            left: Math.min(history.x, window.innerWidth - 320),
            top: Math.min(history.y, window.innerHeight - 320),
          }}
          onMouseDown={(event) => event.stopPropagation()}
          onContextMenu={(event) => event.preventDefault()}
        >
          <div className="scm-history-head">
            {text("이력", "History")} · {baseName(history.entry.relative_path)}
          </div>
          {history.commits === null && (
            <div className="scm-history-empty">{text("불러오는 중…", "Loading…")}</div>
          )}
          {history.commits?.length === 0 && (
            <div className="scm-history-empty">{text("커밋 이력 없음", "No commit history")}</div>
          )}
          {history.commits?.map((commitEntry) => (
            <button
              key={commitEntry.hash}
              className="scm-history-item"
              title={`${commitEntry.subject}\n${commitEntry.author} · ${commitEntry.date}\n${text("(클릭: 이 시점과 외부 diff)", "(Click: compare this revision with an external diff tool)")}`}
              onClick={() => diffCommit(history.entry, commitEntry.hash)}
            >
              <span className="scm-history-hash">{commitEntry.hash.slice(0, 7)}</span>
              <span className="scm-history-subject">{commitEntry.subject}</span>
              <span className="scm-history-date">{commitEntry.date}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
