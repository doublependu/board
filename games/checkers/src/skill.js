// How strong the Checkers bot plays at each level, and how it rates a player from the moves they make.
//
// The table: a player's average loss per move (a man = 100; each move graded against every other move of the position by one
// 20000-node search, the brains' 'grade'; forced moves left out) → a rating on the bot's own scale. Measured by tools/calibrate.mjs,
// each player against a bot of its own strength (a player's loss depends on how hard the opponent makes the positions):
//   novice (random, takes free jumps)    ~68 a move; scores ~46% against elo 350                → ~330
//   solid (one ply and a look back)      ~41–47 a move; 58% against 810, 29% against 1040        → ~870
//   learner (follows every hint)         ~3–3.7 a move; 83% against 1730, 58% against 1960, 46% against 2190 → ~2100
//   the bot's levels 1270 and 1500        ~16 and ~12.5 a move
// The bot's full-search levels (1600 up) grade as nearly perfect (0.6–4 a move: they think like the grader), so they don't anchor
// the table. Chess's table doesn't fit: in checkers forced captures make every move look accurate.
import { strengthParams, STRONG_ELO } from '@board/shared/bots/strength.js';

export const SKILL = {
  start: 450, // a new player starts gentle: a beginner should win one of the first few games
  table: [[75, 300], [68, 340], [55, 600], [44, 870], [18, 1200], [12.5, 1500], [6, 1800], [3.3, 2100], [2.2, 2400]]
};

/**
 * The shared strength curve, with two changes:
 *   - a gentler bottom: below elo 600 the bot overlooks more (a random legal move), up to every move at 300, so that a beginner
 *     who only takes the free jumps wins more than half its games against the lowest two levels (300 and 350);
 *   - no cliff at the top: the shared curve plays depth-limited, softened moves up to 2000 and the full search from there, and in
 *     checkers the first full-search level won 95% against the one below. Here the full search starts at 1600, with a node budget
 *     growing from 2000 to the shared curve's at 2000 (the hint player now scores 83% against 1730, 58% against 1960, 46% against
 *     2190). The step moves down to 1500 → 1730 (about 96%), where it matters less: below it the director has room.
 */
export function checkersParams(elo) {
  const p = strengthParams(elo);
  if (p.elo < 600) p.oversight = Math.max(p.oversight, 0.3 + (0.7 * (600 - p.elo)) / 300); // all random at 300
  if (p.elo < STRONG_ELO && p.elo >= 1600) {
    p.strong = true; // the full search, with a budget growing to the shared curve's at 2000
    p.maxNodes = Math.round(2000 * Math.pow(55, (p.elo - 1600) / 400));
  }
  return p;
}
