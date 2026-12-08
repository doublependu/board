// Why? One line on what just happened, or on why a move is good: for the result card's turning point, the hints, and Pip. And why a
// tapped point isn't a move, in plain words (ko, suicide).
import { nameOf, chainAt, neighbours, colorOf, other, starPoints } from './board.js';
import { illegalReason, probe } from './rules.js';

const stones = (k) => `${k} stone${k === 1 ? '' : 's'}`;

/** Your move (rec) and the reply to it: what went wrong */
export function explain(match, rec, reply) {
  const n = match.state.n;
  const here = rec.at !== undefined ? nameOf(rec.at, n) : null;
  if (rec.pass && reply?.captured?.length) return `You passed, and ${nameOf(reply.at, n)} took ${stones(reply.captured.length)}.`;
  if (reply?.captured?.length) {
    const own = reply.captured.includes(rec.at);
    return own
      ? `${here} had too few liberties: ${nameOf(reply.at, n)} took ${stones(reply.captured.length)} at once.`
      : `You lost ${stones(reply.captured.length)}: they had one liberty left, and ${nameOf(reply.at, n)} filled it.`;
  }
  if (reply?.atari?.length) {
    const big = reply.atari.reduce((a, x) => (x.stones.length > a.stones.length ? x : a));
    return `After ${here ?? 'your pass'}, ${nameOf(reply.at, n)} put ${stones(big.stones.length)} in atari: one liberty left, at ${nameOf(big.lib, n)}.`;
  }
  if (rec.pass) return 'Passing there gave the other side a free move.';
  return `${here} was the move that cost the most: there was a bigger point elsewhere.`;
}

/** Why a move (a hint) is good, in a few words */
export function explainHint(match, move) {
  const st = match.state;
  const n = st.n;
  if (move.id === 'pass') return 'the board is settled: nothing is left to gain, so pass';
  if (move.id === 'done') return 'the marking looks right: accept the count';
  if (move.id === 'resume') return 'the marking is disputed: play it out';
  if (move.mark) return 'that group is marked wrongly: tap it to toggle it';
  if (move.at === undefined) return 'it is the best move';
  const color = colorOf(st.turn), opp = other(color);
  if (move.captures?.length) return `it captures ${stones(move.captures.length)}`;
  const nb = neighbours(n)[move.at];
  // saving a chain of ours in atari
  for (const q of nb) {
    if (st.b[q] !== color) continue;
    const c = chainAt(st.b, n, q);
    if (c.libs.length === 1) return `it saves ${stones(c.stones.length)} from atari`;
  }
  // atari on theirs
  const b = st.b.slice();
  b[move.at] = color;
  for (const q of nb) {
    if (b[q] !== opp) continue;
    const c = chainAt(b, n, q);
    if (c.libs.length === 1) return `it puts ${stones(c.stones.length)} in atari`;
  }
  // cutting or connecting
  const ownNb = new Set(), oppNb = new Set();
  for (const q of nb) {
    if (st.b[q] === color) ownNb.add(chainAt(st.b, n, q).stones[0]);
    else if (st.b[q] === opp) oppNb.add(chainAt(st.b, n, q).stones[0]);
  }
  if (ownNb.size >= 2) return 'it connects your stones';
  if (oppNb.size >= 2) return 'it cuts the other side apart';
  const x = move.at % n, y = Math.floor(move.at / n);
  const line = Math.min(x, y, n - 1 - x, n - 1 - y) + 1;
  const filled = st.b.filter(Boolean).length;
  if (filled < n * n * 0.15 && n >= 9) {
    if (starPoints(n).includes(move.at) || line === 3 || line === 4) {
      const corner = Math.min(x, n - 1 - x) <= 4 && Math.min(y, n - 1 - y) <= 4;
      return corner ? 'corners first: it takes a corner' : 'it takes a big point on the side';
    }
  }
  if (oppNb.size) return 'it presses on the other side’s stones';
  return 'it is the biggest point on the board';
}

/** Why a tapped point isn't a move */
export function whyNot(match, point, moves) {
  const st = match.state;
  if (match.over) return null;
  if (st.phase === 'mark') return st.b[point] ? null : 'Tap a group of stones to mark it dead or alive, then press Done.';
  if (point === null || point === undefined) return null;
  const why = illegalReason(st, point);
  if (why === 'ko') return 'Ko: you can’t retake at once. Play elsewhere first.';
  if (why === 'superko') return 'That would repeat an earlier position. Play elsewhere first.';
  if (why === 'suicide') return 'No suicide: a stone there would have no liberties, and it captures nothing.';
  return null;
}

/** What a stone at p would capture (the lessons and the hints) */
export const capturesAt = (state, p) => (state.b[p] ? [] : probe(state, p).captures);
