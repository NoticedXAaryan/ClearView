// Optional `webServer` config (same idea as Playwright's): start the app before capturing, stop it afterwards.
import { spawn } from 'node:child_process';
import { sleep, log } from './common.mjs';
import { cleanMessage } from '../project/reports.mjs';

async function up(url) {
  try { const r = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(3000) }); return r.status > 0; } catch { return false; }
}

/** The one line that explains a failed start, without folders, tokens or environment values. */
export function diagnose(text) {
  const port = /EADDRINUSE[^\n]*?:(\d{2,5})/.exec(text)?.[1];
  if (port) return `. Port ${port} is already in use.`;
  const line = text.split(/\r?\n/).map((l) => l.trim()).find((l) => /error|cannot find|not found|EACCES|unexpected/i.test(l) && !/^at /.test(l));
  return line ? `. It reported: ${cleanMessage(line)}` : '';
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
      const child = spawn(ws.command, { cwd: ws.cwd ?? config.baseDir, shell: true, detached: process.platform !== 'win32', windowsHide: true, stdio: ws.stdio ?? ['ignore', 'ignore', 'pipe'], env: { ...process.env, ...(ws.env ?? {}) } });
      let startError, said = '';
      child.stderr?.on('data', (d) => { said = (said + d).slice(-4000); });
      child.stderr?.unref?.();
      child.once('error', (error) => { startError = error; });
      started.push(child);
      const deadline = Date.now() + (ws.timeoutMs ?? 120000);
      while (!(await up(ws.url))) {
        if (startError) throw startError;
        if (child.exitCode != null || child.signalCode) throw new Error(`web server exited early: ${ws.command}${diagnose(said)}`);
        if (Date.now() > deadline) throw new Error(`timed out waiting for ${ws.url}${diagnose(said)}`);
        await sleep(400);
      }
    }
    return stop;
  } catch (error) {
    await stop();
    throw error;
  }
}
