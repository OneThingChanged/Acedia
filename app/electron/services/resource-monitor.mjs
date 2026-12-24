import os from "node:os";
import path from "node:path";
import { execFile } from "node:child_process";
import { processChildren, sessionProcesses, terminationTargets, terminateWindowsProcesses } from "./resource-processes.mjs";
import { dialog } from "electron";

// ---- Resource monitor: per-session process-tree CPU/memory ----

// One snapshot of every process: pid → { ppid, cpuPercent, memoryBytes }.
// Windows uses a cheap Win32_Process CIM query (~100ms; the PerfProc class
// with formatted CPU% takes seconds). CPU% is derived from the delta of
// User+Kernel time (100ns units) between two polls, normalized by core
// count — the first sample reports 0%. POSIX falls back to `ps`.
let lastCpuSample = null; // { at: epochMs, times: Map<pid, cpuTime100ns> }

async function snapshotProcessStats() {
  const stats = new Map();
  if (process.platform === "win32") {
    const script =
      "[Console]::OutputEncoding = [Text.Encoding]::UTF8; Get-CimInstance Win32_Process -Property Name,CreationDate,ProcessId,ParentProcessId,PrivatePageCount,UserModeTime,KernelModeTime | " +
      "Select-Object Name,@{Name='Born';Expression={if ($_.CreationDate) { $_.CreationDate.ToFileTimeUtc().ToString() }}},ProcessId,ParentProcessId,PrivatePageCount,UserModeTime,KernelModeTime | " +
      "ConvertTo-Json -Compress";
    const stdout = await new Promise((resolve) => {
      execFile(
        "powershell.exe",
        ["-NoProfile", "-NonInteractive", "-Command", script],
        { timeout: 8000, windowsHide: true, maxBuffer: 32 * 1024 * 1024 },
        (error, out) => resolve(error ? null : out)
      );
    });
    if (!stdout) return stats;
    let rows;
    try {
      rows = JSON.parse(stdout);
    } catch {
      return stats;
    }
    const now = Date.now();
    const cpuCount = Math.max(1, os.cpus().length);
    const previous = lastCpuSample;
    const times = new Map();
    const elapsed100ns = previous ? (now - previous.at) * 10_000 : 0;
    for (const row of Array.isArray(rows) ? rows : [rows]) {
      const pid = Number(row?.ProcessId);
      if (!Number.isSafeInteger(pid) || pid <= 0) continue;
      const cpuTime =
        (Number(row?.UserModeTime) || 0) + (Number(row?.KernelModeTime) || 0);
      const key = pid + ":" + row.Born;
      times.set(key, cpuTime);
      let cpuPercent = 0;
      if (previous && elapsed100ns > 0) {
        const before = previous.times.get(key);
        if (typeof before === "number" && cpuTime >= before) {
          cpuPercent = ((cpuTime - before) / elapsed100ns) * (100 / cpuCount);
        }
      }
      stats.set(pid, {
        name: row.Name, born: row.Born,
        ppid: Number(row?.ParentProcessId) || 0,
        cpuPercent,
        memoryBytes: Number(row?.PrivatePageCount) || 0,
      });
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

function sumProcessTree(rootPid, stats, childrenByPpid) {
  let cpuPercent = 0;
  let memoryBytes = 0;
  let processCount = 0;
  const queue = [rootPid];
  const seen = new Set();
  while (queue.length > 0) {
    const pid = queue.shift();
    if (seen.has(pid)) continue;
    seen.add(pid);
    const stat = stats.get(pid);
    if (stat) {
      cpuPercent += stat.cpuPercent;
      memoryBytes += stat.memoryBytes;
      processCount += 1;
    }
    for (const child of childrenByPpid.get(pid) ?? []) queue.push(child);
  }
  return { cpuPercent, memoryBytes, processCount };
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
  const entries = [...ptys.values()].filter(entry => entry.process?.pid && !entry.ssh);
  const stats = await snapshotProcessStats();
  const childrenByPpid = processChildren(stats);
  const protectedIds = new Set([process.pid, ...entries.map(entry => entry.process.pid)]);
  const sessions = [];
  for (const entry of entries) {
    if (ptys.get(entry.id) !== entry) continue;
    const pid = entry.process.pid;
    const processes = sessionProcesses(pid, stats, childrenByPpid, protectedIds);
    sessions.push({
      id: entry.id, pid, processes,
      cpu_percent: Math.round(processes.reduce((total, p) => total + stats.get(p.pid).cpuPercent, 0) * 10) / 10,
      memory_bytes: processes.reduce((total, p) => total + p.memory_bytes, 0),
      process_count: processes.length,
    });
  }

  // The whole app tree (main + renderer/GPU + every local session).
  const appUsage = sumProcessTree(process.pid, stats, childrenByPpid);
  return {
    updated_at: Date.now(),
    sampled: stats.size > 0,
    total_cpu_percent: Math.round(appUsage.cpuPercent * 10) / 10,
    total_memory_bytes: appUsage.memoryBytes,
    memory_kind: process.platform === "win32" ? "private-commit" : "resident",
    total_process_count: appUsage.processCount,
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
    message: args.tree ? name + " 세션의 프로세스 전체를 강제 종료할까요?" : target.name + " (PID " + target.pid + ")만 강제 종료할까요?",
    detail: (args.tree ? "루트 PID " + selected.pid + " 및 소속 프로세스가 종료됩니다. 별도 하위 세션은 유지됩니다."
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
