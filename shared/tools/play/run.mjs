// npm run play -- <strategy> <difficulty> <games> [profile]: one of the game's test strategies (tests/strategies.mjs) plays the bot
// through the real interface in Chrome, with the human driver (pointer paths at a human pace, real touch on phones): taps and drags on
// the board, the menu's buttons, Pip and the result card. Records a video, a trace of every move, the game's own
// event log, scene checks after each move, and the console's errors, in the main checkout's recordings/<game>/play-…/ (a Playwright
// trace too with TRACE=1).
//   npm run play -- solid adaptive 3 phone
//   npm run play -- clicker 2 1
//   SEED=5 SPEED=6 NOVIDEO=1 TRACE=1 HEADED=1 STYLE=normal npm run play -- novice 1 2   (TRACE=1: a Playwright trace too)
// difficulty: adaptive (the director) or a level 1–10. Sides alternate, Dark first. Exit code 1 on page errors, a stall, a move the
// board didn't take, or a scene that doesn't match the rules.
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import * as lib from './lib.mjs';

const [strategyName = 'solid', levelArg = 'adaptive', gamesArg = '1', profileArg] = process.argv.slice(2);
const GAMES = Math.max(1, Number(gamesArg) || 1);
const profile = profileArg ?? process.env.PROFILE ?? 'laptop';
const difficulty = /^(adaptive|auto)$/i.test(levelArg) ? 'auto' : Number(levelArg);
if (difficulty !== 'auto' && !(difficulty >= 1 && difficulty <= 10)) throw new Error(`difficulty: adaptive or 1–10, not "${levelArg}"`);
const mod = await lib.gameStrategies();
const names = [...new Set([...Object.keys(mod.STRATEGIES ?? {}), ...Object.keys(mod.UI ?? {})])];
const ui = mod.UI?.[strategyName] ?? null;
const pure = mod.STRATEGIES?.[strategyName] ?? null;
if (!ui && !pure) throw new Error(`No strategy "${strategyName}": ${names.join(', ')}`);
const seed = Number(process.env.SEED ?? 7);
const dir = join(lib.RECORDINGS, `play-${strategyName}-${levelArg}-${profile}-${lib.stamp()}`);
mkdirSync(dir, { recursive: true });
const video = !process.env.NOVIDEO, trace = !!process.env.TRACE;
const server = await lib.serveDist();
const browser = await lib.launchBrowser();
const game = await lib.openGame(browser, server.url, {
  profile, video: video ? dir : null, trace,
  settings: { difficulty, animSpeed: Number(process.env.SPEED ?? 2), hints: true, ...(mod.SETTINGS ?? {}) }
});
lib.requireGame(game);
const rng = lib.scriptRng(seed);
const human = lib.humanOf(game, { rng });
const moves = [], results = [], issues = [];
let failed = null, played = 0;
const label = (s) => JSON.stringify([s.ply, s.phase, s.overlay, s.over, s.busy]);

/** One game, from the title menu to the result card */
async function playOne(k) {
  const side = k % 2;
  if (k === 0) await lib.startVsBot(game, side, human);
  else {
    // the result card: switch sides to alternate, or a rematch on the same side
    const s = await lib.state(game);
    if (s.humanSide !== side) await lib.pressButton(game, 'Switch sides', human);
    else await lib.pressButton(game, /Rematch|Play again/, human);
    await lib.until(game, (x) => x.humanSide === side && x.ply <= 1 && !x.over && !x.overlay, { timeout: 20000 });
  }
  let last = '', changed = Date.now();
  for (;;) {
    const s = await lib.state(game);
    const key = label(s);
    if (key !== last) { last = key; changed = Date.now(); }
    if (Date.now() - changed > 90000) throw new Error(`stalled 90 s: ${JSON.stringify({ ...s, legal: s.legal.length }).slice(0, 600)}`);
    if (s.overlay === 'over') {
      const card = await game.page.locator('.overlay[data-name="over"] .panel').innerText().catch(() => '');
      const r = s.result;
      const score = r.winner === null ? 0.5 : r.winner === s.humanSide ? 1 : 0;
      results.push({ game: k + 1, side, score, reason: r.reason, plies: s.ply, botElo: s.botElo, rating: s.rating, card: card.split('\n').filter(Boolean).slice(0, 4).join(' · ') });
      console.log(`game ${k + 1} (${strategyName} as ${['first', 'second'][side]}): ${score === 1 ? 'won' : score === 0 ? 'lost' : 'drew'}, ${r.reason}, ${s.ply} plies, bot ≈ ${s.botElo}, rating → ${s.rating}`);
      return;
    }
    if (s.overlay === 'pause' || s.overlay === 'settings') { await game.page.keyboard.press('Escape'); await game.page.waitForTimeout(200); continue; }
    if (s.overlay === 'confirm') { await lib.pressButton(game, 'Cancel', human); continue; }
    if (s.overlay === 'choose') { await game.page.keyboard.press('Escape'); continue; }
    if (s.over || s.phase !== 'you' || s.busy || s.overlay) { await game.page.waitForTimeout(120); continue; }
    // your turn: look at the board a while, then move
    await game.page.waitForTimeout(human.thinkMs(s));
    const t0 = Date.now();
    let id = null, how;
    if (ui) {
      how = await ui(game, s, rng, lib, human);
      const after = await lib.state(game);
      id = after.moves[s.ply] ?? null;
    } else {
      id = pure(lib.matchOf(s), rng);
      if (!s.legal.includes(id)) throw new Error(`${strategyName} chose ${id}, not legal (${s.legal.join(' ')})`);
      how = await lib.playMove(game, id, { human, drag: rng() < (game.touch ? 0.15 : 0.3) });
    }
    played++;
    moves.push({ game: k + 1, ply: s.ply, id, how, ms: Date.now() - t0 });
    const scene = await game.page.evaluate(async () => { await window.__game.idle(); return window.__game.checkScene(); }).catch((e) => [`checkScene: ${e.message}`]);
    if (scene.length) issues.push({ type: 'scene', game: k + 1, ply: s.ply + 1, scene });
  }
}

try {
  for (let k = 0; k < GAMES; k++) await playOne(k);
  await lib.screenshot(game, join(dir, 'last.png'));
} catch (error) {
  failed = error.message;
  await lib.screenshot(game, join(dir, 'failed.png'));
}
const events = await game.page.evaluate(() => window.__game.events()).catch(() => []);
const frames = await game.page.evaluate(() => window.__game.frameStats()).catch(() => null);
const info = await game.page.evaluate(() => window.__game.info()).catch(() => null);
const videoFile = await lib.closeGame(game, { dir, name: 'game', trace });
await browser.close();
await server.close();
const score = results.reduce((a, r) => a + r.score, 0);
lib.writeJson(join(dir, 'trace.json'), {
  strategy: strategyName, difficulty, profile, seed, renderer: browser.renderer, info, results, moves, issues, errors: game.errors,
  warnings: game.warnings.slice(0, 50), failed, frames, events
});
console.log(`${strategyName} vs ${difficulty === 'auto' ? 'adaptive' : `level ${difficulty}`} on ${profile}: ${results.length}/${GAMES} games, score ${score}/${results.length}, ${played} moves through the board, ${issues.length} scene issues, ${game.errors.length} page errors${failed ? `, FAILED: ${failed.slice(0, 300)}` : ''}`);
for (const i of issues.slice(0, 5)) console.log('scene:', JSON.stringify(i).slice(0, 300));
if (game.errors.length) console.log(game.errors.slice(0, 5).join('\n'));
console.log(`recording: ${dir} (${[videoFile && videoFile.split('/').pop(), trace && 'game-trace.zip', 'trace.json'].filter(Boolean).join(', ')})`);
if (failed || game.errors.length || issues.length || results.length < GAMES) process.exitCode = 1;
