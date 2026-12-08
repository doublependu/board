// A brain for alpha-beta games (Checkers, Xiangqi, Connect 5): one strength value in, a move out, with chess's plausible mistakes.
// The game supplies its engine (alphabeta.js) and how to get from a request to a position:
//
//   createAlphaBetaBrain({
//     engine,                       // alphabeta.js's engine
//     position(req) → pos,          // from { options, seed, moves } (move ids), with the game's own rules
//     id(pos, m) → string,          // a search move's id, as the rules name it
//     book?(req, rng) → id|null,    // an opening move
//     filter?(pos, scored, params) → scored,  // the mistake filter: drops moves that throw the game away in plain sight
//     params?(elo) → params,        // strength.js's strengthParams, or the game's own
//     nullMove?, ttBits?
//   })
//
// Requests (payloads):
//   choose  { options, seed, moves, elo }       → { id, score, bestScore, depth, nodes, book, oversight, elo }
//   analyze { options, seed, moves, maxNodes }  → { score, best, depth }   (score from the side to move's view)
//   hint    { options, seed, moves }            → { best, score, line }
//   grade   { options, seed, moves, maxNodes }  → { ply, choices, best, scores: { id: score } }   (every move scored by one search)
import { AlphaBeta, clampScore } from './alphabeta.js';
import { strengthParams, pickMove, mulberry32 } from './strength.js';

export function createAlphaBetaBrain({ engine, position, id, book = null, filter = null, params = strengthParams, nullMove = false, ttBits = 18, lmr = true, analyzeNodes = 60000 }) {
  const search = new AlphaBeta(engine, { ttBits, nullMove, lmr });
  const brain = {
    search,
    choose(req) {
      const pos = position(req);
      const moves = req.moves ?? [];
      const rng = mulberry32((req.seed ?? 1) ^ Math.imul(moves.length + 1, 2654435761));
      const p = params(req.elo ?? 1200);
      const legal = engine.moves(pos);
      if (!legal.length) return { id: null, score: 0, depth: 0, nodes: 0, elo: p.elo };
      if (book && rng() < 0.92) {
        const b = book(req, rng);
        if (b && legal.some((m) => id(pos, m) === b)) return { id: b, score: 0, depth: 0, nodes: 0, book: true, elo: p.elo };
      }
      if (p.strong) {
        const r = search.best(pos, { maxNodes: p.maxNodes, timeMs: p.timeMs });
        return { id: r.move === null ? null : id(pos, r.move), score: clampScore(r.score), depth: r.depth, nodes: r.nodes, book: false, elo: p.elo };
      }
      if (p.oversight > 0 && rng() < p.oversight) {
        // a beginner's oversight: any move, with a soft spot for captures
        const noisy = engine.noisy ? engine.noisy(pos) : [];
        const pool = noisy.length && rng() < 0.5 ? noisy : legal;
        const m = pool[Math.floor(rng() * pool.length)];
        return { id: id(pos, m), score: 0, depth: 0, nodes: 0, book: false, oversight: true, elo: p.elo };
      }
      const evalNoise = p.noiseAmp > 2 ? { seed: (req.seed ?? 1) | 0, amp: p.noiseAmp } : null;
      let scored = search.scoreRoot(pos, p.depth, { maxNodes: p.maxNodes, timeMs: p.timeMs, qsLimit: p.qsLimit, evalNoise });
      if (filter) scored = filter(pos, scored, p);
      const pick = pickMove(scored, p, rng);
      return {
        id: pick ? id(pos, pick.move) : null, score: pick ? clampScore(pick.score) : 0, bestScore: scored.length ? clampScore(scored[0].score) : 0,
        depth: search.lastRootDepth || 0, nodes: search.nodes, book: false, elo: p.elo
      };
    },
    analyze(req) {
      const pos = position(req);
      const legal = engine.moves(pos);
      if (!legal.length) return { score: engine.terminal ? clampScore(engine.terminal(pos, 0, legal) ?? -30000) : -3000, best: null, depth: 0 };
      const r = search.best(pos, { maxNodes: req.maxNodes ?? analyzeNodes, timeMs: req.timeMs ?? 600 });
      return { score: clampScore(r.score), best: r.move === null ? null : id(pos, r.move), depth: r.depth };
    },
    hint(req) {
      const r = brain.analyze({ ...req, maxNodes: req.maxNodes ?? analyzeNodes * 2 });
      return { best: r.best, score: r.score, depth: r.depth };
    },
    /**
     * Every move of the position scored by one search (so their differences are consistent): the controller looks up the move the
     * player then makes, and its loss is best − chosen. Scores are from the side to move's view.
     */
    grade(req) {
      const pos = position(req);
      const legal = engine.moves(pos);
      const ply = (req.moves ?? []).length;
      if (legal.length < 2) return { ply, choices: legal.length, best: 0, scores: Object.fromEntries(legal.map((m) => [id(pos, m), 0])) };
      const scored = search.scoreRoot(pos, 64, { maxNodes: req.maxNodes ?? 20000, timeMs: req.timeMs ?? 800 });
      const scores = {};
      for (const s of scored) scores[id(pos, s.move)] = clampScore(s.score);
      return { ply, choices: legal.length, best: clampScore(scored[0].score), scores };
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
