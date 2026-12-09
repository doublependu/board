// The Backgammon bot: the shared expectimax (1 ply over its own plays, 2 plies over the 21 rolls at the top levels) with the
// hand-written evaluation (eval.js), the doubling cube from the chances that evaluation gives, and the four requests every brain
// answers (shared/API.md, "The bot"). Scores are in millipoints: a thousandth of a point at a cube of 1, from the side to move's
// view (the adaptive bot's director reads them through def.skill.evalScale).
import { Match } from '@board/shared/game/match.js';
import { best as expectimax, ROLLS } from '@board/shared/bots/expectimax.js';
import { mulberry32 } from '@board/shared/bots/strength.js';
import rules, { genPlays, playId, posOf, canDouble, W } from '../rules.js';
import { probs, equityOf, over, POS_LEN } from './eval.js';
import { bgParams, HINT } from '../skill.js';

/** The bot's position: posOf's 52 numbers and the side to roll next */
export function botPos(state) {
  const p = new Int8Array(POS_LEN);
  p.set(posOf(state));
  p[W * 2] = state.turn;
  return p;
}

/** The expectimax game over bot positions, with an evaluation level ('full', or 'pips' for the lowest levels) */
export function gameFor(level = 'full') {
  return {
    plays(pos, roll) {
      const s = pos[W * 2];
      return genPlays(pos, s, roll[0], roll[1]).map((pl) => {
        const q = pl.pos;
        q[W * 2] = s ^ 1;
        return { id: playId(pl.steps), pos: q, steps: pl.steps };
      });
    },
    evaluate: (pos, side) => equityOf(probs(pos, side, pos[W * 2], level)),
    over
  };
}
const FULL = gameFor('full');

/** Chances for `side` before it rolls: the average over the 21 rolls of its best play's chances (1 ply) */
export function rollProbs(pos, side, game = FULL) {
  let p = 0, gw = 0, gl = 0;
  for (const r of ROLLS) {
    const plays = game.plays(pos, r.dice);
    let pr;
    if (!plays.length) {
      const q = pos.slice();
      q[W * 2] = side ^ 1;
      pr = probs(q, side, side ^ 1);
    } else {
      let bestE = -Infinity;
      for (const pl of plays) {
        const end = over(pl.pos);
        const x = end !== null ? { p: (side === 0 ? end : -end) > 0 ? 1 : 0, gw: Math.abs(end) > 1 ? 1 : 0, gl: Math.abs(end) > 1 ? 1 : 0 } : probs(pl.pos, side, side ^ 1);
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
 * The cube, for the side about to roll: double when it wins about 68% or more (less in a long race, more against gammons) but isn't
 * too good to double (playing on for a gammon is worth more than the point the other side would drop). `jitter` moves the line
 * (the lower levels' misjudgement).
 */
export function wantsDouble(ch, { jitter = 0 } = {}) {
  const e = equityOf(ch);
  if (e >= 1.0) return false; // too good: play on for the gammon
  return ch.p + jitter >= 0.68 + ch.gl * 0.1 - ch.gw * 0.05;
}

/** Take a double when the taker's chances, at twice the stake, are worth more than dropping: about 25% or better */
export function wantsTake(ch, { jitter = 0 } = {}) {
  return 2 * equityOf(ch) + jitter * 2 > -1.04;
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
    const game = params.level === 'full' ? FULL : gameFor(params.level);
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
      return { ...r, depth: params.plies, nodes: 0, elo: params.elo };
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
