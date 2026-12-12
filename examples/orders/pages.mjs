// Builds the demo's HTML and lists its browser modules. Shared by the live server and the sample-data config.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const IMPORTS = { '@orders/ui': '/packages/ui/src/index.js', '@orders/sdk': '/packages/sdk/src/index.js' };
const STYLE = `*{box-sizing:border-box}body{margin:0;font:17px/1.5 system-ui,sans-serif;background:#f3f5f1;color:#1d2b25}header{padding:16px 24px;background:#1d3a30;color:#fff;font-weight:650}
main{max-width:760px;margin:auto;padding:32px 24px}h1{font-size:32px;line-height:1.15;margin:0 0 12px}.order-title{white-space:nowrap}.list{padding:0;list-style:none}.list a{display:block;padding:14px 0;border-top:1px solid #c8d2cb}
a{color:#17573f}.badge{display:inline-block;margin:4px 8px 4px 0;padding:4px 12px;border-radius:6px;background:#dde8e1}.badge.good{background:#cdebd8}.badge.bad{background:#f7d6d0}button{font:inherit;padding:8px 16px}section>a{display:inline-block;margin-top:16px}`;

export const MODULES = ['apps/store/app/layout.js', 'apps/store/app/page.js', 'apps/store/app/orders/[id]/page.js', 'apps/admin/app/page.js', 'packages/ui/src/index.js', 'packages/ui/src/status-badge.js', 'packages/ui/src/tones.js', 'packages/sdk/src/index.js'];
export const readModule = (name) => fs.readFileSync(path.join(here, name), 'utf8');

export function html(app, page, params = {}) {
  const title = app === 'store' ? 'Orders store' : 'Orders admin';
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${title}</title><style>${STYLE}</style>
<script type="importmap">${JSON.stringify({ imports: IMPORTS })}</script></head><body><header>${title}</header><div id="app"></div>
<script type="module">import layout from '/apps/store/app/layout.js';import page from '/apps/${app}/app/${page}';document.querySelector('#app').replaceChildren(layout(page(${JSON.stringify(params)})));</script></body></html>`;
}
