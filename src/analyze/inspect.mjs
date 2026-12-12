import path from 'node:path';
import { loadManifest } from '../capture/capture.mjs';
import { readJson } from '../util/common.mjs';

export function journeyTrace(config, id) {
  const flow = (loadManifest(config).flows ?? []).find((item) => item.id === id || item.name === id);
  if (!flow) return null;
  return {
    id: flow.id, name: flow.name, mode: flow.mode ?? 'live', capturedAt: flow.capturedAt, device: flow.device,
    steps: flow.steps.map(({ n, name, t, file, trace, checks, resources, elapsedMs }) => ({ n, name, t, file, trace: trace ?? null, checks: checks ?? [], resources: resources ?? null, elapsedMs: elapsedMs ?? null })),
  };
}

export function projectSettings(config, query = '') {
  const infra = readJson(path.join(config.outDir, 'map', 'map.json'), null)?.infra;
  return (infra?.env ?? []).filter((setting) => setting.name.toLowerCase().includes(query.toLowerCase()))
    .map(({ name, declaredIn, usedBy, secret }) => ({ name, declaredIn, usedBy, secret }));
}
