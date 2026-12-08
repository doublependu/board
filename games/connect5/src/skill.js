// How strong the Connect 5 bot plays at each level, and how it rates a player from the moves they make.
//
// The levels: the shared strength curve (node budget, search depth, softmax over the moves near the best, evaluation noise, random
// oversights at the bottom), plus this game's own knobs:
//   vcf       how deep the bot looks for its own win by continuous fours (its moves; 0: it doesn't look)
//   vct       how deep it looks for a win by continuous threats, open threes included (strong levels only)
//   seeThree  the chance it notices your open three: missing one is the bot's "plausible mistake" (ai/plan_0.md); it never misses a
//             four (it always blocks one, and always makes five when it can)
// The table (filled in from tools/calibrate.mjs): a player's average loss per move → a rating on this bot's own scale.
import { strengthParams, STRONG_ELO } from '@board/shared/bots/strength.js';

export const SKILL = {
  start: 500,
  table: [[300, 300], [200, 600], [120, 900], [70, 1200], [40, 1500], [20, 1800], [10, 2100], [5, 2400]]
};

export function connect5Params(elo) {
  const p = strengthParams(elo);
  const e = p.elo;
  p.vcf = e < 650 ? 0 : e < 1000 ? 3 : e < 1400 ? 6 : e < 1800 ? 10 : 16;
  p.vct = e >= 2100 ? 4 : e >= 1800 ? 3 : 0;
  p.seeThree = e < 450 ? 0.25 : e < 1300 ? 0.25 + (0.75 * (e - 450)) / 850 : 1;
  return p;
}

export { STRONG_ELO };
