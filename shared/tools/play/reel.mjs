// npm run reel: a short video at each graphics level, for review: the title, then a game with a friend on this screen, both sides
// played through the board by the novice strategy at a human pace (captures shatter as soon as there are any). Videos go to
// recordings/<game>/reel-<date>/<level>.mp4.   PROFILE=phone LEVELS=high SECONDS=30 npm run reel
import { join } from 'node:path';
import * as lib from './lib.mjs';

const mod = await lib.gameStrategies().catch(() => ({}));
const server = await lib.serveDist();
const browser = await lib.launchBrowser();
const dir = join(lib.RECORDINGS, `reel-${lib.stamp()}`);
const SECONDS = Number(process.env.SECONDS ?? 20);
const profile = process.env.PROFILE ?? 'laptop';
const made = [];
for (const level of (process.env.LEVELS ?? 'low,medium,high').split(',')) {
  const game = await lib.openGame(browser, server.url, { profile, query: `quality=${level}`, video: dir, settings: { animSpeed: 1, ...(mod.SETTINGS ?? {}) } });
  lib.requireGame(game);
  const rng = lib.scriptRng(9);
  const human = lib.humanOf(game, { rng, style: 'normal' });
  try {
    await game.page.waitForTimeout(1200);
    await lib.startLocal(game, human);
    const end = Date.now() + SECONDS * 1000;
    while (Date.now() < end) {
      await lib.idle(game);
      const s = await lib.state(game);
      if (s.over) break;
      await game.page.waitForTimeout(human.thinkMs(s));
      const id = mod.STRATEGIES?.novice ? mod.STRATEGIES.novice(lib.matchOf(s), rng) : s.legal[Math.floor(rng() * s.legal.length)];
      await lib.playMove(game, id, { human, drag: rng() < 0.3 });
    }
    await game.page.waitForTimeout(1500);
  } catch (error) {
    console.log(`${level}: ${error.message.split('\n')[0]}`);
  }
  if (game.errors.length) console.log(`${level}: page errors: ${game.errors.slice(0, 3).join(' | ')}`);
  made.push(await lib.closeGame(game, { dir, name: level }));
}
await browser.close();
await server.close();
console.log(`reel: ${made.filter(Boolean).length} videos in ${dir}`);
