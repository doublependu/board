// npm run perf (in a game's folder): frame times at each graphics level (?quality=low|medium|high), in four conditions: the GPU, the
// CPU slowed 4× and 6×, and drawn in software (SwiftShader, a stand-in for the weakest GPUs). In each: the board at rest, a move
// sliding, and a capture shattering (a game with a friend on this screen, both sides played through the board, captures taken as soon
// as there are any). p95 should stay under 33 ms where a level is meant to run. Also what the GPU holds: draw calls, triangles,
// geometries, textures, shader programs, and the JS heap. Writes recordings/<game>/perf-<date>.json.
//   LEVELS=low,high CONDITIONS=gpu:1,software:1 npm run perf
// Run it alone: other Chromes on the same PC skew the timings.
import { join } from 'node:path';
import * as lib from './play/lib.mjs';

const LEVELS = (process.env.LEVELS ?? 'low,medium,high').split(',');
const CONDITIONS = (process.env.CONDITIONS ?? 'gpu:1,gpu:4,gpu:6,software:1').split(',').map((c) => { const [g, x] = c.split(':'); return [g, Number(x || 1)]; });
const MAX_PLIES = Number(process.env.PLIES ?? 40);
const mod = await lib.gameStrategies().catch(() => ({}));
const server = await lib.serveDist();
const rows = [];

/** rAF gaps over ms, measured in the page */
const frames = (game, ms) => game.page.evaluate((ms) => new Promise((done) => {
  const gaps = [];
  let last = performance.now();
  const end = last + ms;
  const step = (t) => {
    gaps.push(t - last);
    last = t;
    if (t < end) requestAnimationFrame(step);
    else done(gaps);
  };
  requestAnimationFrame(step);
}), ms);

const summary = (gaps) => {
  const s = gaps.slice(1).sort((a, b) => a - b);
  if (!s.length) return { fps: 0, p50: 0, p95: 0, long: 0 };
  const q = (p) => s[Math.min(s.length - 1, Math.floor(s.length * p))];
  return { fps: Math.round(1000 / (s.reduce((a, b) => a + b, 0) / s.length)), p50: +q(0.5).toFixed(1), p95: +q(0.95).toFixed(1), long: s.filter((x) => x > 50).length };
};

/** Plays a move through the board and measures the frames while it animates (from the moment the board takes it) */
async function measureMove(game, id, ms) {
  await lib.playMove(game, id, { human: lib.humanOf(game, { style: 'fast' }) });
  return summary(await frames(game, ms));
}

const fmt = (x) => (x ? `p95 ${String(x.p95).padStart(5)} ms ${String(x.fps).padStart(3)} fps` : '      -       ');
for (const [gpu, cpu] of CONDITIONS) {
  const browser = await lib.launchBrowser({ gpu: gpu === 'software' ? 'software' : 'auto' });
  console.log(`${gpu} ×${cpu}: ${browser.renderer}`);
  for (const level of LEVELS) {
    const game = await lib.openGame(browser, server.url, { profile: 'laptop', query: `quality=${level}`, settings: { animSpeed: 1, ...(mod.SETTINGS ?? {}) } });
    try {
      lib.requireGame(game);
      await lib.startLocal(game);
      await lib.idle(game);
      if (cpu > 1) await game.cdp.send('Emulation.setCPUThrottlingRate', { rate: cpu });
      const rest = summary(await frames(game, 2000));
      let move = null, capture = null;
      const rng = lib.scriptRng(11);
      for (let k = 0; k < MAX_PLIES && !capture; k++) {
        const s = await lib.state(game);
        if (s.over) break;
        // the novice strategy takes a capture whenever it can: so the first capture comes soon
        const id = mod.STRATEGIES?.novice ? mod.STRATEGIES.novice(lib.matchOf(s), rng) : s.legal[Math.floor(rng() * s.legal.length)];
        const isCapture = await game.page.evaluate((m) => (window.__game.legal().find((x) => x.id === m)?.capturePoints?.length ?? 0) > 0, id);
        if (isCapture) capture = await measureMove(game, id, 2500);
        else if (!move) move = await measureMove(game, id, 1500);
        else await lib.playMove(game, id);
        await lib.idle(game);
      }
      const gpuInfo = await game.page.evaluate(() => window.__game.renderInfo());
      const heapMB = await game.page.evaluate(() => (performance.memory ? +(performance.memory.usedJSHeapSize / 1048576).toFixed(1) : null));
      const stats = await game.page.evaluate(() => window.__game.frameStats());
      const tier = await game.page.evaluate(() => window.__game.info().tier);
      rows.push({ gpu, cpu, level, tier, renderer: browser.renderer, rest, move, capture, gpuInfo, heapMB, governor: stats, errors: game.errors.slice(0, 3) });
      console.log(`${lib.GAME.id} ${gpu.padEnd(8)} cpu×${cpu} ${level.padEnd(6)}${tier !== level ? `(now ${tier})` : ''} rest ${fmt(rest)} · move ${fmt(move)} · capture ${fmt(capture)} · long ${(rest.long) + (move?.long ?? 0) + (capture?.long ?? 0)} · ${gpuInfo.calls} draws, ${gpuInfo.triangles} tris, ${gpuInfo.programs} programs, heap ${heapMB} MB`);
    } catch (error) {
      console.log(`${lib.GAME.id} ${gpu} cpu×${cpu} ${level} failed: ${error.message.split('\n')[0]}`);
      rows.push({ gpu, cpu, level, failed: error.message.split('\n')[0] });
    }
    await game.context.close();
  }
  await browser.close();
}
await server.close();
lib.writeJson(join(lib.RECORDINGS, `perf-${lib.stamp()}.json`), rows);
if (rows.some((r) => r.failed)) process.exitCode = 1;
