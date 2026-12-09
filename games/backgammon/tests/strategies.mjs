// The four test strategies for Backgammon (ai/plan_0.md, "Checks"), written apart from the bot so that a bot's weakness can't hide:
//
//   novice   a random legal play, but a hit when there is one (a free capture); never doubles, always takes
//   solid    a heuristic of its own: make points (home board and bar point first), hit, keep blots out of direct range, bring the back
//            checkers up, bear off the most; doubles in a race 10% or more ahead, takes unless 12% or more behind in a race
//   learner  follows the hint: headless, the bot's own hint (what 💡 shows); in the browser, it presses 💡 and plays the move named
//            in the toast
//   clicker  UI only: random taps, drags, pinches, zooms and orbits, illegal ones included, then a legal move so the game goes on
//
// A pure strategy is (match, rng?) → move id, over shared/src/game/match.js's Match with this game's rules: balance.mjs plays them
// headless, and the shared play runner (shared/tools/play/run.mjs) through the real interface.
import rules, { posOf, genPlays, playId, pips, contact, W } from '../src/rules.js';
import { createBrain } from '../src/bot/brain.js';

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
    take: () => { const l = lead(); return l === null || l > -0.12; }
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
