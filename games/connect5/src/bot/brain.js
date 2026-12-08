// The Connect 5 bot: the shared alpha-beta search over this game's engine (engine.js), with the threat search in front of it.
//
// choose, at any level: make five if it can; block a four (it never misses either); look for its own win by continuous fours (VCF,
// deeper at higher levels); then, at the lower levels, maybe miss your open three (the plausible mistake: it plays its own idea
// instead) or overlook the position (a random move near the stones); at the top, look for a win by continuous threats (VCT); then
// the search: the engine's best move at full strength, or the shared strength model's softened pick below it.
// The openings: the centre first; White answers next to it. In the Swap opening Black's three stones come from a short search that
// keeps the position even (so neither keeping nor swapping gains much); White's choice to swap is a move like any other.
//
// The requests are the shared brain's (shared/src/bots/brain.js): choose, analyze, hint and grade, each { options, seed, moves, … }.
import { AlphaBeta, clampScore, MATE } from '@board/shared/bots/alphabeta.js';
import { pickMove, mulberry32, MAX_ELO } from '@board/shared/bots/strength.js';
import { Match } from '@board/shared/game/match.js';
import rules, { nameOf, SWAP_PLY } from '../rules.js';
import { boardFrom, createEngine, vcf, vct, T, WIN, SWAP } from './engine.js';
import { connect5Params, seatEdge } from '../skill.js';

const NEIGHBOURS = [[1, 0], [0, 1], [-1, 0], [0, -1], [1, 1], [-1, 1], [-1, -1], [1, -1]];

export function stateOf(req) {
  return new Match(rules, { options: req.options || {}, seed: req.seed ?? 1, moves: req.moves || [] }).state;
}

/** In the Swap opening, before White's choice: Black places three stones (the side to move doesn't match the stone's colour) */
const inSwapOpening = (state) => state.swap && !state.swapped && state.ply < SWAP_PLY;

export function createBrain({ ttBits = 18 } = {}) {
  const engine = createEngine();
  const search = new AlphaBeta(engine, { ttBits, nullMove: false, lmr: false });
  let lastNoise = '';
  const idOf = (b, m) => ((m & 1023) === SWAP ? 'swap' : nameOf(b.n, b.p(m & 1023)));
  /** The transposition table holds noisy scores after a weak level's search: start afresh when the noise changes */
  const noise = (key) => { if (key !== lastNoise) { search.clear(); lastNoise = key; } };

  function result(id, extra = {}) { return { id, score: 0, depth: 0, nodes: 0, book: false, ...extra }; }

  /**
   * An opening move, or null: the centre, White's answer beside it, and Black's three stones in the Swap opening. elo: the level
   * placing them (the hint places them at full strength)
   */
  function opening(state, rng, elo) {
    const n = state.n, mid = (n >> 1) * n + (n >> 1);
    if (state.stones === 0) return nameOf(n, mid);
    const near = (p, list) => {
      const x0 = p % n, y0 = Math.floor(p / n);
      const out = [];
      for (const [dx, dy] of list) {
        const x = x0 + dx, y = y0 + dy;
        if (x >= 0 && y >= 0 && x < n && y < n && state.b[y * n + x] === '.') out.push(y * n + x);
      }
      return out;
    };
    if (state.stones === 1 && (state.ply === 1 || state.swap) && state.last >= 0) {
      // the second stone (White's, or Black's white stone in the Swap opening): beside the first, straight or diagonal
      const list = near(state.last, state.swap ? [...NEIGHBOURS, [2, 0], [2, 1], [1, 2], [0, 2]] : NEIGHBOURS);
      return list.length ? nameOf(n, list[Math.floor(rng() * list.length)]) : null;
    }
    if (inSwapOpening(state) && state.ply === 2) return balancedThird(state, rng, elo);
    return null;
  }

  /**
   * Black's third stone in the Swap opening: the one that leaves White least to gain from either choice. Below 1400 any stone near
   * the others; above, each judged by a search whose budget grows with the level (2500 nodes at 1400, 20000 at the top): a strong
   * player choosing as White reads the position well, and a shallow judge left it 80% of the games.
   */
  function balancedThird(state, rng, elo) {
    const b = boardFrom(state);
    const n = state.n;
    const cands = [];
    for (let p = 0; p < n * n; p++) {
      if (state.b[p] !== '.') continue;
      const x = p % n, y = Math.floor(p / n);
      let close = false;
      for (let q = 0; q < n * n && !close; q++) if (state.b[q] !== '.' && Math.max(Math.abs(q % n - x), Math.abs(Math.floor(q / n) - y)) <= 2) close = true;
      if (close) cands.push(p);
    }
    if (elo < 1400) return nameOf(n, cands[Math.floor(rng() * cands.length)]);
    const nodes = Math.round(2500 + (17500 * Math.min(1, (elo - 1400) / 1000)));
    noise('');
    const scored = [];
    for (const p of cands) {
      const q = b.q(p);
      b.make(q);
      b.rootPly = b.ply; b.rootOpts = { limit: 20 };
      const r = search.best(b, { maxNodes: nodes, timeMs: 300 + nodes / 20 });
      b.unmake(q);
      scored.push({ p, s: r.score }); // White's best, keeping or swapping
    }
    scored.sort((a, c) => a.s - c.s);
    const ok = scored.filter((x) => x.s <= scored[0].s + 25);
    return nameOf(n, ok[Math.floor(rng() * ok.length)].p);
  }

  /** The best "own idea" move when the bot misses your three: its strongest attacking point that doesn't defend */
  function ownIdea(b, rng) {
    const us = b.side;
    const list = b.candidates({ wide: true }).map((m) => m & 1023)
      .filter((q) => !b.hasDir(q, us ^ 1, 7 /* their four points */))
      .sort((x, y) => b.val[y * 2 + us] - b.val[x * 2 + us]);
    if (!list.length) return null;
    return list[Math.floor(rng() * Math.min(3, list.length))];
  }

  const brain = {
    search,
    choose(req) {
      const state = stateOf(req);
      // the bot gives the weaker seat the edge the other one has (skill.js seatEdge): White's in freestyle, Black's in the Swap
      // opening. `edge: false` (tools/sim.mjs) plays the level itself
      const asked = req.elo ?? 1200;
      // one seat plays above the level by the edge and the other below it, as far as there's room above: at the top (elo 2400) the
      // bot can't play stronger, so it doesn't play weaker in the other seat either (a strong player beat it in both seats)
      const edge = seatEdge(asked, state.swap);
      const fair = Math.sign(edge) * Math.min(Math.abs(edge), Math.max(0, MAX_ELO - asked));
      const p = connect5Params(req.edge === false ? asked : asked + (state.turn === 0 ? -1 : 1) * fair);
      const rng = mulberry32(((req.seed ?? 1) ^ Math.imul(state.ply + 1, 2654435761)) >>> 0);
      if (state.win || state.stones >= state.n * state.n) return result(null, { elo: p.elo });
      const book = opening(state, rng, p.elo);
      if (book) return result(book, { book: true, elo: p.elo });
      const b = boardFrom(state);
      const us = b.side, them = us ^ 1;
      // never miss a five or a four
      if (b.count(T.FIVE, us)) return result(idOf(b, b.firstOf(us, T.FIVE)), { score: 3000, elo: p.elo });
      if (b.count(T.FIVE, them)) return result(idOf(b, b.firstOf(them, T.FIVE)), { elo: p.elo, forced: true });
      if (p.vcf) {
        const q = vcf(b, p.vcf, { nodes: 1500 * p.vcf });
        if (q >= 0) return result(idOf(b, q), { score: 3000, vcf: true, elo: p.elo });
      }
      // the plausible mistake: your open three goes unnoticed
      if (b.count(T.W4, them) && b.four[us] === 0 && rng() >= p.seeThree) {
        const q = ownIdea(b, rng);
        if (q !== null) return result(idOf(b, q), { oversight: true, elo: p.elo });
      }
      if (p.oversight > 0 && rng() < p.oversight) {
        const list = b.candidates({ wide: true });
        const pool = list.slice(0, Math.max(4, Math.min(list.length, p.pool ?? 14)));
        return result(idOf(b, pool[Math.floor(rng() * pool.length)]), { oversight: true, elo: p.elo });
      }
      if (p.vct) {
        const q = vct(b, p.vct, { nodes: 12000 + 6000 * p.vct });
        if (q >= 0) return result(idOf(b, q), { score: 3000, vct: true, elo: p.elo });
      }
      b.rootPly = b.ply;
      b.rootOpts = { limit: 40 };
      if (p.strong) {
        noise('');
        const r = search.best(b, { maxNodes: p.maxNodes, timeMs: p.timeMs });
        return result(r.move === null ? null : idOf(b, r.move), { score: clampScore(r.score), depth: r.depth, nodes: r.nodes, elo: p.elo });
      }
      const evalNoise = p.noiseAmp > 2 ? { seed: (req.seed ?? 1) | 0, amp: p.noiseAmp } : null;
      noise(evalNoise ? `${evalNoise.seed}:${evalNoise.amp.toFixed(1)}` : '');
      const scored = search.scoreRoot(b, p.depth, { maxNodes: p.maxNodes, timeMs: p.timeMs, qsLimit: p.qsLimit, evalNoise });
      const pick = pickMove(scored, p, rng);
      return result(pick ? idOf(b, pick.move) : null, {
        score: pick ? clampScore(pick.score) : 0, bestScore: scored.length ? clampScore(scored[0].score) : 0, depth: search.lastRootDepth || 0,
        nodes: search.nodes, elo: p.elo
      });
    },

    /** The position's value for the side to move, and the best move, at full strength */
    analyze(req, { threats = false } = {}) {
      const state = stateOf(req);
      if (state.win) return { score: -3000, best: null, depth: 0 };
      if (state.stones >= state.n * state.n) return { score: 0, best: null, depth: 0 };
      if (inSwapOpening(state) || state.stones < 2) {
        const book = opening(state, mulberry32(state.ply + 1), MAX_ELO);
        if (book) return { score: 0, best: book, depth: 0 };
      }
      const b = boardFrom(state);
      const us = b.side;
      if (b.count(T.FIVE, us)) return { score: 3000, best: idOf(b, b.firstOf(us, T.FIVE)), depth: 1 };
      const f = vcf(b, 16, { nodes: 20000 });
      if (f >= 0) return { score: 3000, best: idOf(b, f), depth: 0, vcf: true };
      if (threats) {
        const t = vct(b, 4, { nodes: 30000 });
        if (t >= 0) return { score: 3000, best: idOf(b, t), depth: 0, vct: true };
      }
      noise('');
      b.rootPly = b.ply;
      b.rootOpts = { limit: 40 };
      const r = search.best(b, { maxNodes: req.maxNodes ?? 60000, timeMs: req.timeMs ?? 700 });
      return { score: clampScore(r.score), best: r.move === null ? null : idOf(b, r.move), depth: r.depth };
    },

    hint(req) {
      const r = brain.analyze({ ...req, maxNodes: req.maxNodes ?? 120000, timeMs: req.timeMs ?? 1500 }, { threats: true });
      return { best: r.best, score: r.score, depth: r.depth };
    },

    /**
     * Every move near the stones scored by one search (side to move's view), for the adaptive bot's grading of your move. Moves far
     * from every stone aren't scored (the controller then leaves the move out). The Swap opening's first stones aren't graded.
     */
    grade(req) {
      const state = stateOf(req);
      const ply = (req.moves ?? []).length;
      if (state.win || inSwapOpening(state) || state.stones === 0) return { ply, choices: 1, best: 0, scores: {} };
      const b = boardFrom(state);
      noise('');
      b.rootPly = b.ply;
      b.rootOpts = { wide: true };
      const scored = search.scoreRoot(b, 64, { maxNodes: req.maxNodes ?? 20000, timeMs: req.timeMs ?? 900 });
      const scores = {};
      for (const s of scored) scores[idOf(b, s.move)] = clampScore(s.score);
      return { ply, choices: scored.length, best: scored.length ? clampScore(scored[0].score) : 0, scores };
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

export { WIN, MATE };
