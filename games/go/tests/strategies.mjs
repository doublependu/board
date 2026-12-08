// The test strategies for Go (ai/plan_0.md, "Checks"), written apart from the bot so that a bot's weakness can't hide (they read the
// board with src/board.js, not the bot's engine):
//
//   novice   a beginner: a random stone, but takes a free capture (one the other side can't take back at once); never fills its own
//            eye; passes when the other side has passed (half the time) or when nothing is left
//   solid    a one-ply heuristic of its own: captures, saves a chain in atari, ataris, no self-atari, corners then sides early, and
//            stays near the action; passes when nothing scores
//   learner  follows the hint: headless, the bot's own hint (what 💡 shows); in the browser, it presses 💡 and plays the move named in
//            the toast
//   clicker  UI only: random taps (on stones, off the board), pinches, zooms and orbits, then a legal move so the game goes on
//
// In the count (after two passes) every strategy agrees ('done'). A pure strategy is (match, rng?) → move id, over
// shared/src/game/match.js's Match with this game's rules: balance.mjs plays them headless, and the shared play runner
// (shared/tools/play/run.mjs) through the real interface. A move with no point (a pass, Done) is pressed through its def.actions button.
//
// The play tools read SETTINGS (seeded into the game's settings), CELL and CORNERS (the board's cell in world units and its corner
// points, for the viewport checks) and LOUPE. SIZE=19 (or 5, 7, 13) plays and checks that board (9 by default); CAPTURE=1 plays Capture
// Go; PLACEMENT=tap or confirm forces a placing (by default the game's own: two taps on touch).
import rules from '../src/rules.js';
import { chainAt, neighbours, colorOf, other, isEye, nameOf } from '../src/board.js';
import { gobanCell } from '@board/shared/render/goban.js';
import { createBrain } from '../src/bot/brain.js';

export { rules };

const env = typeof process !== 'undefined' ? process.env : {};
export const SIZE = Number(env.SIZE ?? 9);
export const SETTINGS = {
  ...(env.PLACEMENT ? { placement: env.PLACEMENT } : {}),
  rules: { size: SIZE, mode: env.CAPTURE === '1' ? 'capture' : 'auto' }
};
export const CELL = gobanCell(SIZE);
export const CORNERS = [0, SIZE - 1, SIZE * (SIZE - 1), SIZE * SIZE - 1];
export const LOUPE = true;

const pick = (list, rng) => list[Math.floor(rng() * list.length)];

/** The liberties a stone of the side to move would have at p, with the captures it makes: { libs, captures, size } */
export function after(state, p) {
  const { n } = state;
  const color = colorOf(state.turn);
  const b = state.b.slice();
  b[p] = color;
  let captures = 0;
  for (const q of neighbours(n)[p]) {
    if (b[q] !== other(color)) continue;
    const c = chainAt(b, n, q);
    if (!c.libs.length) { for (const s of c.stones) b[s] = 0; captures += c.stones.length; }
  }
  const own = chainAt(b, n, p);
  return { libs: own.libs.length, captures, size: own.stones.length, board: b };
}

const stonesOf = (match) => match.legal().filter((m) => m.at !== undefined && !m.mark);
const opponentPassed = (match) => match.last?.pass === true;

/** Novice: a random stone (not into its own eye), a free capture when there is one; passes after your pass half the time */
export function novice(match, rng = Math.random) {
  const st = match.state;
  if (st.phase === 'mark') return 'done';
  const color = colorOf(st.turn);
  const stones = stonesOf(match).filter((m) => !isEye(st.b, st.n, m.at, color));
  if (!stones.length) return 'pass';
  if (opponentPassed(match) && rng() < 0.5) return 'pass';
  const free = stones.filter((m) => m.captures.length && after(st, m.at).libs >= 2);
  if (free.length) return pick(free, rng).id;
  // a beginner stops when the board is full enough
  if (stones.length < st.n * st.n * 0.12 && rng() < 0.3) return 'pass';
  return pick(stones, rng).id;
}

/** Solid: each stone scored by what it takes, saves and threatens, with a sense of the opening */
export function solid(match, rng = Math.random) {
  const st = match.state;
  if (st.phase === 'mark') return 'done';
  const { n } = st;
  const color = colorOf(st.turn), opp = other(color);
  const filled = st.b.filter(Boolean).length;
  const opening = filled < n * n * 0.12;
  const last = match.last?.at;
  let best = null;
  for (const m of stonesOf(match)) {
    const p = m.at;
    if (isEye(st.b, n, p, color)) continue;
    const a = after(st, p);
    let s = 0;
    if (a.captures) s += 50 + 10 * a.captures;
    const nb = neighbours(n)[p];
    // a chain of ours in atari next to it, saved by this stone
    for (const q of nb) {
      if (st.b[q] !== color) continue;
      const c = chainAt(st.b, n, q);
      if (c.libs.length === 1 && a.libs >= 2) s += 40 + 8 * c.stones.length;
      if (c.libs.length === 2 && a.libs >= 3) s += 6;
    }
    // self-atari, unless it captures
    if (a.libs === 1 && !a.captures) s -= a.size > 1 ? 100 : 60;
    if (a.libs === 0) s -= 200;
    // atari on theirs
    for (const q of nb) {
      if (a.board[q] !== opp) continue;
      const c = chainAt(a.board, n, q);
      if (c.libs.length === 1 && a.libs >= 2) s += 15 + 3 * c.stones.length;
    }
    // connects two of our chains
    const own = new Set(nb.filter((q) => st.b[q] === color).map((q) => chainAt(st.b, n, q).stones[0]));
    if (own.size >= 2) s += 6;
    const x = p % n, y = Math.floor(p / n);
    const line = Math.min(x, y, n - 1 - x, n - 1 - y) + 1;
    if (opening && n >= 9) {
      if (line === 3 || line === 4) s += 10;
      const corner = Math.min(x, n - 1 - x) <= 4 && Math.min(y, n - 1 - y) <= 4;
      if (corner && (line === 3 || line === 4)) s += 6;
      if (line === 1) s -= 15;
      if (line === 2) s -= 5;
    } else if (line === 1 && !a.captures) s -= 4;
    if (last !== undefined && Math.max(Math.abs((last % n) - x), Math.abs(Math.floor(last / n) - y)) <= 2) s += 4;
    // don't fill our own territory: a point all of whose neighbours are ours or the edge
    if (nb.every((q) => st.b[q] === color)) s -= 20;
    s += rng() * 3;
    if (!best || s > best.s) best = { s, id: m.id };
  }
  if (!best) return 'pass';
  if (opponentPassed(match) && best.s < 8) return 'pass';
  if (best.s < -10) return 'pass';
  return best.id;
}

let brain = null;
/** Learner: the move the hint button would show (the bot's own hint search) */
export function learner(match) {
  if (!match.legal().length) return null;
  brain ??= createBrain();
  const r = brain.hint({ options: match.options, seed: match.seed, moves: match.ids.slice() });
  return match.find(r.best)?.id ?? (match.state.phase === 'mark' ? 'done' : 'pass');
}

export const STRATEGIES = { novice, solid, learner };

// ---------------------------------------------------------------- the browser-only strategies

/**
 * Clicker: 1–4 random things a restless player does, then a legal move through the board. Takes the runner's game handle, the
 * game's state (window.__game.state()), a seeded rng, the play library (shared/tools/play/lib.mjs) and the human driver.
 */
export async function clicker(game, s, rng, lib, human) {
  const page = game.page;
  const did = [];
  const n = 1 + Math.floor(rng() * 4);
  const vp = page.viewportSize();
  const N = s.options?.size ?? SIZE;
  for (let i = 0; i < n; i++) {
    const r = rng();
    try {
      if (r < 0.3) {
        // a tap on any point: an empty one, a stone, a ko or suicide point
        const p = await lib.screenOf(game, Math.floor(rng() * N * N));
        if (p) { await human.clickAt(p.x, p.y); did.push('tap a point'); }
      } else if (r < 0.42) {
        await human.clickAt(8 + rng() * (vp.width - 16), 8 + rng() * (vp.height - 16));
        did.push('tap anywhere');
      } else if (r < 0.56) {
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
  // then a legal move, so the game goes on: the solid player's (a random one would never end the game)
  const now = await lib.state(game);
  if (now.phase === 'you' && !now.overlay && now.legal.length) {
    const id = solid(lib.matchOf(now), rng);
    await lib.playMove(game, id, { human });
    did.push(`move ${id}`);
  }
  return did.join(', ');
}

/** Learner in the browser: presses 💡, reads the move from the toast ("💡 E5: …"), and plays it; the headless hint if no toast comes */
export async function learnerUI(game, s, rng, lib, human) {
  const page = game.page;
  await page.evaluate(() => { for (const el of document.querySelectorAll('#toast > div')) el.remove(); });
  let id = null;
  if (await lib.pressIfVisible(game, '#btn-hint', human)) {
    const text = await page.waitForFunction(() => [...document.querySelectorAll('#toast > div')].map((e) => e.textContent).find((t) => t.startsWith('💡')),
      null, { timeout: 20000, polling: 100 }).then((h) => h.jsonValue()).catch(() => null);
    const named = text?.match(/💡\s*([A-HJ-T]\d{1,2}|Pass|Done|Play on)\b/)?.[1];
    const ids = { Pass: 'pass', Done: 'done', 'Play on': 'resume' };
    const want = ids[named] ?? named;
    if (want && s.legal.includes(want)) id = want;
  }
  id ??= learner(lib.matchOf(s));
  await lib.playMove(game, id, { human });
  return id;
}

/**
 * The lessons walker's move (shared/tools/play/lessons.mjs): while a lesson waits, the glowing points are the moves it accepts
 * (tests/lessons.test.mjs checks it); with nothing glowing, it waits for Pass, or Done in the count, pressed through its button.
 */
export async function lessonMove(game) {
  const legal = await game.page.evaluate(() => window.__game.legal());
  const glow = new Set((await game.page.evaluate(() => window.__game.lesson()?.glow)) ?? []);
  const lit = legal.find((m) => m.at !== undefined && glow.has(m.at));
  if (lit) return lit.id;
  return (legal.find((m) => m.id === 'done') ?? legal.find((m) => m.id === 'pass') ?? legal[0]).id;
}

/**
 * The room test's player (shared/tools/play/room.mjs): Solid, and in the count it toggles a chain and toggles it back before it
 * agrees, so the marking's toggles and Done go through the room too (each page must show the same marking after each).
 */
export function roomMove(match, rng = Math.random) {
  const st = match.state;
  if (st.phase !== 'mark') return solid(match, rng);
  const mine = [];
  for (let k = match.records.length - 1; k >= 0; k--) {
    const r = match.records[k];
    if (r.pass) break;
    if (r.mark && r.side === st.turn) mine.push(r);
  }
  if (mine.length >= 2) return 'done';
  const marks = match.legal().filter((m) => m.mark);
  if (!marks.length) return 'done';
  if (mine.length === 1) return marks.find((m) => mine[0].mark.points.includes(m.at))?.id ?? 'done';
  return marks[0].id;
}

/** Strategies that act on the page themselves (the rest are pure, and the runner plays their move) */
export const UI = { clicker, learner: learnerUI };

export { nameOf };
