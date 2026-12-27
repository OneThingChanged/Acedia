import { repairSessionHierarchy } from "../lib/sessionHierarchy";
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNativeViewOcclusion } from "../hooks/useNativeViewOcclusion";
import { invoke } from "../platform/runtime";
import type { Agent, Project } from "../types";
import type {
  ResourceMetrics,
  ResourceProcess,
  ResourceSessionUsage,
  ResourceUsageResult,
} from "../platform/ipcContract";
import { useAppLanguage } from "../lib/appLanguage";

// Resource monitor: the status-bar segment shows the app's total
// memory; the popover breaks it down per project → session → terminal
// and server trees. Sampling takes a process snapshot, so it polls slowly while
// closed and faster while the popover is open.
const IDLE_POLL_MS = 20_000;
const OPEN_POLL_MS = 5_000;

export function formatBytes(bytes: number | null | undefined) {
  if (bytes == null || !Number.isFinite(bytes) || bytes < 0) return "—";
  const mb = bytes / (1024 * 1024);
  if (mb >= 1024) {
    const gb = mb / 1024;
    return `${gb >= 10 ? Math.round(gb * 10) / 10 : Math.round(gb * 100) / 100} GiB`;
  }
  return `${mb >= 100 ? Math.round(mb) : Math.round(mb * 10) / 10} MiB`;
}

function formatCpu(percent: number) {
  return `${Math.round(percent * 10) / 10}%`;
}

type ProjectGroup = ResourceMetrics & {
  projectId: string | null;
  name: string;
  sessions: Array<{
    usage: ResourceSessionUsage;
    agent: Agent | null;
  }>;
};

function memoryOrder(item: ResourceMetrics) {
  return item.private_working_set_bytes ?? item.memory_bytes;
}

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
  const [usage, setUsage] = useState<(ResourceUsageResult & { detailed: boolean }) | null>(null);
  const [open, setOpen] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  useNativeViewOcclusion(open);

  const rootRef = useRef<HTMLDivElement>(null);

  const requestId = useRef(0);
  const [unavailable, setUnavailable] = useState(false);
  const load = useCallback(async () => {
    const id = ++requestId.current;
    try {
      const next = await invoke<ResourceUsageResult>("resource_usage", { summaryOnly: !open });
      if (id !== requestId.current) return;
      setUsage(next.sampled ? { ...next, detailed: open } : null);
      setUnavailable(!next.sampled);
    } catch {
      if (id !== requestId.current) return;
      setUsage(null);
      setUnavailable(true);
    }
  }, [open]);

  useEffect(() => {
    let timer: number | undefined;
    function schedule() {
      window.clearInterval(timer);
      if (document.hidden) return;
      void load();
      timer = window.setInterval(load, open ? OPEN_POLL_MS : IDLE_POLL_MS);
    }
    schedule();
    document.addEventListener("visibilitychange", schedule);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", schedule);
    };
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
    if (!open || !usage?.detailed) return [];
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
          cpu_percent: 0,
          memory_bytes: 0,
          private_working_set_bytes: 0,
          sessions: [],
        };
        byProject.set(key, group);
      }
      group.cpu_percent += session.cpu_percent;
      group.memory_bytes += session.memory_bytes;
      const ram = session.private_working_set_bytes;
      group.private_working_set_bytes = group.private_working_set_bytes == null || ram == null
        ? null : group.private_working_set_bytes + ram;
      group.sessions.push({ usage: session, agent });
    }
    const list = [...byProject.values()];
    for (const group of list) {
      group.sessions.sort(
        (a, b) => memoryOrder(b.usage) - memoryOrder(a.usage)
      );
    }
    list.sort((a, b) => memoryOrder(b) - memoryOrder(a));
    return list;
  }, [agents, projects, text, usage, open]);

  const windows = usage?.memory_kind === "private-commit";
  const ramBytes = windows ? usage.total_private_working_set_bytes : usage?.total_memory_bytes;
  const systemPercent = usage && ramBytes != null && usage.system_memory_bytes > 0
    ? Math.round(ramBytes / usage.system_memory_bytes * 1000) / 10 : null;
  const ramLabel = windows ? text("전용 RAM", "Private RAM") : "RSS";
  const commitLabel = text("전용 커밋", "Private commit");
  const memoryHelp = windows ? text(
    "앱과 하위 프로세스의 합계입니다. 전용 RAM은 작업 관리자의 전용 작업 집합, 전용 커밋은 커밋 크기에 해당합니다. 두 값은 합산하지 않습니다.",
    "App and child processes. Compare Private RAM with Private working set in Task Manager and Private commit with Commit size. These values overlap."
  ) : text("공유 페이지를 포함한 상주 메모리", "Resident memory including shared pages");
  function metrics(row: ResourceMetrics) {
    return <>
      <span className="resource-cpu">{formatCpu(row.cpu_percent)}</span>
      <span className="resource-mem">{formatBytes(windows ? row.private_working_set_bytes : row.memory_bytes)}</span>
      {windows && <span className="resource-mem resource-commit">{formatBytes(row.memory_bytes)}</span>}
    </>;
  }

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
      : text(`터미널 프로세스 트리 강제 종료 (PID ${root.pid})`, `End terminal process tree (PID ${root.pid})`);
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
            {metrics(session)}
            {endButton(session)}
          </div>
          {show && [session.processes, session.server_processes].map((rows, tree) => rows.map(p => (
            <div className="resource-row resource-process" key={p.pid + "/" + p.born}
              style={{ paddingLeft: indent + 20 + Math.min(p.depth, 6) * 13 }}>
              <span className="resource-name" title={p.name + " · PID " + p.pid}>
                <span aria-hidden="true">{p.depth ? "└" : "◆"}</span>
                <span className="resource-label">{tree === 1 && !p.depth ? text("Codex 서버 · ", "Codex server · ") : ""}{p.name}</span><small>PID {p.pid}</small>
              </span>
              {metrics(p)}
              {tree === 0 && p.depth ? endButton(session, p) : <span className="resource-action" />}
            </div>
          )))}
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
        title={usage ? memoryHelp : text("리소스 관리자", "Resource Manager")}
        aria-expanded={open}
      >
        <span className="resource-status-icon">▦</span>
        <span>{usage && !windows ? "RSS" : "RAM"} {formatBytes(ramBytes)}</span>
        {windows && <span className="resource-status-commit">{text("커밋", "Commit")} {formatBytes(usage.total_memory_bytes)}</span>}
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
          {usage && <div className="resource-popover-summary" title={memoryHelp}>
            <span>CPU <b>{formatCpu(usage.total_cpu_percent)}</b></span>
            <span>{ramLabel} <b>{formatBytes(ramBytes)}</b>{systemPercent != null && ` (${systemPercent}%)`}</span>
            {windows && <span>{commitLabel} <b>{formatBytes(usage.total_memory_bytes)}</b></span>}
            <span>{text(`프로세스 ${usage.total_process_count}개`, `${usage.total_process_count} processes`)}</span>
          </div>}
          {windows && ramBytes == null && <div className="resource-empty">
            {text("Windows 전용 RAM 카운터를 읽을 수 없습니다.", "The Windows private RAM counter is unavailable.")}
          </div>}
          {failure && <div className="resource-failure" role="alert">{failure}</div>}
          <div className="resource-popover-body">
            {usage?.detailed && <div className="resource-popover-columns" title={memoryHelp}>
              <span>{text("이름", "Name")}</span>
              <span>CPU</span>
              <span>{ramLabel}</span>
              {windows && <span>{commitLabel}</span>}<span className="resource-action" />
            </div>}
            {!unavailable && !usage?.detailed && (
              <div className="resource-empty">{text("프로세스 조회 중…", "Loading processes…")}</div>
            )}
            {unavailable && (
              <div className="resource-empty">
                {text("프로세스 정보를 수집하지 못했습니다.", "Could not collect process information.")}
              </div>
            )}
            {usage?.detailed && groups.length === 0 && (
              <div className="resource-empty">{text("실행 중인 로컬 세션이 없습니다.", "No local sessions are running.")}</div>
            )}
            {groups.map((group) => (
              <div key={group.projectId ?? "__unknown__"}>
                <button type="button" className="resource-row resource-row-group"
                  aria-expanded={!expanded.has("group/" + group.projectId)} onClick={() => toggle("group/" + group.projectId)}>
                  <span className="resource-name">{expanded.has("group/" + group.projectId) ? "▸" : "▾"} {group.name}</span>
                  {metrics(group)}
                  <span className="resource-action" />
                </button>
                {!expanded.has("group/" + group.projectId) && renderSessions(group)}
              </div>
            ))}
            {usage?.detailed && (
              <div className="resource-row resource-row-app">
                <span className="resource-name">{text("앱·브라우저 및 기타", "App, browsers and other")}</span>
                {metrics(usage.outside)}<span className="resource-action" />
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
