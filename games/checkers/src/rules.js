// English draughts (checkers), as pure functions over plain state (the rules interface in shared/API.md).
//
// The 32 dark squares carry the standard numbers 1–32 (s = number - 1 here). Dark (side 0) sits on 1–12 and moves first; Light
// (side 1) sits on 21–32. Seen from Dark's side, square 4 is the single corner at Dark's left, and 1 and 5 make Dark's double corner.
// On the board (shared SquareBoard), point = row * 8 + col, row 0 being Dark's back row, col 0 at Dark's left.
//
// Rules: captures are forced, and any capture may be chosen (not only the longest); a jump must be finished; men move and capture
// forward only; kings move and capture one square in any diagonal; a man crowned ends its move. A side with no move loses. Drawn by
// threefold repetition, or after 40 moves each with no capture and no man moved.
//
// State: { b: [dark mask, light mask], k: kings mask, turn, quiet (plies with no capture and no man move), key }
// Moves: { id: '11-15' | '11x18x25', squares: [s…], path: [point…], caps: [s…], crown, king }
export const SIDE_NAMES = ['Dark', 'Light'];
export const QUIET_LIMIT = 80;

export const rowOf = (s) => s >> 2;
export const colOf = (s) => { const r = s >> 2, k = s & 3; return (r & 1) === 0 ? 6 - 2 * k : 7 - 2 * k; };
export const pointOf = (s) => rowOf(s) * 8 + colOf(s);
export function squareOf(point) {
  const r = point >> 3, c = point & 7;
  if ((r + c) & 1) return -1;
  const k = (r & 1) === 0 ? (6 - c) / 2 : (7 - c) / 2;
  return r * 4 + k;
}
export const numberOf = (s) => s + 1;

// the four diagonal neighbours and jump landings per square: dir 0,1 forward for Dark (+row), 2,3 forward for Light (-row)
export const STEP = [], JUMP = [];
for (let s = 0; s < 32; s++) {
  const r = rowOf(s), c = colOf(s);
  STEP[s] = []; JUMP[s] = [];
  [[1, -1], [1, 1], [-1, -1], [-1, 1]].forEach(([dr, dc], d) => {
    const r1 = r + dr, c1 = c + dc, r2 = r + 2 * dr, c2 = c + 2 * dc;
    STEP[s][d] = r1 >= 0 && r1 < 8 && c1 >= 0 && c1 < 8 ? squareOf(r1 * 8 + c1) : -1;
    JUMP[s][d] = r2 >= 0 && r2 < 8 && c2 >= 0 && c2 < 8 ? squareOf(r2 * 8 + c2) : -1;
  });
}
const FORWARD = [[0, 1], [2, 3]];
const ALL = [0, 1, 2, 3];
export const CROWN_ROW = [7, 0];
const bit = (s) => (1 << s) >>> 0;
const has = (m, s) => ((m >>> s) & 1) === 1;
export const popcount = (m) => { m >>>= 0; let n = 0; while (m) { m &= m - 1; n++; } return n; };

export function keyOf(b0, b1, k, turn) { return `${b0 >>> 0}.${b1 >>> 0}.${k >>> 0}.${turn}`; }

/** The starting position, or a position set up for a lesson: { dark: [numbers], light: [numbers], kings: [numbers], turn } */
export function create(options = {}, seed = 1) {
  const setup = options.setup;
  let b0 = 0, b1 = 0, k = 0, turn = 0;
  if (setup) {
    for (const n of setup.dark || []) b0 |= bit(n - 1);
    for (const n of setup.light || []) b1 |= bit(n - 1);
    for (const n of setup.kings || []) k |= bit(n - 1);
    turn = setup.turn ?? 0;
  } else {
    for (let s = 0; s < 12; s++) b0 |= bit(s);
    for (let s = 20; s < 32; s++) b1 |= bit(s);
  }
  b0 >>>= 0; b1 >>>= 0; k >>>= 0;
  return { b: [b0, b1], k, turn, quiet: 0, key: keyOf(b0, b1, k, turn), seed };
}

export const turn = (state) => state.turn;

/** Jump sequences from s for the side; `occupied` excludes the jumping piece's own start square */
function jumpsFrom(s, side, king, own, opp, out, squares, caps, captured) {
  let any = false;
  for (const d of king ? ALL : FORWARD[side]) {
    const over = STEP[s][d], land = JUMP[s][d];
    if (over < 0 || land < 0) continue;
    if (!has(opp, over) || has(captured, over)) continue;
    if (has(own, land) || has(opp, land)) continue; // captured men stay on the board until the move ends
    any = true;
    const crowned = !king && rowOf(land) === CROWN_ROW[side];
    squares.push(land); caps.push(over);
    if (crowned || !jumpsFrom(land, side, king, own, opp, out, squares, caps, (captured | bit(over)) >>> 0)) {
      out.push({ squares: squares.slice(), caps: caps.slice(), crown: crowned });
    }
    squares.pop(); caps.pop();
  }
  return any;
}

/** Every legal move: captures if any exist (forced), else simple moves */
export function generate(b0, b1, k, side) {
  const own = side === 0 ? b0 : b1, opp = side === 0 ? b1 : b0;
  const occ = (b0 | b1) >>> 0;
  const jumps = [];
  for (let s = 0; s < 32; s++) {
    if (!has(own, s)) continue;
    const king = has(k, s);
    const seqs = [];
    // the jumping piece leaves its square: treat it as empty for landings (a king may land back where it started)
    jumpsFrom(s, side, king, (own & ~bit(s)) >>> 0, opp, seqs, [s], [], 0);
    for (const q of seqs) jumps.push({ ...q, king });
  }
  if (jumps.length) return jumps;
  const out = [];
  for (let s = 0; s < 32; s++) {
    if (!has(own, s)) continue;
    const king = has(k, s);
    for (const d of king ? ALL : FORWARD[side]) {
      const t = STEP[s][d];
      if (t < 0 || has(occ, t)) continue;
      out.push({ squares: [s, t], caps: [], crown: !king && rowOf(t) === CROWN_ROW[side], king });
    }
  }
  return out;
}

export function idOf(m) {
  return m.caps.length ? m.squares.map(numberOf).join('x') : `${numberOf(m.squares[0])}-${numberOf(m.squares[1])}`;
}

function decorate(m) {
  m.id = idOf(m);
  m.path = m.squares.map(pointOf);
  m.from = m.path[0];
  m.to = m.path[m.path.length - 1];
  m.capturePoints = m.caps.map(pointOf);
  return m;
}

export function legal(state) {
  return generate(state.b[0], state.b[1], state.k, state.turn).map(decorate);
}

/** The position after a move (no checks: the move must come from legal) */
export function apply(b0, b1, k, side, m) {
  const from = m.squares[0], to = m.squares[m.squares.length - 1];
  let own = side === 0 ? b0 : b1, opp = side === 0 ? b1 : b0;
  const wasKing = has(k, from);
  own = (own & ~bit(from)) >>> 0;
  k = (k & ~bit(from)) >>> 0;
  for (const c of m.caps) { opp = (opp & ~bit(c)) >>> 0; k = (k & ~bit(c)) >>> 0; }
  own = (own | bit(to)) >>> 0;
  if (wasKing || m.crown) k = (k | bit(to)) >>> 0;
  return side === 0 ? [own, opp, k] : [opp, own, k];
}

export function play(state, move) {
  const side = state.turn;
  const [b0, b1, k] = apply(state.b[0], state.b[1], state.k, side, move);
  const reset = move.caps.length > 0 || !move.king;
  const next = { b: [b0, b1], k, turn: side ^ 1, quiet: reset ? 0 : state.quiet + 1, seed: state.seed };
  next.key = keyOf(b0, b1, k, next.turn);
  const change = {
    moves: [[move.from, move.to]],
    removes: move.capturePoints.slice(),
    changes: move.crown ? [{ point: move.to, piece: { side, king: true } }] : []
  };
  const rec = { change, path: move.path, captures: move.capturePoints, crown: move.crown, king: move.king, captured: move.caps.map((c) => ({ point: pointOf(c), king: has(state.k, c), side: side ^ 1 })) };
  return { state: next, rec };
}

export function result(state, history = []) {
  const moves = generate(state.b[0], state.b[1], state.k, state.turn);
  if (!moves.length) {
    const none = (state.turn === 0 ? state.b[0] : state.b[1]) === 0;
    return { winner: state.turn ^ 1, reason: none ? 'captured' : 'blocked' };
  }
  if (state.quiet >= QUIET_LIMIT) return { winner: null, reason: 'forty' };
  let seen = 0;
  for (const h of history) if (h.key === state.key) seen++;
  if (seen >= 3) return { winner: null, reason: 'repetition' };
  return null;
}

/** Every piece, for the view: [{ point, piece: { side, king } }] */
export function pieces(state) {
  const out = [];
  for (let s = 0; s < 32; s++) {
    for (const side of [0, 1]) {
      if (has(state.b[side], s)) out.push({ point: pointOf(s), piece: { side, king: has(state.k, s) } });
    }
  }
  return out;
}

export function pieceAt(state, point) {
  const s = squareOf(point);
  if (s < 0) return null;
  for (const side of [0, 1]) if (has(state.b[side], s)) return { side, king: has(state.k, s) };
  return null;
}

/** Material from Dark's side, men 1 and kings 1.5 (for the plates) */
export function material(state) {
  const men = (m) => popcount(m & ~state.k), kings = (m) => popcount(m & state.k);
  return { men: [men(state.b[0]), men(state.b[1])], kings: [kings(state.b[0]), kings(state.b[1])] };
}

export const RESULT_TEXT = {
  captured: 'every piece taken', blocked: 'no move left', forty: '40 moves without progress', repetition: 'threefold repetition',
  resign: 'by resignation', agreed: 'agreed'
};

export const rules = { create, turn, legal, play, result, pieces, pieceAt };
export default rules;
