import os from "node:os";
import path from "node:path";
import { execFile } from "node:child_process";
import { resourceBreakdown, terminationTargets, terminateWindowsProcesses } from "./resource-processes.mjs";
import { windowsProcessStats } from "./windows-process-stats.mjs";
import { dialog } from "electron";

// ---- Resource monitor: per-session process-tree CPU/memory ----

// CPU is the delta of cumulative user + kernel time, normalized by core count.
// Key by creation time as well as PID to avoid mixing different processes.
let lastCpuSample = null; // { at: epochMs, times: Map<pid, cpuTime100ns> }

async function snapshotProcessStats() {
  const stats = new Map();
  if (process.platform === "win32") {
    const rows = await windowsProcessStats();
    if (!rows.length) return stats;
    const now = Date.now();
    const cpuCount = Math.max(1, os.cpus().length);
    const previous = lastCpuSample;
    const times = new Map();
    const elapsed100ns = previous ? (now - previous.at) * 10_000 : 0;
    for (const { pid, cpuTime, ...row } of rows) {
      const key = pid + ":" + row.born;
      times.set(key, cpuTime);
      let cpuPercent = 0;
      if (previous && elapsed100ns > 0) {
        const before = previous.times.get(key);
        if (typeof before === "number" && cpuTime >= before) {
          cpuPercent = ((cpuTime - before) / elapsed100ns) * (100 / cpuCount);
        }
      }
      stats.set(pid, { ...row, cpuPercent });
    }
    lastCpuSample = { at: now, times };
    return stats;
  }
  const stdout = await new Promise((resolve) => {
    execFile(
      "ps",
      ["-eo", "pid=,ppid=,pcpu=,rss=,comm="],
      { timeout: 5000, maxBuffer: 16 * 1024 * 1024 },
      (error, out) => resolve(error ? null : out)
    );
  });
  if (!stdout) return stats;
  for (const line of stdout.split("\n")) {
    const parts = line.trim().split(/\s+/);
    if (parts.length < 4) continue;
    const pid = Number(parts[0]);
    if (!Number.isSafeInteger(pid) || pid <= 0) continue;
    stats.set(pid, {
      name: path.basename(parts.slice(4).join(" ")),
      ppid: Number(parts[1]) || 0,
      cpuPercent: Number(parts[2]) || 0,
      memoryBytes: (Number(parts[3]) || 0) * 1024,
    });
  }
  return stats;
}

let resourceUsagePending;
let resourceUsageSample;
export function resourceUsage(ptys) {
  if (!resourceUsagePending && resourceUsageSample && Date.now() - resourceUsageSample.updated_at < 2000) return resourceUsageSample;
  resourceUsagePending ??= collectResourceUsage(ptys).then(sample => {
    if (sample.sampled) resourceUsageSample = sample;
    return sample;
  }).finally(() => { resourceUsagePending = undefined; });
  return resourceUsagePending;
}

async function collectResourceUsage(ptys) {
  const entries = [...ptys.values()].filter(entry => entry.process?.pid && !entry.ssh)
    .map(entry => ({ entry, id: entry.id, pid: entry.process.pid, serverPid: entry.serverPid?.() }));
  const stats = await snapshotProcessStats();
  const live = entries.filter(({ entry, id, pid }) => ptys.get(id) === entry && entry.process?.pid === pid);
  for (const item of live) {
    if (item.serverPid !== item.entry.serverPid?.()) item.serverPid = undefined;
  }
  const { sessions, outside, total } = resourceBreakdown(process.pid, live, stats);
  return {
    updated_at: Date.now(),
    sampled: stats.has(process.pid),
    total_cpu_percent: total.cpu_percent,
    total_memory_bytes: total.memory_bytes,
    total_private_working_set_bytes: total.private_working_set_bytes,
    outside,
    memory_kind: process.platform === "win32" ? "private-commit" : "resident",
    total_process_count: total.process_count,
    system_memory_bytes: os.totalmem(),
    sessions,
  };
}

export async function killResourceProcess(args, ptys, getSessionName) {
  const entry = ptys.get(args.id);
  if (process.platform !== "win32" || !entry || entry.ssh) throw Error("실행 중인 Windows 로컬 세션이 필요합니다.");
  const find = sample => sample?.sessions.find(s => s.id === args.id);
  const selected = find(resourceUsageSample);
  const [target] = terminationTargets(selected, args);
  const name = getSessionName(entry.id) || entry.id;
  const { response } = await dialog.showMessageBox({
    type: "warning", buttons: ["취소", "강제 종료"], defaultId: 0, cancelId: 0, noLink: true,
    message: args.tree ? name + " 세션의 터미널 프로세스 트리를 강제 종료할까요?" : target.name + " (PID " + target.pid + ")만 강제 종료할까요?",
    detail: (args.tree ? "터미널 PID " + selected.pid + " 및 하위 프로세스가 종료됩니다. 별도 세션은 유지됩니다."
      : name + " 세션의 작업에 영향을 줄 수 있습니다.") + " 저장하지 않은 작업은 사라질 수 있습니다.",
  });
  if (response !== 1) return false;
  const fresh = find(await collectResourceUsage(ptys));
  if (ptys.get(args.id) !== entry) throw Error("세션이 변경되었습니다.");
  const targets = terminationTargets(fresh, args);
  try { await terminateWindowsProcesses(targets); }
  finally { await resourceUsagePending; resourceUsageSample = undefined; }
  return true;
}
