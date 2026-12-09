// Xiangqi (Chinese chess), as pure functions over plain state (the rules interface in shared/API.md). The board and move generation
// are core.js's.
//
// The rules (ai/plan_0.md, Decision 4): the standard moves; the generals may never face each other on an open file (the flying
// general); a player with no legal move loses, in check (mate) or not (stalemate). Repetition, simplified from the WXF rules: when a
// position comes round the third time, a side that got there by perpetual check loses; if neither checked, a side that got there by
// perpetually chasing the same unprotected piece loses; any other repetition is a draw. Also drawn: 60 moves each with no capture, or
// neither side left with a piece that can cross the river (chariot, horse, cannon or soldier).
//
// A chase, here: the piece just moved (not a general or a soldier) attacks an enemy piece it could legally take, other than the
// general and a soldier still on its own side of the river, and that piece is unprotected, or worth more than the attacker (a horse or
// cannon on a chariot; an advisor or elephant on a horse, cannon or chariot). Discovered attacks are not counted.
//
// State: { b: 90 letters (core.js's board string), turn, quiet (plies since a capture), key, check (the side to move is in check),
//          chased: [points the last move chases], mv: [from, to] of the last move }
// Moves: { id: 'h2e2' (from, to: files a–i, ranks 0–9 from Red's side), from, to, path: [from, to], piece, captured, capturePoints }
import {
  GENERAL, ADVISOR, ELEPHANT, HORSE, CHARIOT, CANNON, SOLDIER, TYPE_NAMES, LETTERS, START, FILES,
  decode, encode, legalMoves, generate, isLegal, inCheck, generalOf, hasAttackers, crossed, canStand, nameOf, pointOf,
  xOf, yOf, inPalace, ownHalf
} from './core.js';

export const SIDE_NAMES = ['Red', 'Black'];
export const QUIET_LIMIT = 120; // 60 moves each
export const NAMES = TYPE_NAMES.map((n) => n.replace(/^./, (c) => c.toUpperCase()));
/** The characters on the pieces: Red's, Black's */
export const CHARS = [['', '帥', '仕', '相', '傌', '俥', '炮', '兵'], ['', '將', '士', '象', '馬', '車', '砲', '卒']];
// what a piece is worth, for the chase rule (a soldier across the river counts 2)
const WORTH = [0, 0, 2, 2, 4, 9, 4, 1];

/**
 * The starting position, or one set up for a lesson: { pieces: 'Ke0 Ad0 Rd5 ke9 …' (a letter and a point; upper case Red, lower
 * case Black) or a list of those, turn }
 */
export function create(options = {}, seed = 1) {
  const setup = options.setup;
  let b, turn = 0;
  if (setup) {
    const arr = new Int8Array(90);
    for (const tok of parsePieces(setup.pieces)) arr[tok.point] = tok.side * 8 + tok.type;
    b = encode(arr);
    turn = setup.turn ?? 0;
  } else b = START;
  const board = decode(b);
  return { b, turn, quiet: 0, key: b + turn, check: inCheck(board, turn), chased: [], mv: null, seed };
}

/** A set-up's pieces: [{ side, type, point, token }] */
export function parsePieces(pieces) {
  const list = Array.isArray(pieces) ? pieces : String(pieces ?? '').trim().split(/\s+/).filter(Boolean);
  return list.map((token) => {
    const m = /^([KABNRCPkabnrcp])([a-i][0-9])$/.exec(token);
    if (!m) throw new Error(`bad piece "${token}" (want a letter and a point: Ke0, rh9)`);
    const up = m[1].toUpperCase();
    return { side: m[1] === up ? 0 : 1, type: LETTERS.indexOf(up), point: pointOf(m[2]), token };
  });
}

/** Problems with a set-up (the lesson tests): a general for each side in its palace, every piece where it can stand, no point twice */
export function setupProblems(setup) {
  const out = [];
  let toks;
  try { toks = parsePieces(setup.pieces); } catch (e) { return [e.message]; }
  const seen = new Set();
  for (const t of toks) {
    if (seen.has(t.point)) out.push(`two pieces on ${nameOf(t.point)}`);
    seen.add(t.point);
    if (!canStand(t.type, t.side, t.point)) out.push(`${SIDE_NAMES[t.side]} ${TYPE_NAMES[t.type]} can't stand on ${nameOf(t.point)}`);
  }
  for (const side of [0, 1]) {
    const n = toks.filter((t) => t.side === side && t.type === GENERAL).length;
    if (n !== 1) out.push(`${SIDE_NAMES[side]} has ${n} generals`);
    const counts = [0, 1, 2, 2, 2, 2, 2, 5];
    for (let type = 2; type <= 7; type++) {
      const k = toks.filter((t) => t.side === side && t.type === type).length;
      if (k > counts[type]) out.push(`${SIDE_NAMES[side]} has ${k} ${TYPE_NAMES[type]}s`);
    }
  }
  if (setup.turn !== 0 && setup.turn !== 1) out.push('turn must be 0 or 1');
  if (!out.length) {
    const b = decode(create({ setup }).b);
    // the side not to move can't be in check (it would have just left its general in check), and the generals can't face each other
    if (inCheck(b, (setup.turn ?? 0) ^ 1)) out.push('the side not to move is in check');
  }
  return out;
}

export const turn = (state) => state.turn;

const ID_OF = (from, to) => nameOf(from) + nameOf(to);

function decorate(b, m) {
  const from = m >> 7, to = m & 127;
  const pc = b[from], cap = b[to];
  return {
    id: ID_OF(from, to), from, to, path: [from, to], m,
    piece: { side: pc >> 3, type: pc & 7 },
    captured: cap ? { side: cap >> 3, type: cap & 7 } : null,
    capturePoints: cap ? [to] : []
  };
}

export function legal(state) {
  const b = decode(state.b);
  return legalMoves(b, state.turn).map((m) => decorate(b, m));
}

/** The points an enemy piece on `to` (just moved there by `side`) chases: see the rule above */
export function chases(b, to, side) {
  const c = b[to], t = c & 7;
  if (!c || t === GENERAL || t === SOLDIER) return [];
  const out = [];
  for (const m of generate(b, side, [], true, to)) {
    const q = m & 127, v = b[q], vt = v & 7;
    if (vt === GENERAL) continue; // that's check
    if (vt === SOLDIER && !crossed(side ^ 1, yOf(q))) continue; // chasing a soldier at home is allowed
    if (!isLegal(b, side, m)) continue;
    const worth = vt === SOLDIER ? 2 : WORTH[vt];
    if (worth > WORTH[t] || !protectedAfter(b, side, m)) out.push(q);
  }
  return out;
}

/** After `side` plays the capture m, can the other side legally take back on that point? */
function protectedAfter(b, side, m) {
  const from = m >> 7, q = m & 127;
  const piece = b[from], cap = b[q];
  b[q] = piece; b[from] = 0;
  let prot = false;
  for (const r of generate(b, side ^ 1, [], true)) if ((r & 127) === q && isLegal(b, side ^ 1, r)) { prot = true; break; }
  b[from] = piece; b[q] = cap;
  return prot;
}

export function play(state, move) {
  const side = state.turn;
  const b = decode(state.b);
  const { from, to } = move;
  const cap = b[to];
  b[to] = b[from];
  b[from] = 0;
  const nb = encode(b);
  const check = inCheck(b, side ^ 1);
  const next = { b: nb, turn: side ^ 1, quiet: cap ? 0 : state.quiet + 1, key: nb + (side ^ 1), check, chased: chases(b, to, side), mv: [from, to], seed: state.seed };
  const rec = {
    change: { moves: [[from, to]], removes: cap ? [to] : [] },
    from, to, path: [from, to], piece: move.piece, captured: move.captured, check
  };
  return { state: next, rec };
}

/**
 * The repetition judgement over the plies from history[i0] to the last state: which sides checked with every move, and which chased
 * the same piece with every move. { checker: [bool, bool], chaser: [bool, bool] }
 */
export function judgeSpan(history, i0) {
  const cur = history.length - 1;
  const checker = [true, true], chaser = [true, true], moved = [false, false];
  const common = [null, null]; // the labels each side chased in every one of its moves
  // follow each piece by a label (its point at i0) through the span's moves
  const labels = new Map();
  const b0 = history[i0].b;
  for (let p = 0; p < 90; p++) if (b0[p] !== '.') labels.set(p, p);
  for (let k = i0 + 1; k <= cur; k++) {
    const s = history[k];
    const X = s.turn ^ 1; // the side whose move made this state
    moved[X] = true;
    const [f, t] = s.mv ?? [-1, -1];
    if (f >= 0) { labels.set(t, labels.get(f)); labels.delete(f); }
    if (!s.check) checker[X] = false;
    const chased = new Set((s.chased ?? []).map((p) => labels.get(p)));
    common[X] = common[X] === null ? chased : new Set([...common[X]].filter((l) => chased.has(l)));
    if (!common[X].size) chaser[X] = false;
  }
  for (const X of [0, 1]) if (!moved[X]) { checker[X] = false; chaser[X] = false; }
  return { checker, chaser };
}

/** Where the position on top of `history` came before: the indices of its earlier occurrences */
export function occurrences(history) {
  const cur = history[history.length - 1];
  const out = [];
  for (let i = 0; i < history.length; i++) if (history[i].key === cur.key) out.push(i);
  return out;
}

/** The verdict for a span: the loser by perpetual check, else by perpetual chase, else a draw */
export function verdict({ checker, chaser }) {
  if (checker[0] !== checker[1]) return { winner: checker[0] ? 1 : 0, reason: 'perpetual-check' };
  if (!checker[0] && chaser[0] !== chaser[1]) return { winner: chaser[0] ? 1 : 0, reason: 'perpetual-chase' };
  return { winner: null, reason: 'repetition' };
}

export function result(state, history = []) {
  const b = decode(state.b);
  if (!legalMoves(b, state.turn).length) return { winner: state.turn ^ 1, reason: state.check ? 'checkmate' : 'stalemate' };
  const hist = history.length && history[history.length - 1] === state ? history : [...history, state];
  const occ = occurrences(hist);
  if (occ.length >= 3) return verdict(judgeSpan(hist, occ[occ.length - 3]));
  if (state.quiet >= QUIET_LIMIT) return { winner: null, reason: 'sixty' };
  if (!hasAttackers(b, 0) && !hasAttackers(b, 1)) return { winner: null, reason: 'material' };
  return null;
}

/**
 * The position just repeated for the second time: who is repeating by perpetual check or chase (a warning: a third time decides).
 * null if the position is new.
 */
export function repetitionWarning(history) {
  const occ = occurrences(history);
  if (occ.length !== 2) return null;
  const j = judgeSpan(history, occ[0]);
  const v = verdict(j);
  return { count: 2, ...v };
}

/** Every piece, for the view: [{ point, piece: { side, type } }] */
export function pieces(state) {
  const out = [];
  for (let p = 0; p < 90; p++) {
    const ch = state.b[p];
    if (ch === '.') continue;
    const up = ch.toUpperCase();
    out.push({ point: p, piece: { side: ch === up ? 0 : 1, type: LETTERS.indexOf(up) } });
  }
  return out;
}

export function pieceAt(state, p) {
  const ch = state.b[p];
  if (!ch || ch === '.') return null;
  const up = ch.toUpperCase();
  return { side: ch === up ? 0 : 1, type: LETTERS.indexOf(up) };
}

/** Pieces per side and type: count[side][type] */
export function material(state) {
  const count = [new Array(8).fill(0), new Array(8).fill(0)];
  for (const { piece } of pieces(state)) count[piece.side][piece.type]++;
  return count;
}

/** A move's name: 'Cannon h2–e2', 'Chariot a0×a9' */
export function describe(move) {
  return `${NAMES[move.piece.type]} ${nameOf(move.from)}${move.captured ? '×' : '–'}${nameOf(move.to)}`;
}

/**
 * Why a piece can't go from `from` to `to`, in plain words (the board's refusals and Pip): the piece's way of moving, a blocked leg or
 * eye, the river, the palace, the cannon's screen, the generals facing, a general left in check. null if the move is legal.
 */
export function whyNotMove(state, from, to) {
  const b = decode(state.b);
  const side = state.turn;
  const c = b[from];
  if (!c || c >> 3 !== side || from === to) return null;
  const t = c & 7;
  if (b[to] && b[to] >> 3 === side) return null; // another of your own pieces: the board picks it up instead
  const fx = xOf(from), fy = yOf(from), tx = xOf(to), ty = yOf(to);
  const dx = tx - fx, dy = ty - fy, adx = Math.abs(dx), ady = Math.abs(dy);
  const between = () => {
    let n = 0;
    const sx = Math.sign(dx), sy = Math.sign(dy);
    for (let x = fx + sx, y = fy + sy; x !== tx || y !== ty; x += sx, y += sy) if (b[y * 9 + x]) n++;
    return n;
  };
  const fwd = side === 0 ? 1 : -1;
  switch (t) {
    case GENERAL:
      if (!inPalace(side, tx, ty)) return 'The general never leaves the palace.';
      if (adx + ady !== 1) return 'The general moves one point straight: forward, back or sideways.';
      break;
    case ADVISOR:
      if (!inPalace(side, tx, ty)) return 'Advisors never leave the palace.';
      if (adx !== 1 || ady !== 1) return 'Advisors move one point diagonally, along the palace’s lines.';
      break;
    case ELEPHANT:
      if (adx !== 2 || ady !== 2) return 'Elephants move exactly two points diagonally.';
      if (!ownHalf(side, ty)) return 'Elephants can’t cross the river.';
      if (b[(fy + dy / 2) * 9 + fx + dx / 2]) return 'The elephant’s eye is blocked: the point between is taken.';
      break;
    case HORSE: {
      if (!((adx === 1 && ady === 2) || (adx === 2 && ady === 1))) return 'The horse moves one point straight, then one diagonally outward.';
      const leg = ady === 2 ? (fy + dy / 2) * 9 + fx : fy * 9 + fx + dx / 2;
      if (b[leg]) return `The horse’s leg is blocked: there’s a piece on ${nameOf(leg)}.`;
      break;
    }
    case CHARIOT:
      if (dx && dy) return 'The chariot moves in straight lines only.';
      if (between()) return 'The chariot can’t jump over pieces.';
      break;
    case CANNON:
      if (dx && dy) return 'The cannon moves in straight lines only.';
      if (b[to]) {
        const n = between();
        if (n !== 1) return n === 0 ? 'The cannon needs exactly one piece to jump over to capture.' : 'The cannon needs exactly one piece to jump: here there are more.';
      } else if (between()) return 'The cannon only jumps when it captures.';
      break;
    case SOLDIER:
      if (dy === -fwd || (dy && dx)) return 'Soldiers never move backward or diagonally.';
      if (dy === 0 && !crossed(side, fy)) return 'Soldiers move sideways only after crossing the river.';
      if (adx + ady !== 1) return 'Soldiers move one point at a time.';
      break;
  }
  // the move fits the piece: then it's the general's safety
  const m = (from << 7) | to;
  if (isLegal(b, side, m)) return null;
  const piece = b[from], cap = b[to];
  b[to] = piece; b[from] = 0;
  const g = generalOf(b, side), og = generalOf(b, side ^ 1);
  let facing = false;
  if (g >= 0 && og >= 0 && xOf(g) === xOf(og)) {
    facing = true;
    const lo = Math.min(g, og), hi = Math.max(g, og);
    for (let p = lo + 9; p < hi; p += 9) if (b[p]) { facing = false; break; }
  }
  b[from] = piece; b[to] = cap;
  if (facing) return 'The generals would face each other on an open file: not allowed.';
  if (state.check) return 'You’re in check: that move doesn’t save your general.';
  return 'That would leave your general in check.';
}

export const RESULT_TEXT = {
  checkmate: 'checkmate', stalemate: 'no legal move left (that loses in xiangqi)', 'perpetual-check': 'perpetual check, three times',
  'perpetual-chase': 'perpetual chase, three times', repetition: 'the same position three times', sixty: '60 moves each without a capture',
  material: 'neither side can attack any more', resign: 'by resignation', agreed: 'agreed'
};

export { nameOf, pointOf, FILES };
export const rules = { create, turn, legal, play, result, pieces, pieceAt };
export default rules;
