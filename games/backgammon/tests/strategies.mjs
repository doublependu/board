// The four test strategies for Backgammon (ai/plan_0.md, "Checks"), written apart from the bot so that a bot's weakness can't hide:
//
//   novice   a random legal play, but a hit when there is one (a free capture); never doubles, always takes
//   solid    a heuristic of its own: make points (home board and bar point first), hit, keep blots out of direct range, bring the back
//            checkers up, bear off the most; doubles in a race 10% or more ahead, takes unless 12% or more behind in a race, and in
//            contact drops with two on the bar, 25% or more behind in pips, or one on the bar against a home board of five points. (It
//            took every double in contact at first: the bot itself, taking everything, won 61.7% of its games against itself at L5 and
//            lost 0.51 points a game, so Solid won 61% in balance while the grade, which leaves the cube out, rated its plays ~1000)
//   learner  follows the hint: headless, the bot's own hint (what 💡 shows); in the browser, it presses 💡 and plays the move named
//            in the toast
//   clicker  UI only: random taps, drags, pinches, zooms and orbits, illegal ones included, then a legal move so the game goes on
//
// A pure strategy is (match, rng?) → move id, over shared/src/game/match.js's Match with this game's rules: balance.mjs plays them
// headless, and the shared play runner (shared/tools/play/run.mjs) through the real interface.
import rules, { posOf, genPlays, playId, pips, contact, W, describePlay } from '../src/rules.js';
import { createBrain } from '../src/bot/brain.js';

// For the viewport checks: a point column's width (world units: the board is 9.6 wide, 14.2 columns: 12 points, the bar, the tray),
// and the corner points 1, 12, 13 and 24 (ids 0, 11, 12, 23)
export const CELL = 9.6 / 14.2;
export const CORNERS = [0, 11, 12, 23];
// a point is 19–26 CSS px wide on a phone (under the 28 px touch minimum: no 15-column board is wider on a 390 px screen), so a tap
// that misses snaps to the nearest legal point within 1.25 columns (src/view.js nearest, src/input.js tap)
export const SNAP = true;
// the board ids viewports keeps clear of the interface: the 24 points, the bars and the trays
export const POINTS = Array.from({ length: 28 }, (_, i) => i);

export { rules };

const pick = (list, rng) => list[Math.floor(rng() * list.length)];

/** The roll, the double, take or drop: the cube's choices for the strategies that keep it simple */
function cubeChoice(match, { double = () => false, take = () => true } = {}) {
  const st = match.state;
  const ids = match.legal().map((m) => m.id);
  if (st.phase === 'doubled') return take(st) ? 'take' : 'drop';
  if (st.phase === 'roll') return ids.includes('double') && double(st) ? 'double' : ids.find((id) => id.startsWith('roll'));
  return null;
}

/** Novice: a random legal play; a hit when there is one. Never doubles; always takes */
export function novice(match, rng = Math.random) {
  const cube = cubeChoice(match);
  if (cube) return cube;
  const plays = match.legal();
  if (!plays.length) return null;
  const hits = plays.filter((m) => m.steps?.some((s) => s.hit));
  return pick(hits.length ? hits : plays, rng).id;
}

/** How many of side s's blots the other side hits directly (within 6, with nothing in the way: no combinations), as a count */
function directShots(pos, s) {
  const o = s * W, q = (s ^ 1) * W;
  let n = 0;
  for (let i = 0; i < 24; i++) {
    if (pos[o + i] !== 1) continue;
    // the other side's checkers behind this blot (in its own indices: above 23 − i), up to 6 away, or on its bar
    const t = 23 - i;
    let near = 0;
    for (let d = 1; d <= 6; d++) if (t + d <= 23 && pos[q + t + d]) near++;
    if (pos[q + 24] && t >= 18) near++;
    if (near) n += 1 + (i < 12 ? 0.5 : 0) + near * 0.2;
  }
  return n;
}

/** Solid's score of a position after its own play (side s): points, hits, blots, the race */
function solidScore(pos, s) {
  const o = s * W, q = (s ^ 1) * W;
  let v = 0;
  const race = !contact(pos);
  for (let i = 0; i < 24; i++) {
    const c = pos[o + i];
    if (c >= 2) v += i <= 6 ? (i >= 3 ? 3 : 2) : i >= 18 ? 1.5 : 1;
    if (c > 5) v -= (c - 5) * 0.5;
  }
  v += pos[q + 24] * 4; // the other side's checkers on the bar
  if (!race) v -= directShots(pos, s) * 2.2;
  v += pos[o + 25] * (race ? 3 : 1); // checkers off
  for (let i = 18; i < 24; i++) v -= pos[o + i] * 0.4; // back checkers: bring them up
  v -= pips(pos, s) * (race ? 0.06 : 0.02);
  return v;
}

/** Solid: its own heuristic over every play, and a pip-count cube in races */
export function solid(match, rng = Math.random) {
  const st = match.state;
  const s = st.turn;
  const lead = () => {
    const pos = posOf(st);
    if (contact(pos)) return null;
    const mine = pips(pos, s), theirs = pips(pos, s ^ 1);
    return (theirs - mine) / Math.max(1, mine);
  };
  const cube = cubeChoice(match, {
    double: () => { const l = lead(); return l !== null && l >= 0.1; },
    take: () => {
      const l = lead();
      if (l !== null) return l > -0.12;
      // contact: drop when clearly behind
      const pos = posOf(st), o = s * W, q = (s ^ 1) * W;
      const bar = pos[o + 24];
      let closed = 0;
      for (let i = 0; i < 6; i++) if (pos[q + i] >= 2) closed++;
      const behind = (pips(pos, s) - pips(pos, s ^ 1)) / Math.max(1, pips(pos, s ^ 1));
      return !(bar >= 2 || behind >= 0.25 || (bar >= 1 && closed >= 5));
    }
  });
  if (cube) return cube;
  const plays = match.legal();
  if (!plays.length) return null;
  const pos = posOf(st);
  let best = null;
  for (const pl of genPlays(pos, s, st.dice[0], st.dice[1])) {
    const v = solidScore(pl.pos, s) + rng() * 0.3;
    if (!best || v > best.v) best = { v, id: playId(pl.steps) };
  }
  return match.find(best.id) ? best.id : plays[0].id;
}

let brain = null;
/** Learner: the move the hint button would show (the bot's own hint), the cube's included */
export function learner(match) {
  if (!match.legal().length) return null;
  brain ??= createBrain();
  const r = brain.hint({ options: match.options, seed: match.seed, moves: match.ids.slice() });
  return match.find(r.best)?.id ?? match.legal()[0].id;
}

export const STRATEGIES = { novice, solid, learner };

// ---------------------------------------------------------------- the browser-only strategies

/**
 * Clicker: 1–4 random things a restless player does (a tap on any point, the bar, a tray, the dice or the cube; a tap anywhere; a
 * pinch, an orbit, the view reset, the hint, Undo step, pause and resume), then a legal move through the board (Solid's), so the
 * game goes on. Takes the runner's game handle, the game's state, a seeded rng, the play library and the human driver.
 */
export async function clicker(game, s, rng, lib, human) {
  const page = game.page;
  const did = [];
  const n = 1 + Math.floor(rng() * 4);
  const vp = page.viewportSize();
  for (let i = 0; i < n; i++) {
    const r = rng();
    try {
      if (r < 0.3) {
        // any point (0–23), a bar or a tray (24–27), the dice's place or the cube
        const ids = [...Array(28).keys(), 'dice', 'cube'];
        const id = ids[Math.floor(rng() * ids.length)];
        const p = await page.evaluate((x) => window.__game.screenOf(x === 'dice' ? 28 : x === 'cube' ? 29 : x), id);
        if (p && Number.isFinite(p.x)) { await human.clickAt(p.x, p.y); did.push(`tap ${id}`); }
      } else if (r < 0.4) {
        await human.clickAt(8 + rng() * (vp.width - 16), 8 + rng() * (vp.height - 16));
        did.push('tap anywhere');
      } else if (r < 0.52) {
        await human.pinch(0.6 + rng() * 0.9);
        did.push('pinch');
      } else if (r < 0.64) {
        await human.orbit((rng() - 0.5) * 300, (rng() - 0.5) * 160);
        did.push('orbit');
      } else if (r < 0.72) {
        await lib.pressIfVisible(game, '#btn-view', human);
        did.push('reset view');
      } else if (r < 0.8) {
        await lib.pressIfVisible(game, '#btn-hint', human);
        did.push('hint');
      } else if (r < 0.9) {
        if (await lib.pressIfVisible(game, '#game-actions [data-action="undo-step"]', human)) did.push('undo step');
      } else {
        await lib.pressIfVisible(game, '#btn-menu', human);
        await page.waitForTimeout(250);
        await page.keyboard.press('Escape');
        did.push('pause and resume');
      }
    } catch (error) {
      did.push(`(${error.message.split('\n')[0].slice(0, 80)})`);
    }
    await page.waitForTimeout(60 + rng() * 140);
  }
  // then a legal move, so the game goes on, made from the start: a pause and resume puts down a checker the clicks above picked up and
  // takes back their steps (the controller clears the input on pause)
  await lib.until(game, (x) => !x.animating, { timeout: 8000 }).catch(() => {});
  if (await lib.pressIfVisible(game, '#btn-menu', human)) { await page.waitForTimeout(250); await page.keyboard.press('Escape'); await page.waitForTimeout(250); }
  // and the whole board back in view (a pinch above may have zoomed the points it needs off the screen)
  if (await lib.pressIfVisible(game, '#btn-view', human)) await page.waitForTimeout(400);
  const now = await lib.state(game);
  if (now.phase === 'you' && !now.overlay && now.legal.length) {
    const id = solid(lib.matchOf(now), rng);
    await lib.playMove(game, id, { human });
    did.push(`move ${id}`);
  }
  return did.join(', ');
}

/** Learner in the browser: presses 💡, reads the play from the toast ("💡 13/9 13/10: …"), and plays it; the headless hint if no toast */
export async function learnerUI(game, s, rng, lib, human) {
  const page = game.page;
  await page.evaluate(() => { for (const el of document.querySelectorAll('#toast > div')) el.remove(); });
  let id = null;
  if (await lib.pressIfVisible(game, '#btn-hint', human)) {
    const text = await page.waitForFunction(() => [...document.querySelectorAll('#toast > div')].map((e) => e.textContent).find((t) => t.startsWith('💡')),
      null, { timeout: 20000, polling: 100 }).then((h) => h.jsonValue()).catch(() => null);
    const named = text?.replace(/^💡\s*/, '').split(':')[0].trim();
    const m = lib.matchOf(s);
    const name = (mv) => (mv.kind === 'play' ? describePlay(mv.steps.map((x) => [x.from, x.to, x.hit, x.die])) : { double: 'Double', take: 'Take', drop: 'Drop' }[mv.kind] ?? (mv.kind === 'roll' ? 'Roll' : mv.id));
    id = m.legal().find((mv) => name(mv) === named || (mv.kind === 'roll' && named?.startsWith('Roll')))?.id ?? null;
  }
  id ??= learner(lib.matchOf(s));
  await lib.playMove(game, id, { human });
  return id;
}

/** Strategies that act on the page themselves (the rest are pure, and the runner plays their move) */
export const UI = { clicker, learner: learnerUI };
