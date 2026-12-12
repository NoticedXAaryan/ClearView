// Reads and links a project away from the thread that answers the gallery and agents.
import { parentPort, workerData } from 'node:worker_threads';
import { runScan } from './snapshot.mjs';

const abort = new AbortController();
parentPort.on('message', (m) => { if (m === 'abort') abort.abort(); });
runScan(workerData.ctx, { fresh: workerData.fresh, signal: abort.signal, onProgress: (p) => parentPort.postMessage({ progress: p }) })
  .then(({ stats }) => parentPort.postMessage({ stats }), (error) => parentPort.postMessage({ error: { message: error.message, code: error.code } }))
  .finally(() => parentPort.close());
