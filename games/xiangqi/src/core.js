// Xiangqi's board and move generation, shared by the rules (rules.js) and the bot's engine (bot/engine.js): a 9×10 mailbox of small
// integers, with every piece's moves precomputed per point (the horse's leg, the elephant's eye, the palace, the river).
//
// Points: p = y * 9 + x, x = 0..8 from Red's left (files a–i), y = 0..9 from Red's back rank (ranks 0–9). Red (side 0) sits on ranks
// 0–4 and moves first; Black (side 1) on ranks 5–9. A piece is side * 8 + type; 0 is an empty point.
export const COLS = 9, ROWS = 10, POINTS = 90;
export const GENERAL = 1, ADVISOR = 2, ELEPHANT = 3, HORSE = 4, CHARIOT = 5, CANNON = 6, SOLDIER = 7;
export const TYPE_NAMES = ['', 'general', 'advisor', 'elephant', 'horse', 'chariot', 'cannon', 'soldier'];
/** The letters of the board string: Red upper case, Black lower case (K general, A advisor, B elephant, N horse, R chariot, C cannon, P soldier) */
export const LETTERS = '.KABNRCP';
export const FILES = 'abcdefghi';

export const xOf = (p) => p % 9;
export const yOf = (p) => (p / 9) | 0;
export const pointAt = (x, y) => y * 9 + x;
export const sideOf = (code) => code >> 3;
export const typeOf = (code) => code & 7;
export const code = (side, type) => side * 8 + type;
const inside = (x, y) => x >= 0 && x < 9 && y >= 0 && y < 10;
export const inPalace = (side, x, y) => x >= 3 && x <= 5 && (side === 0 ? y >= 0 && y <= 2 : y >= 7 && y <= 9);
export const ownHalf = (side, y) => (side === 0 ? y <= 4 : y >= 5);
/** A soldier past the river moves sideways too */
export const crossed = (side, y) => (side === 0 ? y >= 5 : y <= 4);

/** A point's name: 'e0' */
export const nameOf = (p) => FILES[xOf(p)] + yOf(p);
/** A point from its name, or -1 */
export function pointOf(name) {
  const m = /^([a-i])([0-9])$/.exec(String(name));
  return m ? pointAt(FILES.indexOf(m[1]), +m[2]) : -1;
}

// ---------------------------------------------------------------- the tables

const DIRS = [[0, 1], [0, -1], [-1, 0], [1, 0]]; // up (toward Black), down, left, right
/** RAYS[p][d]: the points from p outward in direction d (chariots, cannons, the flying general) */
export const RAYS = [];
/** HORSE_MOVES[p]: [to, leg] */
export const HORSE_MOVES = [];
/** HORSE_FROM[p]: [from, leg]: a horse on `from` attacks p unless `leg` is taken */
export const HORSE_FROM = [];
/** ELEPHANT_MOVES[side][p]: [to, eye] */
export const ELEPHANT_MOVES = [[], []];
export const ADVISOR_MOVES = [[], []];
export const GENERAL_MOVES = [[], []];
export const SOLDIER_MOVES = [[], []];
/** The palace's nine points per side */
export const PALACE = [[], []];

for (let p = 0; p < 90; p++) {
  const x = xOf(p), y = yOf(p);
  RAYS[p] = DIRS.map(([dx, dy]) => {
    const ray = [];
    for (let k = 1; inside(x + dx * k, y + dy * k); k++) ray.push(pointAt(x + dx * k, y + dy * k));
    return ray;
  });
  HORSE_MOVES[p] = [];
  HORSE_FROM[p] = [];
  for (const [dx, dy] of [[1, 2], [-1, 2], [1, -2], [-1, -2], [2, 1], [2, -1], [-2, 1], [-2, -1]]) {
    if (!inside(x + dx, y + dy)) continue;
    // the leg: one step along the long side of the L, next to the horse
    const leg = Math.abs(dy) === 2 ? pointAt(x, y + dy / 2) : pointAt(x + dx / 2, y);
    HORSE_MOVES[p].push([pointAt(x + dx, y + dy), leg]);
    // a horse on p + (dx, dy) reaching p: its leg is the point diagonally next to p, toward it
    HORSE_FROM[p].push([pointAt(x + dx, y + dy), pointAt(x + Math.sign(dx), y + Math.sign(dy))]);
  }
  for (const side of [0, 1]) {
    ELEPHANT_MOVES[side][p] = [];
    ADVISOR_MOVES[side][p] = [];
    GENERAL_MOVES[side][p] = [];
    SOLDIER_MOVES[side][p] = [];
    if (ownHalf(side, y)) {
      for (const [dx, dy] of [[2, 2], [2, -2], [-2, 2], [-2, -2]]) {
        if (inside(x + dx, y + dy) && ownHalf(side, y + dy)) ELEPHANT_MOVES[side][p].push([pointAt(x + dx, y + dy), pointAt(x + dx / 2, y + dy / 2)]);
      }
    }
    if (inPalace(side, x, y)) {
      PALACE[side].push(p);
      for (const [dx, dy] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) if (inPalace(side, x + dx, y + dy)) ADVISOR_MOVES[side][p].push(pointAt(x + dx, y + dy));
      for (const [dx, dy] of DIRS) if (inPalace(side, x + dx, y + dy)) GENERAL_MOVES[side][p].push(pointAt(x + dx, y + dy));
    }
    const fwd = side === 0 ? 1 : -1;
    if (inside(x, y + fwd)) SOLDIER_MOVES[side][p].push(pointAt(x, y + fwd));
    if (crossed(side, y)) for (const dx of [-1, 1]) if (inside(x + dx, y)) SOLDIER_MOVES[side][p].push(pointAt(x + dx, y));
  }
}

/** Where each side's pieces may stand at all (a lesson's set-up is checked against it) */
export function canStand(type, side, p) {
  const x = xOf(p), y = yOf(p);
  if (type === GENERAL || type === ADVISOR) {
    if (!inPalace(side, x, y)) return false;
    if (type === ADVISOR) return (x === 4) === (y === 1 || y === 8);
    return true;
  }
  if (type === ELEPHANT) {
    // the seven points an elephant can reach: (2,0) (6,0) (0,2) (4,2) (8,2) (2,4) (6,4), counted from its own back rank
    const fromHome = side === 0 ? y : 9 - y;
    return fromHome <= 4 && fromHome % 2 === 0 && (x + fromHome) % 4 === 2;
  }
  if (type === SOLDIER) {
    const fromHome = side === 0 ? y : 9 - y;
    if (fromHome < 3) return false;
    return fromHome >= 5 || x % 2 === 0;
  }
  return true;
}

// ---------------------------------------------------------------- moves and attacks

/** A move as one integer: from << 7 | to */
export const mv = (from, to) => (from << 7) | to;
export const fromOf = (m) => m >> 7;
export const toOf = (m) => m & 127;

/**
 * The pseudo-legal moves of `side` (the general's safety unchecked) pushed onto `out` as integers; with `capturesOnly`, captures only.
 * `only`: just the piece on that point.
 */
export function generate(b, side, out = [], capturesOnly = false, only = -1) {
  const lo = only >= 0 ? only : 0, hi = only >= 0 ? only + 1 : 90;
  for (let p = lo; p < hi; p++) {
    const c = b[p];
    if (!c || c >> 3 !== side) continue;
    switch (c & 7) {
      case CHARIOT:
        for (const ray of RAYS[p]) {
          for (const q of ray) {
            const t = b[q];
            if (!t) { if (!capturesOnly) out.push((p << 7) | q); continue; }
            if (t >> 3 !== side) out.push((p << 7) | q);
            break;
          }
        }
        break;
      case CANNON:
        for (const ray of RAYS[p]) {
          let screen = false;
          for (const q of ray) {
            const t = b[q];
            if (!screen) {
              if (!t) { if (!capturesOnly) out.push((p << 7) | q); } else screen = true;
            } else if (t) {
              if (t >> 3 !== side) out.push((p << 7) | q);
              break;
            }
          }
        }
        break;
      case HORSE:
        for (const [q, leg] of HORSE_MOVES[p]) {
          if (b[leg]) continue;
          const t = b[q];
          if (t ? t >> 3 !== side : !capturesOnly) out.push((p << 7) | q);
        }
        break;
      case ELEPHANT:
        for (const [q, eye] of ELEPHANT_MOVES[side][p]) {
          if (b[eye]) continue;
          const t = b[q];
          if (t ? t >> 3 !== side : !capturesOnly) out.push((p << 7) | q);
        }
        break;
      case ADVISOR:
        for (const q of ADVISOR_MOVES[side][p]) { const t = b[q]; if (t ? t >> 3 !== side : !capturesOnly) out.push((p << 7) | q); }
        break;
      case GENERAL:
        for (const q of GENERAL_MOVES[side][p]) { const t = b[q]; if (t ? t >> 3 !== side : !capturesOnly) out.push((p << 7) | q); }
        break;
      case SOLDIER:
        for (const q of SOLDIER_MOVES[side][p]) { const t = b[q]; if (t ? t >> 3 !== side : !capturesOnly) out.push((p << 7) | q); }
        break;
    }
  }
  return out;
}

/** The point of `side`'s general, or -1 */
export function generalOf(b, side) {
  const g = side * 8 + GENERAL;
  for (const p of PALACE[side]) if (b[p] === g) return p;
  return -1;
}

/**
 * Whether `by` attacks point `sq` (a general's point: check). Chariots, cannons over one screen, horses whose leg is free, soldiers in
 * front (and beside, once across the river), and the other general on the same file with nothing between (the flying general).
 */
export function attacked(b, sq, by) {
  const R = by * 8 + CHARIOT, Cn = by * 8 + CANNON, G = by * 8 + GENERAL, H = by * 8 + HORSE, S = by * 8 + SOLDIER;
  const rays = RAYS[sq];
  for (let d = 0; d < 4; d++) {
    const ray = rays[d];
    let i = 0;
    for (; i < ray.length; i++) {
      const t = b[ray[i]];
      if (t) { if (t === R || (t === G && d < 2)) return true; break; }
    }
    for (i++; i < ray.length; i++) {
      const t = b[ray[i]];
      if (t) { if (t === Cn) return true; break; }
    }
  }
  for (const [from, leg] of HORSE_FROM[sq]) if (b[from] === H && !b[leg]) return true;
  const x = sq % 9, y = (sq / 9) | 0;
  const yy = by === 0 ? y - 1 : y + 1;
  if (yy >= 0 && yy < 10 && b[yy * 9 + x] === S) return true;
  if (crossed(by, y)) {
    if (x > 0 && b[sq - 1] === S) return true;
    if (x < 8 && b[sq + 1] === S) return true;
  }
  return false;
}

export function inCheck(b, side) {
  const g = generalOf(b, side);
  return g >= 0 && attacked(b, g, side ^ 1);
}

/** Whether a pseudo-legal move keeps the mover's general safe (played and taken back in place) */
export function isLegal(b, side, m) {
  const from = m >> 7, to = m & 127;
  const piece = b[from], cap = b[to];
  b[to] = piece; b[from] = 0;
  const ok = !inCheck(b, side);
  b[from] = piece; b[to] = cap;
  return ok;
}

/** Every legal move of `side`, as integers */
export function legalMoves(b, side, capturesOnly = false, only = -1) {
  const out = generate(b, side, [], capturesOnly, only);
  let n = 0;
  for (const m of out) if (isLegal(b, side, m)) out[n++] = m;
  out.length = n;
  return out;
}

/** Whether either side still has a piece that can cross the river and attack (chariot, horse, cannon or soldier) */
export function hasAttackers(b, side) {
  for (let p = 0; p < 90; p++) {
    const c = b[p];
    if (c && c >> 3 === side) { const t = c & 7; if (t >= HORSE) return true; }
  }
  return false;
}

// ---------------------------------------------------------------- the board as a string (the rules' JSON-safe state)

export const START = 'RNBAKABNR' + '.........' + '.C.....C.' + 'P.P.P.P.P' + '.........' + '.........' + 'p.p.p.p.p' + '.c.....c.' + '.........' + 'rnbakabnr';

export function decode(str) {
  const b = new Int8Array(90);
  for (let p = 0; p < 90; p++) {
    const ch = str[p];
    if (ch === '.') continue;
    const up = ch.toUpperCase();
    b[p] = (ch === up ? 0 : 8) + LETTERS.indexOf(up);
  }
  return b;
}

export function encode(b) {
  let s = '';
  for (let p = 0; p < 90; p++) {
    const c = b[p];
    s += c ? (c >> 3 ? LETTERS[c & 7].toLowerCase() : LETTERS[c & 7]) : '.';
  }
  return s;
}
