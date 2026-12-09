// The score across games: single games with a running score (the default), or a match to 3, 5 or 7 points with the Crawford rule
// (Decision 4 in ai/plan_0.md). Kept in localStorage per mode (against the bot: you and the bot; a friend on this screen: White's
// player and Black's), by player rather than by side, so Switch sides keeps it. A game's options carry the score as the rules want it,
// by side: match { to, score: [w, b], crawford } (the rules then refuse the cube in the Crawford game and when it can't matter), or
// tally [w, b] for single games (only shown).
const KEY = 'skybackgammon.score.v1';

const blank = (length) => ({ length, pts: [0, 0], crawford: false, counted: null, matches: [0, 0] });

function loadAll() {
  try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; }
}
function saveAll(all) {
  try { localStorage.setItem(KEY, JSON.stringify(all)); } catch { /* storage full or blocked */ }
}

/** The score kept for a mode ('bot' or 'local') at a match length (0: single games); a new length starts afresh */
export function scoreFor(mode, length) {
  const all = loadAll();
  const s = all[mode];
  if (!s || s.length !== length) return blank(length);
  return { ...blank(length), ...s };
}

/** player 0 is you (against the bot) or White's player (on this screen) */
const playerOf = (mode, side, humanSide) => (mode === 'bot' ? (side === humanSide ? 0 : 1) : side);

/**
 * The rules' options for the next game: { cube, match | null, tally }. ctx: { mode, side } from the controller (no ctx: a room's
 * table, which plays single games)
 */
export function optionsFor(settings, ctx) {
  const r = settings?.rules ?? {};
  const cube = r.cube !== false;
  const length = [3, 5, 7].includes(r.length) ? r.length : 0;
  if (!ctx || (ctx.mode !== 'bot' && ctx.mode !== 'local')) return { cube, match: null };
  const s = scoreFor(ctx.mode, length);
  const bySide = [0, 1].map((side) => s.pts[playerOf(ctx.mode, side, ctx.side)]);
  if (!length) return { cube, match: null, tally: bySide };
  // the Crawford game: the first game after either player reaches one point short of the match
  const crawford = !s.crawford && Math.max(...s.pts) === length - 1;
  return { cube, match: { to: length, score: bySide, crawford }, tally: bySide };
}

/**
 * Counts a finished game once (a game is known by its seed and length): adds its points to its winner, notes a Crawford game played,
 * and ends a match won. Returns { pts: [player 0, player 1], length, won: player | null (the match), points }
 */
export function countGame(mode, humanSide, match, points) {
  const all = loadAll();
  const length = match.options?.match?.to ?? 0;
  const s = scoreFor(mode, length);
  const id = `${match.seed}:${match.ply}`;
  const r = match.result;
  let won = null;
  if (s.counted !== id && r && r.winner !== null) {
    s.counted = id;
    const p = playerOf(mode, r.winner, humanSide);
    if (match.options?.match?.crawford) s.crawford = true;
    s.pts[p] += points;
    if (length && s.pts[p] >= length) {
      won = p;
      s.matches[p]++;
      const final = s.pts.slice();
      all[mode] = { ...blank(length), matches: s.matches, counted: id, last: { pts: final, won } };
      saveAll(all);
      return { pts: final, length, won, points, matches: s.matches };
    }
    all[mode] = s;
    saveAll(all);
  } else if (s.last && s.counted === id) {
    return { pts: s.last.pts, length, won: s.last.won, points, matches: s.matches };
  }
  return { pts: s.pts, length, won, points, matches: s.matches };
}

/** Starts the score afresh (a new match, or the running score back to 0–0) */
export function resetScore(mode) {
  const all = loadAll();
  delete all[mode];
  saveAll(all);
}
