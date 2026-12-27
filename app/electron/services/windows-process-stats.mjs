import { execFile } from "node:child_process";

// The Windows Process performance object (230) contains the same raw counters
// as Win32_PerfRawData_PerfProc_Process. Read it once, without starting one
// query per PID or constructing thousands of WMI/PowerShell objects.
const readCounters = `
$ErrorActionPreference = 'Stop'
$data = [Microsoft.Win32.Registry]::PerformanceData.GetValue('230')
$length = [BitConverter]::ToInt32($data, 20)
[Console]::OpenStandardOutput().Write($data, 0, $length)`;

// winperf.h: PERF_DATA_BLOCK, PERF_OBJECT_TYPE, PERF_COUNTER_DEFINITION,
// PERF_INSTANCE_DEFINITION, PERF_COUNTER_BLOCK. Only accept the documented
// little-endian wire layout. Counter titles are localized, indexes are not.
export function parseProcessCounters(data) {
  const u32 = offset => data.readUInt32LE(offset);
  const u64 = offset => data.readBigUInt64LE(offset);
  const check = valid => { if (!valid) throw Error("Unsupported Windows process counters"); };
  check(data.toString("utf16le", 0, 8) === "PERF" && u32(8) === 1 && u32(20) === data.length && u32(28) === 1);
  const object = u32(24);
  check(object >= 88 && object + u32(object) === data.length && u32(object + 8) === 64 &&
    u32(object + 12) === 230 && u32(object + 44) === 0 && u64(object + 56) === 10_000_000n);
  const count = u32(object + 40);
  const start = object + u32(object + 4);
  check(start === object + 64 + u32(object + 32) * 40 && start <= data.length);
  const offsets = new Map();
  let required = 4;
  const sizes = new Map([[784, 4], [1410, 4], [684, 8], [6, 8], [186, 8], [1478, 8]]);
  for (let cursor = object + 64; cursor < start; cursor += 40) {
    check(u32(cursor) === 40);
    const id = u32(cursor + 4);
    if (!sizes.has(id)) continue;
    const size = u32(cursor + 32);
    const offset = u32(cursor + 36);
    check(size === sizes.get(id) && offset >= 4);
    offsets.set(id, offset);
    required = Math.max(required, offset + size);
  }
  check(offsets.size === sizes.size);
  const rows = [];
  let cursor = start;
  for (let i = 0; i < count; i++) {
    const block = cursor + u32(cursor);
    const name = cursor + u32(cursor + 16);
    const length = u32(cursor + 20);
    check(name >= cursor + 24 && length >= 2 && length % 2 === 0 && name + length <= block);
    cursor = block + u32(block);
    check(cursor >= block + required && cursor <= data.length);
    const pid = u32(block + offsets.get(784));
    if (!pid) continue; // Idle and _Total
    const image = data.toString("utf16le", name, name + length - 2);
    rows.push({
      pid, ppid: u32(block + offsets.get(1410)), name: image,
      // Raw Elapsed Time is the creation FILETIME, not an elapsed duration.
      born: u64(block + offsets.get(684)).toString(),
      cpuTime: Number(u64(block + offsets.get(6))),
      memoryBytes: Number(u64(block + offsets.get(186))),
      privateWorkingSetBytes: Number(u64(block + offsets.get(1478))),
    });
  }
  check(cursor === data.length);
  return rows;
}

const readCommitOnly = `
[Console]::OutputEncoding = [Text.Encoding]::UTF8
Get-CimInstance Win32_Process -Property Name,CreationDate,ProcessId,ParentProcessId,PrivatePageCount,UserModeTime,KernelModeTime |
Select-Object Name,@{Name='Born';Expression={if ($_.CreationDate) { $_.CreationDate.ToFileTimeUtc().ToString() }}},ProcessId,ParentProcessId,PrivatePageCount,UserModeTime,KernelModeTime |
ConvertTo-Json -Compress`;

function query(script) {
  return new Promise((resolve, reject) => {
    const child = execFile("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", script],
      { timeout: 8000, windowsHide: true, encoding: "buffer", maxBuffer: 32 * 1024 * 1024 },
      (error, data) => error ? reject(error) : resolve({ data, sampler: child.pid }));
  });
}

export async function windowsProcessStats(run = query) {
  try {
    const { data, sampler } = await run(readCounters);
    const rows = parseProcessCounters(data);
    if (rows.some(row => row.pid === process.pid)) return rows.filter(row => row.pid !== sampler);
  } catch {
    // Some systems disable performance counters. Never substitute shared RSS.
  }
  try {
    const { data, sampler } = await run(readCommitOnly);
    return [JSON.parse(data.toString("utf8"))].flat()
      .filter(row => row?.ProcessId > 0 && row.ProcessId !== sampler)
      .map(row => ({
        pid: row.ProcessId, ppid: row.ParentProcessId, name: row.Name, born: row.Born,
        cpuTime: Number(row.UserModeTime || 0) + Number(row.KernelModeTime || 0),
        memoryBytes: Number(row.PrivatePageCount) || 0, privateWorkingSetBytes: null,
      }));
  } catch {
    return [];
  }
}
