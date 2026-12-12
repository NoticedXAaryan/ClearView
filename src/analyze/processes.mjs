import { execFileSync } from 'node:child_process';
import path from 'node:path';

export function processTree(rows, pid) {
  const children = new Map();
  for (const row of rows) {
    if (!children.has(row.parent)) children.set(row.parent, []);
    children.get(row.parent).push(row);
  }
  const root = rows.find((row) => row.pid === pid);
  if (!root) throw new Error('The selected process is absent from this snapshot.');
  const result = [];
  const visited = new Set();
  function visit(row, depth) {
    if (visited.has(row.pid)) return;
    visited.add(row.pid);
    result.push({ ...row, depth });
    for (const child of children.get(row.pid) ?? []) visit(child, depth + 1);
  }
  visit(root, 0);
  return result;
}

export function inspectProcesses(input) {
  if (!/^[1-9]\d*$/.test(input ?? '')) throw new Error('Supply the running app PID.');
  const opts = { encoding: 'utf8', windowsHide: true, timeout: 15000, maxBuffer: 8 * 1024 * 1024 };
  let rows;
  if (process.platform === 'win32') {
    const output = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
      'Get-CimInstance Win32_Process -Property ProcessId,ParentProcessId,Name,WorkingSetSize -ErrorAction Stop | Select-Object ProcessId,ParentProcessId,Name,WorkingSetSize | ConvertTo-Json -Compress'], opts);
    rows = [].concat(JSON.parse(output)).map((p) => ({ pid: p.ProcessId, parent: p.ParentProcessId, name: p.Name, residentBytes: p.WorkingSetSize == null ? null : Number(p.WorkingSetSize) }));
  } else {
    const output = execFileSync('ps', ['-A', '-o', 'pid=,ppid=,rss=,comm='], opts);
    rows = output.split('\n').flatMap((line) => {
      const match = line.match(/^\s*(\d+)\s+(\d+)\s+(\d+|-)\s+(.+)$/);
      return match ? [{ pid: Number(match[1]), parent: Number(match[2]), name: path.basename(match[4]), residentBytes: match[3] === '-' ? null : Number(match[3]) * 1024 }] : [];
    });
  }
  // Sampling creates a helper process. Omit the inspector and its descendants.
  const helper = new Set(processTree(rows, process.pid).slice(1).map((row) => row.pid));
  if (Number(input) !== process.pid) helper.add(process.pid);
  return { sampledAt: new Date().toISOString(), processes: processTree(rows.filter((row) => !helper.has(row.pid)), Number(input)) };
}
