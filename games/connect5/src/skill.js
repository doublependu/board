// How strong the Connect 5 bot plays at each level, and how it rates a player from the moves they make.
//
// The levels: the shared strength curve (node budget, search depth, softmax over the moves near the best, evaluation noise, random
// oversights at the bottom), plus this game's own knobs:
//   vcf       how deep the bot looks for its own win by continuous fours (its moves; 0: it doesn't look)
//   vct       how deep it looks for a win by continuous threats, open threes included (strong levels only)
//   seeThree  the chance it notices your open three: missing one is the bot's "plausible mistake" (ai/plan_0.md); it never misses a
//             four (it always blocks one, and always makes five when it can)
//   pool      an oversight's move is a random one among this many of the points near the stones (the best placed first)
// The table: a player's average loss per move (the brain's 'grade', 20000 nodes; a four = 1000 points, an open three ~300; each
// move's loss capped at 600 and decided positions left out) → a rating on this bot's own scale. Measured by tools/calibrate.mjs
// (24 games a point), each player against a bot of its own strength:
//   novice (lengthens its longest line)  ~225 a move; 58% against elo 580   → ~580
//   solid (one ply of threat weights)    ~95 a move; 58% against 1080        → ~1080
//   learner (follows every hint)         ~112 a move; 50% against 2190       → ~2190
//   the bot's levels: 350 ~311, 580 ~330, 810 ~153, 1040 ~107, 1270 ~43, 1500 ~37, 1730 ~115, 1960 ~53, 2190 ~73, 2400 ~200
// The grade is a shallow search in a game of sharp tactics: below ~1100 the loss tells the levels apart, above it it doesn't (the
// grader misjudges a strong move about as often as a weak one). The table's top is a guess along the bottom's slope, and above
// ~1100 a player's rating comes from results (streakCap).
import { strengthParams, STRONG_ELO } from '@board/shared/bots/strength.js';

export const SKILL = {
  start: 750, // a beginner (novice ≈ 580) still wins within a few games; a strong player climbs from nearer
  table: [[320, 450], [225, 580], [150, 810], [100, 1080], [60, 1400], [40, 1800], [25, 2200]],
  // the grade can't tell a strong player from a middling one here (a hint follower loses ~106 a move by it, the one-ply 'solid'
  // ~107): above 1100 the moves are left out and a rating moves on results alone (otherwise they pull a strong player back down
  // to about 1000, and the climb stalls below its level), and a streak may move it faster than the shared 2.5
  reach: 1100,
  streakCap: 4,
  k: 110, // and a bigger step: climbing on results, a strong player's occasional loss resets the streak's speed-up
  // the director's thresholds are chess's (a clear advantage at 250 cp, decided at 1000): here an open three is ~300 and a four 1000,
  // routine threats, so without a scale the bot eased off whenever it made one (every strategy scored above 50%)
  evalScale: 3
};

export function connect5Params(elo) {
  const p = strengthParams(elo);
  const e = p.elo;
  p.vcf = e < 650 ? 0 : e < 1000 ? 3 : e < 1400 ? 6 : e < 1800 ? 10 : 16;
  p.vct = e >= 2100 ? 4 : e >= 1800 ? 3 : 0;
  p.seeThree = e < 450 ? 0.25 : e < 1300 ? 0.25 + (0.75 * (e - 450)) / 850 : 1;
  // a gentler bottom, like a beginner: below 650 more moves are a random point near the stones (all of them at 300 drawn from a
  // wider pool), so that a beginner who only lengthens its lines can win against the lowest levels
  if (e < 650) p.oversight = Math.max(p.oversight, 0.45 + (0.4 * (650 - e)) / 350);
  p.pool = e < 650 ? Math.round(14 + (26 * (650 - e)) / 350) : 14;
  return p;
}

/**
 * The first seat's edge, in rating points: the bot plays this much weaker in the Black seat and this much stronger in the White
 * seat, so that a player's chances are alike in either seat (the plan's balance per colour). Measured with the bot against itself,
 * 20 games a point, the same elo both seats:
 *   - freestyle: Black scored 50% at 350, 70% at 580, 65% at 810, 63% at 1270, 60% at 1730 and 100% at 2190. With the bot 80 weaker
 *     as Black and 80 stronger as White it scored 10% at 580 and 40% at 810; ±100 at 1270 33%; ±200 at 1730 60%, ±300 15%; ±300 at
 *     2190 30%. The curve below lies between. Freestyle is a first-player win with perfect play: at the top a strong Black wins
 *     whatever the bot does, and the Swap opening is the fair game;
 *   - the Swap opening turns it round: the White seat chooses after seeing the three stones, and the bot's third stone doesn't
 *     balance the choice well enough (the Black seat scored 60% at 580, 30% at 1080, 25% at 1500 and 0% at 2000). With the Black seat
 *     100 stronger at 1080: 65%; ±150 at 1500 40%, ±300 65%; ±250 at 2000 75%. So there the edge is negative: the bot plays stronger
 *     in the Black seat.
 */
export function seatEdge(elo, swap = false) {
  if (swap) {
    if (elo <= 700) return 0;
    if (elo < 1100) return (-50 * (elo - 700)) / 400;
    if (elo < 1500) return -50 - (150 * (elo - 1100)) / 400;
    return -200;
  }
  if (elo <= 400) return 0;
  if (elo < 650) return (35 * (elo - 400)) / 250;
  if (elo < 1500) return 35;
  if (elo < 2000) return 35 + (165 * (elo - 1500)) / 500;
  return Math.min(250, 200 + (50 * (elo - 2000)) / 400);
}

export { STRONG_ELO };
