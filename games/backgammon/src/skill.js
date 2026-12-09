// How strong the Backgammon bot plays at each level, and how it rates a player from the plays they make.
//
// The levels: elo 300–2400 (levels 1–10 are 350 + 230 × (L − 1)), each a row of the ladder below, interpolated between rows:
//   plies       1: the best play by the evaluation of the positions after it; 2: the best few of those looked at again over the
//               opponent's 21 rolls and its best reply to each (the top levels)
//   filter      how many plays the second ply looks at
//   noise       a random amount (in points) added to each play's score before the best is taken: the lower levels misjudge
//   oversight   the chance of a random play instead
//   level       the evaluation's terms: 'full' (everything) at every level now. 'pips' (the race and the bar only) made the lowest
//               levels hit everything and mind no blot of their own: against a novice that always hits, games ran past 1000 plies
//   cubeNoise   how far the cube's lines (double at about 68%, take at 25%) are moved at random, each time
// The table: a player's average loss per play (millipoints: thousandths of a point, against the best play by a one-ply evaluation of
// every play, the brain's 'grade'; forced plays and the cube are left out) → a rating on the bot's own scale. Measured by
// tools/calibrate.mjs (see the numbers in SKILL).
import { MIN_ELO, MAX_ELO } from '@board/shared/bots/strength.js';

//  elo   plies filter noise  oversight level   cubeNoise     (rows at the levels' own elos: L1 350 … L10 2400)
const LADDER = [
  [300, 1, 1, 0.65, 0.25, 'full', 0.3],
  [350, 1, 1, 0.6, 0.2, 'full', 0.3],
  [580, 1, 1, 0.48, 0.1, 'full', 0.22],
  [810, 1, 1, 0.36, 0.03, 'full', 0.16],
  [1040, 1, 1, 0.25, 0, 'full', 0.11],
  [1270, 1, 1, 0.16, 0, 'full', 0.08],
  [1500, 1, 1, 0.1, 0, 'full', 0.05],
  [1730, 1, 1, 0.06, 0, 'full', 0.03],
  [1960, 1, 1, 0.035, 0, 'full', 0.02],
  [2190, 1, 1, 0.015, 0, 'full', 0.01],
  [2400, 2, 8, 0, 0, 'full', 0]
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
export const HINT = { ...bgParams(MAX_ELO), cubeNoise: 0, oversight: 0, noise: 0 };

export const SKILL = {
  start: 600,
  table: [[120, 300], [80, 600], [50, 900], [30, 1300], [18, 1700], [10, 2100], [6, 2400]],
  // the director's thresholds are in chess centipawns: a point of equity is 1000 millipoints, and the comeback window opens at
  // 250 × 1.5 = 375 (about 69% to win), the conversion at 1500 (a gammon nearly sure)
  evalScale: 1.5
};
