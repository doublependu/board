// How strong the Backgammon bot plays at each level, and how it rates a player from the plays they make.
//
// The levels: elo 300–2400 (levels 1–10 are 350 + 230 × (L − 1)), each a row of the ladder below, interpolated between rows:
//   plies       1: the best play by the evaluation of the positions after it; 2: the best few of those looked at again over the
//               opponent's 21 rolls and its best reply to each (the top levels)
//   filter      how many plays the second ply looks at
//   noise       a random amount (in points) added to each play's score before the best is taken: the lower levels misjudge
//   oversight   the chance of a random play instead
//   level       the evaluation: 'net' (the network, src/bot/net.js) at every level; eval.js's hand-written 'full' is the fallback
//               and the trainer's yardstick. ('pips', the race and the bar only, made the lowest levels hit everything and mind no
//               blot of their own: against a novice that always hits, games ran past 1000 plies)
//   cubeNoise   how far the cube's lines (double at about 68%, take at 25%) are moved at random, each time
// The table: a player's average loss per play (millipoints: thousandths of a point, against the best play by a one-ply evaluation of
// every play, the brain's 'grade'; forced plays and the cube are left out) → a rating on the bot's own scale. Measured by
// tools/calibrate.mjs (see the numbers in SKILL).
import { MIN_ELO, MAX_ELO } from '@board/shared/bots/strength.js';

//  elo   plies filter noise  oversight level   cubeNoise     (rows at the levels' own elos: L1 350 … L10 2400)
const LADDER = [
  [300, 1, 1, 1.2, 0.75, 'net', 0.4],
  [350, 1, 1, 0.92, 0.42, 'net', 0.35],
  [580, 1, 1, 0.72, 0.15, 'net', 0.25],
  [810, 1, 1, 0.57, 0.06, 'net', 0.18],
  [1040, 1, 1, 0.46, 0.02, 'net', 0.13],
  [1270, 1, 1, 0.37, 0, 'net', 0.09],
  [1500, 1, 1, 0.3, 0, 'net', 0.06],
  [1730, 1, 1, 0.225, 0, 'net', 0.04],
  [1960, 1, 1, 0.14, 0, 'net', 0.02],
  [2190, 1, 1, 0.04, 0, 'net', 0.01],
  [2400, 2, 10, 0, 0, 'net', 0]
];

/** The bot's parameters at a strength */
export function bgParams(elo) {
  const e = Math.max(MIN_ELO, Math.min(MAX_ELO, elo));
  let i = 0;
  while (i < LADDER.length - 2 && e > LADDER[i + 1][0]) i++;
  const [e0, p0, f0, n0, o0, l0, c0] = LADDER[i], [e1, p1, f1, n1, o1, l1, c1] = LADDER[i + 1];
  const f = Math.max(0, Math.min(1, (e - e0) / (e1 - e0)));
  const lerp = (a, b) => a + (b - a) * f;
  return {
    elo: Math.round(e),
    plies: f < 0.5 ? p0 : p1,
    filter: Math.round(lerp(f0, f1)),
    noise: Math.round(lerp(n0, n1) * 1000) / 1000,
    oversight: Math.round(lerp(o0, o1) * 1000) / 1000,
    level: f < 0.5 ? l0 : l1,
    cubeNoise: Math.round(lerp(c0, c1) * 1000) / 1000,
    cube: true
  };
}

/** The hint and the analysis: the top level's search */
// The hint (and the analysis): one ply, L9's search with no noise. The top level's own two plies made a hint follower exactly as strong
// as the top, so the adaptive bot had no room above a player who follows it (the Learner won 64% after game 5, rated past the top)
export const HINT = { ...bgParams(2190), cubeNoise: 0, oversight: 0, noise: 0 };

/**
 * The director's centipawns from the bot's scores (equity in millipoints, from the side's own view: def.skill.directorCp). A plain scale
 * (evalScale 1.5) put "clearly ahead" (250) at 0.375 points, a 63–65% favourite, just past the doubling point: the bot doubled and then
 * played up to 300 below its level in most games it led, and in balance Solid won 60% after game 5, rated 1200–1550 (it plays about
 * 930). Here 250 is 0.85 points (about an 80–85% favourite), 950 (the window wide open) 1.2, and a game past 1.45 is decided (1500);
 * the bot resigns after four moves below −1.22.
 */
export function directorCp(mp) {
  const e = Math.abs(mp) / 1000;
  const cp = e <= 0.85 ? (e / 0.85) * 250 : e <= 1.2 ? 250 + ((e - 0.85) / 0.35) * 700 : 950 + (e - 1.2) * 2200;
  return Math.round(Math.sign(mp) * cp);
}

export const SKILL = {
  start: 600,
  table: [[213.9, 330], [208.1, 350], [132.5, 580], [103.5, 810], [79.2, 985], [63.9, 1270], [58.6, 1500], [31.8, 1730], [24.7, 1960], [8, 2290]],
  // the director's thresholds are in chess centipawns: directorCp (above) maps the bot's equity onto them (evalScale, the plain scale
  // it replaces, is only for code that reads it)
  evalScale: 1.5,
  directorCp,
  // a play is graded unless its position is decided: the best play's equity a point and a half or more either way (a gammon nearly sure)
  informative: 1500,
  streakCap: 4
};
