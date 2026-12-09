// The Backgammon bot's evaluation (hand-written; plan 0's neural evaluation is a stretch goal left for later).
//
// A position for the bot is posOf's Int8Array(52) plus the side to roll next at [52] (POS_LEN). Everything here is from one side's
// view, `me`, with `on` the side to roll next, and gives the chances of the game: p (me wins), gw (of my wins, the share that are
// gammons) and gl (of my losses, the share that are gammons). The equity, in points of a cube at 1: p(1 + gw) − (1 − p)(1 + gl).
//
//   - In a race (no contact): a normal approximation over the rolls each side still needs. A roll moves 8.17 pips on average, and
//     the count of rolls a side needs has a variance of about 0.28 per roll (renewal theory). The side on roll goes first. Wastage
//     (checkers piled on the low points, and how many checkers are left: two a roll at best) is added to the pips. Gammons: the
//     loser needs to bring every checker home and bear one off before the winner finishes.
//   - With contact: a score in pips (the race, being on roll, and positional terms worth so many pips: blots and the shots at them,
//     made points by where they are, primes, anchors, checkers on the bar against the board they must enter, stripped and stacked
//     points), turned into a winning chance with a logistic; and gammon shares from the same terms.
// The `level` argument leaves terms out for the bot's lower levels (skill.js): 'pips' sees only the race and the bar.
import { W } from '../rules.js';

export const POS_LEN = W * 2 + 1;
const ROLL = 8.167, VAR = 0.277;

/** The normal distribution's CDF (Abramowitz–Stegun 7.1.26, |error| < 1.5e-7) */
export function phi(z) {
  const t = 1 / (1 + 0.3275911 * Math.abs(z) / Math.SQRT2);
  const y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-z * z / 2);
  return z >= 0 ? 0.5 + y / 2 : 0.5 - y / 2;
}

/** Pips side s still has to travel (the bar counts 25) */
export function pipsOf(pos, s) {
  const o = s * W;
  let n = pos[o + 24] * 25;
  for (let i = 0; i < 24; i++) n += pos[o + i] * (i + 1);
  return n;
}

/** The highest own point index side s has a checker on (24: the bar), or -1 */
function rear(pos, s) {
  const o = s * W;
  for (let i = 24; i >= 0; i--) if (pos[o + i]) return i;
  return -1;
}

export const inContact = (pos) => { const a = rear(pos, 0), b = rear(pos, 1); return a >= 0 && b >= 0 && a + b > 23; };

/** The rolls side s needs to bear off (or finish the race): pips with wastage, and at least what its checkers need */
function rollsNeeded(pos, s) {
  const o = s * W;
  let pips = pos[o + 24] * 25, left = 0, waste = 2.5;
  for (let i = 0; i < 24; i++) {
    const c = pos[o + i];
    if (!c) continue;
    pips += c * (i + 1);
    left += c;
    if (i === 0) waste += c * 1.2; else if (i === 1) waste += c * 0.8; else if (i === 2) waste += c * 0.4;
    if (c > 3 && i < 6) waste += (c - 3) * 0.35;
  }
  left += pos[o + 24];
  if (!left) return 0;
  return Math.max((pips + waste) / ROLL, left / 2.05, 1);
}

/** The rolls side s needs to save a gammon: every checker home, then one off */
function rollsToSave(pos, s) {
  const o = s * W;
  if (pos[o + 25] > 0) return 0;
  let pips = pos[o + 24] * 19, outside = pos[o + 24], low = 6;
  for (let i = 0; i < 24; i++) {
    const c = pos[o + i];
    if (!c) continue;
    if (i >= 6) { pips += c * (i - 5); outside += c; } else low = Math.min(low, i + 1);
  }
  // after the last checker comes home (onto the 6-point at worst), one more checker off: from the lowest point, or the 6
  pips += outside ? Math.min(low, 6) : low;
  return pips / ROLL + outside * 0.12;
}

/** Race chances for `me` with `on` to roll: { p, gw, gl } */
export function raceProbs(pos, me, on) {
  const op = me ^ 1;
  if (pos[me * W + 25] === 15) return { p: 1, gw: pos[op * W + 25] ? 0 : 1, gl: 0 };
  if (pos[op * W + 25] === 15) return { p: 0, gw: 0, gl: pos[me * W + 25] ? 0 : 1 };
  const nm = rollsNeeded(pos, me), no = rollsNeeded(pos, op);
  const first = on === me ? 0.5 : -0.5;
  const sd = Math.sqrt(VAR * (nm + no) + 0.05);
  const p = phi((no - nm + first) / sd);
  // gammons: the winner finishes before the loser has saved it
  let gw = 0, gl = 0;
  const so = rollsToSave(pos, op);
  if (so > 0) gw = Math.min(1, phi((so - nm + first) / Math.sqrt(VAR * (nm + so) + 0.05)) / Math.max(p, 1e-6));
  const sm = rollsToSave(pos, me);
  if (sm > 0) gl = Math.min(1, phi((sm - no - first) / Math.sqrt(VAR * (no + sm) + 0.05)) / Math.max(1 - p, 1e-6));
  return { p, gw, gl };
}

// ---------------------------------------------------------------- contact

// A made point's worth (pips) by its own index (0 = the 1-point … 23 = the 24-point, in the opponent's home board)
const POINT_VALUE = [1.5, 3, 4.5, 6.5, 9, 8, 8, 4.5, 3, 2.5, 2, 1.5, 1.5, 1, 1, 1, 1, 1.5, 4, 6, 5.5, 3.5, 3, 2];

/**
 * The rolls (of 36) on which `hitter`, rolling now, hits a blot of `victim`, and the worth of the best hit per roll: how far the
 * hit checker had come (it goes back to the start) and how hard the board it must enter is
 */
export function shots(pos, hitter, victim) {
  const ho = hitter * W, vo = victim * W;
  // the victim's blots, in the hitter's own point indices (victim index i is the hitter's 23 − i)
  const blot = new Float32Array(24);
  let any = false;
  for (let i = 0; i < 24; i++) {
    if (pos[vo + i] === 1) { blot[23 - i] = 24 - i + 4; any = true; }
  }
  if (!any) return { p: 0, loss: 0 };
  const blocked = (j) => j >= 0 && pos[vo + 23 - j] >= 2;
  let homePoints = 0;
  for (let j = 0; j < 6; j++) if (pos[ho + j] >= 2) homePoints++;
  const enterFactor = 1 + homePoints * 0.22;
  const onBar = pos[ho + 24];
  let hits = 0, loss = 0;
  for (let a = 1; a <= 6; a++) {
    for (let b = a; b <= 6; b++) {
      const w = a === b ? 1 : 2;
      let best = 0;
      for (let j = 24; j >= 0 && best < 99; j--) {
        if (!pos[ho + j]) continue;
        if (onBar && j !== 24) continue; // the bar first: only the entering checker can hit (two on the bar: the entering ones)
        if (onBar > 1 && a !== b) {
          // both dice enter: a hit only where a checker enters
          for (const d of [a, b]) { const t = 24 - d; if (t >= 0 && blot[t]) best = Math.max(best, blot[t]); }
          continue;
        }
        if (a === b) {
          let at = j;
          for (let k = 0; k < 4; k++) {
            const t = at - a;
            if (t < 0 || blocked(t)) break;
            if (blot[t]) { best = Math.max(best, blot[t]); break; }
            at = t;
            if (onBar && k === 0 && onBar > 1) break;
          }
        } else {
          for (const [d1, d2] of [[a, b], [b, a]]) {
            const t1 = j - d1;
            if (t1 < 0 || blocked(t1)) continue;
            if (blot[t1]) { best = Math.max(best, blot[t1]); continue; }
            const t2 = t1 - d2;
            if (t2 >= 0 && !blocked(t2) && blot[t2]) best = Math.max(best, blot[t2]);
          }
        }
      }
      if (best > 0) { hits += w; loss += w * best; }
    }
  }
  return { p: hits / 36, loss: (loss / 36) * enterFactor };
}

/** The longest run of made points of side s between own indices lo and hi, and where it starts */
function prime(pos, s, lo = 0, hi = 23) {
  const o = s * W;
  let best = 0, run = 0, at = -1;
  for (let i = lo; i <= hi; i++) {
    if (pos[o + i] >= 2) { run++; if (run > best) { best = run; at = i - run + 1; } } else run = 0;
  }
  return { len: best, at };
}

/** One side's positional worth in pips, against the other (the side `s` gets these; the other side's are subtracted) */
function sideTerms(pos, s, on, level) {
  const o = s * W, op = s ^ 1, oo = op * W;
  let v = 0;
  const oppRear = rear(pos, op); // in the opponent's indices: its rearmost checker; in mine it sits at 23 − oppRear
  const behind = (i) => 23 - i < oppRear; // my point at i stands in front of some opponent checker
  // checkers on the bar: worse against a strong home board (the opponent's home board: its indices 0–5)
  let oppHome = 0;
  for (let j = 0; j < 6; j++) if (pos[oo + j] >= 2) oppHome++;
  const bar = pos[o + 24];
  if (bar) v -= bar * (4 + oppHome * oppHome * 0.9) + (oppHome === 6 ? 12 : 0);
  if (level === 'pips') return v;
  // made points, worth something only while an opponent checker is still behind them
  for (let i = 0; i < 24; i++) {
    const c = pos[o + i];
    if (c >= 2 && (i >= 18 || behind(i))) v += POINT_VALUE[i];
    if (c > 4 && i < 18) v -= (c - 4) * 0.9; // a stack: checkers out of play
  }
  // builders: checkers on the points from which new points get made (my 4- to 11-points), and slots on the best points, which a
  // later roll may cover; a split back checker (24/23, 24/22) finds an anchor more easily
  if (oppRear >= 12) {
    let builders = 0;
    for (let i = 3; i <= 10; i++) if (pos[o + i]) builders++;
    v += builders * 1.1;
    for (const i of [3, 4, 6]) if (pos[o + i] === 1) v += POINT_VALUE[i] * 0.3;
    if (pos[o + 23] === 1 && pos[o + 18] + pos[o + 19] + pos[o + 20] + pos[o + 21] + pos[o + 22] === 1) v += 1.5;
  }
  // a prime in front of the opponent's back checkers
  const pr = prime(pos, s, 0, 17);
  if (pr.len >= 3 && 23 - (pr.at + pr.len - 1) <= oppRear) v += (pr.len - 2) * (pr.len - 2) * 2.2;
  // back checkers left in the opponent's home board, facing its prime
  let back = 0;
  for (let i = 18; i < 24; i++) back += pos[o + i];
  if (back) {
    const opPrime = prime(pos, op, 0, 11);
    v -= back * (opPrime.len >= 4 ? opPrime.len * 1.6 : 1);
    // two back checkers apart are easier to attack than an anchor
    if (back <= 2) for (let i = 18; i < 24; i++) if (pos[o + i] === 1) v -= 1.2;
  }
  // blots: the shots the opponent has at them (if it rolls next) and what a hit costs; fewer shots matter less if I roll first
  const sh = shots(pos, op, s);
  v -= sh.loss * (on === op ? 1 : 0.35);
  return v;
}

/** Contact chances for `me` with `on` to roll */
export function contactProbs(pos, me, on, level = 'full') {
  const op = me ^ 1;
  const pm = pipsOf(pos, me), po = pipsOf(pos, op);
  let score = (po - pm) + (on === me ? 6 : -6);
  score += sideTerms(pos, me, on, level) - sideTerms(pos, op, on, level);
  const k = 0.034 + 12 / (pm + po + 160) * 0.05;
  const p = 1 / (1 + Math.exp(-k * score));
  // gammon shares: from how far ahead, the loser's checkers back and on the bar, and the winner's board
  const gam = (a, b) => {
    const ao = a * W, bo = b * W;
    let back = pos[bo + 24] * 2, homeA = 0;
    for (let i = 18; i < 24; i++) back += pos[bo + i];
    for (let i = 0; i < 6; i++) if (pos[ao + i] >= 2) homeA++;
    return Math.max(0.04, Math.min(0.75, 0.1 + back * 0.035 + homeA * 0.025 + (pos[bo + 25] ? -1 : 0)));
  };
  const lead = Math.max(0, Math.min(1, (p - 0.5) * 2));
  const gw = pos[op * W + 25] ? 0 : gam(me, op) * (0.6 + 0.6 * lead);
  const gl = pos[me * W + 25] ? 0 : gam(op, me) * (0.6 + 0.6 * Math.max(0, -((p - 0.5) * 2)));
  return { p, gw: Math.min(1, gw), gl: Math.min(1, gl) };
}

/** The chances for `me`, with `on` to roll next */
export function probs(pos, me, on = pos[W * 2], level = 'full') {
  return inContact(pos) ? contactProbs(pos, me, on, level) : raceProbs(pos, me, on);
}

/** Equity from chances, in points of a cube at 1 */
export const equityOf = ({ p, gw, gl }) => p * (1 + gw) - (1 - p) * (1 + gl);

/** A finished game's value for side 0 (+ side 0 won), or null */
export function over(pos) {
  for (const w of [0, 1]) {
    if (pos[w * W + 25] !== 15) continue;
    const l = w ^ 1, lo = l * W;
    let kind = 1;
    if (!pos[lo + 25]) {
      kind = 2;
      if (pos[lo + 24]) kind = 3;
      else for (let i = 18; i < 24; i++) if (pos[lo + i]) { kind = 3; break; }
    }
    return w === 0 ? kind : -kind;
  }
  return null;
}
