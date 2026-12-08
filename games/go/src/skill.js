// How strong the Go bot plays at each level, and how it rates a player from the moves they make.
//
// The bot is Monte Carlo tree search (shared/src/bots/mcts.js with bot/engine.js's playouts). Its strength is its playout budget and,
// at the bottom, a beginner's slips: a random sensible move now and then (oversight), and a choice spread over the moves the search
// liked (temperature: a softmax over visits). The levels come from a ladder of measured anchors (LADDER, at the levels' elos), the
// playouts log-interpolated between them, so the adaptive bot's in-between elos are in between too. On 9×9 a doubling of playouts
// wins about 55–67% (tools/tune.mjs), so a level is about ×2.6 playouts, with the slips widening the steps below 1500. The budget
// is per board size, scaled from 9×9's by the top level's (a 19×19 playout costs about four 9×9 ones), so a move costs about the same
// time on every board; effort is counted in playouts, never milliseconds.
//
// The table (filled in by tools/calibrate.mjs): a player's average loss per move, in winrate × 2000 (the brain's 'grade': every move
// scored by one search, from the side to move's view, (winrate − 0.5) × 2000), to a rating on the bot's own scale.
import { clamp, MIN_ELO, MAX_ELO } from '@board/shared/bots/strength.js';

// Measured (tools/calibrate.mjs, 9×9, 8 games each, every level and strategy against a bot of its own strength): L1 76.6, Novice
// (330) 76.9, L2 70.7, Solid (720) 78.1, L3 65.0, L4 60.8, L5 50.2, L6 46.5, L7 28.9, L8 17.7, L9 6.1, L10 8.5, Learner (2300) 10.7.
// Below about 800 the grade can't tell players apart (the board is chaos either way), so the flat bottom maps to the middle of it
// and results place a player there.
export const SKILL = {
  start: 450,
  table: [[77, 500], [74.4, 650], [65, 810], [60.8, 1040], [50.2, 1270], [46.5, 1500], [28.9, 1730], [17.7, 1960], [8.4, 2330]],
  // the director's thresholds are chess centipawns (clear advantage at 250, hopeless at -1000): a winrate of 0.61 and 0.08 here
  evalScale: 0.84
};

/** The top level's playouts per board size (about 1.5 s on a laptop, a few seconds on a phone) */
export const TOP = { 5: 20000, 7: 14000, 9: 9000, 13: 3600, 19: 1800 };
const topOf = (n) => TOP[n] ?? Math.round(9000 * Math.pow(81 / (n * n), 1.1));
/** The hints and the analysis: the top level's budget (a hint follower then plays about as well as the top level) */
export const hintPlayouts = (n) => topOf(n);
/** The grade of a human move (the adaptive bot's): every move scored by one search while you think */
export const gradePlayouts = (n) => Math.round(topOf(n) * 0.4);

const CARELESS = 0.3; // the slips' care at elo 300
/** The ladder on 9×9: [elo, playouts, temperature, oversight], at the fixed levels' elos (350 + (L − 1) × 230) */
const LADDER = [
  [300, 6, 1, 1],
  [350, 6, 1, 0.9],
  [580, 8, 0.9, 0.7],
  [810, 10, 0.7, 0.5],
  [1040, 18, 0.45, 0.3],
  [1270, 30, 0.3, 0.16],
  [1500, 55, 0.14, 0.07],
  [1730, 110, 0.06, 0.03],
  [1960, 300, 0, 0.01],
  [2190, 1800, 0, 0],
  [2400, 9000, 0, 0]
];

/**
 * The search and the slips for an elo: { elo, playouts, temperature (softmax over visits; 0 the most visited), oversight (a random
 * sensible move's chance), timeMs (the browser's safety net only) }
 */
export function goParams(elo, n = 9) {
  const e = clamp(elo, MIN_ELO, MAX_ELO);
  let k = 1;
  while (k < LADDER.length - 1 && LADDER[k][0] < e) k++;
  const [e0, p0, t0, o0] = LADDER[k - 1], [e1, p1, t1, o1] = LADDER[k];
  const f = (e - e0) / (e1 - e0);
  const scale = topOf(n) / TOP[9];
  return {
    elo: e,
    playouts: Math.max(6, Math.round(p0 * Math.pow(p1 / p0, f) * scale)),
    temperature: Math.round((t0 + (t1 - t0) * f) * 1000) / 1000,
    oversight: Math.round((o0 + (o1 - o0) * f) * 1000) / 1000,
    // the slips' care: below L1 some slips are careless (any stone), so the bottom of the scale is weaker than a Novice
    care: e >= 350 ? 1 : Math.round((CARELESS + (1 - CARELESS) * ((e - 300) / 50)) * 1000) / 1000,
    timeMs: 2500 + 3000 * ((e - MIN_ELO) / (MAX_ELO - MIN_ELO))
  };
}
