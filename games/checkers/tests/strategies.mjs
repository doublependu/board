// The four test strategies for Checkers (ai/plan_0.md, "Checks"), written apart from the bot so that a bot's weakness can't hide:
//
//   novice   a random legal move, but a free capture when there is one (captures are forced in checkers, so: a capture nothing
//            takes back, if any)
//   solid    a heuristic of its own: take the most men, don't leave a man en prise, keep the back row, advance through the centre
//   learner  follows the hint: headless, the bot's own hint (what 💡 shows); in the browser, it presses 💡 and plays the move named in
//            the toast
//   clicker  UI only: random taps, drags, pinches, zooms and orbits, illegal moves included, then a legal move so the game goes on
//
// A pure strategy is (match, rng?) → move id, over shared/src/game/match.js's Match with this game's rules: balance.mjs plays them
// headless, and the shared play runner (shared/tools/play/run.mjs) through the real interface. The runner reads `rules` to rebuild
// the match from window.__game.state(), and `UI` for the strategies that act on the page themselves.
import rules, { generate, apply, rowOf, colOf, popcount } from '../src/rules.js';
import { createBrain } from '../src/bot/brain.js';

export { rules };

const MAN = 100, KING = 150;

/** What a move takes: men 100, kings 150 */
function gain(state, m) {
  let g = 0;
  for (const c of m.caps) g += (state.k >>> c) & 1 ? KING : MAN;
  return g;
}

/** After the move: the most the opponent can take at once in reply (0 if nothing) */
function exposure(state, m) {
  const side = state.turn;
  const [b0, b1, k] = apply(state.b[0], state.b[1], state.k, side, m);
  let worst = 0;
  for (const r of generate(b0, b1, k, side ^ 1)) {
    let g = 0;
    for (const c of r.caps) g += (k >>> c) & 1 ? KING : MAN;
    worst = Math.max(worst, g);
  }
  return worst;
}

const pick = (list, rng) => list[Math.floor(rng() * list.length)];

/** Novice: a random legal move; when it can capture, a capture that isn't taken back, if one exists */
export function novice(match, rng = Math.random) {
  const moves = match.legal();
  if (!moves.length) return null;
  const captures = moves.filter((m) => m.caps.length);
  if (captures.length) {
    const free = captures.filter((m) => exposure(match.state, m) === 0);
    return pick(free.length ? free : captures, rng).id;
  }
  return pick(moves, rng).id;
}

/** Solid: its own one-ply heuristic with a look at the reply */
export function solid(match, rng = Math.random) {
  const state = match.state;
  const side = state.turn;
  const moves = match.legal();
  if (!moves.length) return null;
  const own = state.b[side];
  const men = popcount(own & ~state.k);
  const backRow = side === 0 ? 0 : 7;
  let best = null;
  for (const m of moves) {
    const from = m.squares[0], to = m.squares[m.squares.length - 1];
    let s = gain(state, m) - exposure(state, m) * 1.1;
    if (m.crown) s += 70;
    if (!m.king) {
      // keep the back row while there's a game to play (it stops the other side crowning)
      if (rowOf(from) === backRow && men > 4) s -= 25;
      // advance, through the centre
      const adv = side === 0 ? rowOf(to) - rowOf(from) : rowOf(from) - rowOf(to);
      s += adv * 4;
      const c = colOf(to), r = rowOf(to);
      if (c >= 2 && c <= 5 && r >= 2 && r <= 5) s += 8;
      if (c === 0 || c === 7) s -= 3;
    } else {
      // kings head for the middle of the board
      const c = colOf(to), r = rowOf(to);
      s += 6 - (Math.abs(3.5 - c) + Math.abs(3.5 - r));
    }
    s += rng() * 2; // breaks ties
    if (!best || s > best.s) best = { s, id: m.id };
  }
  return best.id;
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

/** A random point on the 8×8 board */
const anyPoint = (rng) => Math.floor(rng() * 64);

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
  for (let i = 0; i < n; i++) {
    const r = rng();
    try {
      if (r < 0.25) {
        // a tap on any square: an empty one, the other side's piece, one of yours that can't move
        const p = await lib.screenOf(game, anyPoint(rng));
        if (p) { await human.clickAt(p.x, p.y); did.push('tap a square'); }
      } else if (r < 0.4) {
        // a drag from one of your pieces to a random square (illegal more often than not)
        const legal = await page.evaluate(() => window.__game.legal());
        if (legal.length) {
          const from = pick(legal, rng).path[0];
          await human.drag(from, anyPoint(rng));
          did.push('drag to a random square');
        }
      } else if (r < 0.5) {
        // a tap somewhere on the screen, off the board too
        await human.clickAt(8 + rng() * (vp.width - 16), 8 + rng() * (vp.height - 16));
        did.push('tap anywhere');
      } else if (r < 0.62) {
        await human.pinch(0.6 + rng() * 0.9);
        did.push('pinch');
      } else if (r < 0.74) {
        await human.orbit((rng() - 0.5) * 300, (rng() - 0.5) * 160);
        did.push('orbit');
      } else if (r < 0.82) {
        // pick a piece up and put it back down
        const legal = await page.evaluate(() => window.__game.legal());
        if (legal.length) {
          const p = await lib.screenOf(game, pick(legal, rng).path[0]);
          await human.clickAt(p.x, p.y);
          await page.waitForTimeout(150 + rng() * 300);
          await human.clickAt(p.x, p.y);
          did.push('pick up and put back');
        }
      } else if (r < 0.9) {
        await lib.pressIfVisible(game, '#btn-view', human);
        did.push('reset view');
      } else if (r < 0.96) {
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
  // then a legal move, so the game goes on (Pip or a menu may be in the way: the runner deals with those next turn)
  const now = await lib.state(game);
  if (now.phase === 'you' && !now.overlay && now.legal.length) {
    const id = pick(now.legal, rng);
    await lib.playMove(game, id, { human, drag: rng() < 0.3 });
    did.push(`move ${id}`);
  }
  return did.join(', ');
}

/**
 * Learner in the browser: presses 💡, reads the move from the toast ("💡 11-15: …"), and plays it; the headless hint if no toast
 * comes. Returns the move id played.
 */
export async function learnerUI(game, s, rng, lib, human) {
  const page = game.page;
  await page.evaluate(() => { for (const el of document.querySelectorAll('#toast > div')) el.remove(); });
  let id = null;
  if (await lib.pressIfVisible(game, '#btn-hint', human)) {
    const text = await page.waitForFunction(() => [...document.querySelectorAll('#toast > div')].map((e) => e.textContent).find((t) => t.startsWith('💡')),
      null, { timeout: 15000, polling: 100 }).then((h) => h.jsonValue()).catch(() => null);
    const named = text?.match(/💡\s*([0-9]+(?:[-x][0-9]+)+)/)?.[1];
    if (named && s.legal.includes(named)) id = named;
  }
  id ??= learner(lib.matchOf(s));
  await lib.playMove(game, id, { human, drag: rng() < 0.2 });
  return id;
}

/** Strategies that act on the page themselves (the rest are pure, and the runner plays their move) */
export const UI = { clicker, learner: learnerUI };
