// npm run look: screenshots for review by eye, at each graphics level and on a laptop and a phone (both ways up): the title menu, the
// board at the start of a game, a capture mid-shatter, and the board after a few more moves. A game with a friend on this screen, both
// sides played through the board by the novice strategy (it takes captures as soon as it can). Screenshots go to
// recordings/<game>/look-<date>/.   PROFILES=laptop,phone LEVELS=low,high npm run look
import { join } from 'node:path';
import * as lib from './lib.mjs';

const mod = await lib.gameStrategies().catch(() => ({}));
const server = await lib.serveDist();
const browser = await lib.launchBrowser();
const dir = join(lib.RECORDINGS, `look-${lib.stamp()}`);
const problems = [];
const move = async (game, rng) => {
  const s = await lib.state(game);
  if (s.over) return null;
  const id = mod.STRATEGIES?.novice ? mod.STRATEGIES.novice(lib.matchOf(s), rng) : s.legal[Math.floor(rng() * s.legal.length)];
  const capture = await game.page.evaluate((m) => (window.__game.legal().find((x) => x.id === m)?.capturePoints?.length ?? 0) > 0, id);
  await lib.playMove(game, id);
  return { id, capture };
};
let shots = 0;
for (const profile of (process.env.PROFILES ?? 'laptop,phone,phone-landscape').split(',')) {
  for (const level of (process.env.LEVELS ?? 'low,medium,high').split(',')) {
    const game = await lib.openGame(browser, server.url, { profile, query: `quality=${level}`, settings: { animSpeed: 1, ...(mod.SETTINGS ?? {}) } });
    const shot = async (name) => { if (await lib.screenshot(game, join(dir, `${profile}-${level}-${name}.png`))) shots++; };
    try {
      lib.requireGame(game);
      await game.page.waitForTimeout(1500); // the trees and the deferred detail
      await shot('menu');
      await lib.startLocal(game);
      await lib.idle(game);
      await shot('start');
      const rng = lib.scriptRng(5);
      let captured = false;
      for (let k = 0; k < 40 && !captured; k++) {
        const m = await move(game, rng);
        if (!m) break;
        if (m.capture) { await game.page.waitForTimeout(350); await shot('capture'); captured = true; }
        await lib.idle(game);
      }
      for (let k = 0; k < 6; k++) { if (!(await move(game, rng))) break; await lib.idle(game); }
      await game.page.waitForTimeout(400);
      await shot('later');
    } catch (error) {
      problems.push(`${profile} ${level}: ${error.message.split('\n')[0]}`);
      await shot('failed');
    }
    if (game.errors.length) problems.push(`${profile} ${level}: page errors: ${game.errors.slice(0, 3).join(' | ')}`);
    await game.context.close();
  }
}
await browser.close();
await server.close();
for (const p of problems) console.log(`problem: ${p}`);
console.log(`look: ${shots} screenshots in ${dir}${problems.length ? `, ${problems.length} problems` : ''}`);
if (problems.length) process.exitCode = 1;
