// The Backgammon bot: the shared expectimax (1 ply over its own plays, 2 plies over the 21 rolls at the top level) with the neural
// evaluation (net.js, trained by self-play: tools/train.mjs) or the hand-written one (eval.js), the doubling cube from the chances
// the evaluation gives, and the four requests every brain answers (shared/API.md, "The bot"). Scores are in millipoints: a thousandth of a point at a cube of 1, from the side to move's
// view (the adaptive bot's director reads them through def.skill.evalScale).
import { Match } from '@board/shared/game/match.js';
import { best as expectimax, ROLLS } from '@board/shared/bots/expectimax.js';
import { mulberry32 } from '@board/shared/bots/strength.js';
import rules, { genPlays, playId, posOf, canDouble, contact, W } from '../rules.js';
import { probs, equityOf, over, POS_LEN } from './eval.js';
import { Net } from './net.js';
import { WEIGHTS } from './weights.js';
import { bgParams, HINT } from '../skill.js';

let net = null;
/** The network's chances for `me` with `on` to roll next: it reads positions where the other side rolls next, so turn it round */
function netProbs(pos, me, on) {
  net ??= Net.unpack(WEIGHTS);
  if (on !== me) return net.probs(pos, me);
  const o = net.probs(pos, me ^ 1);
  return { p: 1 - o.p, gw: o.gl, gl: o.gw };
}

/** The bot's position: posOf's 52 numbers and the side to roll next */
export function botPos(state) {
  const p = new Int8Array(POS_LEN);
  p.set(posOf(state));
  p[W * 2] = state.turn;
  return p;
}

/** The chances for `me` with `on` to roll next, by an evaluation: 'net' (the network), 'full' (hand-written) or 'pips' */
const probsBy = (level) => (level === 'net' ? netProbs : (pos, me, on) => probs(pos, me, on, level));

const games = new Map();
/** The expectimax game over bot positions, with an evaluation: 'net', 'full', or 'pips' (cached) */
export function gameFor(level = 'net') {
  if (games.has(level)) return games.get(level);
  const P = probsBy(level);
  const g = {
    plays(pos, roll) {
      const s = pos[W * 2];
      return genPlays(pos, s, roll[0], roll[1]).map((pl) => {
        const q = pl.pos;
        q[W * 2] = s ^ 1;
        return { id: playId(pl.steps), pos: q, steps: pl.steps };
      });
    },
    evaluate: (pos, side) => equityOf(P(pos, side, pos[W * 2])),
    probs: P,
    over
  };
  games.set(level, g);
  return g;
}
const FULL = gameFor('net');

/** Chances for `side` before it rolls: the average over the 21 rolls of its best play's chances (1 ply) */
export function rollProbs(pos, side, game = FULL) {
  let p = 0, gw = 0, gl = 0;
  for (const r of ROLLS) {
    const plays = game.plays(pos, r.dice);
    let pr;
    if (!plays.length) {
      const q = pos.slice();
      q[W * 2] = side ^ 1;
      pr = game.probs(q, side, side ^ 1);
    } else {
      let bestE = -Infinity;
      for (const pl of plays) {
        const end = over(pl.pos);
        const x = end !== null ? { p: (side === 0 ? end : -end) > 0 ? 1 : 0, gw: Math.abs(end) > 1 ? 1 : 0, gl: Math.abs(end) > 1 ? 1 : 0 } : game.probs(pl.pos, side, side ^ 1);
        const e = equityOf(x);
        if (e > bestE) { bestE = e; pr = x; }
      }
    }
    p += r.p * pr.p;
    gw += r.p * pr.p * pr.gw;
    gl += r.p * (1 - pr.p) * pr.gl;
  }
  return { p, gw: p > 0 ? gw / p : 0, gl: p < 1 ? gl / (1 - p) : 0 };
}

/**
 * The take point for money play (Janowski): the least winning chance a taker needs, from its own average win W and loss L (a gammon
 * counts 2) and the cube's efficiency x (how much owning it is worth: 0 a dead cube, 1 a perfect one). Gammonless, 25% with a dead
 * cube, 20% with a perfect one, about 21.5% at x = 0.68; with gammons against the taker, more. `ch`: the taker's chances.
 */
export function takePoint(ch, x = CUBE_X) {
  const W = 1 + ch.gw, L = 1 + ch.gl;
  return (L - 0.5) / (W + L + 0.5 * x);
}
const CUBE_X = 0.68;
const WINDOW = 0.09; // a double comes once the taker is within this much of its take point (gammonless: from about 69%)

/** `ch` seen from the other side */
const flip = (ch) => ({ p: 1 - ch.p, gw: ch.gl, gl: ch.gw });

/**
 * The cube, for the side about to roll: double once the other side's chances come within WINDOW of its take point (the market is
 * about to be lost), but not when too good to double (the other side would drop, and playing on for a gammon is worth more than the
 * point). `jitter` moves the line (the lower levels' misjudgement). Before this, a fixed 68% line and a take at a cubeless equity of
 * −0.52 met exactly once gammons were counted: every double was a drop.
 */
export function wantsDouble(ch, { jitter = 0 } = {}) {
  const them = flip(ch);
  const tp = takePoint(them);
  if (them.p < tp && equityOf(ch) >= 1.0) return false; // too good: play on for the gammon
  return them.p - jitter <= tp + WINDOW;
}

/** Take a double when the taker's chances reach its take point (about 21.5% gammonless; more against gammons) */
export function wantsTake(ch, { jitter = 0 } = {}) {
  return ch.p + jitter >= takePoint(ch);
}

const matchOf = (req) => new Match(rules, { options: req.options || {}, seed: req.seed ?? 1, moves: req.moves || [] });
const mp = (e) => Math.round(e * 1000);

/** Every play for the dice in hand, scored for the side to move (1 ply), best first */
function scorePlays(pos, dice, side, game = FULL) {
  return game.plays(pos, dice).map((pl) => {
    const end = over(pl.pos);
    return { id: pl.id, pos: pl.pos, equity: end !== null ? (side === 0 ? end : -end) : game.evaluate(pl.pos, side) };
  }).sort((a, b) => b.equity - a.equity);
}

export function createBrain() {
  /** The move for the position at a strength (params from skill.js) */
  function decide(m, params, rng) {
    const st = m.state;
    const side = st.turn;
    const pos = botPos(st);
    const legal = m.legal();
    if (!legal.length) return { id: null, score: 0 };
    if (st.phase === 'roll') {
      const roll = legal.find((x) => x.kind === 'roll');
      if (!canDouble(st) || params.cube === false) return { id: roll.id, score: mp(equityOf(rollProbs(pos, side))) };
      const ch = rollProbs(pos, side);
      const jitter = params.cubeNoise ? (rng() * 2 - 1) * params.cubeNoise : 0;
      return { id: wantsDouble(ch, { jitter }) ? 'double' : roll.id, score: mp(equityOf(ch)) };
    }
    if (st.phase === 'doubled') {
      // the doubler rolls next: my chances are the other side of its
      const q = pos.slice();
      q[W * 2] = side ^ 1;
      const theirs = rollProbs(q, side ^ 1);
      const mine = { p: 1 - theirs.p, gw: theirs.gl, gl: theirs.gw };
      const jitter = params.cubeNoise ? (rng() * 2 - 1) * params.cubeNoise : 0;
      return { id: wantsTake(mine, { jitter }) ? 'take' : 'drop', score: mp(equityOf(mine)) };
    }
    // a play: the evaluation at this level, plies 1 or 2, the noise, and now and then an oversight (a random play)
    const game = gameFor(params.level ?? 'net');
    const r = expectimax(game, pos, st.dice, side, { plies: params.plies, filter: params.filter, noise: params.noise, rng });
    let id = r.id, oversight = false;
    if (params.oversight > 0 && r.scored.length > 1 && rng() < params.oversight) {
      id = r.scored[Math.floor(rng() * r.scored.length)].id;
      oversight = id !== r.id;
    }
    const chosen = r.scored.find((x) => x.id === id);
    return { id: legal.find((x) => x.id === id)?.id ?? legal[0].id, score: mp(chosen?.equity ?? r.equity), oversight };
  }

  const api = {
    choose(req) {
      const m = matchOf(req);
      const params = req.params ?? bgParams(req.elo ?? 1200);
      const rng = mulberry32(((req.seed ?? 1) ^ (m.ply * 2654435761)) >>> 0);
      const r = decide(m, params, rng);
      // The director resigns for the bot after four of its moves below −1000 cp (skill.js directorCp: about −1.22 points). A
      // resignation concedes what the game would count now (rules.kindNow: a gammon or a backgammon until a checker is off), so the bot
      // only goes that low where that costs nothing: a race it can't win with a checker already off, a single. Elsewhere it plays on
      // (it resigned 40 of the Learner's 200 games in balance, once for 12 points, a backgammon at a cube of 4).
      const st = m.state;
      const score = r.score < -1200 && !(st.off[st.turn] > 0 && !contact(posOf(st))) ? -1200 : r.score;
      return { ...r, score, depth: params.plies, nodes: 0, elo: params.elo };
    },
    analyze(req) {
      const m = matchOf(req);
      const r = decide(m, HINT, () => 0.5);
      return { score: r.score, best: r.id, depth: HINT.plies };
    },
    hint(req) {
      const m = matchOf(req);
      const r = decide(m, HINT, () => 0.5);
      return { best: r.id, score: r.score };
    },
    /** Every play scored at 1 ply (the adaptive bot's grade of your move); the cube's choices aren't graded (choices: 1) */
    grade(req) {
      const m = matchOf(req);
      const st = m.state;
      const legal = m.legal();
      if (st.phase !== 'move' || !legal.length) {
        const e = st.phase === 'move' ? 0 : mp(equityOf(rollProbs(botPos(st), st.turn)));
        return { ply: m.ply, choices: 1, best: e, scores: Object.fromEntries(legal.map((x) => [x.id, e])) };
      }
      const scored = scorePlays(botPos(st), st.dice, st.turn);
      const scores = {};
      for (const s of scored) scores[s.id] = mp(s.equity);
      return { ply: m.ply, choices: scored.length, best: scored.length ? mp(scored[0].equity) : 0, scores };
    },
    handle(type, payload) {
      if (!api[type]) throw new Error(`unknown request ${type}`);
      return api[type](payload);
    }
  };
  return api;
}
