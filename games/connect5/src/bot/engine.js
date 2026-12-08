// The Connect 5 engine: a board kept in place (make and unmake) with every empty point's line patterns, for the shared alpha-beta
// search (shared/src/bots/alphabeta.js) and this game's threat search (VCF and VCT, below).
//
// Patterns. For each empty point, each of the four directions and each colour, the pattern a stone of that colour would make there:
// five, an open four (two ways to five), a four (one way), an open three (can become an open four), a three, an open two, a two, one.
// It's read from a lookup table indexed by the ten points around it on that line (five each side, 2 bits each: empty, black, white,
// edge), filled lazily by a small recursive classifier: a four is a stone short of five through the point (the number of ways to
// five tells open from closed), a three a stone short of a four, and so on. "Exactly five" has a table of its own (a six doesn't win).
// A move changes only the patterns of the empty points on its four lines, up to five away.
//
// Each point's patterns combine into a type per colour (five, a winning four: open four or four-four, four-three, four, three-three,
// three) and a value; the board keeps the counts of each type and the sum of the values per colour, so the evaluation is quick:
//   side to move can make five → won; the other side has two fives to make → lost; the other side has one → the forced block is
//   played and evaluated from there; side to move can make an open four or a four-four → won (an open four can't be stopped);
//   a four-three with no counter-four → nearly won; otherwise the sum of the point values, ours (the side to move's, which plays
//   first) weighted above theirs.
// Candidate moves: the points within two of a stone, by value (ours plus theirs, for attack and defence); when the other side can
// make an open four next move (an open three on the board), only the moves that stop it or make a four of our own.
//
// Scores are from the side to move's view, in units close to centipawns: a won position is WIN (clamped to 3000 for the skill
// model), an ordinary edge tens to a few hundred.
import { MATE } from '@board/shared/bots/alphabeta.js';
import { CH, SWAP_PLY } from '../rules.js';

// direction patterns
export const P = { NONE: 0, B1: 1, F1: 2, B2: 3, F2: 4, B3: 5, F3: 6, B4: 7, F4: 8, FIVE: 9 };
// point types (per colour), from the four direction patterns
export const T = { NONE: 0, F3: 1, F33: 2, B4: 3, F43: 4, W4: 5, FIVE: 6 };
export const WIN = 20000;
export const SWAP = 1023; // the swap move's key
const PAD = 5;
const EMPTY = 0, WALL = 3;

// The value of a point to a colour, per direction pattern (summed over the four), and the extra for a combination
const V = [0, 1, 3, 5, 12, 14, 42, 48, 220, 0];
const COMBO = { [T.F33]: 140, [T.F43]: 380, [T.W4]: 600 };
const COMBO_BY_TYPE = [0, 0, 0, 0, 0, 0, 0].map((_, t) => COMBO[t] ?? 0);

// ---------------------------------------------------------------- the pattern tables (lazy)

const TABLES = [null, null];
const BIT = [18, 16, 14, 12, 10, 8, 6, 4, 2, 0]; // window cell i (0–4 left, far to near; 5–9 right, near to far) → its bits

function table(exact) {
  const k = exact ? 1 : 0;
  if (!TABLES[k]) TABLES[k] = new Uint8Array(1 << 20).fill(255);
  return TABLES[k];
}

/** Five through the centre (index 5) of an 11-cell line, the centre being own (1) */
function five(a, exact) {
  let l = 0, r = 0;
  for (let i = 4; i >= 0 && a[i] === 1; i--) l++;
  for (let i = 6; i <= 10 && a[i] === 1; i++) r++;
  const len = 1 + l + r;
  return exact ? len === 5 : len >= 5;
}

/** The pattern own makes at the centre, given the ten cells round it (`key`); memoized in the table */
function level(key, exact, tab) {
  const known = tab[key];
  if (known !== 255) return known;
  const a = new Uint8Array(11);
  for (let i = 0; i < 10; i++) a[i < 5 ? i : i + 1] = (key >> BIT[i]) & 3;
  a[5] = 1;
  let res;
  if (five(a, exact)) res = P.FIVE;
  else {
    let ways = 0;
    for (let e = 1; e <= 9; e++) {
      if (e === 5 || a[e] !== EMPTY) continue;
      a[e] = 1;
      if (five(a, exact)) ways++;
      a[e] = EMPTY;
    }
    if (ways >= 2) res = P.F4;
    else if (ways === 1) res = P.B4;
    else {
      res = P.NONE;
      for (let e = 1; e <= 9; e++) {
        if (e === 5 || a[e] !== EMPTY) continue;
        const i = e < 5 ? e : e - 1;
        const sub = level(key | (1 << BIT[i]), exact, tab);
        const down = sub >= P.B2 ? sub - 2 : P.NONE;
        if (down > res) res = down;
        if (res === P.F3) break;
      }
    }
  }
  tab[key] = res;
  return res;
}

/** The black and white views of a key: white's swaps the 01 and 10 codes */
const flip = (key) => ((key & 0x55555) << 1) | ((key >> 1) & 0x55555);

// ---------------------------------------------------------------- Zobrist keys

const MAXW = 19 + 2 * PAD;
const Z = new Int32Array(MAXW * MAXW * 2 + 2);
{
  let s = 0x2545f491;
  for (let i = 0; i < Z.length; i++) {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    Z[i] = (t ^ (t >>> 14)) | 0;
  }
}
const ZSIDE = Z[Z.length - 1], ZSWAP = Z[Z.length - 2];

// ---------------------------------------------------------------- the board

export class Board {
  /** @param n the board size; exact: "exactly five" */
  constructor(n, exact = false) {
    this.n = n;
    this.exact = exact;
    this.tab = table(exact);
    const W = this.W = n + 2 * PAD;
    this.dirs = [1, W, W + 1, W - 1];
    this.cells = new Uint8Array(W * W).fill(WALL);
    this.inner = new Int32Array(n * n);
    this.pointOf = new Int16Array(W * W).fill(-1);
    this.xOf = new Int16Array(W * W); this.yOf = new Int16Array(W * W);
    this.rowCnt = new Int16Array(n); this.colCnt = new Int16Array(n);
    this.buf = new Int32Array(n * n + 1);
    this.journal = new Int32Array(1 << 21); // what each move changed: [pattern index, old black, old white] or [-1 - point*2+colour, old type, old value]
    this.jtop = 0;
    this.marks = [];
    this.logging = false;
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      const q = (y + PAD) * W + x + PAD;
      this.cells[q] = EMPTY;
      this.inner[y * n + x] = q;
      this.pointOf[q] = y * n + x;
      this.xOf[q] = x; this.yOf[q] = y;
    }
    this.pat = new Uint8Array(W * W * 8); // [q * 8 + d * 2 + colour]
    this.val = new Int32Array(W * W * 2); // [q * 2 + colour]
    this.type = new Uint8Array(W * W * 2);
    this.near = new Uint8Array(W * W);
    this.cnt = new Int32Array(14); // [type * 2 + colour]
    this.four = new Int32Array(2); // points where a colour makes a four (or better short of five)
    this.sum = new Int32Array(2);
    this.hash = 0;
    this.side = 0;
    this.stones = 0;
    this.ply = 0;
    this.swapAt = -1; // the ply where 'swap' is a move
    this.swapped = false;
    this.lastFive = false;
    this.lastMove = -1;
    this.history = [];
    this.evalDepth = 0;
    this.rootPly = 0;
    this.rootOpts = null;
    this.width = 14;
    for (const q of this.inner) this.refreshPoint(q);
  }

  /** The search's point (padded) for a board point, and back */
  q(point) { return this.inner[point]; }
  p(q) { return this.pointOf[q]; }

  colourAt(q) { const v = this.cells[q]; return v === 1 ? 0 : v === 2 ? 1 : -1; }

  // ---- patterns

  /** One direction's pattern at an empty point, for both colours */
  dirPattern(q, d) {
    const s = this.dirs[d], c = this.cells;
    let key = 0;
    for (let k = 5; k >= 1; k--) key = (key << 2) | c[q - k * s];
    for (let k = 1; k <= 5; k++) key = (key << 2) | c[q + k * s];
    const tab = this.tab, ex = this.exact;
    let b = tab[key];
    if (b === 255) b = level(key, ex, tab);
    const fk = flip(key);
    let w = tab[fk];
    if (w === 255) w = level(fk, ex, tab);
    const i = q * 8 + d * 2;
    this.pat[i] = b;
    this.pat[i + 1] = w;
  }

  /** A point's type and value for colour c, from its four patterns (into this.ct, this.cv: no allocation) */
  combine(q, c) {
    const pt = this.pat, base = q * 8 + c;
    let v = 0, n4 = 0, n3 = 0, f4 = false, f5 = false;
    for (let d = 0; d < 8; d += 2) {
      const x = pt[base + d];
      v += V[x];
      if (x >= P.F3) {
        if (x === P.FIVE) f5 = true;
        else if (x === P.F4) { f4 = true; n4++; } else if (x === P.B4) n4++;
        else n3++;
      }
    }
    let t;
    if (f5) { this.ct = T.FIVE; this.cv = 0; return; } // a five to make is handled by the rules of evaluate, not the sum
    if (f4 || n4 >= 2) t = T.W4;
    else if (n4 === 1) t = n3 ? T.F43 : T.B4;
    else if (n3 >= 2) t = T.F33;
    else if (n3 === 1) t = T.F3;
    else t = T.NONE;
    this.ct = t;
    this.cv = v + COMBO_BY_TYPE[t];
  }

  recombine(q) {
    this.combine(q, 0); this.setCell(q, 0, this.ct, this.cv);
    this.combine(q, 1); this.setCell(q, 1, this.ct, this.cv);
  }

  setCell(q, c, t, v) {
    const i = q * 2 + c;
    const ot = this.type[i];
    if (this.logging) { const j = this.journal, k = this.jtop; j[k] = -1 - i; j[k + 1] = ot; j[k + 2] = this.val[i]; this.jtop = k + 3; }
    if (ot !== T.NONE) { this.cnt[ot * 2 + c]--; if (ot >= T.B4 && ot <= T.W4) this.four[c]--; }
    this.sum[c] += v - this.val[i];
    this.type[i] = t;
    this.val[i] = v;
    if (t !== T.NONE) { this.cnt[t * 2 + c]++; if (t >= T.B4 && t <= T.W4) this.four[c]++; }
  }

  /** Every direction of an empty point afresh (or clears an occupied one) */
  refreshPoint(q) {
    if (this.cells[q] !== EMPTY) { this.setCell(q, 0, T.NONE, 0); this.setCell(q, 1, T.NONE, 0); return; }
    for (let d = 0; d < 4; d++) this.dirPattern(q, d);
    this.recombine(q);
  }

  /** After a stone comes or goes at q: the lines through it, five each way (a rolling key of 11 cells along each line) */
  refreshLines(q) {
    const c = this.cells, tab = this.tab, ex = this.exact, pat = this.pat;
    for (let d = 0; d < 4; d++) {
      const s = this.dirs[d];
      let k = -5;
      while (k <= 5 && c[q + k * s] === WALL) k++;
      if (k > 5) continue;
      let r = q + k * s;
      let roll = 0;
      for (let j = -5; j <= 5; j++) roll = (roll << 2) | c[r + j * s];
      for (;;) {
        if (k !== 0 && c[r] === EMPTY) {
          const key = ((roll >> 12) << 10) | (roll & 0x3ff);
          let b = tab[key];
          if (b === 255) b = level(key, ex, tab);
          const fk = ((key & 0x55555) << 1) | ((key >> 1) & 0x55555);
          let w = tab[fk];
          if (w === 255) w = level(fk, ex, tab);
          const i = r * 8 + d * 2;
          if (pat[i] !== b || pat[i + 1] !== w) {
            if (this.logging) { const j = this.journal, t = this.jtop; j[t] = i; j[t + 1] = pat[i]; j[t + 2] = pat[i + 1]; this.jtop = t + 3; }
            pat[i] = b; pat[i + 1] = w;
            this.recombine(r);
          }
        }
        k++;
        r += s;
        if (k > 5 || c[r] === WALL) break;
        roll = ((roll << 2) | c[r + 5 * s]) & 0x3fffff;
      }
    }
    this.refreshPoint(q);
  }

  /** The 5×5 box round q: how many stones are near each point (the candidates) */
  touch(q, by) {
    const W = this.W, nr = this.near;
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) nr[q + dy * W + dx] += by;
  }

  // ---- moves

  place(q, colour) {
    this.cells[q] = colour + 1;
    this.rowCnt[this.yOf[q]]++; this.colCnt[this.xOf[q]]++;
    this.hash ^= Z[q * 2 + colour];
    this.stones++;
    this.touch(q, 1);
    this.refreshLines(q);
  }

  remove(q, colour) {
    this.cells[q] = EMPTY;
    this.rowCnt[this.yOf[q]]--; this.colCnt[this.xOf[q]]--;
    this.hash ^= Z[q * 2 + colour];
    this.stones--;
    this.touch(q, -1);
    this.refreshLines(q);
  }

  /** Takes a stone back by replaying the journal backwards to `mark` (what its placing changed), not by recomputing */
  takeBack(q, colour, mark) {
    this.cells[q] = EMPTY;
    this.rowCnt[this.yOf[q]]--; this.colCnt[this.xOf[q]]--;
    this.hash ^= Z[q * 2 + colour];
    this.stones--;
    this.touch(q, -1);
    const j = this.journal, pat = this.pat;
    for (let k = this.jtop - 3; k >= mark; k -= 3) {
      const i = j[k];
      if (i < 0) {
        const ci = -1 - i, c = ci & 1, ot = this.type[ci], t = j[k + 1];
        if (ot !== T.NONE) { this.cnt[ot * 2 + c]--; if (ot >= T.B4 && ot <= T.W4) this.four[c]--; }
        this.sum[c] += j[k + 2] - this.val[ci];
        this.type[ci] = t;
        this.val[ci] = j[k + 2];
        if (t !== T.NONE) { this.cnt[t * 2 + c]++; if (t >= T.B4 && t <= T.W4) this.four[c]++; }
      } else { pat[i] = j[k + 1]; pat[i + 1] = j[k + 2]; }
    }
    this.jtop = mark;
  }

  /** Does the stone just placed at q (colour c) make five? */
  makesFive(q, c) {
    const v = c + 1, cl = this.cells, ex = this.exact;
    for (const s of this.dirs) {
      let len = 1;
      for (let r = q + s; cl[r] === v; r += s) len++;
      for (let r = q - s; cl[r] === v; r -= s) len++;
      if (ex ? len === 5 : len >= 5) return true;
    }
    return false;
  }

  make(m) {
    const q = m & 1023;
    this.history.push(this.lastFive ? 1 : 0, this.lastMove);
    if (q === SWAP) { this.recolour(); this.swapped = true; this.hash ^= ZSWAP; this.lastFive = false; }
    else {
      const c = this.side;
      // the cell's five-pattern tells whether this stone wins (the table knows exactly five from an overline)
      const wins = this.pat[q * 8 + c] === P.FIVE || this.pat[q * 8 + 2 + c] === P.FIVE || this.pat[q * 8 + 4 + c] === P.FIVE || this.pat[q * 8 + 6 + c] === P.FIVE;
      this.marks.push(this.jtop);
      this.logging = true;
      this.place(q, c);
      this.logging = false;
      this.lastFive = wins;
    }
    this.lastMove = q;
    this.side ^= 1;
    this.ply++;
  }

  unmake(m) {
    const q = m & 1023;
    this.side ^= 1;
    this.ply--;
    if (q === SWAP) { this.recolour(); this.swapped = false; this.hash ^= ZSWAP; } else this.takeBack(q, this.side, this.marks.pop());
    this.lastMove = this.history.pop();
    this.lastFive = this.history.pop() === 1;
  }

  /** The Swap opening's swap: every stone changes colour */
  recolour() {
    for (const q of this.inner) {
      const v = this.cells[q];
      if (v === 1 || v === 2) { this.hash ^= Z[q * 2 + v - 1] ^ Z[q * 2 + 2 - v]; this.cells[q] = 3 - v; }
    }
    for (const q of this.inner) this.refreshPoint(q);
  }

  key() { return this.hash ^ (this.side ? ZSIDE : 0); }

  // ---- what the board says

  /** The empty points of a type (or better, up to `max`) for colour c, among the candidates */
  pointsOf(c, minType, maxType = T.FIVE) {
    const out = [];
    for (const q of this.inner) {
      if (this.cells[q] !== EMPTY) continue;
      const t = this.type[q * 2 + c];
      if (t >= minType && t <= maxType) out.push(q);
    }
    return out;
  }

  firstOf(c, type) {
    for (const q of this.inner) if (this.cells[q] === EMPTY && this.type[q * 2 + c] === type) return q;
    return -1;
  }

  count(type, c) { return this.cnt[type * 2 + c]; }

  /** Has colour c a pattern of at least `p` in some direction at q? */
  hasDir(q, c, p) {
    const i = q * 8 + c;
    return this.pat[i] >= p || this.pat[i + 2] >= p || this.pat[i + 4] >= p || this.pat[i + 6] >= p;
  }

  /** The candidates, best first: [q | score << 10]; `wide`: every point near a stone, no pruning (the root of a grade) */
  candidates({ wide = false, limit = this.width } = {}) {
    const us = this.side, them = us ^ 1;
    if (this.lastFive) return [];
    if (this.count(T.FIVE, us) && !wide) return [this.firstOf(us, T.FIVE) | (500000 << 10)];
    if (this.count(T.FIVE, them) && !wide) return this.pointsOf(them, T.FIVE).map((q) => q | (400000 << 10));
    if (this.count(T.W4, us) && !wide) return this.pointsOf(us, T.W4).map((q) => q | (300000 << 10));
    const defend = !wide && this.count(T.W4, them) > 0;
    const buf = this.buf;
    let k = 0;
    const cl = this.cells, nr = this.near, val = this.val, pt = this.pat;
    // only the stones' bounding box, two points wider
    const n = this.n, W = this.W, rc = this.rowCnt, cc = this.colCnt;
    let y0 = 0, y1 = n - 1, x0 = 0, x1 = n - 1;
    while (y0 < n && !rc[y0]) y0++;
    while (y1 > y0 && !rc[y1]) y1--;
    while (x0 < n && !cc[x0]) x0++;
    while (x1 > x0 && !cc[x1]) x1--;
    y0 = Math.max(0, y0 - 2); y1 = Math.min(n - 1, y1 + 2); x0 = Math.max(0, x0 - 2); x1 = Math.min(n - 1, x1 + 2);
    for (let y = y0; y <= y1; y++) for (let q = (y + PAD) * W + x0 + PAD, qe = q + x1 - x0; q <= qe; q++) {
      if (cl[q] !== EMPTY || nr[q] === 0) continue;
      if (defend) {
        // only what stops an open four: their four points (in any line) and our own fours
        const i = q * 8;
        const theirs = pt[i + them] >= P.B4 || pt[i + 2 + them] >= P.B4 || pt[i + 4 + them] >= P.B4 || pt[i + 6 + them] >= P.B4;
        if (!theirs && this.type[q * 2 + us] < T.B4) continue;
      }
      const s = val[q * 2 + us] * 6 + val[q * 2 + them] * 5 + nr[q];
      buf[k++] = q | (Math.min(s, 250000) << 10);
    }
    if (!k && this.stones === 0) buf[k++] = this.inner[(this.n >> 1) * this.n + (this.n >> 1)] | (1 << 10);
    const sorted = buf.subarray(0, k).sort();
    const take = wide ? k : Math.min(k, limit);
    const out = new Array(take);
    for (let i = 0; i < take; i++) out[i] = sorted[k - 1 - i];
    if (this.swapAt === this.ply && !this.swapped) out.push(SWAP | (1 << 10));
    return out;
  }

  /** The static evaluation, from the side to move's view */
  evaluate() {
    const us = this.side, them = us ^ 1;
    if (this.lastFive) return -WIN;
    if (this.count(T.FIVE, us)) return WIN;
    const theirFives = this.count(T.FIVE, them);
    if (theirFives >= 2) return -WIN;
    if (theirFives === 1) {
      if (this.evalDepth >= 8) return this.heuristic();
      // the block is forced: evaluate the position after it
      const q = this.firstOf(them, T.FIVE);
      this.evalDepth++;
      this.make(q);
      const s = -this.evaluate();
      this.unmake(q);
      this.evalDepth--;
      return s;
    }
    if (this.count(T.W4, us)) return WIN - 1000;
    if (this.count(T.F43, us) && this.four[them] === 0) return WIN - 2000;
    return this.heuristic();
  }

  heuristic() {
    const us = this.side, them = us ^ 1;
    let s = this.sum[us] * 1.15 - this.sum[them];
    // an open four threatened (their open three) costs us the move: worth less than its points say, unless there are two
    const threats = this.count(T.W4, them);
    if (threats >= 2 && this.four[us] === 0) s -= 400;
    if (this.count(T.F33, us) && this.four[them] === 0) s += 250; // a three-three to play
    return Math.round(s / 2);
  }
}

/** The search position for a rules state */
export function boardFrom(state) {
  const b = new Board(state.n, state.exact);
  for (let p = 0; p < state.b.length; p++) {
    const ch = state.b[p];
    if (ch !== '.') b.place(b.q(p), ch === CH[0] ? 0 : 1);
  }
  b.side = state.turn;
  b.ply = state.ply;
  b.swapped = state.swapped;
  b.swapAt = state.swap && !state.swapped ? SWAP_PLY : -1;
  b.lastMove = state.last >= 0 ? b.q(state.last) : -1;
  b.lastFive = !!state.win;
  return b;
}

// ---------------------------------------------------------------- the engine for alphabeta.js

export function createEngine() {
  return {
    moves: (b) => (b.ply === b.rootPly && b.rootOpts ? b.candidates(b.rootOpts) : b.candidates()),
    noisy: (b) => {
      const us = b.side, them = us ^ 1;
      if (b.lastFive) return [];
      if (b.count(T.FIVE, us)) return [b.firstOf(us, T.FIVE)];
      if (b.count(T.FIVE, them)) return b.pointsOf(them, T.FIVE);
      if (b.four[us] === 0) return [];
      // our fours, strongest first
      return b.pointsOf(us, T.B4, T.W4).sort((x, y) => b.type[y * 2 + us] - b.type[x * 2 + us]).slice(0, 6);
    },
    make: (b, m) => b.make(m),
    unmake: (b, m) => b.unmake(m),
    evaluate: (b) => b.evaluate(),
    hash: (b) => b.key(),
    key: (m) => m & 1023,
    order: (b, m) => m >> 10,
    forced: (b) => b.count(T.FIVE, b.side ^ 1) > 0 || b.count(T.FIVE, b.side) > 0,
    terminal: (b, ply, moves) => {
      if (b.lastFive) return -MATE + ply;
      if (b.stones >= b.n * b.n || !moves.length) return 0;
      return null;
    }
  };
}

// ---------------------------------------------------------------- threat search

/**
 * VCF: a win by continuous fours for the side to move (every move a four, every reply the forced block). Returns the first move
 * (a search point) or -1. `budget`: { nodes } counted down; `depth`: our moves at most.
 */
export function vcf(b, depth = 12, budget = { nodes: 20000 }, seen = new Set()) {
  const us = b.side, them = us ^ 1;
  if (b.lastFive) return -1;
  if (b.count(T.FIVE, us)) return b.firstOf(us, T.FIVE);
  if (depth <= 0 || --budget.nodes <= 0) return -1;
  let moves;
  const theirFives = b.count(T.FIVE, them);
  if (theirFives >= 2) return -1;
  if (theirFives === 1) {
    const q = b.firstOf(them, T.FIVE);
    if (b.type[q * 2 + us] < T.B4) return -1; // the block must be a four too
    moves = [q];
  } else {
    if (b.four[us] === 0) return -1;
    moves = b.pointsOf(us, T.B4, T.W4).sort((x, y) => b.type[y * 2 + us] - b.type[x * 2 + us] || b.val[y * 2 + us] - b.val[x * 2 + us]);
  }
  const key = b.key();
  if (seen.has(key)) return -1;
  for (const q of moves) {
    b.make(q);
    let won = false;
    if (!b.count(T.FIVE, them)) {
      // (they can't make five: our four didn't leave theirs open)
      const ours = b.count(T.FIVE, us);
      if (ours >= 2) won = true; // an open four or a four-four: they can block one
      else if (ours === 1) {
        const r = b.firstOf(us, T.FIVE);
        b.make(r);
        if (!b.lastFive) won = vcf(b, depth - 1, budget, seen) >= 0;
        b.unmake(r);
      }
    }
    b.unmake(q);
    if (won) return q;
    if (budget.nodes <= 0) break;
  }
  seen.add(key);
  return -1;
}

/**
 * VCT: a win by continuous threats (fours and open threes) for the side to move, searched shallow. After a three, the defender may
 * play any of the points that stop it, or a four of their own; every such reply must still lose. A defender who has a VCF of their
 * own refutes a three. Returns the first move or -1.
 */
export function vct(b, depth = 4, budget = { nodes: 30000 }, vcfDepth = 10) {
  const us = b.side, them = us ^ 1;
  if (b.lastFive) return -1;
  const f = vcf(b, vcfDepth, { nodes: 4000 });
  if (f >= 0) return f;
  if (depth <= 0 || budget.nodes <= 0) return -1;
  if (b.count(T.FIVE, them)) return -1; // must block: VCF would have found a winning block
  if (b.count(T.W4, them) || b.count(T.F43, them)) return -1; // they threaten too: not a pure threat sequence
  // our threes (and four-threes, three-threes), best first
  const moves = b.pointsOf(us, T.F3, T.W4).filter((q) => b.type[q * 2 + us] !== T.B4)
    .sort((x, y) => b.type[y * 2 + us] - b.type[x * 2 + us] || b.val[y * 2 + us] - b.val[x * 2 + us]).slice(0, 8);
  for (const q of moves) {
    if (--budget.nodes <= 0) break;
    b.make(q);
    let refuted = false;
    if (b.count(T.W4, us) === 0 && b.count(T.FIVE, us) === 0) refuted = true; // not a threat after all
    else if (vcf(b, vcfDepth, { nodes: 3000 }) >= 0) refuted = true; // they win first
    else {
      // every defence: their points that stop our open four (our four points in any line), and their own fours
      const replies = [];
      for (const r of b.inner) {
        if (b.cells[r] !== EMPTY) continue;
        if (b.hasDir(r, us, P.B4) || b.type[r * 2 + them] >= T.B4) replies.push(r);
      }
      for (const r of replies) {
        if (--budget.nodes <= 0) { refuted = true; break; }
        b.make(r);
        const win = vct(b, depth - 1, budget, vcfDepth) >= 0;
        b.unmake(r);
        if (!win) { refuted = true; break; }
      }
    }
    b.unmake(q);
    if (!refuted) return q;
  }
  return -1;
}
