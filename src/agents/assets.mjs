import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { changeReview, loadReview } from '../review/store.mjs';
import { taskBrief } from './tasks.mjs';
import { readJson } from '../util/common.mjs';

export function assetModels(config) {
  return Object.entries(config.assets?.models ?? {}).map(([id, p]) => ({
    id, label: p.label ?? id, format: p.format ?? 'png',
  }));
}

async function comfyRequest(model, route, options) {
  const base = new URL(model.url ?? 'http://127.0.0.1:8188');
  if (!['localhost', '127.0.0.1', '[::1]'].includes(base.hostname) || !['http:', 'https:'].includes(base.protocol)) throw new Error('Use a loopback ComfyUI server.');
  const res = await fetch(new URL(route, base), { ...options, redirect: 'error', signal: AbortSignal.timeout(20000) });
  if (!res.ok) throw new Error('ComfyUI returned HTTP ' + res.status + '. Check the workflow and model in ComfyUI.');
  return res;
}

function validateArtifact(bytes, format) {
  if (!Buffer.isBuffer(bytes) || bytes.length < 12 || bytes.length > 64 * 1024 * 1024) throw new Error('Expected an asset up to 64 MB.');
  const valid = format === 'png' ? bytes.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex')) && bytes.toString('ascii', 12, 16) === 'IHDR' && bytes.subarray(-8, -4).toString() === 'IEND'
    : format === 'glb' && bytes.toString('ascii', 0, 4) === 'glTF' && bytes.readUInt32LE(4) === 2 && bytes.readUInt32LE(8) === bytes.length && bytes.length >= 24 &&
      bytes.toString('ascii', 16, 20) === 'JSON' && bytes.readUInt32LE(12) <= bytes.length - 20;
  if (!valid) throw new Error('Generator output does not match the requested PNG or GLB format.');
}

export async function runAsset(config, id, action, meta, source) {
  if (!['generate', 'collect', 'import'].includes(action) || !/^[a-zA-Z0-9_-]+$/.test(id)) throw new Error('Choose an asset task and generate or collect.');
  const lookup = () => {
    const data = loadReview(config.review.dir);
    const task = data.comments.find((c) => c.id === id && c.kind === 'asset');
    if (!task) throw new Error('Asset task not found.');
    return { data, task };
  };
  const { task } = lookup();
  const spec = task.asset ?? (action === 'import' && source ? { format: path.extname(source).slice(1).toLowerCase() } : null);
  const model = spec && Object.hasOwn(config.assets?.models ?? {}, spec.model) && config.assets.models[spec.model];
  if (!spec || (action !== 'import' && (!model || (model.format ?? 'png') !== spec.format))) throw new Error('Choose a configured model supporting this asset format.');
  const dir = path.join(config.review.dir, 'assets', id);
  fs.mkdirSync(dir, { recursive: true });
  const lock = path.join(dir, '.generating');
  try { fs.writeFileSync(lock, String(process.pid), { flag: 'wx' }); }
  catch (err) { if (err.code === 'EEXIST') throw new Error('Generation is already in progress for this task.'); throw err; }
  const update = (fields) => changeReview(config.review.dir, meta, (data) => {
    const current = data.comments.find((c) => c.id === id && c.kind === 'asset');
    if (!current) throw new Error('Asset task not found.');
    return Object.assign(current, fields, { updatedAt: new Date().toISOString() });
  });
  try {
    const current = lookup().task;
    if (current.generatedAsset) return current;
    if (current.state === 'done') throw new Error('Reopen this task before generating an asset.');
    let bytes;
    if (action === 'import') {
      if (!source || fs.statSync(source).size > 64 * 1024 * 1024) throw new Error('Choose a PNG or GLB file up to 64 MB.');
      bytes = fs.readFileSync(source);
    } else if (model.type === 'comfyui') {
      if (spec.format !== 'png') throw new Error('Use PNG output with the ComfyUI image adapter.');
      let job = current.generationJob;
      if (!job) {
        if (action === 'collect') throw new Error('Generate this asset first.');
        const workflow = JSON.parse(fs.readFileSync(path.resolve(config.baseDir, model.workflow), 'utf8'));
        const input = workflow[model.textNode]?.inputs;
        if (!input || typeof input.text !== 'string') throw new Error('Configure a textNode with a text input in an API-format ComfyUI workflow.');
        input.text = current.text;
        const response = await comfyRequest(model, '/prompt', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ prompt: workflow }) });
        const result = await response.json();
        if (typeof result.prompt_id !== 'string' || !result.prompt_id) throw new Error('ComfyUI did not accept the job.');
        return update({ generationJob: result.prompt_id, state: 'doing' });
      }
      const history = await (await comfyRequest(model, '/history/' + encodeURIComponent(job))).json();
      const run = history[job];
      if (!run) return current;
      if (run.status?.status_str === 'error') {
        update({ generationJob: null, state: 'todo' });
        throw new Error('The workflow failed in ComfyUI. Inspect the run before retrying.');
      }
      const image = run.outputs?.[model.outputNode]?.images?.find((entry) => entry.type === 'output');
      if (!image) {
        if (!run.status?.completed) return current;
        update({ generationJob: null, state: 'todo' });
        throw new Error('The selected output node produced no image.');
      }
      const params = new URLSearchParams({ filename: image.filename, subfolder: image.subfolder ?? '', type: 'output' });
      const res = await comfyRequest(model, '/view?' + params);
      const chunks = []; let size = 0;
      for await (const part of res.body) {
        size += part.length;
        if (size > 64 * 1024 * 1024) throw new Error('Generated asset exceeds 64 MB.');
        chunks.push(part);
      }
      bytes = Buffer.concat(chunks);
    } else {
      if (typeof model.generate !== 'function' || action !== 'generate') throw new Error('Configure a local generate function or ComfyUI workflow.');
      const index = readJson(path.join(config.outDir, 'index.json'), null);
      bytes = await model.generate({ task: current, brief: taskBrief(current, { config, manifest: meta.manifest, index }), format: spec.format });
    }
    validateArtifact(bytes, spec.format);
    const file = 'assets/' + id + '/' + randomUUID() + '.' + spec.format;
    fs.writeFileSync(path.join(config.review.dir, file), bytes, { flag: 'wx' });
    const output = path.relative(config.root, path.join(config.review.dir, file)).split(path.sep).join('/');
    return update({ asset: spec, generatedAsset: file, generationJob: null, outputs: [...new Set([...(current.outputs ?? []), output])], state: 'review' });
  } finally { fs.rmSync(lock, { force: true }); }
}
