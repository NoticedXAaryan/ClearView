// Plugins extend Clear View without forking it. A plugin is a plain object (or a module that exports one):
//
//   export default {
//     name: 'my-plugin',
//     checkScreen: async ({ page, screen, device, shot }) => [{ kind: 'brand', severity: 'warn', message: '…' }],
//     afterCapture: async ({ manifest, config }) => {},
//     afterBuild:   async ({ outDir, config }) => {},
//     commands: { hello: async ({ config, args }) => { console.log('hi'); return 0; } },   // → `clearview hello`
//     taskBrief: ({ task, brief }) => brief + '\n\nExtra house rules…',                    // edit agent briefs
//   };
//
// List them in the config: `plugins: ['./clearview-plugin.mjs', somePluginObject]`.
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const cache = new WeakMap();

export async function loadPlugins(config) {
  if (cache.has(config)) return cache.get(config);
  const list = [];
  for (const p of config.plugins ?? []) {
    if (typeof p === 'string') {
      const spec = p.startsWith('.') || path.isAbsolute(p) ? pathToFileURL(path.resolve(config.baseDir, p)).href : p;
      const mod = await import(spec);
      list.push(mod.default ?? mod);
    } else if (p && typeof p === 'object') list.push(p);
  }
  cache.set(config, list);
  return list;
}

/** Call a hook on every plugin and return the results (errors are reported, not thrown). */
export async function runHook(config, hook, payload) {
  const results = [];
  for (const plugin of await loadPlugins(config)) {
    if (typeof plugin[hook] !== 'function') continue;
    try { results.push(await plugin[hook]({ ...payload, config })); }
    catch (error) { console.error(`plugin ${plugin.name ?? '?'} ${hook}: ${error.message}`); }
  }
  return results;
}

export async function pluginCommand(config, name) {
  for (const plugin of await loadPlugins(config)) if (plugin.commands?.[name]) return plugin.commands[name];
  return null;
}
