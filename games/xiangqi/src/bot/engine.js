// The Xiangqi engine for the shared alpha-beta search (shared/src/bots/alphabeta.js): core.js's mailbox kept in place (make and
// unmake), Zobrist hashing, and the evaluation: material (chariot 900, cannon 450, horse 400, advisor and elephant 200, soldier 100,
// rising to about 200 across the river), piece-square tables, the general's guard (advisors and elephants against the attackers left),
// cannons and horses by the stage of the game, and a cannon on the enemy general's file. Scores are from the side to move's view.
//
// Repetition in the search: a position met again along the line (or earlier in the game) is a draw, unless one side gave check with
// every one of its moves round the cycle: that side loses (the rules' perpetual check). Chases are left to the rules (brain.js steps
// round a move that would lose by them).
import { MATE } from '@board/shared/bots/alphabeta.js';
import {
  GENERAL, ADVISOR, ELEPHANT, HORSE, CHARIOT, CANNON, SOLDIER, RAYS, generate, isLegal, attacked, generalOf, decode, crossed
} from '../core.js';

export const VALUE = [0, 0, 200, 200, 400, 900, 450, 100];
/** A repetition lost by perpetual check, in the search's units (well below a mate, well above any material) */
export const PERPETUAL = 2500;

// Piece-square bonuses from Red's view: row 0 is Red's back rank (index y * 9 + x). Black reads them mirrored (9 - y).
// Adapted from ElephantEye's tables (rescaled to these units, material taken out).
const T = (rows) => Int16Array.from(rows.reverse().flat());
const PST = [];
PST[GENERAL] = T([
  [0, 0, 0, 0, 0, 0, 0, 0, 0], [0, 0, 0, 0, 0, 0, 0, 0, 0], [0, 0, 0, 0, 0, 0, 0, 0, 0], [0, 0, 0, 0, 0, 0, 0, 0, 0], [0, 0, 0, 0, 0, 0, 0, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0, 0], [0, 0, 0, 0, 0, 0, 0, 0, 0],
  [0, 0, 0, -18, -24, -18, 0, 0, 0], // y = 2
  [0, 0, 0, -8, -10, -8, 0, 0, 0], // y = 1
  [0, 0, 0, 2, 6, 2, 0, 0, 0] // y = 0
]);
PST[ADVISOR] = T([
  [0, 0, 0, 0, 0, 0, 0, 0, 0], [0, 0, 0, 0, 0, 0, 0, 0, 0], [0, 0, 0, 0, 0, 0, 0, 0, 0], [0, 0, 0, 0, 0, 0, 0, 0, 0], [0, 0, 0, 0, 0, 0, 0, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0, 0], [0, 0, 0, 0, 0, 0, 0, 0, 0],
  [0, 0, 0, -4, 0, -4, 0, 0, 0],
  [0, 0, 0, 0, 10, 0, 0, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0, 0]
]);
PST[ELEPHANT] = T([
  [0, 0, 0, 0, 0, 0, 0, 0, 0], [0, 0, 0, 0, 0, 0, 0, 0, 0], [0, 0, 0, 0, 0, 0, 0, 0, 0], [0, 0, 0, 0, 0, 0, 0, 0, 0], [0, 0, 0, 0, 0, 0, 0, 0, 0],
  [0, 0, -6, 0, 0, 0, -6, 0, 0], // y = 4
  [0, 0, 0, 0, 0, 0, 0, 0, 0],
  [-8, 0, 0, 0, 12, 0, 0, 0, -8], // y = 2
  [0, 0, 0, 0, 0, 0, 0, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0, 0]
]);
const EE = (rows, base, k) => rows.map((r) => r.map((v) => Math.round((v - base) * k)));
PST[HORSE] = T(EE([
  [90, 90, 90, 96, 90, 96, 90, 90, 90],
  [90, 96, 103, 97, 94, 97, 103, 96, 90],
  [92, 98, 99, 103, 99, 103, 99, 98, 92],
  [93, 108, 100, 107, 100, 107, 100, 108, 93],
  [90, 100, 99, 103, 104, 103, 99, 100, 90],
  [90, 98, 101, 102, 103, 102, 101, 98, 90],
  [92, 94, 98, 95, 98, 95, 98, 94, 92],
  [93, 92, 94, 95, 92, 95, 94, 92, 93],
  [85, 90, 92, 93, 78, 93, 92, 90, 85],
  [88, 85, 90, 88, 90, 88, 90, 85, 88]
], 92, 4));
PST[CHARIOT] = T(EE([
  [206, 208, 207, 213, 214, 213, 207, 208, 206],
  [206, 212, 209, 216, 233, 216, 209, 212, 206],
  [206, 208, 207, 214, 216, 214, 207, 208, 206],
  [206, 213, 213, 216, 216, 216, 213, 213, 206],
  [208, 211, 211, 214, 215, 214, 211, 211, 208],
  [208, 212, 212, 214, 215, 214, 212, 212, 208],
  [204, 209, 204, 212, 214, 212, 204, 209, 204],
  [198, 208, 204, 212, 212, 212, 204, 208, 198],
  [200, 208, 206, 212, 200, 212, 206, 208, 200],
  [194, 206, 204, 212, 200, 212, 204, 206, 194]
], 208, 4));
PST[CANNON] = T(EE([
  [100, 100, 96, 91, 90, 91, 96, 100, 100],
  [98, 98, 96, 92, 89, 92, 96, 98, 98],
  [97, 97, 96, 91, 92, 91, 96, 97, 97],
  [96, 99, 99, 98, 100, 98, 99, 99, 96],
  [96, 96, 96, 96, 100, 96, 96, 96, 96],
  [95, 96, 99, 96, 100, 96, 99, 96, 95],
  [96, 96, 96, 96, 96, 96, 96, 96, 96],
  [97, 96, 100, 99, 101, 99, 100, 96, 97],
  [96, 97, 98, 98, 98, 98, 98, 97, 96],
  [96, 96, 97, 99, 99, 99, 97, 96, 96]
], 96, 4.5));
PST[SOLDIER] = T([
  [0, 10, 20, 40, 50, 40, 20, 10, 0], // y = 9: the far rank
  [80, 100, 130, 170, 180, 170, 130, 100, 80],
  [90, 110, 130, 160, 170, 160, 130, 110, 90],
  [90, 100, 120, 140, 150, 140, 120, 100, 90],
  [70, 80, 90, 110, 120, 110, 90, 80, 70], // y = 5: just across
  [5, 0, 15, 0, 25, 0, 15, 0, 5],
  [0, 0, 5, 0, 15, 0, 5, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0, 0], [0, 0, 0, 0, 0, 0, 0, 0, 0], [0, 0, 0, 0, 0, 0, 0, 0, 0]
]);
PST[0] = new Int16Array(90);

/** SQ[code][p]: material + the square's bonus, from that piece's side's view */
const SQ = [];
for (let c = 0; c < 16; c++) {
  SQ[c] = new Int16Array(90);
  const t = c & 7, side = c >> 3;
  if (!t) continue;
  for (let p = 0; p < 90; p++) {
    const x = p % 9, y = (p / 9) | 0;
    const q = side === 0 ? p : (9 - y) * 9 + x;
    SQ[c][p] = VALUE[t] + PST[t][q];
  }
}

// Zobrist keys: piece code × point, and the side to move
const Z = new Int32Array(16 * 90 + 1);
{
  let s = 0x2545f491;
  for (let i = 0; i < Z.length; i++) {
    s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    Z[i] = (t ^ (t >>> 14)) | 0;
  }
}
const ZSIDE = Z[16 * 90];

export function hashOf(b, side) {
  let h = side ? ZSIDE : 0;
  for (let p = 0; p < 90; p++) if (b[p]) h ^= Z[b[p] * 90 + p];
  return h | 0;
}

/** Material and squares from Red's view, and the piece counts */
function tally(b) {
  let score = 0;
  const count = new Int8Array(16);
  for (let p = 0; p < 90; p++) {
    const c = b[p];
    if (!c) continue;
    count[c]++;
    score += c >> 3 ? -SQ[c][p] : SQ[c][p];
  }
  return { score, count };
}

/**
 * A search position from a rules state; history: the game's earlier states, so a repetition with them is seen (and a perpetual check
 * over them judged)
 */
export function positionFrom(state, history = []) {
  const b = decode(state.b);
  const { score, count } = tally(b);
  const path = [], checks = [];
  // only the plies since the last capture can repeat
  const from = Math.max(0, history.length - state.quiet);
  for (let i = from; i < history.length; i++) { const h = history[i]; path.push(hashOf(decode(h.b), h.turn)); checks.push(!!h.check); }
  return {
    b, side: state.turn, hash: hashOf(b, state.turn), score, count, check: !!state.check, quiet: state.quiet,
    stack: [], path, checks, exclude: null
  };
}

/** The search's move: from << 7 | to, with the captured piece above (so ordering needs no board) */
const withCapture = (b, m) => m | (b[m & 127] << 14);
export const plain = (m) => m & 16383;

const GUARD_MISS = [0, 0, 26, 16]; // per missing advisor (index ADVISOR) and elephant (ELEPHANT)

export function evaluate(pos) {
  const { b, count } = pos;
  let s = pos.score;
  const pieces = count.reduce((a, n) => a + n, 0);
  // cannons are worth more with many pieces on the board (screens), horses less
  const stage = pieces - 18;
  s += (count[CANNON] - count[8 + CANNON]) * stage * 2 - (count[HORSE] - count[8 + HORSE]) * stage * 1.5;
  // the general's guard against the enemy's attackers: chariots count double
  for (const side of [0, 1]) {
    const o = (side ^ 1) * 8;
    const attack = 2 * count[o + CHARIOT] + count[o + HORSE] + count[o + CANNON] + (count[o + SOLDIER] > 2 ? 1 : 0);
    const miss = (2 - count[side * 8 + ADVISOR]) * GUARD_MISS[ADVISOR] + (2 - count[side * 8 + ELEPHANT]) * GUARD_MISS[ELEPHANT];
    const pen = (miss * attack) / 4;
    s += side ? pen : -pen;
  }
  // a cannon on the enemy general's file or rank: nothing between (a "hollow cannon") or one screen
  for (const side of [0, 1]) {
    const g = generalOf(b, side ^ 1);
    if (g < 0) continue;
    const cn = side * 8 + CANNON;
    let bonus = 0;
    for (const ray of RAYS[g]) {
      let k = 0;
      for (; k < ray.length && !b[ray[k]]; k++);
      if (k < ray.length && b[ray[k]] === cn) bonus += 60;
      else if (k < ray.length) {
        let j = k + 1;
        for (; j < ray.length && !b[ray[j]]; j++);
        if (j < ray.length && b[ray[j]] === cn) bonus += 12;
      }
    }
    s += side ? -bonus : bonus;
  }
  return pos.side === 0 ? s : -s;
}

/** Legal moves of the side to move (with their captures folded in); capturesOnly for the quiescence search */
function movesOf(pos, capturesOnly) {
  const { b, side } = pos;
  const out = generate(b, side, [], capturesOnly);
  let n = 0;
  for (const m of out) if (isLegal(b, side, m)) out[n++] = withCapture(b, m);
  out.length = n;
  if (pos.exclude && pos.stack.length === 0) return out.filter((m) => !pos.exclude.has(plain(m)));
  return out;
}

export function createEngine() {
  const engine = {
    moves: (pos) => movesOf(pos, false),
    noisy: (pos) => movesOf(pos, true),
    make(pos, m) {
      const b = pos.b;
      const from = (m >> 7) & 127, to = m & 127;
      const piece = b[from], cap = b[to];
      pos.path.push(pos.hash);
      pos.checks.push(pos.check);
      pos.stack.push(cap, pos.quiet, pos.check ? 1 : 0, pos.score);
      const sgn = piece >> 3 ? -1 : 1;
      pos.score += sgn * (SQ[piece][to] - SQ[piece][from]);
      let h = pos.hash ^ Z[piece * 90 + from] ^ Z[piece * 90 + to] ^ ZSIDE;
      if (cap) {
        pos.score += sgn * SQ[cap][to];
        h ^= Z[cap * 90 + to];
        pos.count[cap]--;
        pos.quiet = 0;
      } else pos.quiet++;
      b[to] = piece; b[from] = 0;
      pos.hash = h | 0;
      pos.side ^= 1;
      const g = generalOf(b, pos.side);
      pos.check = g >= 0 && attacked(b, g, pos.side ^ 1);
    },
    unmake(pos, m) {
      const b = pos.b;
      const from = (m >> 7) & 127, to = m & 127;
      pos.score = pos.stack.pop();
      pos.check = pos.stack.pop() === 1;
      pos.quiet = pos.stack.pop();
      const cap = pos.stack.pop();
      b[from] = b[to]; b[to] = cap;
      if (cap) pos.count[cap]++;
      pos.side ^= 1;
      pos.hash = pos.path.pop();
      pos.checks.pop();
    },
    /** A null move (the search's pass): the line can't repeat across it */
    pass(pos, on) {
      if (on) {
        pos.path.push(pos.hash);
        pos.checks.push(pos.check);
        pos.stack.push(pos.quiet);
        pos.quiet = 0;
        pos.side ^= 1;
        pos.hash = (pos.hash ^ ZSIDE) | 0;
      } else {
        pos.side ^= 1;
        pos.quiet = pos.stack.pop();
        pos.hash = pos.path.pop();
        pos.checks.pop();
      }
    },
    evaluate,
    hash: (pos) => pos.hash,
    key: (m) => m & 16383,
    // captures first, the most valuable victim by the least valuable attacker (the attacker isn't in the move: by victim alone)
    order: (pos, m) => (m >> 14 ? 1 + VALUE[(m >> 14) & 7] / 100 : 0),
    forced: (pos) => pos.check,
    terminal(pos, ply, moves) {
      if (!moves.length) return -MATE + ply; // mate or stalemate: no legal move loses
      if (pos.quiet >= 120) return 0;
      if (ply > 0 && pos.quiet >= 4) {
        const path = pos.path, n = path.length, h = pos.hash;
        for (let j = n - 4; j >= 0 && j >= n - pos.quiet; j -= 2) {
          if (path[j] !== h) continue;
          // round the cycle j … now: did either side check with every move?
          let usChecked = true, themChecked = pos.check;
          const checks = pos.checks;
          for (let k = j + 1; k < n; k++) {
            if ((n - k) % 2 === 1) { if (!checks[k]) usChecked = false; } // reached by our move: the opponent to move there
            else if (!checks[k]) themChecked = false;
          }
          if (themChecked && !usChecked) return PERPETUAL - ply;
          if (usChecked && !themChecked) return -PERPETUAL + ply;
          return 0;
        }
      }
      return null;
    }
  };
  return engine;
}

export { crossed };
