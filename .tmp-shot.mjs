import { chromium } from 'playwright'; import { createRequire } from 'node:module'; import fs from 'node:fs';
const axe = fs.readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'),'utf8');
const [out, base, theme, size, ...hashes] = process.argv.slice(2);
const [width,height]=size.split('x').map(Number);
const b = await chromium.launch(); const c = await b.newContext({ viewport:{width,height}, colorScheme: theme, reducedMotion:'reduce' }); const p = await c.newPage();
p.on('pageerror',e=>console.log('PAGEERROR',e.message)); p.on('console',m=>{if(m.type()==='error')console.log('CONSOLE',m.text())});
let i=0; for (const hash of hashes) { await p.goto('about:blank'); await p.goto(base+'#'+hash.split('|').map(encodeURIComponent).join('|')); await p.locator('h1').waitFor(); await p.waitForTimeout(1500);
 const w = await p.evaluate(()=>document.documentElement.scrollWidth); await p.evaluate(axe); const v = await p.evaluate(async()=>(await axe.run(document,{resultTypes:['violations']})).violations.filter(x=>['serious','critical'].includes(x.impact)).map(x=>x.id+': '+x.nodes.slice(0,3).map(n=>n.target.join(' ')).join(' , ')));
 await p.evaluate(()=>document.querySelector('.state-strip')?.scrollIntoView()); await p.screenshot({path:`${out}/${theme}${width}-${i++}.png`}); console.log(hash, 'w',w, v.join(' | ')); }
await b.close();
