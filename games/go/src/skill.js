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

// Measured (tools/calibrate.mjs, 9×9, 8 games each, every level and strategy against a bot of its own strength, the moves counted
// while the best move's winrate is 5–95%): L1 75.7, Novice (350) 84.3, L2 69.5, Solid (680) 78.9, L3 60.2, L4 57.4, L5 50.8,
// L6 50.4, L7 30.3, L8 18.0, L9 7.1, Learner (2300) 13.2, L10 8.7. Below about 700 the grade can't tell players apart (the Novice
// loses more a move than L1 at the same strength, and Solid more than L2 below it: style, not strength), so the table's bottom is flat
// there and the floor makes it say only "no stronger than 700": results place a player below it. (Mapped to one rating, 500, the
// moves pulled both strategies toward it: the Novice up into games it lost, Solid down into games it won.) At the top L9 and the
// Learner pool into one point.
export const SKILL = {
  start: 450,
  table: [[74, 700], [60.2, 810], [57.4, 1040], [50.8, 1270], [50.4, 1500], [30.3, 1730], [18, 1960], [10.2, 2245], [8.7, 2400]],
  floor: 700,
  // a move counts while the best move's winrate is between 5% and 95%. The shared default (600: 20–80%) is a decided game in chess
  // centipawns, but this search has come back from 8% and lost from 92%; and against a bot far below them a strong player leaves 80%
  // within a few moves, so few of their moves counted (fewer than the 8 a game needs) and their rating climbed on results alone,
  // about 100 a game
  informative: 900,
  // a streak of wins (or losses) moves a rating up to 4× the step, as in Connect 5 (the shared default is 2.5): a strong player's
  // first games are against a bot far below them, often decided before eight of their moves count, and climb on results
  streakCap: 4
};

/**
 * The bot's view of the game for the director (shared/src/bots/director.js), from its search's winrate. The director's thresholds
 * are chess centipawns: clearly ahead at 250 (a comeback window opens, wide open by 950), decided past 1000 (it closes again, so the
 * bot converts), hopeless at −1000 (four moves of that and the bot resigns). This search's winrate swings: the bot has come back to
 * win from 8% against the Learner, and lost from 87% (tools: 40 games at the top, played out). So 250 is 85%, 950 is 97.5%, 1500 a
 * certain win, and the bot resigns below about 2%. (A plain scale put 250 at 61%: the window opened in most games, the bot played
 * 300 below the top whenever it led, and the Learner scored 68–76% in tools/balance.mjs.)
 */
export function directorScore(winrate) {
  const r = Math.abs(winrate - 0.5) * 2000;
  const cp = r <= 700 ? (r * 250) / 700 : r <= 950 ? 250 + (r - 700) * 2.8 : 950 + (r - 950) * 11;
  return Math.round(Math.sign(winrate - 0.5) * cp);
}

/**
 * The White seat's edge, in rating points: the bot plays this much weaker as White and this much stronger as Black, so a player's
 * chances are alike in either seat. Komi (7.5 on 9×9) is worth more than the first move to players who can't use it: measured with the
 * bot against itself (tools: 80 games a point, 9×9, both seats at the same elo) Black scored 43% at 350, 31% at 580, 41% at 810, 24% at
 * 1040, 35% at 1270, 38% at 1500, then 49% at 1730, 45% at 1960, 55% at 2190 and 53% at 2400. With Black 40 above and White 40
 * below: 69% at 350 and 56% at 580; ±60: 63% at 810, 51% at 1040, 64% at 1270 and 69% at 1500. The test strategies scored 20–35 points
 * more as White than as Black at their own levels, and Solid's gap hardly moves with the edge (at 700, as Black: 30% with none, 33%
 * at ±60, 36% at ±90): it loses as Black by komi on a full board (44 to 37 + 7.5, again and again), whatever White's level.
 * At the top it turns round: Black won 57–60% of the games between equals from 2190 up (the bot against itself, and the Learner
 * against the top level played out: 120 games), so there the bot plays stronger as White and weaker as Black, as far as there's room.
 */
export function seatEdge(elo) {
  if (elo <= 1500) return 30;
  if (elo <= 1800) return (30 * (1800 - elo)) / 300;
  if (elo < 2100) return (-40 * (elo - 1800)) / 300;
  return -40;
}

/** The top level's playouts per board size (about 1.5 s on a laptop, a few seconds on a phone) */
export const TOP = { 5: 20000, 7: 14000, 9: 9000, 13: 3600, 19: 1800 };
const topOf = (n) => TOP[n] ?? Math.round(9000 * Math.pow(81 / (n * n), 1.1));
/**
 * The hints and the analysis: half the top level's budget (about 2300 on 9×9, far above nearly every player, and quick on a phone).
 * With the top's own budget a hint follower played as well as the top level, so at the top of the scale the adaptive bot had no room
 * to play stronger in either seat: the Learner won 64–68% after game 5 (75% as Black) on two seeds of three.
 */
export const hintPlayouts = (n) => Math.round(topOf(n) * 0.5);
/** The grade of a human move (the adaptive bot's): every move scored by one search while you think */
export const gradePlayouts = (n) => Math.round(topOf(n) * 0.4);

/**
 * The ladder on 9×9: [elo, playouts, temperature, oversight, care], at the fixed levels' elos (350 + (L − 1) × 230). Care is the
 * slips' share that are sensible (no self-atari, a capture now and then); the rest are any stone that doesn't fill an own eye. At the
 * bottom the slips decide everything: against the Novice strategy (tools: 160 games, 9×9) the bot scored 33% with every move a careless
 * stone, 53% with half of them careless, 70% with all of them sensible and 89% when one move in five is a (6-playout) search. So the
 * care rises over 110 points and the slips thin out slowly after it: equal steps in elo are about equal steps in strength.
 */
const LADDER = [
  [300, 6, 1, 1, 0],
  [410, 6, 1, 1, 1],
  [580, 8, 0.9, 0.7, 1],
  [810, 10, 0.7, 0.5, 1],
  [1040, 18, 0.45, 0.3, 1],
  [1270, 30, 0.3, 0.16, 1],
  [1500, 55, 0.14, 0.07, 1],
  [1730, 110, 0.06, 0.03, 1],
  [1960, 300, 0, 0.01, 1],
  [2190, 1800, 0, 0, 1],
  [2400, 9000, 0, 0, 1]
];

/**
 * The search and the slips for an elo: { elo, playouts, temperature (softmax over visits; 0 the most visited), oversight (a random
 * move's chance), care (a slip's chance of being sensible), timeMs (the browser's safety net only) }
 */
export function goParams(elo, n = 9) {
  const e = clamp(elo, MIN_ELO, MAX_ELO);
  let k = 1;
  while (k < LADDER.length - 1 && LADDER[k][0] < e) k++;
  const [e0, p0, t0, o0, c0] = LADDER[k - 1], [e1, p1, t1, o1, c1] = LADDER[k];
  const f = (e - e0) / (e1 - e0);
  const scale = topOf(n) / TOP[9];
  return {
    elo: e,
    playouts: Math.max(6, Math.round(p0 * Math.pow(p1 / p0, f) * scale)),
    temperature: Math.round((t0 + (t1 - t0) * f) * 1000) / 1000,
    oversight: Math.round((o0 + (o1 - o0) * f) * 1000) / 1000,
    care: Math.round((c0 + (c1 - c0) * f) * 1000) / 1000,
    timeMs: 2500 + 3000 * ((e - MIN_ELO) / (MAX_ELO - MIN_ELO))
  };
}
