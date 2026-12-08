// Estimates how good the human is, from move accuracy and results.
import { clamp, MIN_ELO, MAX_ELO } from './strength.js';

// Lichess formulas: https://lichess.org/page/accuracy
export const winPercent = (cp) => 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * clamp(cp, -2000, 2000))) - 1);

/** Accuracy (0..100) of a move given evals before/after, both from the mover's perspective. */
export function moveAccuracy(cpBefore, cpAfter) {
  const drop = winPercent(cpBefore) - winPercent(cpAfter);
  if (drop <= 0) return 100;
  return clamp(103.1668 * Math.exp(-0.04354 * drop) - 3.1669, 0, 100);
}

/** Centipawn loss of one move (capped so a single blunder doesn't dominate the average). */
export const moveLoss = (cpBefore, cpAfter) => clamp(cpBefore - cpAfter, 0, 600);

// ACPL measured for the AI itself at each strength level (playtest-output calibration run,
// 15k-node analysis). Using the AI's own curve keeps human estimates on the AI's scale.
const ACPL_TABLE = [[220, 300], [150, 500], [100, 700], [72, 900], [42, 1100], [27, 1300], [19, 1500], [14, 1750], [9.5, 2000], [6, 2300], [4, 2500]];

/**
 * Performance rating (on the AI's strength scale) implied by an average loss per move. Each game may give its own table (def.skill.table:
 * [[loss, elo]], loss falling as elo rises), in its own units: chess's is in centipawns, and in checkers forced captures make every
 * move look accurate, so the same loss means a weaker player there.
 */
export function acplToElo(acpl, table = ACPL_TABLE) {
  const T = table ?? ACPL_TABLE;
  if (!(acpl > T.at(-1)[0])) return T.at(-1)[1];
  if (acpl >= T[0][0]) return T[0][1];
  for (let i = 1; i < T.length; i++) {
    const [a1, e1] = T[i - 1], [a2, e2] = T[i];
    if (acpl <= a1 && acpl >= a2) {
      const t = (Math.log(a1) - Math.log(acpl)) / (Math.log(a1) - Math.log(a2));
      return e1 + (e2 - e1) * t;
    }
  }
  return T.at(-1)[1];
}

/** Moves played in already-decided positions say little about skill (`limit`: def.skill.informative, the grade's units; default 600) */
export const isInformative = (cpBefore, limit = 600) => Math.abs(cpBefore) < limit;

export const expectedScore = (rating, opp) => 1 / (1 + Math.pow(10, (opp - rating) / 400));

/** start: a new player's rating (def.skill.start; most visitors are casual players, so start gentle) */
export function newPlayerModel(start = 850) {
  return { rating: start, games: 0, history: [] };
}

export function normalizeModel(m, start = 850) {
  if (!m || typeof m.rating !== 'number' || !isFinite(m.rating)) return newPlayerModel(start);
  return {
    rating: clamp(m.rating, MIN_ELO, MAX_ELO + 200),
    games: Math.max(0, m.games | 0),
    history: Array.isArray(m.history) ? m.history.slice(-20) : [],
  };
}

/** The graded moves of the last `games` games ({ sum, n }: their total loss and count), for an estimate steadier than one game's */
export function pastLoss(history = [], games = 5) {
  let sum = 0, n = 0;
  for (const h of history.slice(-games)) if (typeof h.acpl === 'number' && h.n > 0) { sum += h.acpl * h.n; n += h.n; }
  return { sum, n };
}

/**
 * Updates the model after a game.
 * @param score 1 = human won, 0.5 draw, 0 lost
 * @param acpl human average centipawn loss over informative moves, or null
 * @param samples number of informative human moves behind `acpl`
 * @param accuracy mean Lichess-style accuracy (kept for display/history only)
 * @param streakCap how far a streak of the same result (and one-sided recent results) can speed the rating up, as a factor on the
 *   step; default 2.5. A game whose grading can't tell strong players from middling ones (in Connect 5 a hint-following player
 *   and a one-ply one lose about as much a move by a shallow grader) climbs on results alone, and needs a higher cap to reach a
 *   strong player's level within a few games: def.skill.streakCap.
 * @param reach the highest rating the game's grading can tell apart (def.skill.reach; default no limit). Above it the moves' loss
 *   says nothing (Connect 5's shallow grader rates any strong player about 1000), so a rating there moves on results alone, and
 *   the moves never claim more than the reach.
 * @param floor the rating at the bottom of the table where the grading stops telling players apart (def.skill.floor; default none): a
 *   loss there (the table's flat bottom, at or below the floor) says only that the player is no stronger than the floor, so it pulls
 *   a rating above the floor down to it and leaves one below it alone (Go's grade can't tell a 350 from a 700 player).
 * @param k the smallest step (Elo's K) once the first games are past (def.skill.k; default 64). A game whose grading can't place a
 *   strong player climbs on results alone, and a loss now and then resets the streak's speed-up: a bigger step lets it get there.
 * @param skill the game's def.skill, which gives table, streakCap, reach and k when they aren't passed on their own
 */
export function updateAfterGame(model, { aiElo, score, acpl = null, samples = 0, accuracy = null, skill = null, table = skill?.table ?? null,
  streakCap = skill?.streakCap ?? 2.5, reach = skill?.reach ?? Infinity, k = skill?.k ?? 64, floor = skill?.floor ?? -Infinity }) {
  const m = normalizeModel(model);
  // Streaks of the same result mean the estimate is off: move faster.
  let streak = 1;
  for (let i = m.history.length - 1; i >= 0 && m.history[i].score === score && score !== 0.5; i--) streak++;
  // so do one-sided results over the last five games (70% or more either way), draws and all
  const last = [...m.history.slice(-4).map((h) => h.score), score];
  const recent = last.reduce((a, b) => a + b, 0) / last.length;
  const oneSided = last.length >= 5 && (recent >= 0.7 || recent <= 0.3) ? 1.6 : 1;
  const K = Math.max(k ?? 64, 180 / (1 + m.games * 0.5)) * Math.min(streakCap ?? 2.5, (1 + 0.4 * (streak - 1)) * oneSided);
  let r = m.rating + K * (score - expectedScore(m.rating, aiElo));
  // the moves themselves: the rating the average loss of this and the last few games implies, trusted more in the first games and
  // the more moves there were; later the results lead
  // (only within the game's reach: above it, results alone)
  if (acpl != null && samples >= 8 && m.rating < reach) {
    const past = pastLoss(m.history);
    const n = past.n + samples;
    const w = ((m.games < 5 ? 0.6 : 0.05) * n) / (n + 24);
    const claim = acplToElo((past.sum + acpl * samples) / n, table);
    r = r * (1 - w) + (claim <= floor ? Math.min(r, floor) : Math.min(reach, claim)) * w;
  }
  // whatever the moves said, a win never lowers the rating and a loss never raises it (the result card shows both)
  if (score === 1) r = Math.max(r, m.rating);
  else if (score === 0) r = Math.min(r, m.rating);
  m.rating = clamp(Math.round(r), MIN_ELO, MAX_ELO + 200);
  m.games += 1;
  m.history.push({ score, aiElo: Math.round(aiElo), acpl: acpl == null ? null : Math.round(acpl * 10) / 10, n: samples, accuracy: accuracy == null ? null : Math.round(accuracy), at: Date.now() });
  m.history = m.history.slice(-20);
  return m;
}
