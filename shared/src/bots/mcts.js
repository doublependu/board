// Monte Carlo tree search for Go (and any two-player game without a good evaluation): UCT with RAVE, a playout-policy hook, the tree
// kept between moves, and ownership statistics (who ends up holding each point, averaged over the playouts).
//
// Effort is counted in playouts, not milliseconds, so a seed gives the same game (`timeMs` stays as a safety net in the browser).
//
//   const mcts = new MCTS({
//     clone(pos) → pos,                  a copy the playout may change
//     moves(pos) → [int],                the moves for the tree (Go: every legal point, plus pass as a move id of the game's choosing)
//     play(pos, m),                      plays m on pos, in place
//     turn(pos) → 0 | 1,
//     over(pos) → bool,                  the game has ended (Go: two passes)
//     value(pos) → number in [0, 1],     the end of a playout, for side 0 (Go: 1 if Black wins on area score, with komi)
//     playout?(pos, rng) → int | null,   the playout policy (Go: patterns, captures, atari escapes, no filling own eyes); null ends it
//     maxPlayout?: number,               moves per playout before value() is called anyway
//     owner?(pos) → Int8Array,           per point at a playout's end: 1 side 0, -1 side 1, 0 neither (Go's ownership map)
//     prior?(pos, m) → [visits, wins],   a starting bias for a new child (Go: 3-3 points, captures), as virtual playouts
//     key?(m) → int                      a move's RAVE index (default m itself, which must then be a small non-negative int)
//   }, { c, rave, seed })
//   mcts.search(pos, { playouts, timeMs }) → { move, visits, winrate, children: [{ move, visits, winrate }], ownership, playouts }
//   mcts.advance(m)                       re-roots the tree after a move is played (tree reuse); unknown moves drop the tree
import { mulberry32 } from './strength.js';

class Node {
  constructor(move, parent, side) {
    this.move = move;
    this.parent = parent;
    this.side = side; // who played `move` (the side whose wins W counts)
    this.children = null;
    this.N = 0;
    this.W = 0;
    this.aN = 0; // RAVE: all-moves-as-first visits and wins
    this.aW = 0;
  }
}

export class MCTS {
  constructor(game, { c = 0.45, rave = 600, seed = 1 } = {}) {
    this.game = game;
    this.c = c;
    this.rave = rave; // the visit count at which RAVE and UCT weigh the same
    this.rng = mulberry32(seed);
    this.root = null;
    this.rootPos = null;
    this.key = game.key ?? ((m) => m);
  }

  /** Re-roots on a played move so the next search starts with what this one learned */
  advance(m) {
    const child = this.root?.children?.find((ch) => ch.move === m);
    if (child) {
      child.parent = null;
      this.root = child;
    } else {
      this.root = null;
    }
  }

  reset() { this.root = null; }

  expand(node, pos) {
    const g = this.game;
    const side = g.turn(pos);
    node.children = g.moves(pos).map((m) => {
      const ch = new Node(m, node, side);
      if (g.prior) { const [n, w] = g.prior(pos, m); ch.N = n; ch.W = w; }
      return ch;
    });
  }

  select(node) {
    const logN = Math.log(Math.max(1, node.N));
    let best = null, bestV = -Infinity;
    for (const ch of node.children) {
      let v;
      if (ch.N === 0 && ch.aN === 0) v = 10 + this.rng(); // unvisited first, in random order
      else {
        const q = ch.N ? ch.W / ch.N : 0.5;
        const aq = ch.aN ? ch.aW / ch.aN : q;
        const beta = this.rave > 0 ? ch.aN / (ch.aN + ch.N + (ch.aN * ch.N) / this.rave + 1e-9) : 0;
        v = (1 - beta) * q + beta * aq + this.c * Math.sqrt(logN / (ch.N + 1));
      }
      if (v > bestV) { bestV = v; best = ch; }
    }
    return best;
  }

  /** One playout: down the tree, one new node, a policy playout to the end, and the result back up (with RAVE) */
  playoutOnce(rootPos, ownership) {
    const g = this.game;
    const pos = g.clone(rootPos);
    let node = this.root;
    const path = [node];
    const played = []; // [side, key] of every move after the root, tree and playout
    while (node.children && node.children.length && !g.over(pos)) {
      node = this.select(node);
      g.play(pos, node.move);
      played.push([node.side, this.key(node.move)]);
      path.push(node);
      if (node.N === 0) break;
    }
    if (!node.children && !g.over(pos) && node.N > 0) {
      this.expand(node, pos);
      if (node.children.length) {
        node = this.select(node);
        g.play(pos, node.move);
        played.push([node.side, this.key(node.move)]);
        path.push(node);
      }
    }
    const max = g.maxPlayout ?? 400;
    for (let i = 0; i < max && !g.over(pos); i++) {
      const side = g.turn(pos);
      let m;
      if (g.playout) m = g.playout(pos, this.rng);
      else { const ms = g.moves(pos); m = ms.length ? ms[Math.floor(this.rng() * ms.length)] : null; }
      if (m === null || m === undefined) break;
      g.play(pos, m);
      played.push([side, this.key(m)]);
    }
    const v0 = g.value(pos);
    if (ownership && g.owner) {
      const own = g.owner(pos);
      for (let i = 0; i < own.length; i++) ownership[i] += own[i];
    }
    // back up: each node's W counts wins for the side that played its move; RAVE updates the siblings whose move was played later
    // by the same side
    for (let d = path.length - 1; d >= 0; d--) {
      const n = path[d];
      n.N++;
      n.W += n.side === 0 ? v0 : 1 - v0;
      if (this.rave > 0 && n.children) {
        const side = n.children[0]?.side;
        const seen = new Set();
        for (let j = d; j < played.length; j++) {
          const [s, k] = played[j];
          if (s === side && !seen.has(k)) seen.add(k);
        }
        for (const ch of n.children) {
          if (seen.has(this.key(ch.move))) { ch.aN++; ch.aW += side === 0 ? v0 : 1 - v0; }
        }
      }
    }
  }

  search(pos, { playouts = 2000, timeMs = Infinity, points = 0 } = {}) {
    const g = this.game;
    if (!this.root) this.root = new Node(null, null, g.turn(pos) ^ 1);
    this.rootPos = pos;
    if (!this.root.children) this.expand(this.root, pos);
    const ownership = points ? new Float32Array(points) : null;
    const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
    let done = 0;
    for (; done < playouts; done++) {
      if ((done & 63) === 63 && timeMs !== Infinity) {
        const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
        if (now - t0 > timeMs) break;
      }
      this.playoutOnce(pos, ownership);
    }
    if (ownership) for (let i = 0; i < ownership.length; i++) ownership[i] /= Math.max(1, done);
    const kids = (this.root.children ?? []).filter((ch) => ch.N > 0);
    kids.sort((a, b) => b.N - a.N);
    const best = kids[0] ?? null;
    return {
      move: best ? best.move : null,
      visits: best ? best.N : 0,
      winrate: best ? best.W / best.N : 0.5,
      children: kids.map((ch) => ({ move: ch.move, visits: ch.N, winrate: ch.W / ch.N })),
      ownership,
      playouts: done
    };
  }
}

/**
 * Picks among the searched moves by strength (the softmax over visits that chess's strength knobs use for scores): temperature 0 is
 * the most visited; higher temperatures spread the choice over moves near it.
 */
export function pickByVisits(children, temperature, rng) {
  if (!children.length) return null;
  if (temperature <= 0) return children[0].move;
  const top = children[0].visits;
  const w = children.map((ch) => Math.pow(ch.visits / top, 1 / temperature));
  let r = rng() * w.reduce((a, b) => a + b, 0);
  for (let i = 0; i < children.length; i++) { r -= w[i]; if (r <= 0) return children[i].move; }
  return children[0].move;
}
