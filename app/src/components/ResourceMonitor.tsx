import { repairSessionHierarchy } from "../lib/sessionHierarchy";
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNativeViewOcclusion } from "../hooks/useNativeViewOcclusion";
import { invoke } from "../platform/runtime";
import type { Agent, Project } from "../types";
import type {
  ResourceProcess,
  ResourceSessionUsage,
  ResourceUsageResult,
} from "../platform/ipcContract";
import { useAppLanguage } from "../lib/appLanguage";

// Resource monitor: the status-bar segment shows the app's total
// memory; the popover breaks it down per project → session (PTY process
// tree). Sampling runs a system process snapshot, so it polls slowly while
// closed and faster while the popover is open.
const IDLE_POLL_MS = 20_000;
const OPEN_POLL_MS = 5_000;

export function formatBytes(bytes: number) {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 MB";
  const mb = bytes / (1024 * 1024);
  if (mb >= 1024) {
    const gb = mb / 1024;
    return `${gb >= 10 ? Math.round(gb * 10) / 10 : Math.round(gb * 100) / 100} GB`;
  }
  return `${mb >= 100 ? Math.round(mb) : Math.round(mb * 10) / 10} MB`;
}

function formatCpu(percent: number) {
  return `${Math.round(percent * 10) / 10}%`;
}

type ProjectGroup = {
  projectId: string | null;
  name: string;
  cpuPercent: number;
  memoryBytes: number;
  sessions: Array<{
    usage: ResourceSessionUsage;
    agent: Agent | null;
  }>;
};

export function ResourceMonitor({
  agents,
  projects,
  onRefreshUsage,
}: {
  agents: Agent[];
  projects: Project[];
  onRefreshUsage?: () => void | Promise<void>;
}) {
  const { text } = useAppLanguage();
  const [usage, setUsage] = useState<ResourceUsageResult | null>(null);
  const [open, setOpen] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  useNativeViewOcclusion(open);

  const rootRef = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    try {
      const next = await invoke<ResourceUsageResult>("resource_usage", {});
      setUsage(next);
    } catch {
      // Resource sampling is best-effort; keep the last snapshot.
    }
  }, []);

  useEffect(() => {
    void load();
    const timer = window.setInterval(
      () => void load(),
      open ? OPEN_POLL_MS : IDLE_POLL_MS
    );
    return () => window.clearInterval(timer);
  }, [load, open]);

  useEffect(() => {
    if (!open) return;
    const closeOnOutside = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", closeOnOutside, true);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("pointerdown", closeOnOutside, true);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [open]);

  const groups = useMemo<ProjectGroup[]>(() => {
    if (!usage) return [];
    const agentById = new Map(agents.map((agent) => [agent.id, agent]));
    const projectById = new Map(projects.map((project) => [project.id, project]));
    const byProject = new Map<string, ProjectGroup>();
    for (const session of usage.sessions) {
      const agent = agentById.get(session.id) ?? null;
      const projectId = agent?.projectId ?? null;
      const key = projectId ?? "__unknown__";
      let group = byProject.get(key);
      if (!group) {
        group = {
          projectId,
          name: projectId
            ? projectById.get(projectId)?.name ?? text("삭제된 프로젝트", "Deleted project")
            : text("기타 세션", "Other sessions"),
          cpuPercent: 0,
          memoryBytes: 0,
          sessions: [],
        };
        byProject.set(key, group);
      }
      group.cpuPercent += session.cpu_percent;
      group.memoryBytes += session.memory_bytes;
      group.sessions.push({ usage: session, agent });
    }
    const list = [...byProject.values()];
    for (const group of list) {
      group.sessions.sort(
        (a, b) => b.usage.memory_bytes - a.usage.memory_bytes
      );
    }
    list.sort((a, b) => b.memoryBytes - a.memoryBytes);
    return list;
  }, [agents, projects, text, usage]);

  const sessionsMemory = useMemo(
    () =>
      (usage?.sessions ?? []).reduce(
        (sum, session) => sum + session.memory_bytes,
        0
      ),
    [usage]
  );
  const appSelfMemory = Math.max(
    0,
    (usage?.total_memory_bytes ?? 0) - sessionsMemory
  );
  const systemPercent =
    usage && usage.system_memory_bytes > 0
      ? Math.round((usage.total_memory_bytes / usage.system_memory_bytes) * 100)
      : 0;
  const privateCommit = usage?.memory_kind === "private-commit";
  const memoryLabel = privateCommit ? text("전용 커밋", "Private commit") : text("메모리", "Memory");

  const refresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await Promise.all([load(), onRefreshUsage?.()]);
    } finally {
      setRefreshing(false);
    }
  }, [load, onRefreshUsage]);

  const [expanded, setExpanded] = useState(new Set<string>());
  const [ending, setEnding] = useState(false);
  const [failure, setFailure] = useState("");
  function toggle(key: string) {
    setExpanded(previous => {
      const next = new Set(previous);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }
  function endButton(session: ResourceSessionUsage, target?: ResourceProcess) {
    const root = session.processes[0];
    const proc = target ?? root;
    if (!root?.born || !proc?.born) return <span className="resource-action" />;
    const label = target ? text(`PID ${proc.pid}만 강제 종료`, `End only PID ${proc.pid}`)
      : text(`세션 프로세스 전체 강제 종료 (PID ${root.pid})`, `End session process tree (PID ${root.pid})`);
    return <button type="button" className="resource-action" disabled={ending} title={label} aria-label={label}
      onClick={async () => {
        setEnding(true);
        setFailure("");
        try {
          await invoke("kill_resource_process", { id: session.id, pid: proc.pid, born: proc.born, rootBorn: root.born, tree: !target });
        } catch (error) { setFailure(String(error)); }
        finally { await load(); setEnding(false); }
      }}>×</button>;
  }
  function renderSessions(group: ProjectGroup) {
    const byParent = new Map<string, ProjectGroup["sessions"]>();
    const ids = new Set(group.sessions.map(s => s.usage.id));
    const repaired = repairSessionHierarchy(group.sessions.flatMap(s => s.agent ? [s.agent] : []));
    const parents = new Map(repaired.map(a => [a.id, a.sessionHierarchy?.parentId]));
    for (const item of group.sessions) {
      const parent = parents.get(item.usage.id);
      const key = parent && ids.has(parent) ? parent : "";
      if (!byParent.has(key)) byParent.set(key, []);
      byParent.get(key)!.push(item);
    }
    function branch(parent: string, depth: number): ReactNode {
      return byParent.get(parent)?.map(({ usage: session, agent }) => {
        const key = session.id + "/" + session.pid + "/" + session.processes[0]?.born;
        const show = expanded.has(key);
        const folded = expanded.has("fold/" + session.id);
        const name = agent?.name ?? `PID ${session.pid}`;
        const indent = 16 + Math.min(depth, 6) * 14;
        return <div key={key}>
          <div className="resource-row resource-row-session" style={{ paddingLeft: indent }}>
            {byParent.has(session.id) ? <button type="button" className="resource-toggle" aria-expanded={!folded}
              aria-label={text("하위 세션", "Child sessions") + " · " + name} onClick={() => toggle("fold/" + session.id)}>{folded ? "▸" : "▾"}</button>
              : <span className="resource-toggle" />}
            <button type="button" className="resource-name" aria-expanded={show} onClick={() => toggle(key)}
              title={name + " · PID " + session.pid}>
              <span className={`resource-dot ${agent && agent.status !== "idle" && agent.status !== "exited" ? "resource-dot-live" : ""}`} />
              <span className="resource-label">{name}</span>
              <em className="resource-proc-count">{session.process_count} proc {show ? "▴" : "▾"}</em>
            </button>
            <span className="resource-cpu">{formatCpu(session.cpu_percent)}</span>
            <span className="resource-mem">{formatBytes(session.memory_bytes)}</span>
            {endButton(session)}
          </div>
          {show && session.processes.map(p => (
            <div className="resource-row resource-process" key={p.pid + "/" + p.born}
              style={{ paddingLeft: indent + 20 + Math.min(p.depth, 6) * 13 }}>
              <span className="resource-name" title={p.name + " · PID " + p.pid}>
                <span aria-hidden="true">{p.depth ? "└" : "◆"}</span>
                <span className="resource-label">{p.name}</span><small>PID {p.pid}</small>
              </span>
              <span className="resource-cpu">{formatCpu(p.cpu_percent)}</span>
              <span className="resource-mem">{formatBytes(p.memory_bytes)}</span>
              {p.depth ? endButton(session, p) : <span className="resource-action" />}
            </div>
          ))}
          {!folded && branch(session.id, depth + 1)}
        </div>;
      });
    }
    return branch("", 0);
  }

  return (
    <div className="resource-monitor" ref={rootRef}>
      <button
        type="button"
        className={`resource-status ${open ? "resource-status-open" : ""}`}
        onClick={() => setOpen((value) => !value)}
        title={privateCommit ? text("리소스 관리자 · 전용 커밋", "Resource Manager · Private commit") : "Resource Manager"}
      >
        <span className="resource-status-icon">▦</span>
        <span>{usage ? formatBytes(usage.total_memory_bytes) : "—"}</span>
      </button>
      {open && (
        <div className="resource-popover" role="dialog" aria-label="Resource Manager">
          <div className="resource-popover-heading">
            <strong>▦ Resource Manager</strong>
            <button
              type="button"
              disabled={refreshing}
              onClick={() => void refresh()}
            >
              {refreshing ? text("갱신 중", "Refreshing") : text("새로고침", "Refresh")}
            </button>
          </div>
          <div className="resource-popover-summary">
            <b>{formatCpu(usage?.total_cpu_percent ?? 0)}</b>
            <span>·</span>
            <b>{formatBytes(usage?.total_memory_bytes ?? 0)}</b>
            <span>·</span>
            <span>{privateCommit ? memoryLabel : text(`시스템 RAM의 ${systemPercent}%`, `${systemPercent}% of system RAM`)}</span>
          </div>
          {failure && <div className="resource-failure" role="alert">{failure}</div>}
          <div className="resource-popover-columns">
            <span>{text("이름", "Name")}</span>
            <span>CPU</span>
            <span>{memoryLabel}</span><span className="resource-action" />
          </div>
          <div className="resource-popover-body">
            {usage && !usage.sampled && (
              <div className="resource-empty">
                {text("프로세스 정보를 수집하지 못했습니다.", "Could not collect process information.")}
              </div>
            )}
            {usage?.sampled && groups.length === 0 && (
              <div className="resource-empty">{text("실행 중인 로컬 세션이 없습니다.", "No local sessions are running.")}</div>
            )}
            {groups.map((group) => (
              <div key={group.projectId ?? "__unknown__"}>
                <button type="button" className="resource-row resource-row-group"
                  aria-expanded={!expanded.has("group/" + group.projectId)} onClick={() => toggle("group/" + group.projectId)}>
                  <span className="resource-name">{expanded.has("group/" + group.projectId) ? "▸" : "▾"} {group.name}</span>
                  <span className="resource-cpu">
                    {formatCpu(group.cpuPercent)}
                  </span>
                  <span className="resource-mem">
                    {formatBytes(group.memoryBytes)}
                  </span>
                  <span className="resource-action" />
                </button>
                {!expanded.has("group/" + group.projectId) && renderSessions(group)}
              </div>
            ))}
            {usage?.sampled && (
              <div className="resource-row resource-row-app">
                <span className="resource-name">{text("세션에 미분류 (UI·브라우저 등)", "Outside session totals (UI, browsers, etc.)")}</span>
                <span className="resource-cpu" />
                <span className="resource-mem">{formatBytes(appSelfMemory)}</span><span className="resource-action" />
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
