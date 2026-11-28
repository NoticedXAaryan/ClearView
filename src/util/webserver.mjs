// Optional `webServer` config (same idea as Playwright's): start the app before capturing, stop it afterwards.
import { spawn } from 'node:child_process';
import { sleep, log } from './common.mjs';

async function up(url) {
  try { const r = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(3000) }); return r.status > 0; } catch { return false; }
}

export async function startWebServers(config) {
  const list = [config.webServer ?? []].flat();
  const started = [];
  for (const ws of list) {
    if (await up(ws.url)) { if (ws.reuseExisting !== false) { log(`  web server already running at ${ws.url}`); continue; } throw new Error(`${ws.url} is already in use`); }
    log(`  starting: ${ws.command}`);
    const child = spawn(ws.command, { cwd: ws.cwd ?? config.baseDir, shell: true, stdio: ws.stdio ?? 'ignore', env: { ...process.env, ...(ws.env ?? {}) } });
    started.push(child);
    const deadline = Date.now() + (ws.timeoutMs ?? 120000);
    while (!(await up(ws.url))) {
      if (child.exitCode != null) throw new Error(`web server exited early: ${ws.command}`);
      if (Date.now() > deadline) throw new Error(`timed out waiting for ${ws.url}`);
      await sleep(400);
    }
  }
  return async () => {
    for (const child of started) {
      if (process.platform === 'win32') spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
      else child.kill('SIGTERM');
    }
  };
}
