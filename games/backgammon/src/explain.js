// Why? One line on what just happened, or on why a move is good: for the result card's turning point, the hints, and Pip.
import { posOf, doStep, undoStep, genPlays, describePlay, SIDE_NAMES, OFF, BAR } from './rules.js';
import { shots, inContact } from './bot/eval.js';

const W = 26;
const stepsOf = (move) => move.steps.map((s) => [s.from, s.to, s.hit, s.die]);
const nameOf = (move) => describePlay(stepsOf(move));
const diceText = (d) => (d.length === 4 || (d.length === 2 && d[0] === d[1]) ? `double ${d[0]}s` : d.length === 1 ? `a ${d[0]}` : `${d.slice(0, -1).join(', ')} and ${d.at(-1)}`);

/** Side s's points (own indices) with two or more checkers */
const madePoints = (pos, s) => { const out = []; for (let i = 0; i < 24; i++) if (pos[s * W + i] >= 2) out.push(i); return out; };
const blotsOf = (pos, s) => { const out = []; for (let i = 0; i < 24; i++) if (pos[s * W + i] === 1) out.push(i); return out; };
const hitsIn = (move) => move.steps.filter((s) => s.hit).length;

/** The rolls of 36 on which the other side hits one of side s's blots (0 in a race) */
const shotsAt = (pos, s) => (inContact(pos) ? Math.round(shots(pos, s ^ 1, s).p * 36) : 0);

/** Your play (rec) and the move after it: what it cost */
export function explain(match, rec) {
  if (rec.kind !== 'play') return null;
  const s = rec.side;
  // the board after the play: the move after it (a roll, a double) doesn't change it
  const after = posOf(match.state);
  const before = after.slice();
  for (let i = rec.steps.length - 1; i >= 0; i--) { const st = rec.steps[i]; undoStep(before, s, st.from, st.die, st.hit); }
  const name = nameOf(rec);
  const n36 = shotsAt(after, s);
  const blots = blotsOf(after, s);
  if (n36 >= 11 && blots.length) {
    const where = blots.length === 1 ? `a blot on your ${blots[0] + 1}-point` : `${blots.length} blots`;
    return `${name} left ${where}: ${n36} of the 36 rolls hit it.`;
  }
  const had = new Set(madePoints(before, s)), now = new Set(madePoints(after, s));
  const broke = [...had].filter((i) => !now.has(i) && i < 8).sort((a, b) => b - a);
  if (broke.length && inContact(after)) return `${name} broke your ${broke[0] + 1}-point, one of the points that keep the other side's checkers in.`;
  const couldHit = genPlays(before, s, rec.dice[0], rec.dice[1]).some((pl) => pl.steps.some((x) => x[2]));
  if (couldHit && !rec.steps.some((x) => x.hit)) return `${name} passed up a hit: sending a checker back gains a lot.`;
  if (!inContact(after)) return `In the race, ${name} wasn't the most efficient play: bear in and off with as few pips wasted as you can.`;
  if (n36 > 0) return `${name} left a shot: ${n36} of the 36 rolls hit.`;
  return `${name} was the play that cost the most.`;
}

/** Why a move (a hint) is good, in a few words */
export function explainHint(match, move) {
  const st = match.state;
  switch (move.kind) {
    case 'roll': return match.legal().some((m) => m.kind === 'double') ? 'not strong enough to double yet' : null;
    case 'double': return 'you are far enough ahead: double before it is too good to be taken';
    case 'take': return 'you still win often enough (about one game in four is enough) to play on for twice the stake';
    case 'drop': return 'you would lose too often, or by a gammon: giving up one game costs less';
    default: break;
  }
  const s = st.turn;
  const before = posOf(st);
  const after = before.slice();
  for (const x of move.steps) doStep(after, s, x.from, x.die);
  const hits = hitsIn(move);
  if (hits >= 2) return 'it hits two blots';
  const off = move.steps.filter((x) => x.to < 0).length;
  if (off && !inContact(after)) return off === 1 ? 'it bears a checker off' : `it bears off ${off}`;
  const had = new Set(madePoints(before, s));
  const made = madePoints(after, s).filter((i) => !had.has(i) && i < 8).sort((a, b) => a - b);
  if (hits && made.length) return `it hits and makes your ${made.at(-1) + 1}-point`;
  if (hits) return 'it hits a blot: that checker must start again from the bar';
  if (made.length) return `it makes your ${made.at(-1) + 1}-point`;
  if (!inContact(after)) return off ? `it bears off ${off}` : 'it brings the checkers home with the least waste';
  const n36 = shotsAt(after, s);
  if (n36 === 0) return 'it leaves no shot';
  if (before[s * W + 24]) return 'it gets in from the bar as safely as it can';
  return n36 <= 11 ? 'it builds for later and leaves few shots' : 'it is the best of what is left';
}

/** Why a tapped point isn't a step (src/input.js passes the steps already made) */
export function whyNot(match, point, moves, made = []) {
  const st = match.state;
  if (st.phase !== 'move') return null;
  const s = st.turn;
  if (point === OFF[s]) return 'To bear off, tap a checker in your home board first, then the tray.';
  const v = point < 24 ? st.p[point] : point === BAR[s] ? (st.bar[s] ? 1 : 0) * (s === 0 ? 1 : -1) : 0;
  const mine = s === 0 ? v > 0 : v < 0;
  if (!v) return null;
  if (!mine) return `That's ${SIDE_NAMES[s ^ 1]}'s checker: yours are the ${s === 0 ? 'light' : 'dark'} ones.`;
  const fromBar = made.filter((m) => m.from === 24).length;
  if (st.bar[s] - fromBar > 0 && point !== BAR[s]) return 'A checker on the bar must come in first: tap the bar.';
  const left = st.dice[0] === st.dice[1] ? [st.dice[0], st.dice[0], st.dice[0], st.dice[0]] : st.dice.slice();
  for (const m of made) { const k = left.indexOf(m.die); if (k >= 0) left.splice(k, 1); }
  return `That checker has no move with ${diceText(left)} that keeps the play legal.`;
}
