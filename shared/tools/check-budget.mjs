// Fails the build when what loads before play grows past the budget (from card's): index.html, its styles and its entry script
// (index-*.js), and anything that script imports statically, gzipped. The lazy chunks (the bots, lessons, physics, trees, post), the
// workers, the wasm and the .bin assets load after play starts, and are listed but not counted. Runs in a game's folder, after vite
// build. The budget is 250 KB (ai/plan_0.md, "Graphics levels and load"); BUDGET_KB=… overrides it.
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { currentGame } from './games.mjs';

const BUDGET_KB = Number(process.env.BUDGET_KB ?? 250);
const { id, dir } = currentGame();
const dist = join(dir, 'dist');
if (!existsSync(join(dist, 'index.html'))) {
  console.error(`check-budget: no dist/index.html in ${dir}: run vite build first`);
  process.exit(1);
}
const gz = (buf) => gzipSync(buf, { level: 9 }).length;
const kb = (n) => `${(n / 1024).toFixed(1).padStart(7)} KB`;
const html = readFileSync(join(dist, 'index.html'), 'utf8');

// What index.html loads: module scripts, styles, module preloads
const refs = [...html.matchAll(/<(?:script|link)\b[^>]*?(?:src|href)="\.?\/?(assets\/[^"]+\.(?:js|css))"/g)].map((m) => m[1]);
// ...and what those scripts import statically (a split vendor chunk would load before play too), but not import()
const eager = new Set(refs);
const queue = refs.filter((r) => r.endsWith('.js'));
while (queue.length) {
  const ref = queue.shift();
  const code = readFileSync(join(dist, ref), 'utf8');
  for (const m of code.matchAll(/(?:\bfrom\s*|\bimport\s*)["'`]\.\/([^"'`]+\.js)["'`]/g)) {
    const dep = `assets/${m[1]}`;
    if (!eager.has(dep) && existsSync(join(dist, dep))) { eager.add(dep); queue.push(dep); }
  }
}

const rows = [['index.html', Buffer.byteLength(html), gz(html)]];
for (const ref of eager) {
  const buf = readFileSync(join(dist, ref));
  rows.push([ref + (refs.includes(ref) ? '' : '  (imported statically)'), buf.length, gz(buf)]);
}
const total = rows.reduce((a, r) => a + r[2], 0);

const lazy = [];
const assets = join(dist, 'assets');
for (const f of existsSync(assets) ? readdirSync(assets) : []) {
  if (eager.has(`assets/${f}`)) continue;
  const buf = readFileSync(join(assets, f));
  const kind = /\.wasm$/.test(f) ? 'wasm' : /\.bin$/.test(f) ? 'bin' : /worker/i.test(f) ? 'worker' : /\.(js|css)$/.test(f) ? 'lazy' : 'asset';
  lazy.push([f, kind, statSync(join(assets, f)).size, /\.(js|css|wasm|bin|svg|json)$/.test(f) ? gz(buf) : buf.length]);
}
lazy.sort((a, b) => b[3] - a[3]);

for (const [name, raw, size] of rows) console.log(`before play ${kb(size)} gz ${kb(raw)} raw  ${name}`);
for (const [name, kind, raw, size] of lazy) console.log(`${kind.padEnd(11)} ${kb(size)} gz ${kb(raw)} raw  assets/${name}`);
const lazyTotal = lazy.reduce((a, r) => a + r[3], 0);
console.log(`check-budget: ${id} loads ${(total / 1024).toFixed(1)} KB gzip before play (budget ${BUDGET_KB} KB); after play starts ${(lazyTotal / 1024).toFixed(1)} KB more`);
if (total / 1024 > BUDGET_KB) {
  console.error(`check-budget: ${id} is over budget by ${(total / 1024 - BUDGET_KB).toFixed(1)} KB. Move something behind import(), or into LAZY in shared/vite.js.`);
  process.exit(1);
}
