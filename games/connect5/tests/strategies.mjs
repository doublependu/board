// The test strategies for Connect 5 (ai/plan_0.md, "Checks"), written apart from the bot so that a bot's weakness can't hide (they
// read the board with src/shape.js, not the bot's tables):
//
//   novice   a beginner: makes five when it can and blocks a four, else mostly lengthens its longest line (it doesn't see threes)
//   solid    a one-ply heuristic of its own: each point scored by the threats it makes and the ones it takes away
//   learner  follows the hint: headless, the bot's own hint (what 💡 shows); in the browser, it presses 💡 and plays the move named in
//            the toast
//   clicker  UI only: random taps (on stones, off the board), pinches, zooms and orbits, then a legal move so the game goes on
//
// A pure strategy is (match, rng?) → move id, over shared/src/game/match.js's Match with this game's rules: balance.mjs plays them
// headless, and the shared play runner (shared/tools/play/run.mjs) through the real interface. In the browser every strategy is
// wrapped (UI) so that the Swap opening's swap, which has no point to tap, is made with its button.
//
// The play tools read SETTINGS (seeded into the game's settings), CELL and CORNERS (the board's cell in world units and its corner
// points, for the viewport checks) and LOUPE. SIZE=19 (or 9, 13) plays and checks that board; SWAP=1 the Swap opening; EXACT=1 exactly
// five; PLACEMENT=confirm the two-tap placing (the default here is one tap, as the human driver taps a point once).
import rules, { nameOf, at } from '../src/rules.js';
import { threatAt, nearPoints } from '../src/shape.js';
import { cellOf } from '../src/view.js';
import { createBrain } from '../src/bot/brain.js';

export { rules };

const env = typeof process !== 'undefined' ? process.env : {};
export const SIZE = Number(env.SIZE ?? 15);
export const SETTINGS = {
  placement: env.PLACEMENT ?? 'tap',
  rules: { size: SIZE, swap: env.SWAP === '1', exact: env.EXACT === '1' }
};
export const CELL = cellOf(SIZE);
export const CORNERS = [0, SIZE - 1, SIZE * (SIZE - 1), SIZE * SIZE - 1];
export const LOUPE = true;

const pick = (list, rng) => list[Math.floor(rng() * list.length)];
const centre = (n) => (n >> 1) * n + (n >> 1);

/** The empty points next to stones of colour c (or any stone when c is -1), within `reach` */
function nextTo(state, c, reach = 1) {
  const { n } = state;
  const out = [];
  for (const p of nearPoints(state, reach)) {
    const x = p % n, y = Math.floor(p / n);
    let ok = false;
    for (let dy = -reach; dy <= reach && !ok; dy++) for (let dx = -reach; dx <= reach && !ok; dx++) {
      const xx = x + dx, yy = y + dy;
      if (xx >= 0 && yy >= 0 && xx < n && yy < n && (c < 0 ? at(state, yy * n + xx) >= 0 : at(state, yy * n + xx) === c)) ok = true;
    }
    if (ok) out.push(p);
  }
  return out;
}

/** The Swap opening's choice, as each strategy makes it */
function swapChoice(match, rng, how) {
  if (!match.find('swap')) return null;
  if (how === 'random') return rng() < 0.5 ? 'swap' : null;
  // solid: swap when the two black stones work together (within two of each other)
  const st = match.state, n = st.n;
  const blacks = [];
  for (let p = 0; p < n * n; p++) if (at(st, p) === 0) blacks.push(p);
  const [a, b] = blacks;
  const close = Math.max(Math.abs((a % n) - (b % n)), Math.abs(Math.floor(a / n) - Math.floor(b / n))) <= 2;
  return close ? 'swap' : null;
}

/** The longest run of colour c a stone at p would join, in any direction */
function runAt(state, p, c) {
  const { n } = state;
  let best = 0;
  for (const [dx, dy] of [[1, 0], [0, 1], [1, 1], [1, -1]]) {
    let len = 1;
    for (const s of [1, -1]) {
      let x = (p % n) + dx * s, y = Math.floor(p / n) + dy * s;
      while (x >= 0 && y >= 0 && x < n && y < n && at(state, y * n + x) === c) { len++; x += dx * s; y += dy * s; }
    }
    best = Math.max(best, len);
  }
  return best;
}

/**
 * Novice: a beginner who knows the goal and sees fours, but not threes: five if it can, a four blocked, else (mostly) a point that
 * makes its longest line longer, or one next to its stones at random
 */
export function novice(match, rng = Math.random) {
  if (!match.legal().length) return null;
  const sw = swapChoice(match, rng, 'random');
  if (sw) return sw;
  const st = match.state, n = st.n, me = st.stone, them = me ^ 1;
  if (!st.stones) return nameOf(n, centre(n));
  const near = nearPoints(st, 1);
  const five = near.find((p) => threatAt(st, p, me) === 'five');
  if (five !== undefined) return nameOf(n, five);
  const block = near.find((p) => threatAt(st, p, them) === 'five');
  if (block !== undefined) return nameOf(n, block);
  const own = nextTo(st, me);
  if (own.length && rng() < 0.7) {
    const runs = own.map((p) => runAt(st, p, me));
    const top = Math.max(...runs);
    return nameOf(n, pick(own.filter((_, i) => runs[i] === top), rng));
  }
  return nameOf(n, pick(own.length ? own : near, rng));
}

const ATTACK = { five: 1e6, open4: 1e5, double4: 1e5, four3: 3e4, double3: 6000, four: 900, open3: 800, three: 120 };
const DEFEND = { five: 5e5, open4: 2e4, double4: 2e4, four3: 1e4, double3: 3000, four: 250, open3: 350, three: 50 };

/** Solid: every point next to the stones scored by what it makes for itself and what it takes from the other side */
export function solid(match, rng = Math.random) {
  if (!match.legal().length) return null;
  const sw = swapChoice(match, rng, 'solid');
  if (sw) return sw;
  const st = match.state, n = st.n, me = st.stone, them = me ^ 1;
  if (!st.stones) return nameOf(n, centre(n));
  let best = null;
  for (const p of nearPoints(st, 2)) {
    const a = threatAt(st, p, me), d = threatAt(st, p, them);
    let s = (a ? ATTACK[a] : 0) + (d ? DEFEND[d] : 0);
    // company: stones round it, its own counting more
    const x = p % n, y = Math.floor(p / n);
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const xx = x + dx, yy = y + dy;
      if ((dx || dy) && xx >= 0 && yy >= 0 && xx < n && yy < n) { const c = at(st, yy * n + xx); if (c === me) s += 12; else if (c === them) s += 7; }
    }
    s -= (Math.abs(x - (n - 1) / 2) + Math.abs(y - (n - 1) / 2)) * 0.8;
    s += rng() * 6;
    if (!best || s > best.s) best = { s, p };
  }
  return nameOf(n, best.p);
}

let brain = null;
/** Learner: the move the hint button would show (the bot's own hint search) */
export function learner(match) {
  if (!match.legal().length) return null;
  brain ??= createBrain();
  const r = brain.hint({ options: match.options, seed: match.seed, moves: match.ids.slice() });
  return match.find(r.best)?.id ?? match.legal()[0].id;
}

export const STRATEGIES = { novice, solid, learner };

// ---------------------------------------------------------------- the browser-only strategies

/** A move through the interface: a point tapped, or the Swap button pressed */
async function playThrough(game, id, lib, human, drag = false) {
  if (id === 'swap') {
    const before = await lib.state(game);
    await lib.press(game, '[data-action="swap"]', human);
    await lib.until(game, (s) => s.ply > before.ply || s.over, { timeout: 8000 });
    return 'swap button';
  }
  return lib.playMove(game, id, { human, drag });
}

/** A pure strategy in the browser: its move made through the board (or the Swap button) */
const throughUI = (pure) => async (game, s, rng, lib, human) => {
  const id = pure(lib.matchOf(s), rng);
  if (!s.legal.includes(id)) throw new Error(`chose ${id}, not legal`);
  await playThrough(game, id, lib, human);
  return id;
};

/**
 * Clicker: 1–4 random things a restless player does, then a legal move through the board. Takes the runner's game handle, the
 * game's state (window.__game.state()), a seeded rng, the play library (shared/tools/play/lib.mjs) and the human driver.
 * Returns what it did, for the trace.
 */
export async function clicker(game, s, rng, lib, human) {
  const page = game.page;
  const did = [];
  const n = 1 + Math.floor(rng() * 4);
  const vp = page.viewportSize();
  const size = s.options?.size ?? SIZE;
  for (let i = 0; i < n; i++) {
    const r = rng();
    try {
      if (r < 0.25) {
        // a tap on a stone (refused: the point is taken), or on any point
        const m = lib.matchOf(s);
        const taken = [];
        for (let p = 0; p < size * size; p++) if (at(m.state, p) >= 0) taken.push(p);
        const p = await lib.screenOf(game, taken.length && rng() < 0.6 ? pick(taken, rng) : Math.floor(rng() * size * size));
        if (p) { await human.clickAt(p.x, p.y); did.push('tap a point'); }
      } else if (r < 0.4) {
        // a tap somewhere on the screen, off the board too
        await human.clickAt(8 + rng() * (vp.width - 16), 8 + rng() * (vp.height - 16));
        did.push('tap anywhere');
      } else if (r < 0.55) {
        await human.pinch(0.6 + rng() * 0.9);
        did.push('pinch');
      } else if (r < 0.7) {
        await human.orbit((rng() - 0.5) * 300, (rng() - 0.5) * 160);
        did.push('orbit');
      } else if (r < 0.8) {
        await lib.pressIfVisible(game, '#btn-view', human);
        did.push('reset view');
      } else if (r < 0.9) {
        await lib.pressIfVisible(game, '#btn-hint', human);
        did.push('hint');
      } else {
        // pause, and back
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
  // then a legal move, so the game goes on: next to the stones, as a player would (Pip or a menu may be in the way: the runner
  // deals with those next turn)
  const now = await lib.state(game);
  if (now.phase === 'you' && !now.overlay && now.legal.length) {
    const m = lib.matchOf(now);
    const near = m.state.stones ? nearPoints(m.state, 2).map((p) => nameOf(m.state.n, p)).filter((id) => now.legal.includes(id)) : [];
    const id = near.length ? pick(near, rng) : pick(now.legal, rng);
    await playThrough(game, id, lib, human);
    did.push(`move ${id}`);
  }
  return did.join(', ');
}

/**
 * Learner in the browser: presses 💡, reads the move from the toast ("💡 H8: …"), and plays it; the headless hint if no toast
 * comes. Returns the move id played.
 */
export async function learnerUI(game, s, rng, lib, human) {
  const page = game.page;
  await page.evaluate(() => { for (const el of document.querySelectorAll('#toast > div')) el.remove(); });
  let id = null;
  if (await lib.pressIfVisible(game, '#btn-hint', human)) {
    const text = await page.waitForFunction(() => [...document.querySelectorAll('#toast > div')].map((e) => e.textContent).find((t) => t.startsWith('💡')),
      null, { timeout: 15000, polling: 100 }).then((h) => h.jsonValue()).catch(() => null);
    const named = text?.match(/💡\s*([A-HJ-T]\d{1,2}|Swap)\b/)?.[1];
    const want = named === 'Swap' ? 'swap' : named;
    if (want && s.legal.includes(want)) id = want;
  }
  id ??= learner(lib.matchOf(s));
  await playThrough(game, id, lib, human);
  return id;
}

/** Strategies that act on the page themselves (every one here, for the Swap button) */
export const UI = { clicker, learner: learnerUI, novice: throughUI(novice), solid: throughUI(solid) };
