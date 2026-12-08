// npm run loadtime (in a game's folder): time to interactive, from navigation until the title menu answers (the page's own 'tti'
// mark, after the first frames are drawn), from a cold cache, served as Cloudflare would (brotli). Three profiles, RUNS each (5),
// median reported:
//   laptop       no throttling                                   warn above 1 s, fail above 3 s
//   phone        the mid phone: CPU 4× slower, 50 Mbps, 40 ms     warn above 2 s, fail above 3 s  (ai/plan_0.md's target)
//   slow-phone   CPU 4× slower, "Fast 4G" (9 Mbps, 170 ms)        warn above 4 s (the Spec's maximum on an average connection), never fails
// SW=1 draws in SwiftShader (the default is the machine's GPU, see play/lib.mjs). Writes recordings/<game>/loadtime-<date>.json.
// Run it alone: other Chromes on the same PC skew the timings.
import { join } from 'node:path';
import { serveDist, launchBrowser, openGame, stamp, writeJson, RECORDINGS, GAME } from './play/lib.mjs';

const RUNS = Number(process.env.RUNS ?? 5);
const LIMITS = { laptop: { warn: 1000, fail: 3000 }, phone: { warn: 2000, fail: 3000 }, 'slow-phone': { warn: 4000, fail: Infinity } };
const profiles = (process.env.PROFILES ?? Object.keys(LIMITS).join(',')).split(',');
const server = await serveDist();
const browser = await launchBrowser();
console.log(`${GAME.id}: ${RUNS} cold loads per profile, ${browser.gpu} GPU (${browser.renderer})`);
const rows = [];
let failed = false, warned = false;
for (const profile of profiles) {
  const runs = [];
  for (let k = 0; k < RUNS; k++) {
    const game = await openGame(browser, server.url, { profile, settle: false, timeout: 30000 });
    const t = await game.page.evaluate(() => ({
      game: Math.round(window.__game.tti?.() ?? 0),
      html: Math.round(performance.getEntriesByType('navigation')[0]?.responseEnd ?? 0),
      bytes: performance.getEntriesByType('resource').reduce((a, r) => a + (r.transferSize || 0), 0) + (performance.getEntriesByType('navigation')[0]?.transferSize || 0)
    }));
    runs.push({ tti: game.ttiMs, wall: game.wallMs, afterHtml: t.game, htmlMs: t.html, kb: Math.round(t.bytes / 1024), errors: game.errors.length });
    await game.context.close();
  }
  const sorted = runs.map((r) => r.tti).sort((a, b) => a - b);
  const median = sorted[sorted.length >> 1];
  const lim = LIMITS[profile] ?? { warn: 2000, fail: 3000 };
  const verdict = median > lim.fail ? 'FAIL' : median > lim.warn ? 'warn' : 'ok';
  if (verdict === 'FAIL') failed = true;
  if (verdict === 'warn') warned = true;
  const errors = runs.reduce((a, r) => a + r.errors, 0);
  rows.push({ profile, median, verdict, limits: lim, runs });
  console.log(`${GAME.id} ${profile.padEnd(10)} interactive in ${String(median).padStart(5)} ms (median of ${RUNS}: ${sorted.join(', ')}; ${runs[0].kb} KB over the wire)  ${verdict}${verdict !== 'ok' ? ` (warn > ${lim.warn} ms${lim.fail < Infinity ? `, fail > ${lim.fail} ms` : ''})` : ''}${errors ? `  ${errors} page errors` : ''}`);
}
await browser.close();
await server.close();
writeJson(join(RECORDINGS, `loadtime-${stamp()}.json`), { renderer: browser.renderer, gpu: browser.gpu, rows });
console.log(`loadtime: ${failed ? 'FAIL' : warned ? 'ok, with warnings' : 'ok'}`);
if (failed) process.exitCode = 1;
