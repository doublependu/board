// Why? One line on what just happened, or on why a move is good: for the result card's turning point, the hints, and Pip.
import { generate, apply, numberOf, rowOf, CROWN_ROW } from './rules.js';

const n = (s) => numberOf(s);
const list = (xs) => xs.map(n).join(', ');

/** Your move (rec) and the reply to it: what went wrong */
export function explain(match, rec, reply) {
  const mv = rec.move;
  if (reply?.move?.caps.length >= 2 && mv.caps.length < reply.move.caps.length) {
    return `Two-for-one: after ${mv.id}, ${reply.move.id} jumped ${reply.move.caps.length} men (${list(reply.move.caps)}).`;
  }
  if (reply?.move?.caps.length === 1 && !mv.caps.length) {
    return `${mv.id} left the man on ${n(reply.move.caps[0])} open: ${reply.move.id} jumped it.`;
  }
  if (reply?.move?.crown) return `${mv.id} let the other side through to crown a king (${reply.move.id}).`;
  if (mv.caps.length && reply?.move?.caps.length > mv.caps.length) {
    return `You took ${mv.caps.length}, and gave back ${reply.move.caps.length}: ${reply.move.id}.`;
  }
  return `${mv.id} was the move that cost the most.`;
}

/** Why a move (a hint) is good, in a few words */
export function explainHint(match, move) {
  const st = match.state;
  if (move.caps.length >= 2) return `it jumps ${move.caps.length} men`;
  if (move.caps.length === 1) return 'the jump is forced, and this one is safest';
  if (move.crown) return 'it crowns a king';
  const side = st.turn;
  const [b0, b1, k] = apply(st.b[0], st.b[1], st.k, side, move);
  const replies = generate(b0, b1, k, side ^ 1);
  const shots = replies.filter((r) => r.caps.length);
  if (!shots.length) {
    // does it set up a shot of our own?
    const after = generate(b0, b1, k, side);
    if (after.some((m) => m.caps.length >= 2)) return 'it threatens a double jump';
    const to = move.squares[move.squares.length - 1];
    if ([9, 10, 13, 14, 17, 18, 21, 22].includes(to)) return 'it holds the centre safely';
    const adv = side === 0 ? rowOf(to) : 7 - rowOf(to);
    if (adv >= 5) return 'it heads for the king row';
    return 'it keeps every man covered';
  }
  if (shots.every((r) => r.caps.length === 1)) return 'it offers a man to win more back';
  return 'it is the best of what is left';
}

/** Why a tapped piece can't move: the forced capture */
export function whyNot(match, point, moves) {
  if (moves.length && moves[0].caps.length) {
    const from = [...new Set(moves.map((m) => m.path[0]))];
    if (!from.includes(point)) return from.length === 1 ? 'A jump is forced: the glowing man must take.' : 'A jump is forced: one of the glowing men must take.';
  }
  return null;
}

export { CROWN_ROW };
