// npm run viewports: small phone to ultrawide, both orientations, turning the phone mid-game (card's, for boards). At each:
//   - the canvas fills the screen;
//   - every button is on screen (or in a panel that scrolls to it), and nothing else in the interface covers it;
//   - nothing covers the version tag;
//   - the board's corners are on screen, and its cells are at least 28 CSS px (pxPerUnit() × the cell) on touch screens, 18 with a
//     mouse, unless the game magnifies under the finger (a loupe: games with interaction 'place') or snaps a tap that missed to the
//     nearest legal point (SNAP: Backgammon);
//   - no board point lies under the interface: a plate, the buttons, the room note (every cell of a grid board, or the game's POINTS;
//     the corners if neither);
//   - in a lesson, Pip covers no glowing point.
// Screenshots and a report go to recordings/<game>/viewports-<date>/. PROFILES=phone,laptop to pick. Exit code 1 on any problem.
import { join } from 'node:path';
import * as lib from './lib.mjs';

const PROFILES = (process.env.PROFILES ?? 'small-phone,phone,phone-landscape,small-landscape,tablet,tablet-landscape,laptop,desktop,ultrawide').split(',');
const mod = await lib.gameStrategies().catch(() => ({}));
const server = await lib.serveDist();
const browser = await lib.launchBrowser();
const dir = join(lib.RECORDINGS, `viewports-${lib.stamp()}`);
const problems = [];
const rows = [];
const overlap = (a, b) => a && b && a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
const CELL = mod.CELL ?? 1; // world units per board cell
const CORNERS = mod.CORNERS ?? [0, 7, 56, 63]; // board points at the corners (an 8×8 board)
const LOUPE = !!mod.LOUPE; // the game magnifies under the finger
const SNAP = !!mod.SNAP; // or snaps a tap that missed to the nearest legal point (Backgammon's points: columns ~20 px wide on a phone)
const POINTS = mod.POINTS ?? null; // the board ids to keep clear of the interface, for a board that isn't a grid

async function check(game, label, { board = true } = {}) {
  const bad = (m) => problems.push(`${label}: ${m}`);
  const vp = game.page.viewportSize();
  const r = await lib.hudRects(game);
  const canvas = await game.page.evaluate(() => window.__game.canvasSize());
  const row = { label, viewport: `${vp.width}×${vp.height}`, canvas: canvas.css.join('×') };
  if (Math.abs(canvas.css[0] - vp.width) > 2 || Math.abs(canvas.css[1] - vp.height) > 2) bad(`canvas ${canvas.css.join('×')} for a ${vp.width}×${vp.height} screen`);
  for (const b of r.buttons) {
    const out = b.rect.x < -1 || b.rect.y < -1 || b.rect.x + b.rect.w > vp.width + 1 || b.rect.y + b.rect.h > vp.height + 1;
    if (out && !b.scrolls) bad(`button ${b.id ?? `"${b.label}"`} off screen (${Math.round(b.rect.x)},${Math.round(b.rect.y)} ${Math.round(b.rect.w)}×${Math.round(b.rect.h)})`);
    // covered: by something else in the interface (a plate over a button), not by an open menu over the HUD
    else if (b.coveredBy && !out && (b.inOverlay || r.overlay === null)) bad(`button ${b.id ?? `"${b.label}"`} is covered by ${b.coveredBy}`);
  }
  const v = r.named.version;
  if (!v) bad('the version tag is hidden');
  else {
    for (const id of ['p-top', 'p-bottom', 'btn-menu', 'hud-actions', 'hud-actions-top', 'game-actions', 'coach', 'coach-mini', 'room-note', 'p3p2']) {
      if (overlap(v, r.named[id])) bad(`${id} covers the version`);
    }
    if (r.overlay === null) for (const b of r.buttons) if (overlap(v, b.rect)) { bad(`button ${b.id ?? `"${b.label}"`} covers the version`); break; }
  }
  if (board) {
    const px = await game.page.evaluate(() => window.__game.pxPerUnit());
    // this board's cell and corners, from the page (a lesson may show another size than the strategies' board)
    const shown = await game.page.evaluate(() => window.__game.board?.() ?? null);
    const cell = px * (shown?.cell ?? CELL);
    row.cellPx = +cell.toFixed(1);
    const min = game.touch ? 28 : 18;
    if (cell < min && !LOUPE && !SNAP) bad(`board cells ${cell.toFixed(1)} CSS px (< ${min}${game.touch ? ' on touch' : ''})`);
    for (const p of shown?.corners ?? CORNERS) {
      const s = await lib.screenOf(game, p);
      if (!s || s.x < 0 || s.y < 0 || s.x > vp.width || s.y > vp.height) bad(`board corner ${p} off screen (${s ? `${Math.round(s.x)},${Math.round(s.y)}` : 'none'})`);
    }
    // the interface over the board: a point whose middle is under a plate or the buttons can't be seen, and a tap there presses them
    const ids = POINTS ?? (shown?.points ? Array.from({ length: shown.points }, (_, i) => i) : shown?.corners ?? CORNERS);
    const at = await game.page.evaluate((list) => list.map((p) => [p, window.__game.screenOf(p)]), ids);
    for (const id of ['p-top', 'p-bottom', 'btn-menu', 'hud-actions', 'hud-actions-top', 'game-actions', 'room-note']) {
      const h = r.named[id];
      if (!h) continue;
      const under = at.filter(([, s]) => s && s.x > h.x && s.x < h.x + h.w && s.y > h.y && s.y < h.y + h.h).map(([p]) => p);
      if (under.length) bad(`${id} covers board point${under.length > 1 ? 's' : ''} ${under.slice(0, 6).join(', ')}${under.length > 6 ? ` (${under.length} in all)` : ''}`);
    }
    // Pip and the glowing points (in a lesson)
    const lesson = await game.page.evaluate(() => window.__game.lesson());
    const coach = r.named.coach;
    if (lesson?.glow?.length && coach) {
      for (const p of lesson.glow) {
        const s = await lib.screenOf(game, p);
        const half = cell / 2;
        if (s && overlap(coach, { x: s.x - half, y: s.y - half, w: cell, h: cell })) { bad(`Pip covers glowing point ${p}`); break; }
      }
    }
  }
  rows.push(row);
  await lib.screenshot(game, join(dir, `${label}.png`));
}

for (const profile of PROFILES) {
  let game = null;
  try {
    game = await lib.openGame(browser, server.url, { profile, settings: { animSpeed: 6, hints: true, ...(mod.SETTINGS ?? {}) } });
    lib.requireGame(game);
    await check(game, `${profile}-menu`, { board: false });
    const human = lib.humanOf(game);
    await lib.startVsBot(game, 0, human);
    await lib.until(game, (s) => s.phase === 'you' && !s.busy, { timeout: 30000 });
    await lib.idle(game);
    await check(game, `${profile}-game`);
    // a move each, so the board is mid-game
    const s = await lib.state(game);
    const id = mod.STRATEGIES?.solid ? mod.STRATEGIES.solid(lib.matchOf(s)) : s.legal[0];
    await lib.playMove(game, id, { human });
    await lib.until(game, (x) => (x.phase === 'you' && !x.busy) || x.over, { timeout: 30000 });
    await lib.idle(game);
    // turn the phone (or the window) mid-game
    const vp = game.page.viewportSize();
    await game.page.setViewportSize({ width: vp.height, height: vp.width });
    await game.page.waitForTimeout(900);
    await lib.idle(game);
    await check(game, `${profile}-turned`);
    await game.page.setViewportSize(vp);
    await game.page.waitForTimeout(700);
    await lib.idle(game);
    await check(game, `${profile}-back`);
    // the pause menu fits too
    await lib.press(game, '#btn-menu', human);
    await game.page.locator('.overlay[data-name="pause"]').waitFor({ timeout: 5000 });
    await check(game, `${profile}-pause`, { board: false });
    await game.page.keyboard.press('Escape');
  } catch (error) {
    problems.push(`${profile}: ${error.message.split('\n')[0].slice(0, 300)}`);
    if (game) await lib.screenshot(game, join(dir, `${profile}-failed.png`));
  }
  if (game?.errors.length) problems.push(`${profile}: page errors: ${game.errors.slice(0, 3).join(' | ')}`);
  await game?.context.close();
}

// A lesson, on a phone and a laptop: Pip clear of the glowing points
const lessons = await (async () => {
  try {
    const g = await lib.openGame(browser, server.url, { profile: 'laptop' });
    const list = await g.page.evaluate(() => window.__game.lessons()).catch(() => []);
    await g.context.close();
    return list.flatMap((t) => t.lessons.map((l) => l.id));
  } catch (error) {
    problems.push(`lessons: ${error.message.split('\n')[0].slice(0, 300)}`);
    return [];
  }
})();
if (lessons.length) {
  for (const profile of ['phone', 'laptop']) {
    let game = null;
    try {
      game = await lib.openGame(browser, server.url, { profile, settings: { animSpeed: 6 } });
      await lib.pressButton(game, 'Learn');
      await game.page.locator(`[data-lesson="${lessons[0]}"]`).waitFor({ timeout: 10000 });
      await lib.press(game, `[data-lesson="${lessons[0]}"]`);
      const end = Date.now() + 20000;
      let checked = false;
      while (Date.now() < end && !checked) {
        const glow = await game.page.evaluate(() => window.__game.lesson()?.glow ?? null);
        if (glow?.length) { await game.page.waitForTimeout(500); await check(game, `${profile}-lesson`); checked = true; break; }
        const next = game.page.locator('#coach [data-coach-btn]').last();
        if (await next.isVisible().catch(() => false)) await next.click();
        await game.page.waitForTimeout(300);
      }
      if (!checked) await check(game, `${profile}-lesson`);
    } catch (error) {
      problems.push(`${profile}-lesson: ${error.message.split('\n')[0].slice(0, 300)}`);
    }
    if (game?.errors.length) problems.push(`${profile}-lesson: page errors: ${game.errors.slice(0, 3).join(' | ')}`);
    await game?.context.close();
  }
}

await browser.close();
await server.close();
lib.writeJson(join(dir, 'viewports.json'), { renderer: browser.renderer, rows, problems });
for (const r of rows) console.log(`${r.label.padEnd(24)} ${r.viewport.padEnd(10)} canvas ${r.canvas.padEnd(10)}${r.cellPx !== undefined ? ` cell ${r.cellPx} px` : ''}`);
for (const p of problems) console.log(`problem: ${p}`);
console.log(`viewports: ${PROFILES.length} profiles${lessons.length ? ' + a lesson' : ' (no lessons yet)'}, ${rows.length} checks, ${problems.length} problems. Screenshots: ${dir}`);
if (problems.length) process.exitCode = 1;
