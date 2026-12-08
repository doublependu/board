// The Go bot: Monte Carlo tree search (shared/src/bots/mcts.js) over bot/engine.js's board and playouts, with the strength of a
// level (src/skill.js), passing at the end, and the marking of dead stones. Requests are { options, seed, moves, elo } (shared/API.md):
//
//   choose   the bot's move: a stone, a pass, or in the marking a toggle, 'done' or 'resume'      → { id, score, winrate, playouts, elo }
//            (its score is for the director: skill.js directorScore)
//   analyze  the position from the side to move's view                                             → { score, best, winrate, ownership }
//   hint     the best move (the top level's search)                                                → { best, score }
//   grade    every move scored by one search (the adaptive bot grades your move as best − chosen) → { ply, choices, best, scores }
//
// Scores are in winrate × 2000 from the side to move's view: (winrate − 0.5) × 2000, so 0 is even and ±1000 is certain. A move's
// loss in the grade is the winrate it gives away, × 2000 (src/skill.js's table is in these units).
//
// The ownership map (who ends up holding each point, over the playouts) decides when the bot passes (the board is settled, or the
// count already wins after your pass) and which stones it thinks are dead when the game is counted.
import { Match } from '@board/shared/game/match.js';
import { MCTS, pickByVisits } from '@board/shared/bots/mcts.js';
import { mulberry32, MIN_ELO, MAX_ELO } from '@board/shared/bots/strength.js';
import rules, { scoreOf } from '../rules.js';
import { estimateDead, areaMap, chains, colorOf, nameOf } from '../board.js';
import { fromState, game, isEye, legalAt, prior, selfAtari, tacticsOf } from '../engine.js';
import { goParams, hintPlayouts, gradePlayouts, directorScore, seatEdge } from '../skill.js';

const SAFETY = typeof process === 'undefined' ? 1 : 0; // a time limit only in the browser, as a safety net
const RAVE = 500;
// UCT's exploration constant (the shared default is 0.45): with RAVE and the priors steering the search, a small one reads the main
// lines deeper. Measured on 9×9 at 1500 playouts against 0.45: 0.1 wins 88%, 0.2 78%, 0.02 72%.
const C = 0.1;

export const toScore = (winrate) => Math.round((winrate - 0.5) * 2000);

export function matchOf(req) {
  return new Match(rules, { options: req.options || {}, seed: req.seed ?? 1, moves: req.moves || [] });
}

/** The points of the last two moves (−1 for a pass or none), for the playouts' "near the last move" */
function lastPoints(m) {
  const at = (k) => { const r = m.records[m.records.length - k]; return r && r.at !== undefined ? r.at : -1; };
  return [at(1), at(2)];
}

/**
 * One search from the match's position (the play phase): the root's moves are the rules' legal stones (superko is checked there)
 * that don't fill an eye of our own. Returns the search's result, the engine position, the root's children (each with its value:
 * the visits blended with RAVE, as the selection sees it) and the ownership map. `c` and `rave` override the search's constants (a
 * tuning tool's params: tools/tune.mjs).
 */
export function searchOf(m, playouts, seed, { timeMs = Infinity, state = m.state, c, rave = RAVE } = {}) {
  const st = state;
  const n = st.n;
  const [l1, l2] = state === m.state ? lastPoints(m) : [-1, -1];
  const pos = fromState(st, l1, l2);
  const color = st.turn + 1;
  const stones = rules.legal(st).filter((x) => x.at !== undefined && !x.mark);
  const root = stones.map((x) => pos.index(x.at)).filter((i) => !isEye(pos, i, color));
  if (!root.length) return { pos, children: [], ownership: null, playouts: 0, winrate: 0.5 };
  const g = game({ rootMoves: root, rootKey: pos });
  g.maxPlayout = n * n * 3;
  const mcts = new MCTS(g, { seed: seed >>> 0 || 1, rave, c: c ?? C });
  const r = mcts.search(pos, { playouts: Math.max(1, playouts), points: n * n, timeMs });
  // a child's visits count the prior's virtual playouts, but only once the search has tried it: counted for every child, a small
  // search (fewer playouts than moves) picks whichever move the prior seeded most, self-ataris (seeded with losses) included, ties
  // by move order. Measured on 9×9 against counting them for every child: 91% at 60 playouts, 66% at 400; against the search's own
  // visits alone: 72% at 60, 56% at 400.
  const children = (mcts.root.children ?? []).map((ch) => {
    const q = ch.N ? ch.W / ch.N : 0.5;
    const aq = ch.aN ? ch.aW / ch.aN : q;
    const beta = ch.aN / (ch.aN + ch.N + (ch.aN * ch.N) / rave + 1e-9);
    const tried = ch.N > prior(pos, ch.move)[0];
    return { move: ch.move, point: pos.point(ch.move), visits: tried ? ch.N : 0, winrate: q, value: (1 - beta) * q + beta * aq };
  }).sort((a, b) => b.visits - a.visits || b.value - a.value);
  return { pos, children, ownership: r.ownership, playouts: r.playouts, winrate: r.winrate, mcts };
}

/** The stones dead by an ownership map: every chain whose points the other colour mostly holds; and the chains it isn't sure of */
export function deadBy(state, ownership, { sure = 0.4 } = {}) {
  const dead = [], unsure = [];
  for (const c of chains(state.b, state.n)) {
    let sum = 0;
    for (const s of c.stones) sum += ownership[s];
    const mine = (c.color === 1 ? 1 : -1) * (sum / c.stones.length);
    if (mine < -sure) dead.push(...c.stones);
    else if (mine < sure) unsure.push(c);
  }
  return { dead: dead.sort((a, b) => a - b), unsure };
}

/**
 * The end of the game, from the count the marking would start with (the rules' own dead-stone estimate): 'pass' when passing gives
 * nothing away, a point to play when the game is decided but the borders aren't closed yet, or null to play the search's move.
 *   - the opponent just passed and the count already wins, with the borders closed or nearly: pass (it ends the game);
 *   - every point belongs to somebody (no neutral point left that we can play): pass, if the search expects the count's winner, or
 *     its move is pointless (inside an area that is settled either way);
 *   - the search sees the game decided: close the borders first (a neutral point, best by the search), rather than wander.
 */
export function endgame(m, s) {
  const st = m.state;
  if (st.mode === 'capture' || !s.ownership) return null;
  const n = st.n;
  const empties = st.b.reduce((a, c) => a + (c ? 0 : 1), 0);
  // early in the game nothing is settled: don't spend the count's playouts
  if (st.passes === 0 && empties > n * n * 0.45) return null;
  const dead = estimateDead(st.b, n, colorOf(st.turn));
  const owner = areaMap(st.b, n, dead);
  const wins = scoreOf(st, dead).winner === st.turn;
  const best = s.children[0];
  if (!best) return 'pass';
  const neutral = new Set();
  for (const c of s.children) if (owner[c.point] === 0) neutral.add(c.point);
  // after your pass, a count that already wins ends the game: once the borders are (nearly) closed
  if (st.passes === 1 && wins && neutral.size <= Math.max(2, n * n * 0.08)) return 'pass';
  if (!neutral.size) {
    const firm = (p) => Math.abs(s.ownership[p]) >= 0.85;
    const x = best.point % n, y = Math.floor(best.point / n);
    const around = [best.point, x > 0 ? best.point - 1 : -1, x < n - 1 ? best.point + 1 : -1, y > 0 ? best.point - n : -1, y < n - 1 ? best.point + n : -1].filter((p) => p >= 0);
    return (best.winrate > 0.5) === wins || around.every(firm) ? 'pass' : null;
  }
  if ((best.winrate > 0.85 || best.winrate < 0.15) && !neutral.has(best.point)) {
    const pos = s.pos, color = st.turn + 1;
    const fill = s.children.filter((c) => neutral.has(c.point) && !selfAtari(pos, c.move, color)).sort((a, b) => b.value - a.value)[0];
    if (fill) return nameOf(fill.point, n);
  }
  return null;
}

/** The marking (the phase after two passes): agree ('done'), toggle a chain the bot sees otherwise, or play on ('resume') */
export function markMove(m, playouts, seed) {
  const st = m.state;
  // twice played out and still disputed (a seki the estimate can't read, or a player who insists): accept, so the game ends
  if (resumesOf(m) >= 2) return 'done';
  const s = searchOf(m, playouts, seed, { state: { ...st, phase: 'play', passes: 0, dead: [] } });
  if (!s.ownership) return 'done';
  const { unsure } = deadBy(st, s.ownership);
  const mine = new Set(deadBy(st, s.ownership).dead);
  const theirs = new Set(st.dead);
  const unsureSet = new Set(unsure.flatMap((c) => c.stones));
  const diffs = chains(st.b, st.n).filter((c) => !unsureSet.has(c.stones[0]) && mine.has(c.stones[0]) !== theirs.has(c.stones[0]));
  if (!diffs.length) return 'done';
  // the chains the bot has already toggled in this marking: if one of them is back, the marking is contested: play it out
  const toggled = new Set();
  for (let k = m.records.length - 1; k >= 0; k--) {
    const r = m.records[k];
    if (r.pass) break;
    if (r.mark && r.side === st.turn) for (const p of r.mark.points) toggled.add(p);
  }
  if (diffs.some((c) => c.stones.some((p) => toggled.has(p)))) return 'resume';
  return `mark:${nameOf(diffs[0].stones[0], st.n)}`;
}

const resumesOf = (m) => m.ids.reduce((k, id) => k + (id === 'resume'), 0);

/**
 * After a disputed count (Play on), the side that called stones dead must capture them: the liberties of the other side's chains
 * this search reads as dead, where a stone isn't its own eye or a self-atari (unless it captures). Best by the search's value.
 */
function prove(m, s) {
  const st = m.state;
  if (!resumesOf(m) || !s.ownership) return null;
  const color = st.turn + 1;
  const { dead } = deadBy(st, s.ownership);
  const theirs = new Set(dead.filter((p) => st.b[p] && st.b[p] !== color));
  if (!theirs.size) return null;
  const pos = fromState(st);
  const targets = new Set();
  for (const c of chains(st.b, st.n)) if (theirs.has(c.stones[0])) for (const l of c.libs) targets.add(l);
  const value = new Map(s.children.map((c) => [c.point, c.value]));
  let best = null;
  for (const mv of m.legal()) {
    if (mv.at === undefined || mv.mark || !targets.has(mv.at)) continue;
    const i = pos.index(mv.at);
    if (isEye(pos, i, color) || (!mv.captures?.length && selfAtari(pos, i, color))) continue;
    const v = (mv.captures?.length ? 10 : 0) + (value.get(mv.at) ?? 0);
    if (!best || v > best.v) best = { v, id: mv.id };
  }
  return best?.id ?? null;
}

/**
 * A beginner's slip: a random sensible stone (not filling an own eye; a capture now and then; mostly not self-atari). With `care` below
 * 1 (the very bottom of the scale), some slips are any stone that doesn't fill an own eye: weaker than the Novice strategy, which
 * always takes a free capture.
 */
function slip(m, rng, care = 1) {
  const st = m.state;
  const pos = fromState(st);
  const color = st.turn + 1;
  const stones = m.legal().filter((x) => x.at !== undefined && !x.mark && !isEye(pos, pos.index(x.at), color));
  if (!stones.length) return null;
  if (rng() >= care) return stones[Math.floor(rng() * stones.length)].id;
  const caps = stones.filter((x) => x.captures?.length);
  if (caps.length && rng() < 0.5) return caps[Math.floor(rng() * caps.length)].id;
  for (let k = 0; k < 8; k++) {
    const x = stones[Math.floor(rng() * stones.length)];
    if (!selfAtari(pos, pos.index(x.at), color) || rng() < 0.15) return x.id;
  }
  return stones[Math.floor(rng() * stones.length)].id;
}

export function createBrain() {
  const brain = {
    choose(req) {
      const m = matchOf(req);
      const st = m.state;
      // the seat with the edge (White below about 1800, for komi; Black from about 2000: skill.js seatEdge) is played that much below
      // the level and the other seat that much above it, as far as the scale has room both ways. `edge: false` plays the level itself
      // (tools/sim.mjs, calibrate.mjs)
      const asked = req.elo ?? 1200;
      const e = req.edge === false ? 0 : seatEdge(asked);
      const edge = Math.sign(e) * Math.min(Math.abs(e), Math.max(0, MAX_ELO - asked), Math.max(0, asked - MIN_ELO));
      const p = req.params ?? goParams(asked + (st.turn === 0 ? edge : -edge), st.n); // params: a tuning tool’s own levels
      const seed = ((req.seed ?? 1) ^ Math.imul(m.ply + 1, 2654435761)) >>> 0;
      const rng = mulberry32(seed);
      if (m.over) return { id: null, score: 0, elo: p.elo };
      if (st.phase === 'mark') return { id: markMove(m, Math.min(hintPlayouts(st.n), Math.max(800, p.playouts)), seed), score: 0, elo: p.elo };
      if (p.oversight > 0 && rng() < p.oversight) {
        const id = slip(m, rng, p.care ?? 1);
        if (id) return { id, score: 0, elo: p.elo, oversight: true, playouts: 0 };
      }
      const s = searchOf(m, p.playouts, seed, { timeMs: SAFETY ? p.timeMs : Infinity, c: p.c, rave: p.rave });
      if (!s.children.length) return { id: prove(m, s) ?? 'pass', score: 0, elo: p.elo, playouts: 0 };
      const best = s.children[0];
      let end = endgame(m, s);
      if (end === 'pass') end = prove(m, s) ?? end;
      if (end) return { id: end, score: directorScore(best.winrate), winrate: best.winrate, elo: p.elo, playouts: s.playouts };
      let move = best.move;
      if (p.temperature > 0) move = pickByVisits(s.children.map((c) => ({ move: c.move, visits: c.visits })), p.temperature, rng);
      const ch = s.children.find((c) => c.move === move) ?? best;
      return { id: nameOf(ch.point, st.n), score: directorScore(best.winrate), winrate: best.winrate, elo: p.elo, playouts: s.playouts };
    },

    analyze(req) {
      const m = matchOf(req);
      const st = m.state;
      if (m.over || st.phase !== 'play') return { score: 0, best: st.phase === 'mark' ? 'done' : null, winrate: 0.5 };
      const s = searchOf(m, req.playouts ?? hintPlayouts(st.n), (req.seed ?? 1) + m.ply * 7919, { timeMs: SAFETY ? 4000 : Infinity });
      if (!s.children.length) return { score: 0, best: 'pass', winrate: 0.5, ownership: null };
      const best = s.children[0];
      const end = endgame(m, s);
      return { score: toScore(best.winrate), best: end ?? nameOf(best.point, st.n), winrate: best.winrate, ownership: s.ownership ? Array.from(s.ownership, (x) => Math.round(x * 100) / 100) : null };
    },

    hint(req) {
      const m = matchOf(req);
      if (m.state.phase === 'mark') return { best: markMove(m, hintPlayouts(m.state.n), req.seed ?? 1), score: 0 };
      const r = brain.analyze(req);
      return { best: r.best, score: r.score };
    },

    /**
     * Every move of the position scored by one search, from the side to move's view: the controller looks up the move the player then
     * makes, and its loss is best − chosen. A stone's score is its value in the search (visits blended with RAVE, as the selection sees
     * it), so rarely visited moves are scored too. A pass is scored as the best move when the bot would pass there itself, else as
     * the worst stone. The marking isn't graded.
     */
    grade(req) {
      const m = matchOf(req);
      const st = m.state;
      const ply = m.ply;
      const legal = m.over ? [] : m.legal();
      if (st.phase !== 'play' || legal.length < 2) return { ply, choices: Math.min(1, legal.length), best: 0, scores: {} };
      const s = searchOf(m, req.playouts ?? gradePlayouts(st.n), (req.seed ?? 1) + ply * 7919, { timeMs: SAFETY ? 3000 : Infinity });
      const scores = {};
      if (!s.children.length) return { ply, choices: 1, best: 0, scores: { pass: 0 } };
      let best = -Infinity, worst = Infinity;
      for (const c of s.children) {
        const v = toScore(c.value);
        scores[nameOf(c.point, st.n)] = v;
        best = Math.max(best, v);
        worst = Math.min(worst, v);
      }
      // an own eye filled: the worst there is
      for (const x of legal) if (x.at !== undefined && scores[x.id] === undefined) scores[x.id] = worst;
      scores.pass = endgame(m, s) === 'pass' ? best : worst;
      return { ply, choices: legal.length, best, scores };
    },

    handle(type, payload) {
      if (type === 'choose') return brain.choose(payload);
      if (type === 'analyze') return brain.analyze(payload);
      if (type === 'hint') return brain.hint(payload);
      if (type === 'grade') return brain.grade(payload);
      throw new Error('unknown request ' + type);
    }
  };
  return brain;
}

export { legalAt, tacticsOf };
