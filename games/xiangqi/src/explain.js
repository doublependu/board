// Why? One line on what just happened, or on why a move is good: for the result card's turning point, the hints, Pip, and the
// board's refusals (a tapped piece that can't move, a picked-up piece that can't go there).
import {
  GENERAL, ADVISOR, ELEPHANT, HORSE, CHARIOT, CANNON, SOLDIER, decode, generate, isLegal, legalMoves, inCheck, nameOf, yOf, xOf,
  crossed
} from './core.js';
import { NAMES, SIDE_NAMES, describe, whyNotMove as rulesWhyNot, repetitionWarning } from './rules.js';

const name = (t) => NAMES[t].toLowerCase();
const WORTH = [0, 0, 2, 2, 4, 9, 4.5, 1];

/** Plays m on b in place; returns the undo */
function make(b, from, to) {
  const piece = b[from], cap = b[to];
  b[to] = piece; b[from] = 0;
  return () => { b[from] = piece; b[to] = cap; };
}

/** Whether `side` can legally take what stands on q (core's `attacked` is for generals: it has the flying general's reach) */
function canTake(b, side, q) {
  for (const m of generate(b, side, [], true)) if ((m & 127) === q && isLegal(b, side, m)) return true;
  return false;
}

/** Whether `side` could take back on q if the other side took its piece there */
function defended(b, side, q) {
  const piece = b[q];
  b[q] = (side ^ 1) * 8 + SOLDIER;
  const yes = canTake(b, side, q);
  b[q] = piece;
  return yes;
}

/** Your move (rec) and the reply to it: what went wrong */
export function explain(match, rec, reply) {
  const mv = rec.move;
  const d = describe(mv);
  const r = reply?.move;
  if (!r) return `${d} was the move that cost the most.`;
  const rd = describe(r);
  const over = match.result;
  if (over && over.winner === reply.side) {
    return over.reason === 'checkmate' ? `After ${d}, ${rd} was checkmate.` : `After ${d}, ${rd} left you no legal move: that loses.`;
  }
  if (r.captured) {
    const lost = name(r.captured.type);
    if (mv.captured && WORTH[r.captured.type] > WORTH[mv.captured.type]) return `You took a ${name(mv.captured.type)}, and lost your ${lost} for it: ${rd}.`;
    if (r.to === mv.to) return `${d} put your ${lost} where it could be taken: ${rd} took it.`;
    return `${d} left your ${lost} on ${nameOf(r.to)} unprotected: ${rd} took it.`;
  }
  if (reply.check) return `${d} let ${SIDE_NAMES[reply.side]} check your general: ${rd}.`;
  return `${d} was the move that cost the most.`;
}

/** Why a move (a hint) is good, in a few words */
export function explainHint(match, move) {
  const st = match.state;
  const side = st.turn, opp = side ^ 1;
  const b = decode(st.b);
  const undo = make(b, move.from, move.to);
  const replies = legalMoves(b, opp);
  const check = inCheck(b, opp);
  const safe = !canTake(b, opp, move.to) || defended(b, side, move.to);
  undo();
  if (!replies.length) return check ? 'it’s checkmate' : 'it leaves no legal move, and that wins';
  if (st.check) {
    if (move.piece.type === GENERAL) return 'the general steps out of check';
    if (move.captured) return 'it takes the checking piece';
    return 'it blocks the check';
  }
  if (move.captured) {
    const t = name(move.captured.type), mine = name(move.piece.type);
    if (safe) return `it takes the ${t} for free`;
    const gain = WORTH[move.captured.type] - WORTH[move.piece.type];
    if (gain > 0) return `it wins material: your ${mine} for their ${t}`;
    return t === mine ? `it trades ${t}s` : `it trades your ${mine} for their ${t}`;
  }
  if (check) return move.piece.type === CANNON ? 'the cannon checks over a screen' : 'it gives check, and the reply is forced';
  // a piece of ours that was hanging and isn't any more
  const before = hanging(b, side);
  const after = (() => { const u = make(b, move.from, move.to); const h = hanging(b, side); u(); return h; })();
  if (before.length && after.length < before.length) return `it saves your ${name(b[before[0]] & 7)} on ${nameOf(before[0])}`;
  const t = move.piece.type, fy = yOf(move.from), ty = yOf(move.to), back = side === 0 ? 0 : 9;
  if (t === CHARIOT && fy === back) return 'it brings a chariot into play: get them out early';
  if (t === CANNON && xOf(move.to) === 4) return 'a central cannon aims straight at the general';
  if (t === HORSE && fy === back) return 'it develops a horse toward the centre';
  if (t === SOLDIER && crossed(side, ty) && !crossed(side, fy)) return 'the soldier crosses the river: now it can move sideways too';
  if (t === ADVISOR || t === ELEPHANT) return `it tightens the general’s guard`;
  return 'it keeps your pieces protected';
}

/** The points of `side`'s pieces (not the general) that the other side attacks and `side` doesn't defend */
function hanging(b, side) {
  const out = [];
  for (let p = 0; p < 90; p++) {
    const c = b[p];
    if (!c || c >> 3 !== side || (c & 7) === GENERAL || (c & 7) === SOLDIER) continue;
    if (!canTake(b, side ^ 1, p)) continue;
    if (!defended(b, side, p)) out.push(p);
  }
  return out;
}

/** Why a tapped piece can't move (the first tap): yours with no legal move. Not a word for the other side's pieces or empty points */
export function whyNot(match, point, moves) {
  const st = match.state;
  const b = decode(st.b);
  const c = b[point];
  if (!c || c >> 3 !== st.turn || moves.some((m) => m.from === point)) return null;
  const t = c & 7;
  if (st.check) return `You’re in check: the ${name(t)} can’t help. Move the general, block the check, or take the checker.`;
  const pseudo = generate(b, st.turn, [], false, point);
  if (pseudo.length) return `Every move the ${name(t)} has would leave your general in check (or the generals facing each other).`;
  if (t === HORSE) return 'The horse’s legs are blocked on every side: it can’t move.';
  if (t === ELEPHANT) return 'The elephant’s eyes are blocked (or the river is in the way): it can’t move.';
  if (t === SOLDIER) return 'The soldier is stuck: it can’t go forward, and it only moves sideways across the river.';
  return `The ${name(t)} is hemmed in: it has no move.`;
}

/** Why the piece picked up on `from` can't go to `to`, in plain words */
export function whyNotMove(match, from, to) {
  return rulesWhyNot(match.state, from, to);
}

/** A banner after a move: check, and a warning when a position comes round the second time */
export function alert(match, rec) {
  const warn = repetitionWarning(match.states);
  if (warn) {
    if (warn.reason === 'perpetual-check') return `${SIDE_NAMES[warn.winner ^ 1]} is repeating checks: a third time loses`;
    if (warn.reason === 'perpetual-chase') return `${SIDE_NAMES[warn.winner ^ 1]} is chasing the same piece: a third time loses`;
    return 'This position has come round twice: a third time is a draw';
  }
  if (rec.check) return 'Check!';
  return null;
}
