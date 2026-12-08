// Hints, for every game: the best move from a full-strength analysis (the bot worker's 'hint' request), with a one-line reason from
// the game's explain.js. The controller shows the move on the board and the line in a toast; a lesson's Pip says it.
//
//   brain.hint(req) → { best, score, depth }           each game's brain (alpha-beta, MCTS or expectimax) answers this
//   hintText(def, match, move) → "11-15: guards the centre"

/** The line shown for a hinted move: the game's name for it, and its reason if the game gives one */
export function hintText(def, match, move) {
  const name = def.describe?.(move, match) ?? move.id;
  const why = def.explainHint?.(match, move);
  return why ? `${name}: ${why}` : name;
}

/** A hint answer from a ranked list (MCTS children by visits, expectimax plays by equity): the best, and how much better it is */
export function hintFromRanked(ranked, { score = (r) => r.score ?? r.equity ?? r.winrate ?? 0, id = (r) => r.id ?? r.move } = {}) {
  if (!ranked.length) return { best: null, score: 0, margin: 0 };
  const s0 = score(ranked[0]);
  const s1 = ranked.length > 1 ? score(ranked[1]) : s0;
  return { best: id(ranked[0]), score: s0, margin: s0 - s1 };
}
