import { execFile } from "node:child_process";

export function processChildren(stats) {
  const children = new Map();
  for (const [pid, stat] of stats) {
    const parent = stats.get(stat.ppid);
    // Windows keeps the parent's original PID after exit. It can be reassigned.
    if (!parent || (parent.born && stat.born && BigInt(parent.born) > BigInt(stat.born))) continue;
    if (!children.has(stat.ppid)) children.set(stat.ppid, []);
    children.get(stat.ppid).push(pid);
  }
  return children;
}

export function sessionProcesses(root, stats, children, protectedIds) {
  const result = [];
  const seen = new Set();
  const stack = [[root, 0]];
  while (stack.length) {
    const [pid, depth] = stack.pop();
    if (seen.has(pid) || (pid !== root && protectedIds.has(pid))) continue;
    seen.add(pid);
    const stat = stats.get(pid);
    if (!stat) continue;
    result.push({ pid, depth, name: stat.name || String(pid), born: stat.born || "",
      memory_bytes: stat.memoryBytes, cpu_percent: Math.round(stat.cpuPercent * 10) / 10 });
    for (const child of children.get(pid) ?? []) stack.push([child, depth + 1]);
  }
  return result;
}

export function terminationTargets(session, args) {
  const root = session?.processes[0];
  const target = session?.processes.find(p => p.pid === args.pid);
  if (!root || !target || root.pid !== session.pid || !root.born || root.born !== args.rootBorn ||
      !target.born || target.born !== args.born || session.id !== args.id ||
      (args.tree !== true && (args.tree !== false || target === root)) || (args.tree && target !== root)) {
    throw Error("프로세스가 변경되었거나 종료되었습니다. 새로고침해 주세요.");
  }
  const list = args.tree ? [...session.processes].reverse() : [target];
  if (list.some(p => !Number.isSafeInteger(p.pid) || p.pid <= 4 || p.pid === process.pid || !/^\d{16,19}$/.test(p.born)))
    throw Error("프로세스의 시작 시간을 확인할 수 없습니다.");
  return list;
}

// Pin handles before killing anything. CIM creation timestamps have microsecond
// precision, while .NET reports the same timestamp in 100 ns units.
const terminateScript = `
$ErrorActionPreference = 'Stop'
$rows = [Console]::In.ReadToEnd() | ConvertFrom-Json
$targets = @()
foreach ($row in $rows) {
  $p = Get-Process -Id $row.pid -ErrorAction SilentlyContinue
  if (!$p) { continue }
  $null = $p.Handle
  $delta = $p.StartTime.ToFileTimeUtc() - [long]$row.born
  if ($delta -lt 0 -or $delta -ge 10) { throw 'Process changed' }
  $targets += $p
}
foreach ($p in $targets) {
  if (!$p.HasExited) { $p.Kill() }
}
foreach ($p in $targets) {
  if (!$p.WaitForExit(2000)) { throw 'Process still running' }
}`;

export function terminateWindowsProcesses(list) {
  return new Promise((resolve, reject) => {
    const child = execFile("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", terminateScript],
      { windowsHide: true, timeout: 15000 }, error => error
        ? reject(Error("일부 프로세스를 종료하지 못했습니다. 권한과 실행 상태를 확인해 주세요.")) : resolve());
    child.stdin.on("error", reject);
    child.stdin.end(JSON.stringify(list.map(({ pid, born }) => ({ pid, born }))));
  });
}
