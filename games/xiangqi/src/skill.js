// How strong the Xiangqi bot plays at each level, and how it rates a player from the moves they make.
//
// The table: a player's average loss per move (a soldier = 100; each move graded against every other move of the position by one
// 20000-node search, the brains' 'grade'; forced moves and decided positions left out) → a rating on the bot's own scale. Measured by
// tools/calibrate.mjs (8 games each, every player against a bot of its own strength):
//   the levels 350 and 580          ~120 and ~127 a move (pooled: 123 → 465)
//   novice (random, takes free pieces, mates in one)  ~101.5; 81% against 350, 66% against 580, 0% against 810   → ~620
//   solid (one ply and a look back)  ~65; 98% against 580, 47% against 810, 28% against 1040                     → ~800
//   the levels 810, 1040, 1270      ~64.5, ~38, ~26
//   learner (follows every hint)    ~19.8; 72% against 1730, 75% against 1960, 38% against 2190                 → ~2100
// Above about 1300 the grade can't tell players apart: the levels 1730–2400 lose 18–26 a move by it (they search deeper than the
// grader, which calls their choices mistakes), and 1500 grades as nearly perfect (6.8: it thinks like the grader). So the top of the
// table rests on the learner, and its last row is a guess.
//
import { strengthParams } from '@board/shared/bots/strength.js';

export const SKILL = {
  start: 450, // a new player starts gentle: a beginner should win one of the first few games
  table: [[135, 300], [123, 465], [101.5, 620], [65, 800], [38, 1040], [26, 1270], [19.8, 2100], [10, 2400]]
};

/**
 * The ladder (tools/sim.mjs): the shared curve plays depth-limited, softened moves up to 2000 and the full search from there. In
 * xiangqi the depth-limited levels spend their budget scoring every root move and reach only depth 3–4, while the first full-search
 * level (2190) reaches 6–7 and won 95% against 1960; and at the top 2400 scored 48% against 2190, both near the same budget (190k and
 * 340k nodes). So here the full search starts at 1500 with 15000 nodes, and the budget grows about 2.5 times a level (each level about
 * two thirds of a ply deeper) to some 590k nodes at 2400: 1.2 s a move on a laptop, cut at the shared 2 s on slower devices. Below
 * 1500 the shared curve stands. Every step now passes (20 games a pairing: 60–100% each).
 */
export function xiangqiParams(elo) {
  const p = strengthParams(elo);
  if (p.elo >= 1500) {
    p.strong = true;
    p.maxNodes = Math.round(15000 * Math.pow(2, (p.elo - 1500) / 170));
  }
  return p;
}
