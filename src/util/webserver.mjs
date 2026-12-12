// Optional `webServer` config (same idea as Playwright's): start the app before capturing, stop it afterwards.
import { spawn } from 'node:child_process';
import { sleep, log } from './common.mjs';

async function up(url) {
  try { const r = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(3000) }); return r.status > 0; } catch { return false; }
}

export async function startWebServers(config) {
  if (config.apps?.length && config.apps.every((app) => app.fixtures)) return async () => {};
  const list = [config.webServer ?? []].flat();
  const started = [];
  const stop = async () => {
    for (const child of started.splice(0).reverse()) {
      if (!child.pid || child.exitCode !== null || child.signalCode) continue;
      if (process.platform === 'win32') {
        await new Promise((resolve, reject) => {
          const killer = spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
          killer.once('error', reject);
          killer.once('close', resolve);
        });
      } else {
        try { process.kill(-child.pid, 'SIGTERM'); }
        catch (error) { if (error.code !== 'ESRCH') throw error; }
      }
    }
  };
  try {
    for (const ws of list) {
      if (await up(ws.url)) { if (ws.reuseExisting !== false) { log(`  web server already running at ${ws.url}`); continue; } throw new Error(`${ws.url} is already in use`); }
      log(`  starting: ${ws.command}`);
      const child = spawn(ws.command, { cwd: ws.cwd ?? config.baseDir, shell: true, detached: process.platform !== 'win32', windowsHide: true, stdio: ws.stdio ?? 'ignore', env: { ...process.env, ...(ws.env ?? {}) } });
      let startError;
      child.once('error', (error) => { startError = error; });
      started.push(child);
      const deadline = Date.now() + (ws.timeoutMs ?? 120000);
      while (!(await up(ws.url))) {
        if (startError) throw startError;
        if (child.exitCode != null || child.signalCode) throw new Error(`web server exited early: ${ws.command}`);
        if (Date.now() > deadline) throw new Error(`timed out waiting for ${ws.url}`);
        await sleep(400);
      }
    }
    return stop;
  } catch (error) {
    await stop();
    throw error;
  }
}
