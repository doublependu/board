// Alpha-beta search for any two-player game with perfect information (from Sky Arena Chess's search, made generic): iterative
// deepening, principal variation search, a transposition table, killer moves and history, optional null move and late move
// reductions, and an optional quiescence search over the moves the game calls noisy. Effort is counted in nodes, so the same seed
// gives the same game whatever the machine; a time limit stays as a safety net.
//
// The game supplies an engine:
//   moves(pos) → moves                      every legal move (any values; objects or numbers)
//   noisy?(pos) → moves                     the moves quiescence looks at (captures); leave out for no quiescence
//   make(pos, m), unmake(pos, m)            play and take back, in place
//   evaluate(pos) → score                   from the side to move's view (centipawn-like units)
//   hash(pos) → int32                       of the position, side to move included
//   key(m) → int                            a small integer per move (from × N + to), for killers, history and the table
//   terminal?(pos, ply, moves) → score|null a decided position (no moves: a loss), from the side to move's view
//   forced?(pos) → bool                     a position where passing is not allowed (null move is skipped): check, a forced capture
//   order?(pos, m) → number                 a static ordering hint (higher first): captures, promotions
export const MATE = 30000;
const INF = 32000;
const EXACT = 0, LOWER = 1, UPPER = 2;

class Abort extends Error {}

export class AlphaBeta {
  constructor(engine, { ttBits = 18, nullMove = false, lmr = true, qsLimitDefault = 32 } = {}) {
    this.e = engine;
    this.size = 1 << ttBits;
    this.mask = this.size - 1;
    this.ttKey = new Int32Array(this.size);
    this.ttScore = new Int32Array(this.size);
    this.ttDepth = new Int8Array(this.size).fill(-1);
    this.ttFlag = new Int8Array(this.size);
    this.ttMove = new Int32Array(this.size).fill(-1);
    this.nullMove = nullMove;
    this.lmr = lmr;
    this.qsLimitDefault = qsLimitDefault;
    this.history = new Map();
    this.killers = [];
    this.nodes = 0;
  }

  clear() {
    this.ttDepth.fill(-1);
    this.history.clear();
  }

  noise(pos) {
    if (!this.evalNoise) return 0;
    let h = (this.e.hash(pos) ^ this.evalNoise.seed) >>> 0;
    h = Math.imul(h ^ (h >>> 16), 0x45d9f3b) >>> 0;
    h = Math.imul(h ^ (h >>> 16), 0x45d9f3b) >>> 0;
    return ((h & 0xffff) / 0xffff - 0.5) * 2 * this.evalNoise.amp;
  }

  evaluate(pos) { return this.e.evaluate(pos) + this.noise(pos); }

  tick() {
    if (++this.nodes > this.maxNodes) throw new Abort();
    if ((this.nodes & 1023) === 0 && performance.now() > this.deadline) throw new Abort();
  }

  ordered(pos, moves, ply, ttKey) {
    const e = this.e;
    const k0 = this.killers[ply * 2], k1 = this.killers[ply * 2 + 1];
    const scored = moves.map((m) => {
      const k = e.key(m);
      let s = (e.order ? e.order(pos, m) : 0) * 1000;
      if (k === ttKey) s += 1e9;
      else if (k === k0) s += 9e5;
      else if (k === k1) s += 8e5;
      s += Math.min(7e5, this.history.get(k) || 0);
      return { m, s };
    });
    scored.sort((a, b) => b.s - a.s);
    return scored.map((x) => x.m);
  }

  quiesce(pos, alpha, beta, ply, qdepth) {
    this.tick();
    const stand = this.evaluate(pos);
    if (stand >= beta) return stand;
    if (stand > alpha) alpha = stand;
    if (!this.e.noisy || qdepth >= this.qsLimit) return stand;
    const moves = this.e.noisy(pos);
    if (!moves.length) return stand;
    for (const m of this.ordered(pos, moves, ply, -1)) {
      this.e.make(pos, m);
      const s = -this.quiesce(pos, -beta, -alpha, ply + 1, qdepth + 1);
      this.e.unmake(pos, m);
      if (s >= beta) return s;
      if (s > alpha) alpha = s;
    }
    return alpha;
  }

  search(pos, depth, alpha, beta, ply, allowNull = true) {
    const e = this.e;
    this.tick();
    const moves = e.moves(pos);
    const decided = e.terminal ? e.terminal(pos, ply, moves) : moves.length ? null : -MATE + ply;
    if (decided !== null && decided !== undefined) return decided;
    if (depth <= 0) {
      // a forced capture is not a quiet position: look one move further rather than stand pat
      if (e.forced && e.forced(pos) && ply < 60 && moves.length <= 3) depth = 1;
      else return this.quiesce(pos, alpha, beta, ply, 0);
    }
    const h = e.hash(pos) | 0;
    const slot = h & this.mask;
    let ttKey = -1;
    if (this.ttKey[slot] === h && this.ttDepth[slot] >= 0) {
      ttKey = this.ttMove[slot];
      if (this.ttDepth[slot] >= depth && ply > 0) {
        const s = this.ttScore[slot], f = this.ttFlag[slot];
        if (f === EXACT || (f === LOWER && s >= beta) || (f === UPPER && s <= alpha)) return s;
      }
    }
    if (this.nullMove && allowNull && depth >= 3 && ply > 0 && e.pass && !(e.forced && e.forced(pos)) && beta < MATE - 500) {
      e.pass(pos, true);
      const s = -this.search(pos, depth - 3, -beta, -beta + 1, ply + 1, false);
      e.pass(pos, false);
      if (s >= beta) return s;
    }
    const a0 = alpha;
    let best = -INF, bestKey = -1, i = 0;
    for (const m of this.ordered(pos, moves, ply, ttKey)) {
      e.make(pos, m);
      let s;
      const quiet = !e.order || e.order(pos, m) <= 0;
      if (i === 0) s = -this.search(pos, depth - 1, -beta, -alpha, ply + 1);
      else {
        const r = this.lmr && depth >= 3 && i >= 4 && quiet ? 1 : 0;
        s = -this.search(pos, depth - 1 - r, -alpha - 1, -alpha, ply + 1);
        if (s > alpha && (r || s < beta)) s = -this.search(pos, depth - 1, -beta, -alpha, ply + 1);
      }
      e.unmake(pos, m);
      i++;
      if (s > best) { best = s; bestKey = e.key(m); }
      if (s > alpha) alpha = s;
      if (alpha >= beta) {
        const k = e.key(m);
        if (quiet) {
          if (this.killers[ply * 2] !== k) { this.killers[ply * 2 + 1] = this.killers[ply * 2]; this.killers[ply * 2] = k; }
          this.history.set(k, (this.history.get(k) || 0) + depth * depth);
        }
        break;
      }
    }
    this.ttKey[slot] = h;
    this.ttScore[slot] = best;
    this.ttDepth[slot] = Math.min(127, depth);
    this.ttFlag[slot] = best <= a0 ? UPPER : best >= beta ? LOWER : EXACT;
    this.ttMove[slot] = bestKey;
    return best;
  }

  setup({ maxNodes = 200000, timeMs = 3000, qsLimit = this.qsLimitDefault, evalNoise = null } = {}) {
    this.nodes = 0;
    this.maxNodes = maxNodes;
    this.deadline = performance.now() + timeMs;
    this.qsLimit = qsLimit;
    this.evalNoise = evalNoise;
    this.killers = [];
  }

  /**
   * The best move by iterative deepening, within the node budget.
   * @returns { move, score, depth, nodes, pv }
   */
  best(pos, { maxDepth = 64, ...limits } = {}) {
    this.setup(limits);
    const moves = this.e.moves(pos);
    if (!moves.length) return { move: null, score: this.e.terminal ? this.e.terminal(pos, 0, moves) ?? -MATE : -MATE, depth: 0, nodes: 0 };
    if (moves.length === 1) return { move: moves[0], score: this.quickScore(pos, moves[0]), depth: 0, nodes: this.nodes, forced: true };
    let bestMove = moves[0], bestScore = -INF, depth = 0;
    let rootMoves = moves.slice();
    try {
      for (let d = 1; d <= maxDepth; d++) {
        let alpha = -INF, beta = INF, cur = null, curScore = -INF;
        const ranked = [];
        for (const m of rootMoves) {
          this.e.make(pos, m);
          let s;
          if (!cur) s = -this.search(pos, d - 1, -beta, -alpha, 1);
          else {
            s = -this.search(pos, d - 1, -alpha - 1, -alpha, 1);
            if (s > alpha) s = -this.search(pos, d - 1, -beta, -alpha, 1);
          }
          this.e.unmake(pos, m);
          ranked.push({ m, s });
          if (s > curScore) { curScore = s; cur = m; }
          if (s > alpha) alpha = s;
        }
        bestMove = cur; bestScore = curScore; depth = d;
        ranked.sort((a, b) => b.s - a.s);
        rootMoves = ranked.map((r) => r.m);
        if (Math.abs(bestScore) > MATE - 200) break;
      }
    } catch (err) {
      if (!(err instanceof Abort)) throw err;
    }
    return { move: bestMove, score: bestScore === -INF ? 0 : bestScore, depth, nodes: this.nodes };
  }

  quickScore(pos, m) {
    this.e.make(pos, m);
    const s = -this.evaluate(pos);
    this.e.unmake(pos, m);
    return s;
  }

  /**
   * Every root move with a score, best first, searched to `depth` (for the levels below full strength: the strength model picks
   * among them). Scores are exact (full window), within the budget; moves not reached keep their last depth's score.
   */
  scoreRoot(pos, depth, limits = {}) {
    this.setup(limits);
    const moves = this.e.moves(pos);
    let scored = moves.map((m) => ({ move: m, score: 0 }));
    this.lastRootDepth = 0;
    try {
      for (let d = 1; d <= depth; d++) {
        const next = [];
        for (const r of scored) {
          this.e.make(pos, r.move);
          const s = -this.search(pos, d - 1, -INF, INF, 1);
          this.e.unmake(pos, r.move);
          next.push({ move: r.move, score: s });
        }
        scored = next;
        this.lastRootDepth = d;
      }
    } catch (err) {
      if (!(err instanceof Abort)) throw err;
    }
    scored.sort((a, b) => b.score - a.score);
    return scored;
  }
}

/** Clamps mate scores into a range the skill model can use */
export const clampScore = (s, cap = 3000) => (s > MATE - 500 ? cap : s < -MATE + 500 ? -cap : Math.max(-cap, Math.min(cap, s)));
