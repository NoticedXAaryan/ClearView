import fs from 'node:fs/promises';
import { setTimeout as sleep } from 'node:timers/promises';

// Poll one file so editor rename-and-replace saves work across platforms.
export async function watchSource(file, refresh, { signal, interval = 1000, onError = console.error }) {
  if (!(await fs.stat(file)).isFile()) throw new Error('Choose a source file to watch.');
  let previous;
  while (!signal.aborted) {
    const stat = await fs.stat(file, { bigint: true }).catch((e) => {
      if (e.code !== 'ENOENT') throw e;
      return null;
    });
    const revision = stat && [stat.ino, stat.mtimeNs, stat.size].join('/');
    if (revision !== previous) {
      previous = revision;
      if (stat) {
        try { await refresh(); }
        catch (error) { onError(error.message); }
      }
    }
    try { await sleep(interval, undefined, { signal }); }
    catch (error) { if (!signal.aborted) throw error; }
  }
}
