// Why? One line on what just happened, or on why a move is good: for the result card's turning point, the hints, and Pip. Built on
// shape.js's plain-words threats (five, open four, four-three, three-three, open three).
import { nameOf, SIDE_NAMES, at } from './rules.js';
import { threatAt, threatPoints, THREAT_WORDS } from './shape.js';

const BIG = { five: 6, open4: 5, double4: 5, four3: 4, four: 3, double3: 2.5, open3: 2, three: 1 };
const rank = (t) => (t ? BIG[t] : 0);

/** The strongest threat colour c has on the board (its points and what they make) */
function bestThreat(state, c) {
  let best = null;
  for (const { p, threat } of threatPoints(state, c, 'open3')) if (!best || rank(threat) > rank(best.threat)) best = { p, threat };
  return best;
}

/** Your move (rec) and the reply to it: what went wrong. The match holds every state, so the one before your move is states[rec.ply] */
export function explain(match, rec, reply) {
  const before = match.states[rec.ply];
  const after = match.states[rec.ply + 1];
  if (rec.swap) return 'Swapping handed over the stones that were better: the other side took the lead from there.';
  if (!before || rec.at === null || rec.at === undefined) return `${rec.id} was the move that cost the most.`;
  const n = before.n, me = rec.colour, them = me ^ 1, name = nameOf(n, rec.at);
  const who = SIDE_NAMES[them];
  // a win missed: five or an open four on the board for you
  const mine = bestThreat(before, me);
  if (mine && rank(mine.threat) >= 5 && rank(threatAt(before, rec.at, me)) < 5) {
    return mine.threat === 'five'
      ? `You had five in a row at ${nameOf(n, mine.p)}: ${name} missed it.`
      : `${nameOf(n, mine.p)} would have made ${THREAT_WORDS[mine.threat]}, a win; ${name} let it go.`;
  }
  // their four or open three left unanswered
  const theirs = bestThreat(before, them);
  if (theirs?.threat === 'five' && threatAt(before, rec.at, them) !== 'five') {
    return `${who} had a four: ${name} didn't block ${nameOf(n, theirs.p)}, and ${who} made five there.`;
  }
  if (theirs && rank(theirs.threat) >= 5 && rank(threatAt(before, rec.at, me)) < 3) {
    const ans = reply?.at !== undefined && reply.at !== null ? nameOf(n, reply.at) : nameOf(n, theirs.p);
    return `${who}'s open three needed an answer at once: after ${name}, ${ans} made an open four, and an open four can't be stopped.`;
  }
  // what the reply made
  if (reply && reply.at !== null && reply.at !== undefined && after) {
    const t = threatAt(after, reply.at, them);
    if (t === 'four3' || t === 'double4' || t === 'double3' || t === 'open4') {
      return `After ${name}, ${who}'s ${nameOf(n, reply.at)} made ${THREAT_WORDS[t]}: two threats, and you can stop only one.`;
    }
    if (t === 'four') return `After ${name}, ${who} started a run of fours at ${nameOf(n, reply.at)} that led to a win.`;
  }
  return `${name} let ${who} take the initiative: from there ${who} kept making threats you had to answer.`;
}

/** Why a move (a hint) is good, in a few words */
export function explainHint(match, move) {
  const st = match.state;
  if (move.swap) return 'the three stones favour Black: take them';
  const me = st.stone, them = me ^ 1, p = move.at;
  const ours = threatAt(st, p, me), theirs = threatAt(st, p, them);
  if (ours === 'five') return 'it makes five in a row';
  if (theirs === 'five') return 'it blocks the four: five there would win';
  if (ours === 'open4') return 'it makes an open four, with two ends to win at: it can\'t be stopped';
  if (ours === 'double4') return 'it makes two fours at once: only one can be blocked';
  if (ours === 'four3') return 'a four-three: the four must be blocked, then the three becomes an open four';
  const theirBest = bestThreat(st, them);
  if (theirBest && rank(theirBest.threat) >= 5 && rank(theirs) >= 4) return 'it stops the open three before it becomes an open four';
  if (ours === 'double3') return 'two open threes at once: only one can be blocked';
  if (ours === 'four') return 'it makes a four, which must be answered: you keep the initiative';
  if (rank(theirs) >= 2.5) return `it takes the point where ${SIDE_NAMES[them]} would make ${THREAT_WORDS[theirs]}`;
  if (ours === 'open3') return 'it makes an open three, which must be answered';
  if (theirs === 'open3') return `it takes ${SIDE_NAMES[them]}'s best point`;
  if (ours === 'three') return 'it builds a three, ready to become a four';
  return 'it stays close and builds in more than one direction';
}

/** Why a tapped point isn't a move */
export function whyNot(match, point) {
  const st = match.state;
  if (point === null || point === undefined || point < 0) return null;
  if (at(st, point) >= 0) return 'That point is taken: stones go on empty points.';
  return null;
}
