// The four test strategies for Xiangqi (ai/plan_0.md, "Checks"), written apart from the bot so that a bot's weakness can't hide:
//
//   novice   a random legal move, but a free capture when there is one (a capture nothing takes back), and a mate in one
//   solid    a heuristic of its own, one ply with a look at the reply: mate in one, win material, don't hang a piece, develop the
//            chariots, horses and cannons, keep the advisors and elephants home, push soldiers over the river, and don't let the other
//            side mate in one
//   learner  follows the hint: headless, the bot's own hint (what 💡 shows); in the browser, it presses 💡 and plays the move named in
//            the toast
//   clicker  UI only: random taps, drags, pinches, zooms and orbits, illegal moves included, then a legal move so the game goes on
//
// A pure strategy is (match, rng?) → move id, over shared/src/game/match.js's Match with this game's rules: balance.mjs plays them
// headless, and the shared play runner (shared/tools/play/run.mjs) through the real interface. The runner reads `rules` to rebuild
// the match from window.__game.state(), and `UI` for the strategies that act on the page themselves.
import rules from '../src/rules.js';
import { decode, legalMoves, generate, isLegal, inCheck, xOf, yOf, GENERAL, ADVISOR, ELEPHANT, HORSE, CHARIOT, CANNON, SOLDIER } from '../src/core.js';
import { createBrain } from '../src/bot/brain.js';

export { rules };

// what solid counts pieces as (its own scale, not the bot's)
const WORTH = [0, 0, 2, 2, 4, 9, 4.5, 1];
const worthAt = (c, y) => ((c & 7) === SOLDIER && (c >> 3 === 0 ? y >= 5 : y <= 4) ? 2 : WORTH[c & 7]);

/** Plays m on b in place; returns the undo */
function make(b, m) {
  const from = m >> 7, to = m & 127, piece = b[from], cap = b[to];
  b[to] = piece; b[from] = 0;
  return () => { b[from] = piece; b[to] = cap; };
}

/** After the move: the most the other side wins at once (a capture, less the capturer when it can be taken back) */
function exposure(b, side, m) {
  const undo = make(b, m);
  let worst = 0;
  const opp = side ^ 1;
  for (const r of generate(b, opp, [], true)) {
    if (!isLegal(b, opp, r)) continue;
    const q = r & 127, f = r >> 7, victim = b[q], attacker = b[f];
    if ((victim & 7) === GENERAL) continue;
    let g = worthAt(victim, yOf(q));
    if (g <= worst) continue;
    b[q] = attacker; b[f] = 0;
    let back = false;
    for (const s of generate(b, side, [], true)) if ((s & 127) === q && isLegal(b, side, s)) { back = true; break; }
    b[f] = attacker; b[q] = victim;
    if (back) g -= worthAt(attacker, yOf(q));
    worst = Math.max(worst, g);
  }
  undo();
  return worst;
}

/** Whether `side` (to move on b) has a move that mates */
function mateInOne(b, side) {
  for (const m of legalMoves(b, side)) {
    const undo = make(b, m);
    const mate = inCheck(b, side ^ 1) && !legalMoves(b, side ^ 1).length;
    undo();
    if (mate) return m;
  }
  return null;
}

/** Whether the move leaves the other side without a legal move (mate, or a win by stalemate) */
function wins(b, side, m) {
  const undo = make(b, m);
  const none = !legalMoves(b, side ^ 1).length;
  undo();
  return none;
}

const pick = (list, rng) => list[Math.floor(rng() * list.length)];
const plain = (mv) => (mv.from << 7) | mv.to;

/** Novice: a random legal move; a mate in one when it sees one; when it can capture, a capture that isn't taken back, if one exists */
export function novice(match, rng = Math.random) {
  const moves = match.legal();
  if (!moves.length) return null;
  const b = decode(match.state.b), side = match.state.turn;
  const win = moves.find((m) => wins(b, side, plain(m)));
  if (win) return win.id;
  const free = moves.filter((m) => m.captured && m.captured.type !== GENERAL && exposure(b, side, plain(m)) === 0);
  if (free.length) return pick(free, rng).id;
  return pick(moves, rng).id;
}

/** Solid: its own one-ply heuristic with a look at the reply */
export function solid(match, rng = Math.random) {
  const moves = match.legal();
  if (!moves.length) return null;
  const b = decode(match.state.b), side = match.state.turn;
  const back = side === 0 ? 0 : 9;
  let best = null;
  for (const mv of moves) {
    const m = plain(mv);
    if (wins(b, side, m)) return mv.id;
    const piece = b[mv.from] & 7;
    const fy = yOf(mv.from), ty = yOf(mv.to), tx = xOf(mv.to);
    let s = mv.captured ? worthAt(b[mv.to], ty) * 1.0 : 0;
    s -= exposure(b, side, m) * 1.1;
    // don't let the other side mate next
    const undo = make(b, m);
    if (mateInOne(b, side ^ 1)) s -= 50;
    if (inCheck(b, side ^ 1)) s += 0.3;
    undo();
    const fwd = side === 0 ? ty - fy : fy - ty;
    if (piece === CHARIOT || piece === HORSE || piece === CANNON) {
      if (fy === back) s += 0.6; // develop: off the back rank
      if (piece === CANNON && tx === 4 && fy !== ty) s += 0.25; // the central cannon
      if (piece === HORSE && (tx === 0 || tx === 8)) s -= 0.2; // a horse on the edge
      s += fwd * 0.05;
    } else if (piece === SOLDIER) {
      const across = side === 0 ? ty >= 5 : ty <= 4;
      s += across ? 0.3 : 0.15;
      if (side === 0 ? ty >= 8 : ty <= 1) s -= 0.4; // the last ranks: a soldier there can only go sideways
    } else if (piece === ADVISOR || piece === ELEPHANT) {
      s -= 0.15; // keep them home unless there's a reason
    } else if (piece === GENERAL) {
      s -= 0.3;
    }
    s += rng() * 0.1; // breaks ties
    if (!best || s > best.s) best = { s, id: mv.id };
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

/** A random point of the 9×10 board */
const anyPoint = (rng) => Math.floor(rng() * 90);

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
        const p = await lib.screenOf(game, anyPoint(rng));
        if (p) { await human.clickAt(p.x, p.y); did.push('tap a point'); }
      } else if (r < 0.4) {
        const legal = await page.evaluate(() => window.__game.legal());
        if (legal.length) {
          await human.drag(pick(legal, rng).path[0], anyPoint(rng));
          did.push('drag to a random point');
        }
      } else if (r < 0.5) {
        await human.clickAt(8 + rng() * (vp.width - 16), 8 + rng() * (vp.height - 16));
        did.push('tap anywhere');
      } else if (r < 0.62) {
        await human.pinch(0.6 + rng() * 0.9);
        did.push('pinch');
      } else if (r < 0.74) {
        await human.orbit((rng() - 0.5) * 300, (rng() - 0.5) * 160);
        did.push('orbit');
      } else if (r < 0.82) {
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
  // then a legal move, so the game goes on: the view reset first, so a pinch can't have taken the move's points off the screen
  const now = await lib.state(game);
  if (now.phase === 'you' && !now.overlay && now.legal.length) {
    await lib.pressIfVisible(game, '#btn-view', human);
    await page.waitForTimeout(300);
    const id = pick(now.legal, rng);
    await lib.playMove(game, id, { human, drag: rng() < 0.3 });
    did.push(`move ${id}`);
  }
  return did.join(', ');
}

/**
 * Learner in the browser: presses 💡, reads the move from the toast ("💡 Cannon h2–e2: …"), and plays it; the headless hint if no
 * toast comes. Returns the move id played.
 */
export async function learnerUI(game, s, rng, lib, human) {
  const page = game.page;
  await page.evaluate(() => { for (const el of document.querySelectorAll('#toast > div')) el.remove(); });
  let id = null;
  if (await lib.pressIfVisible(game, '#btn-hint', human)) {
    const text = await page.waitForFunction(() => [...document.querySelectorAll('#toast > div')].map((e) => e.textContent).find((t) => t.startsWith('💡')),
      null, { timeout: 15000, polling: 100 }).then((h) => h.jsonValue()).catch(() => null);
    const named = text?.match(/([a-i][0-9])[–×]([a-i][0-9])/);
    if (named && s.legal.includes(named[1] + named[2])) id = named[1] + named[2];
  }
  id ??= learner(lib.matchOf(s));
  await lib.playMove(game, id, { human, drag: rng() < 0.2 });
  return id;
}

/** Strategies that act on the page themselves (the rest are pure, and the runner plays their move) */
export const UI = { clicker, learner: learnerUI };

// The viewports check (shared/tools/play/viewports.mjs): with a piece picked up, a tap that lands between points snaps to the nearest
// of its targets within 0.7 of a point's spacing (src/view.js floor), so points ~25 px apart on a small phone are still easy to hit
export const SNAP = true;
