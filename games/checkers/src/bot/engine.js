// The Checkers engine for the shared alpha-beta search: a position kept in place (make and unmake), Zobrist hashing, and the
// evaluation: material (a man 100, a king 140), the back rank's guard, the centre, advancement and tempo, runaway men, mobility,
// and kings stuck in a corner. Scores are from the side to move's view.
import { generate, apply, rowOf, colOf, STEP, CROWN_ROW, popcount, create, idOf } from '../rules.js';
import { MATE } from '@board/shared/bots/alphabeta.js';

const MAN = 100, KING = 140;
// Zobrist keys: square × (dark man, light man, dark king, light king), and the side to move
const Z = new Int32Array(32 * 4 + 1);
{
  let s = 0x9e3779b9;
  for (let i = 0; i < Z.length; i++) {
    s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    Z[i] = (t ^ (t >>> 14)) | 0;
  }
}
// the eight central squares: 10, 11, 14, 15, 18, 19, 22, 23
const CENTRE_SET = (() => { let m = 0; for (const n of [10, 11, 14, 15, 18, 19, 22, 23]) m |= 1 << (n - 1); return m >>> 0; })();
// the back-rank squares worth keeping as guards: Dark's 1 and 3 (the bridge) and Light's 30 and 32
const GUARD = [((1 << 0) | (1 << 2)) >>> 0, ((1 << 29) | (1 << 31)) >>> 0];
const SINGLE_CORNER = [(1 << 3) >>> 0, (1 << 28) >>> 0]; // 4 and 29

export function hashOf(b0, b1, k, side) {
  let h = side ? Z[128] : 0;
  for (let s = 0; s < 32; s++) {
    const bitm = 1 << s;
    if (b0 & bitm) h ^= Z[s * 4 + ((k & bitm) ? 2 : 0)];
    else if (b1 & bitm) h ^= Z[s * 4 + ((k & bitm) ? 3 : 1)];
  }
  return h | 0;
}

/**
 * A search position from a rules state. history: the game's earlier states, so the search sees a repetition coming (a repeated
 * position scores as a draw: the side ahead avoids it, the side behind looks for it)
 */
export function positionFrom(state, history = []) {
  const seen = new Set();
  for (const h of history) seen.add(hashOf(h.b[0], h.b[1], h.k, h.turn));
  return { b0: state.b[0], b1: state.b[1], k: state.k, side: state.turn, quiet: state.quiet, stack: [], path: [], history: seen };
}

/** How near the stronger side's kings are to the weaker side's pieces (kings ending: close in to win) */
function closeIn(strongKings, weak) {
  let total = 0;
  for (let a = 0; a < 32; a++) {
    if (!((strongKings >>> a) & 1)) continue;
    let best = 8;
    for (let b = 0; b < 32; b++) {
      if (!((weak >>> b) & 1)) continue;
      best = Math.min(best, Math.max(Math.abs(rowOf(a) - rowOf(b)), Math.abs(colOf(a) - colOf(b))));
    }
    total += 8 - best;
  }
  return total;
}

/** How far a man is from crowning, and whether its path looks clear (a runaway) */
function runaway(s, side, opp, occ) {
  let cur = s, steps = 0;
  const dirs = side === 0 ? [0, 1] : [2, 3];
  while (rowOf(cur) !== CROWN_ROW[side]) {
    let next = -1;
    for (const d of dirs) {
      const t = STEP[cur][d];
      if (t < 0 || (occ >>> t) & 1) continue;
      // the square ahead must not be attacked by an enemy man next to it
      next = t; break;
    }
    if (next < 0) return 0;
    for (let d = 0; d < 4; d++) { const t = STEP[next][d]; if (t >= 0 && (opp >>> t) & 1) return 0; }
    cur = next; steps++;
    if (steps > 3) return 0;
  }
  return steps;
}

export function evaluate(pos) {
  const { b0, b1, k } = pos;
  const sideScore = (side) => {
    const own = side === 0 ? b0 : b1, opp = side === 0 ? b1 : b0;
    const occ = (b0 | b1) >>> 0;
    const men = (own & ~k) >>> 0, kings = (own & k) >>> 0;
    let s = popcount(men) * MAN + popcount(kings) * KING;
    s += popcount(own & CENTRE_SET) * 6;
    s += popcount(men & GUARD[side]) * 10;
    for (let q = 0; q < 32; q++) {
      if (!((men >>> q) & 1)) continue;
      const adv = side === 0 ? rowOf(q) : 7 - rowOf(q);
      s += adv * 3;
      if (adv >= 4) { const r = runaway(q, side, opp, occ); if (r) s += 30 - r * 6; }
    }
    // kings in a single corner can be trapped; in the double corner they're safe when losing
    s -= popcount(kings & (SINGLE_CORNER[0] | SINGLE_CORNER[1])) * 12;
    return s;
  };
  let score = sideScore(0) - sideScore(1);
  // ahead in material: trade down (a lead counts for more with fewer pieces)
  const total = popcount(b0) + popcount(b1);
  const lead = score;
  if (Math.abs(lead) > 80) {
    score += Math.sign(lead) * (24 - total) * 4;
    // few pieces left: the stronger side's kings close in on what the weaker side has left
    if (total <= 8) {
      const strong = lead > 0 ? b0 : b1, weak = lead > 0 ? b1 : b0;
      score += Math.sign(lead) * closeIn((strong & k) >>> 0, weak) * 4;
    }
  }
  return pos.side === 0 ? score : -score;
}

export function createEngine() {
  const engine = {
    moves: (pos) => generate(pos.b0, pos.b1, pos.k, pos.side),
    noisy: (pos) => { const ms = generate(pos.b0, pos.b1, pos.k, pos.side); return ms.length && ms[0].caps.length ? ms : []; },
    make(pos, m) {
      pos.path?.push(hashOf(pos.b0, pos.b1, pos.k, pos.side));
      pos.stack.push(pos.b0, pos.b1, pos.k, pos.quiet);
      const [a, b, kk] = apply(pos.b0, pos.b1, pos.k, pos.side, m);
      pos.quiet = m.caps.length || !m.king ? 0 : pos.quiet + 1;
      pos.b0 = a; pos.b1 = b; pos.k = kk; pos.side ^= 1;
    },
    unmake(pos) {
      pos.path?.pop();
      pos.side ^= 1;
      pos.quiet = pos.stack.pop(); pos.k = pos.stack.pop(); pos.b1 = pos.stack.pop(); pos.b0 = pos.stack.pop();
    },
    evaluate,
    hash: (pos) => hashOf(pos.b0, pos.b1, pos.k, pos.side),
    key: (m) => m.squares[0] * 32 + m.squares[m.squares.length - 1] + m.caps.length * 1024,
    order: (pos, m) => m.caps.length * 3 + (m.crown ? 2 : 0),
    forced: (pos) => { const ms = generate(pos.b0, pos.b1, pos.k, pos.side); return ms.length > 0 && ms[0].caps.length > 0; },
    terminal: (pos, ply, moves) => {
      if (!moves.length) return -MATE + ply;
      if (pos.quiet >= 80) return 0;
      // a repetition (only possible after quiet king moves): a draw from here
      if (ply > 0 && pos.quiet >= 4 && pos.path) {
        const h = hashOf(pos.b0, pos.b1, pos.k, pos.side);
        if (pos.history?.has(h)) return 0;
        for (let i = pos.path.length - 4; i >= 0 && i >= pos.path.length - pos.quiet; i -= 2) if (pos.path[i] === h) return 0;
      }
      return null;
    }
  };
  return engine;
}

export { idOf, create };
