// The Go board, as plain functions over a flat array (the rules, the view, explain and the lessons use these; the bot has a faster
// engine of its own in bot/engine.js). A board of size n is an array of n * n cells, point = y * n + x, y = 0 on Black's side (row 1
// in Go's coordinates) and x = 0 on the left (column A). A cell is 0 empty, 1 black, 2 white: a side s (0 Black, 1 White) plays the
// colour s + 1.
export const EMPTY = 0, BLACK = 1, WHITE = 2;
export const colorOf = (side) => side + 1;
export const other = (color) => 3 - color;

/** Go's column letters: A–T without I */
export const LETTERS = 'ABCDEFGHJKLMNOPQRSTUVWXYZ';

/** A point's name, 'D4' */
export function nameOf(point, n) {
  return `${LETTERS[point % n]}${Math.floor(point / n) + 1}`;
}

/** A point from its name ('D4', 'd4'); null if it isn't on the board */
export function parsePoint(name, n) {
  const m = /^([A-HJ-Za-hj-z])(\d{1,2})$/.exec(String(name).trim());
  if (!m) return null;
  const x = LETTERS.indexOf(m[1].toUpperCase()), y = Number(m[2]) - 1;
  if (x < 0 || x >= n || y < 0 || y >= n) return null;
  return y * n + x;
}

const NEIGHBOURS = new Map();
/** The orthogonal neighbours of every point of an n × n board */
export function neighbours(n) {
  let t = NEIGHBOURS.get(n);
  if (!t) {
    t = [];
    for (let p = 0; p < n * n; p++) {
      const x = p % n, y = (p / n) | 0, list = [];
      if (x > 0) list.push(p - 1);
      if (x < n - 1) list.push(p + 1);
      if (y > 0) list.push(p - n);
      if (y < n - 1) list.push(p + n);
      t.push(list);
    }
    NEIGHBOURS.set(n, t);
  }
  return t;
}

/** The diagonal neighbours of a point */
export function diagonals(p, n) {
  const x = p % n, y = (p / n) | 0, out = [];
  for (const [dx, dy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
    const a = x + dx, b = y + dy;
    if (a >= 0 && a < n && b >= 0 && b < n) out.push(b * n + a);
  }
  return out;
}

/** The chain (string) of stones through p, and its liberties: { color, stones: [points], libs: [points] } */
export function chainAt(b, n, p) {
  const color = b[p];
  if (!color) return null;
  const nb = neighbours(n);
  const seen = new Set([p]), libs = new Set(), stones = [p];
  for (let i = 0; i < stones.length; i++) {
    for (const q of nb[stones[i]]) {
      if (b[q] === EMPTY) libs.add(q);
      else if (b[q] === color && !seen.has(q)) { seen.add(q); stones.push(q); }
    }
  }
  return { color, stones, libs: [...libs] };
}

/** Every chain on the board */
export function chains(b, n) {
  const seen = new Uint8Array(n * n), out = [];
  for (let p = 0; p < n * n; p++) {
    if (!b[p] || seen[p]) continue;
    const c = chainAt(b, n, p);
    for (const s of c.stones) seen[s] = 1;
    out.push(c);
  }
  return out;
}

/**
 * A stone of `color` played at p (which must be empty): the board after it and what it took, or null for suicide.
 * Returns { board, captured: [points] }.
 */
export function tryPlay(b, n, p, color) {
  const nb = neighbours(n);
  const board = b.slice();
  board[p] = color;
  const captured = [];
  const opp = other(color);
  for (const q of nb[p]) {
    if (board[q] !== opp) continue;
    const c = chainAt(board, n, q);
    if (c.libs.length === 0) for (const s of c.stones) { board[s] = EMPTY; captured.push(s); }
  }
  if (!captured.length && chainAt(board, n, p).libs.length === 0) return null;
  return { board, captured };
}

// ---- hashing (positional superko): two Zobrist halves, 21 + 32 bits, as one safe integer
const ZH = [], ZL = [];
{
  let s = 0x2545f491;
  const next = () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return (t ^ (t >>> 14)) >>> 0; };
  for (let i = 0; i < 19 * 19 * 2; i++) { ZH.push(next() & 0x1fffff); ZL.push(next()); }
}
/** The board's hash (stones only: positional superko ignores whose turn it is) */
export function hashOf(b) {
  let hi = 0, lo = 0;
  for (let p = 0; p < b.length; p++) if (b[p]) { const k = p * 2 + b[p] - 1; hi ^= ZH[k]; lo ^= ZL[k]; }
  return hi * 4294967296 + (lo >>> 0);
}
/** The hash after stones are added and removed: changes [[point, color]] toggled */
export function hashToggle(h, changes) {
  let hi = Math.floor(h / 4294967296), lo = h % 4294967296;
  for (const [p, color] of changes) { const k = p * 2 + color - 1; hi ^= ZH[k]; lo = (lo ^ ZL[k]) >>> 0; }
  return hi * 4294967296 + (lo >>> 0);
}

// ---- eyes and areas

/** Whether p is an eye of `color`: every neighbour that colour, and the diagonals mostly too (one enemy diagonal allowed off the edge) */
export function isEye(b, n, p, color) {
  if (b[p] !== EMPTY) return false;
  for (const q of neighbours(n)[p]) if (b[q] !== color) return false;
  const diag = diagonals(p, n);
  let bad = 0;
  for (const q of diag) if (b[q] === other(color)) bad++;
  return diag.length < 4 ? bad === 0 : bad <= 1;
}

/**
 * Who holds each point, by area: a stone holds its point, and an empty region bordered by one colour only is that colour's.
 * `dead`: points whose stones count as removed. Returns an Int8Array: 1 Black, 2 White, 0 neither (dame).
 */
export function areaMap(b, n, dead = []) {
  const board = b.slice();
  for (const p of dead) board[p] = EMPTY;
  const nb = neighbours(n);
  const owner = new Int8Array(n * n);
  const seen = new Uint8Array(n * n);
  for (let p = 0; p < n * n; p++) {
    if (board[p]) { owner[p] = board[p]; continue; }
    if (seen[p]) continue;
    const region = [p];
    seen[p] = 1;
    let borders = 0; // bit 1 black, bit 2 white
    for (let i = 0; i < region.length; i++) {
      for (const q of nb[region[i]]) {
        if (board[q]) borders |= board[q];
        else if (!seen[q]) { seen[q] = 1; region.push(q); }
      }
    }
    const who = borders === 1 ? BLACK : borders === 2 ? WHITE : EMPTY;
    for (const q of region) owner[q] = who;
  }
  return owner;
}

/** The area score: { black, white, stones: [b, w], territory: [b, w] } (komi not included) */
export function areaScore(b, n, dead = []) {
  const owner = areaMap(b, n, dead);
  const deadSet = new Set(dead);
  const stones = [0, 0], territory = [0, 0];
  for (let p = 0; p < n * n; p++) {
    if (!owner[p]) continue;
    const s = owner[p] - 1;
    if (b[p] && !deadSet.has(p)) stones[s]++;
    else territory[s]++;
  }
  return { black: stones[0] + territory[0], white: stones[1] + territory[1], stones, territory, owner };
}

// ---- star points and handicap stones

/** Go's star points (hoshi) as points */
export function starPoints(n) {
  if (n < 7) return n === 5 ? [12] : [];
  const e = n >= 13 ? 3 : 2, m = (n - 1) / 2, f = n - 1 - e;
  const xy = [[e, e], [f, f], [f, e], [e, f]];
  if (n % 2 === 1) xy.push([m, m]);
  if (n >= 15 && n % 2 === 1) xy.push([e, m], [f, m], [m, e], [m, f]);
  return xy.map(([x, y]) => y * n + x);
}

/** Where handicap stones go, in the usual order (two on opposite corners, then the others; the centre for odd counts) */
export function handicapPoints(n, count) {
  if (count < 2 || n < 7) return [];
  const e = n >= 13 ? 3 : 2, m = (n - 1) / 2, f = n - 1 - e;
  const P = (x, y) => y * n + x;
  // Black's lower-left is (e, e); the second stone goes on the opposite corner
  const corners = [P(f, f), P(e, e), P(f, e), P(e, f)];
  const sides = [P(e, m), P(f, m), P(m, e), P(m, f)];
  const centre = P(m, m);
  const max = n >= 13 ? 9 : n === 9 ? 5 : 4;
  const k = Math.min(count, max);
  if (k <= 4) return corners.slice(0, k);
  if (n < 13) return [...corners, centre].slice(0, k);
  if (k === 5) return [...corners, centre];
  if (k === 6) return [...corners, sides[0], sides[1]];
  if (k === 7) return [...corners, sides[0], sides[1], centre];
  if (k === 8) return [...corners, ...sides];
  return [...corners, ...sides, centre];
}

// ---- a quick, deterministic estimate of which stones are dead (the rules' starting marking after two passes)

function rng32(seed) {
  let a = seed >>> 0 || 1;
  return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

/**
 * One light playout from b: random moves that don't fill their own eyes or throw a group into atari; stops after two passes. The
 * final board. Moves are played in place, and the empty points kept in a list, so a playout on 19 × 19 costs a few milliseconds.
 */
function lightPlayout(b0, n, toMove, rnd) {
  const b = Array.from(b0);
  const N = n * n;
  const nb = neighbours(n);
  const empties = [], at = new Int32Array(N).fill(-1);
  const add = (p) => { at[p] = empties.length; empties.push(p); };
  const drop = (p) => { const i = at[p], last = empties.pop(); if (last !== p) { empties[i] = last; at[last] = i; } at[p] = -1; };
  for (let p = 0; p < N; p++) if (!b[p]) add(p);
  const libsOf = (p) => { const c = chainAt(b, n, p); return c; };
  /** Plays p in place if it's a sensible move: true if played */
  const attempt = (p, color, ko) => {
    if (p === ko || isEye(b, n, p, color)) return 0;
    b[p] = color;
    const opp = other(color);
    let taken = null;
    for (const q of nb[p]) {
      if (b[q] !== opp) continue;
      const c = libsOf(q);
      if (c.libs.length === 0) { taken ??= []; for (const s of c.stones) { b[s] = EMPTY; taken.push(s); } }
    }
    const own = libsOf(p);
    if (own.libs.length === 0 || (own.libs.length === 1 && own.stones.length > 1 && !taken)) {
      b[p] = EMPTY;
      return 0;
    }
    drop(p);
    if (taken) for (const s of taken) add(s);
    return taken && taken.length === 1 && own.stones.length === 1 && own.libs.length === 1 ? taken[0] + 1 : -1;
  };
  let color = toMove, passes = 0, ko = -1;
  for (let move = 0; move < N * 3 && passes < 2; move++) {
    let r = 0;
    // a few random picks, then every empty point from a random start
    for (let k = 0; k < 6 && !r && empties.length; k++) r = attempt(empties[Math.floor(rnd() * empties.length)], color, ko);
    if (!r && empties.length) {
      const start = Math.floor(rnd() * empties.length), list = empties.slice();
      for (let k = 0; k < list.length && !r; k++) r = attempt(list[(start + k) % list.length], color, ko);
    }
    if (r) { passes = 0; ko = r > 0 ? r - 1 : -1; } else { passes++; ko = -1; }
    color = other(color);
  }
  return b;
}

/**
 * The stones that look dead: each chain whose points end up, over a few light playouts, mostly held by the other colour.
 * Deterministic (seeded by the board), so every page proposes the same marking.
 */
export function estimateDead(b, n, toMove = BLACK, playouts = null) {
  const count = playouts ?? (n <= 9 ? 48 : n <= 13 ? 32 : 24);
  const rnd = rng32(hashOf(b) % 4294967296);
  const own = new Float32Array(n * n);
  for (let k = 0; k < count; k++) {
    const end = lightPlayout(b, n, k % 2 ? other(toMove) : toMove, rnd);
    const area = areaMap(end, n);
    for (let p = 0; p < n * n; p++) own[p] += area[p] === BLACK ? 1 : area[p] === WHITE ? -1 : 0;
  }
  const dead = [];
  for (const c of chains(b, n)) {
    let sum = 0;
    for (const s of c.stones) sum += own[s];
    const mean = sum / c.stones.length / count; // +1: Black holds it, -1: White does
    const mine = c.color === BLACK ? mean : -mean;
    if (mine < -0.3) dead.push(...c.stones);
  }
  return dead.sort((a, z) => a - z);
}
