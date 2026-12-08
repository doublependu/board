// The Go engine for the bot's Monte Carlo search (outside src/bot/, because the rules' dead-stone estimate uses its playouts too,
// before play): a board kept in typed arrays (a padded mailbox, W = n + 2, with an edge all round), chains as circular lists with pseudo-liberties (so "in atari?" is a sum check, not a flood fill), and the playout policy:
//   1. near the last move, capture a chain in atari or save one of ours (with a ladder read: no running out of a ladder that fails);
//   2. a 3×3 pattern (patterns.js) next to the last two moves;
//   3. a random point;
// never filling an own eye, and mostly not playing into self-atari. The search itself is shared/src/bots/mcts.js; `game(…)` below is
// its game interface. Points here are mailbox indexes; `point(i)` and `index(p)` convert to and from the rules' points.
import { PATTERNS } from './patterns.js';

export const EMPTY = 0, BLACK = 1, WHITE = 2, EDGE = 3;

export class Pos {
  constructor(n) {
    this.n = n;
    const W = n + 2;
    this.W = W;
    const N = W * W;
    this.N = N;
    this.board = new Uint8Array(N).fill(EDGE);
    this.head = new Int16Array(N);
    this.nextS = new Int16Array(N);
    this.size = new Int16Array(N);
    this.pl = new Int16Array(N);
    this.ls = new Int32Array(N);
    this.ls2 = new Float64Array(N);
    this.empties = new Int16Array(n * n);
    this.emptyAt = new Int16Array(N).fill(-1);
    this.nEmpty = 0;
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      const i = (y + 1) * W + x + 1;
      this.board[i] = EMPTY;
      this.emptyAt[i] = this.nEmpty;
      this.empties[this.nEmpty++] = i;
    }
    this.turn = 0; // 0 Black, 1 White
    this.passes = 0;
    this.ko = -1;
    this.caps = [0, 0];
    this.last = -1;
    this.last2 = -1;
    this.komi = 7.5;
    this.target = 0; // Capture Go: the captures that win (0: Go)
    this.moves = 0;
  }

  clone() {
    const c = Object.create(Pos.prototype);
    c.n = this.n; c.W = this.W; c.N = this.N;
    c.board = this.board.slice(); c.head = this.head.slice(); c.nextS = this.nextS.slice(); c.size = this.size.slice();
    c.pl = this.pl.slice(); c.ls = this.ls.slice(); c.ls2 = this.ls2.slice();
    c.empties = this.empties.slice(); c.emptyAt = this.emptyAt.slice(); c.nEmpty = this.nEmpty;
    c.turn = this.turn; c.passes = this.passes; c.ko = this.ko; c.caps = this.caps.slice(); c.last = this.last; c.last2 = this.last2;
    c.komi = this.komi; c.target = this.target; c.moves = this.moves;
    return c;
  }

  index(p) { return ((p / this.n) | 0) * this.W + this.W + (p % this.n) + 1; }
  point(i) { return ((i / this.W) | 0) * this.n - this.n + (i % this.W) - 1; }
  get pass() { return 0; } // the pass move (index 0 is always an edge)
}

/** The engine position for a rules state (rules.js), with the last two moves' points */
export function fromState(state, last = -1, last2 = -1) {
  const pos = new Pos(state.n);
  for (let p = 0; p < state.b.length; p++) if (state.b[p]) put(pos, pos.index(p), state.b[p]);
  pos.turn = state.turn;
  pos.passes = state.passes;
  pos.ko = state.ko >= 0 ? pos.index(state.ko) : -1;
  pos.caps = state.caps.slice();
  pos.komi = state.mode === 'capture' ? 0 : state.komi;
  pos.target = state.mode === 'capture' ? state.target : 0;
  pos.last = last >= 0 ? pos.index(last) : -1;
  pos.last2 = last2 >= 0 ? pos.index(last2) : -1;
  return pos;
}

// ---- the board

function removeEmpty(pos, i) {
  const k = pos.emptyAt[i];
  const lastI = pos.empties[--pos.nEmpty];
  pos.empties[k] = lastI;
  pos.emptyAt[lastI] = k;
  pos.emptyAt[i] = -1;
}
function addEmpty(pos, i) {
  pos.emptyAt[i] = pos.nEmpty;
  pos.empties[pos.nEmpty++] = i;
}

/** Puts a stone (no captures, no ko: setting up a position, or as part of play) */
function put(pos, i, color) {
  const { board, W } = pos;
  board[i] = color;
  removeEmpty(pos, i);
  pos.head[i] = i; pos.nextS[i] = i; pos.size[i] = 1;
  pos.pl[i] = 0; pos.ls[i] = 0; pos.ls2[i] = 0;
  for (const q of [i - 1, i + 1, i - W, i + W]) {
    const c = board[q];
    if (c === EMPTY) { pos.pl[i]++; pos.ls[i] += q; pos.ls2[i] += q * q; }
    else if (c === BLACK || c === WHITE) {
      const h = pos.head[q];
      pos.pl[h]--; pos.ls[h] -= i; pos.ls2[h] -= i * i;
    }
  }
  for (const q of [i - 1, i + 1, i - W, i + W]) {
    if (board[q] === color && pos.head[q] !== pos.head[i]) merge(pos, pos.head[q], pos.head[i]);
  }
}

function merge(pos, a, b) {
  // the smaller chain joins the larger
  if (pos.size[a] < pos.size[b]) { const t = a; a = b; b = t; }
  let s = b;
  do { pos.head[s] = a; s = pos.nextS[s]; } while (s !== b);
  const t = pos.nextS[a]; pos.nextS[a] = pos.nextS[b]; pos.nextS[b] = t;
  pos.size[a] += pos.size[b];
  pos.pl[a] += pos.pl[b]; pos.ls[a] += pos.ls[b]; pos.ls2[a] += pos.ls2[b];
}

/** Takes a chain off the board; returns how many stones */
function capture(pos, h) {
  const { board, W } = pos;
  let s = h, count = 0;
  // first lift every stone, then give liberties back to the neighbours (a captured chain's own stones don't count)
  do { board[s] = EMPTY; addEmpty(pos, s); count++; s = pos.nextS[s]; } while (s !== h);
  s = h;
  do {
    for (const q of [s - 1, s + 1, s - W, s + W]) {
      const c = board[q];
      if (c === BLACK || c === WHITE) { const g = pos.head[q]; pos.pl[g]++; pos.ls[g] += s; pos.ls2[g] += s * s; }
    }
    const n = pos.nextS[s];
    pos.nextS[s] = s;
    s = n;
  } while (s !== h);
  return count;
}

export const inAtari = (pos, h) => pos.pl[h] > 0 && pos.pl[h] * pos.ls2[h] === pos.ls[h] * pos.ls[h];
export const atariLib = (pos, h) => pos.ls[h] / pos.pl[h];

let stamp = 1;
const marks = new Int32Array(23 * 23);
/** Up to `max` distinct liberties of the chain at head h */
export function libs(pos, h, max = 3) {
  const out = [];
  const { board, W } = pos;
  stamp++;
  let s = h;
  do {
    for (const q of [s - 1, s + 1, s - W, s + W]) {
      if (board[q] === EMPTY && marks[q] !== stamp) {
        marks[q] = stamp;
        out.push(q);
        if (out.length >= max) return out;
      }
    }
    s = pos.nextS[s];
  } while (s !== h);
  return out;
}

/** Whether a stone of `color` may go on i: empty, not the ko point, and not suicide */
export function legalAt(pos, i, color) {
  const { board, W } = pos;
  if (board[i] !== EMPTY || i === pos.ko) return false;
  const opp = 3 - color;
  for (const q of [i - 1, i + 1, i - W, i + W]) {
    const c = board[q];
    if (c === EMPTY) return true;
    if (c === color) { if (!inAtari(pos, pos.head[q])) return true; }
    else if (c === opp && inAtari(pos, pos.head[q])) return true;
  }
  return false;
}

/** An eye of `color` at i: every neighbour that colour (or the edge), and the diagonals too (one enemy diagonal allowed off the edge) */
export function isEye(pos, i, color) {
  const { board, W } = pos;
  if (board[i] !== EMPTY) return false;
  for (const q of [i - 1, i + 1, i - W, i + W]) { const c = board[q]; if (c !== color && c !== EDGE) return false; }
  let bad = 0, edge = 0;
  for (const q of [i - W - 1, i - W + 1, i + W - 1, i + W + 1]) {
    const c = board[q];
    if (c === EDGE) edge = 1;
    else if (c === 3 - color) bad++;
  }
  return bad + edge < 2;
}

/** Plays a move for the side to move, in place (assumes it's legal); i = 0 passes. Returns the stones it took */
export function play(pos, i) {
  const side = pos.turn;
  pos.last2 = pos.last;
  pos.last = i;
  pos.moves++;
  if (i === 0) { pos.passes++; pos.ko = -1; pos.turn = side ^ 1; return 0; }
  pos.passes = 0;
  const color = side + 1, opp = 3 - color;
  const { board, W } = pos;
  put(pos, i, color);
  let taken = 0, single = -1;
  for (const q of [i - 1, i + 1, i - W, i + W]) {
    if (board[q] === opp && pos.pl[pos.head[q]] === 0) {
      const n = capture(pos, pos.head[q]);
      if (n === 1) single = q;
      taken += n;
    }
  }
  pos.caps[side] += taken;
  const h = pos.head[i];
  pos.ko = taken === 1 && pos.size[h] === 1 && inAtari(pos, h) ? single : -1;
  pos.turn = side ^ 1;
  return taken;
}

/** Whether a stone of `color` at i (legal) would leave its own chain in atari without capturing anything */
export function selfAtari(pos, i, color) {
  const { board, W } = pos;
  const opp = 3 - color;
  stamp++;
  marks[i] = stamp;
  let count = 0, lib = -1;
  const note = (q) => { if (marks[q] !== stamp) { marks[q] = stamp; count++; lib = q; } };
  for (const q of [i - 1, i + 1, i - W, i + W]) {
    const c = board[q];
    if (c === EMPTY) note(q);
    else if (c === opp && inAtari(pos, pos.head[q])) return false; // it captures
    if (count >= 2) return false;
  }
  for (const q of [i - 1, i + 1, i - W, i + W]) {
    if (board[q] !== color) continue;
    const h = pos.head[q];
    let s = h;
    do {
      for (const r of [s - 1, s + 1, s - W, s + W]) if (board[r] === EMPTY) note(r);
      if (count >= 2) return false;
      s = pos.nextS[s];
    } while (s !== h);
  }
  void lib;
  return count < 2;
}

const neighbours8 = (pos, i) => { const W = pos.W; return [i - W - 1, i - W, i - W + 1, i - 1, i + 1, i + W - 1, i + W, i + W + 1]; };

/** The 3×3 code of i's neighbourhood (patterns.js) */
export function code3(pos, i) {
  const b = pos.board, W = pos.W;
  return b[i - W - 1] | (b[i - W] << 2) | (b[i - W + 1] << 4) | (b[i - 1] << 6) | (b[i + 1] << 8) | (b[i + W - 1] << 10) | (b[i + W] << 12) | (b[i + W + 1] << 14);
}

// ---- tactics: atari, escape, and ladders (Michi's fix_atari, with its two-liberty ladder reader)

/**
 * The chain at i, from the view of the side to move: if it's the opponent's and in atari, the capture; if it's ours and in atari,
 * the moves that save it (a counter-capture, or an extension that gains liberties: with `ladders`, one that isn't a lost ladder).
 * With `twolib` (by default as `ladders`), a chain of ours with two liberties is read as a ladder too: the attacking move, if the
 * ladder works. The tree's priors read ladders; the playouts don't, for speed. Returns { atari, moves }.
 */
export function fixAtari(pos, i, { single = false, ladders = false, twolib = ladders, depth = 0 } = {}) {
  const h = pos.head[i];
  const color = pos.board[i];
  if (!single && pos.size[h] === 1 && !inAtari(pos, h)) return NONE;
  const L = libs(pos, h, 3);
  const me = pos.turn + 1;
  if (L.length >= 2) {
    if (twolib && L.length === 2 && pos.size[h] > 1 && depth < 40) {
      const attack = readLadderAttack(pos, i, L[0], L[1], depth);
      if (attack) return { atari: false, moves: [attack] };
    }
    return NONE;
  }
  if (color !== me) return { atari: true, moves: [L[0]] };
  // ours, in atari: counter-capture a neighbour chain in atari, or escape
  const moves = [];
  const { board, W } = pos;
  let s = h;
  do {
    for (let d = 0; d < 4; d++) {
      const q = s + (d === 0 ? -1 : d === 1 ? 1 : d === 2 ? -W : W);
      if (board[q] === 3 - color) {
        const g = pos.head[q];
        if (inAtari(pos, g)) { const lib = atariLib(pos, g); if (!moves.includes(lib)) moves.push(lib); }
      }
    }
    s = pos.nextS[s];
  } while (s !== h);
  const l = L[0];
  if (legalAt(pos, l, color)) {
    if (ladders) {
      const esc = pos.clone();
      play(esc, l);
      const h2 = esc.head[l];
      const L2 = libs(esc, h2, 3);
      if (L2.length >= 3 || (L2.length === 2 && !readLadderAttack(esc, l, L2[0], L2[1], depth + 1))) moves.push(l);
    } else if (libsAfter(pos, l, color) >= 2) moves.push(l);
  }
  return { atari: true, moves };
}
const NONE = { atari: false, moves: [] };

/** How many liberties (up to 3) a stone of `color` at the empty point l would have, with the chains of ours it joins (no captures) */
export function libsAfter(pos, l, color) {
  const { board, W } = pos;
  stamp++;
  marks[l] = stamp;
  let count = 0;
  for (let d = 0; d < 4; d++) {
    const q = l + (d === 0 ? -1 : d === 1 ? 1 : d === 2 ? -W : W);
    const c = board[q];
    if (c === EMPTY) { if (marks[q] !== stamp) { marks[q] = stamp; if (++count >= 3) return count; } }
    else if (c === color) {
      const h = pos.head[q];
      let s = h;
      do {
        for (let e = 0; e < 4; e++) {
          const r = s + (e === 0 ? -1 : e === 1 ? 1 : e === 2 ? -W : W);
          if (board[r] === EMPTY && marks[r] !== stamp) { marks[r] = stamp; if (++count >= 3) return count; }
        }
        s = pos.nextS[s];
      } while (s !== h);
    }
  }
  return count;
}

/** Whether the chain at c (two liberties l1, l2) can be captured in a ladder: the attacking move that does it, or 0 */
function readLadderAttack(pos, c, l1, l2, depth) {
  for (const l of [l1, l2]) {
    if (!legalAt(pos, l, pos.turn + 1)) continue;
    const p = pos.clone();
    play(p, l);
    const r = fixAtari(p, c, { ladders: true, twolib: false, depth: depth + 1 });
    if (r.atari && !r.moves.length) return l;
  }
  return 0;
}

// ---- the playout policy

/** A move for the side to move, by the playout policy; 0 to pass */
export function policyMove(pos, rng, { patterns = true, tactics = true } = {}) {
  const color = pos.turn + 1;
  const ok = (i, saRate) => i > 0 && legalAt(pos, i, color) && !isEye(pos, i, color) && !(selfAtari(pos, i, color) && rng() < saRate);
  if (pos.last > 0) {
    if (tactics && rng() < 0.9) {
      // the last move and its neighbours: anything in atari (or a two-liberty chain of ours in a ladder)
      const cands = [];
      for (const c of [pos.last, ...neighbours8(pos, pos.last)]) {
        const v = pos.board[c];
        if (v === BLACK || v === WHITE) {
          const r = fixAtari(pos, c);
          for (const m of r.moves) if (!cands.includes(m)) cands.push(m);
        }
      }
      for (let k = cands.length; k > 0; k--) {
        const j = Math.floor(rng() * k);
        const m = cands[j];
        cands[j] = cands[k - 1];
        if (ok(m, 0.9)) return m;
      }
    }
    if (patterns && rng() < 0.95) {
      const cands = [];
      for (const src of [pos.last, pos.last2]) {
        if (src <= 0) continue;
        for (const c of neighbours8(pos, src)) if (pos.board[c] === EMPTY && PATTERNS[code3(pos, c)] && !cands.includes(c)) cands.push(c);
      }
      for (let k = cands.length; k > 0; k--) {
        const j = Math.floor(rng() * k);
        const m = cands[j];
        cands[j] = cands[k - 1];
        if (ok(m, 0.9)) return m;
      }
    }
  }
  return randomMove(pos, rng, 0.9);
}

/** A random sensible point (legal, not an own eye, mostly not self-atari); 0 if there's none */
export function randomMove(pos, rng, saRate = 0.9) {
  const color = pos.turn + 1;
  const n = pos.nEmpty;
  if (!n) return 0;
  for (let k = 0; k < 6; k++) {
    const i = pos.empties[Math.floor(rng() * n)];
    if (legalAt(pos, i, color) && !isEye(pos, i, color) && !(selfAtari(pos, i, color) && rng() < saRate)) return i;
  }
  const start = Math.floor(rng() * n);
  for (let k = 0; k < n; k++) {
    const i = pos.empties[(start + k) % n];
    if (legalAt(pos, i, color) && !isEye(pos, i, color) && !(selfAtari(pos, i, color) && rng() < saRate)) return i;
  }
  return 0;
}

// ---- counting

/** Who holds each point at the end of a playout (only eyes are left empty): Int8Array over the rules' points, 1 Black, −1 White */
export function ownerOf(pos, out = new Int8Array(pos.n * pos.n)) {
  const { board, W, n } = pos;
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const i = (y + 1) * W + x + 1, p = y * n + x;
    const c = board[i];
    if (c === BLACK) out[p] = 1;
    else if (c === WHITE) out[p] = -1;
    else {
      let seen = 0;
      for (const q of [i - 1, i + 1, i - W, i + W]) { const v = board[q]; if (v === BLACK || v === WHITE) seen |= v; }
      out[p] = seen === 1 ? 1 : seen === 2 ? -1 : 0;
    }
  }
  return out;
}

/** Black's area minus White's, minus komi (stones plus eyes: playouts end with only eyes empty) */
export function areaMargin(pos) {
  const { board, W, n } = pos;
  let b = 0, w = 0;
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const i = (y + 1) * W + x + 1;
    const c = board[i];
    if (c === BLACK) b++;
    else if (c === WHITE) w++;
    else {
      let seen = 0;
      for (const q of [i - 1, i + 1, i - W, i + W]) { const v = board[q]; if (v === BLACK || v === WHITE) seen |= v; }
      if (seen === 1) b++; else if (seen === 2) w++;
    }
  }
  return b - w - pos.komi;
}

/**
 * Who ends up holding each point, over `playouts` policy playouts from a bare board (b: the rules' cells, 0 empty, 1 black, 2 white),
 * half of them with each side to move first: a Float32Array over the rules' points, +1 Black always, −1 White always. Seeded, so the
 * same board gives the same map (the rules' dead-stone estimate uses it, and every page of a room must propose the same marking).
 */
export function ownership(b, n, toMove = BLACK, playouts = 48, seed = 1) {
  const pos = new Pos(n);
  for (let p = 0; p < n * n; p++) if (b[p]) put(pos, pos.index(p), b[p]);
  pos.komi = 0;
  let a = seed >>> 0 || 1;
  const rng = () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const sum = new Float32Array(n * n), own = new Int8Array(n * n);
  const max = n * n * 3;
  for (let k = 0; k < playouts; k++) {
    const p = pos.clone();
    p.turn = (k % 2 ? 3 - toMove : toMove) - 1;
    for (let i = 0; i < max && p.passes < 2; i++) play(p, policyMove(p, rng));
    ownerOf(p, own);
    for (let q = 0; q < n * n; q++) sum[q] += own[q];
  }
  for (let q = 0; q < n * n; q++) sum[q] /= Math.max(1, playouts);
  return sum;
}

/** Capture Go: the side that reached its target, or −1 */
export const captureWinner = (pos) => (pos.target ? (pos.caps[0] >= pos.target ? 0 : pos.caps[1] >= pos.target ? 1 : -1) : -1);

// ---- the search's game interface (shared/src/bots/mcts.js)

/**
 * @param o.rootMoves  the root's moves (mailbox indexes; 0 = pass): the rules' legal moves (superko is checked there only)
 * @param o.passOk     whether the tree may pass below the root (the opponent just passed, or the board is settled)
 */
export function game({ rootMoves = null, rootKey = null } = {}) {
  const pts = new Int8Array(0);
  void pts;
  return {
    clone: (pos) => pos.clone(),
    moves(pos) {
      if (rootMoves && rootKey === pos) { return rootMoves.slice(); }
      const color = pos.turn + 1;
      const out = [];
      for (let k = 0; k < pos.nEmpty; k++) {
        const i = pos.empties[k];
        if (legalAt(pos, i, color) && !isEye(pos, i, color)) out.push(i);
      }
      if (!out.length || pos.passes > 0) out.push(0);
      return out;
    },
    play: (pos, m) => { play(pos, m); },
    turn: (pos) => pos.turn,
    over: (pos) => pos.passes >= 2 || captureWinner(pos) >= 0,
    value(pos) {
      const cw = captureWinner(pos);
      if (cw >= 0) return cw === 0 ? 1 : 0;
      const m = areaMargin(pos);
      return m > 0 ? 1 : m < 0 ? 0 : 0.5;
    },
    playout: (pos, rng) => policyMove(pos, rng),
    owner: (pos) => ownerOf(pos),
    maxPlayout: 0, // set by the brain: three times the board's points
    prior: (pos, m) => prior(pos, m),
    key: (m) => m
  };
}

/**
 * The tactics of a position, read once per tree node (the prior asks for every child of the same position): the captures of the
 * opponent's chains in atari (by size), the moves that save a chain of ours in atari (ladder-read: running out of a lost ladder
 * isn't a save, and is marked `lost`), and the ladder captures of the opponent's two-liberty chains near the last move.
 */
let tacticPos = null, tacticAt = -1, tacticLast = -1, tactic = null;
export function tacticsOf(pos) {
  if (tacticPos === pos && tacticAt === pos.moves && tacticLast === pos.last && tactic) return tactic;
  const caps = new Map(), saves = new Set(), lost = new Set(), ladders = new Map();
  const { board, W, n } = pos;
  const me = pos.turn + 1;
  const seen = new Set();
  const lx = pos.last > 0 ? (pos.last % W) - 1 : -99, ly = pos.last > 0 ? ((pos.last / W) | 0) - 1 : -99;
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const i = (y + 1) * W + x + 1;
    const c = board[i];
    if (c !== BLACK && c !== WHITE) continue;
    const h = pos.head[i];
    if (seen.has(h)) continue;
    seen.add(h);
    const size = pos.size[h];
    if (inAtari(pos, h)) {
      const lib = atariLib(pos, h);
      if (c !== me) caps.set(lib, Math.max(caps.get(lib) ?? 0, size));
      else {
        const r = fixAtari(pos, i, { single: true, ladders: true, twolib: false });
        for (const m of r.moves) saves.add(m);
        if (!r.moves.includes(lib)) lost.add(lib);
      }
    } else if (c !== me && Math.abs(x - lx) <= 3 && Math.abs(y - ly) <= 3 && pos.pl[h] <= 8 && libs(pos, h, 3).length === 2) {
      const r = fixAtari(pos, i, { single: true, ladders: true, twolib: true });
      for (const m of r.moves) ladders.set(m, Math.max(ladders.get(m) ?? 0, size));
    }
  }
  tacticPos = pos; tacticAt = pos.moves; tacticLast = pos.last;
  tactic = { caps, saves, lost, ladders };
  return tactic;
}

/** A new child's starting bias, as virtual playouts [visits, wins] (wins for the side playing m) */
export function prior(pos, m) {
  const EVEN = 10;
  if (m === 0) return [EVEN, pos.passes > 0 ? 5 : 1];
  const n = pos.n, W = pos.W, color = pos.turn + 1;
  let v = EVEN, w = EVEN / 2;
  const x = (m % W) - 1, y = ((m / W) | 0) - 1;
  const line = Math.min(x, y, n - 1 - x, n - 1 - y); // 0: the first line
  const opening = pos.nEmpty > n * n * 0.75;
  if (n >= 9) {
    if (line === 0) { v += 10; w += pos.nEmpty > n * n * 0.4 ? 0 : 3; }
    else if (line === 1 && opening && n >= 13) { v += 6; w += 1; }
    else if ((line === 2 || line === 3) && opening) { v += 10; w += 8; }
  }
  // near the last move
  if (pos.last > 0) {
    const lx = (pos.last % W) - 1, ly = ((pos.last / W) | 0) - 1;
    if (Math.max(Math.abs(lx - x), Math.abs(ly - y)) <= 2) { v += 6; w += 4; }
  }
  if (PATTERNS[code3(pos, m)]) { v += 10; w += 8; }
  // captures, saves and ladders (read once for the position)
  const t = tacticsOf(pos);
  const cap = t.caps.get(m);
  if (cap) { v += 20; w += 18 + Math.min(10, cap * 2); }
  else if (selfAtari(pos, m, color)) { v += 20; w += 0; }
  if (t.saves.has(m)) { v += 14; w += 11; }
  else if (t.lost.has(m)) { v += 20; w += 1; }
  const ladder = t.ladders.get(m);
  if (ladder) { v += 14; w += 10 + Math.min(4, ladder); }
  return [v, w];
}
