// How strong the Go bot plays at each level, and how it rates a player from the moves they make.
//
// The bot is Monte Carlo tree search (shared/src/bots/mcts.js with bot/engine.js's playouts). Its strength is its playout budget,
// which grows by the same factor from level to level, and below about 1100 a beginner's slips: a random sensible move now and then,
// and a choice spread over the moves the search liked (a softmax over visits). The budget is per board size, so a move costs about
// the same time on every board (a 19×19 playout is about seven times a 9×9 one); effort is counted in playouts, never milliseconds.
//
// The table (filled in by tools/calibrate.mjs): a player's average loss per move, in winrate × 2000 (the brain's 'grade': every move
// scored by one search, from the side to move's view, (winrate − 0.5) × 2000), to a rating on the bot's own scale.
import { clamp, MIN_ELO, MAX_ELO } from '@board/shared/bots/strength.js';

export const SKILL = {
  start: 450,
  table: [[300, 300], [200, 600], [120, 1000], [70, 1500], [40, 2000], [25, 2400]],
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

/**
 * The search and the slips for an elo: { elo, playouts, temperature (softmax over visits; 0 the most visited), oversight (a random
 * sensible move's chance), timeMs (the browser's safety net only) }
 */
export function goParams(elo, n = 9) {
  const e = clamp(elo, MIN_ELO, MAX_ELO);
  const u = (e - MIN_ELO) / (MAX_ELO - MIN_ELO);
  const top = topOf(n);
  const bottom = 6;
  return {
    elo: e,
    playouts: Math.max(bottom, Math.round(bottom * Math.pow(top / bottom, u))),
    temperature: e >= 1500 ? 0 : 0.9 * Math.pow((1500 - e) / 1200, 1.2),
    oversight: e >= 1100 ? 0 : 0.55 * Math.pow((1100 - e) / 800, 1.3),
    timeMs: 2500 + 3000 * u
  };
}
