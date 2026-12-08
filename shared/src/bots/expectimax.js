// Expectimax for dice games (Backgammon): a play is chosen for the roll in hand by looking 1 or 2 plies ahead over the 21 distinct
// rolls (doubles 1/36 each, the rest 2/36). A 2-ply search only looks at the best few 1-ply plays (gnubg's move filter).
//
//   const game = {
//     plays(pos, roll) → [{ id, pos }],    every distinct legal play for the roll (whole turns: both dice, or all four of a double),
//                                          each with the position after it; the side to move changes inside `pos`
//     evaluate(pos, side) → equity,        from `side`'s view, in [-3, 3] (gammons and backgammons count); positions after a play
//     over?(pos) → null | equity for side 0 (a finished game's value)
//   }
//   best(game, pos, roll, side, { plies, filter, noise, rng }) → { id, equity, scored: [{ id, equity }] }
//   rollEquity(game, pos, side, { plies }) → the position's equity for `side` before `side`'s roll (for the cube: double, take, drop)

export const ROLLS = (() => {
  const out = [];
  for (let a = 1; a <= 6; a++) for (let b = a; b <= 6; b++) out.push({ dice: [a, b], p: a === b ? 1 / 36 : 2 / 36 });
  return out;
})();

/** A finished position's or a leaf's equity for `side` */
function leaf(game, pos, side) {
  const end = game.over?.(pos);
  if (end !== null && end !== undefined) return side === 0 ? end : -end;
  return game.evaluate(pos, side);
}

/** The equity for `side` of the position after `side`'s play, where `opp` rolls next: average over its rolls of its best reply */
function replyEquity(game, pos, side) {
  const end = game.over?.(pos);
  if (end !== null && end !== undefined) return side === 0 ? end : -end;
  const opp = side ^ 1;
  let sum = 0;
  for (const r of ROLLS) {
    const replies = game.plays(pos, r.dice);
    let bestForOpp = -Infinity;
    if (!replies.length) bestForOpp = -leaf(game, pos, side); // no legal play for that roll: the position stands
    for (const q of replies) {
      const e = leaf(game, q.pos, opp);
      if (e > bestForOpp) bestForOpp = e;
    }
    sum += r.p * -bestForOpp;
  }
  return sum;
}

export function best(game, pos, roll, side, { plies = 1, filter = 6, noise = 0, rng = Math.random } = {}) {
  const plays = game.plays(pos, roll);
  if (!plays.length) return { id: null, equity: leaf(game, pos, side), scored: [] };
  let scored = plays.map((p) => ({ id: p.id, pos: p.pos, equity: leaf(game, p.pos, side) }));
  scored.sort((a, b) => b.equity - a.equity);
  if (plies >= 2 && scored.length > 1) {
    const top = scored.slice(0, filter);
    for (const s of top) s.equity = replyEquity(game, s.pos, side);
    top.sort((a, b) => b.equity - a.equity);
    scored = top.concat(scored.slice(filter).map((s) => ({ ...s, equity: s.equity - 10 }))); // filtered-out plays rank last
  }
  if (noise > 0) {
    for (const s of scored) s.noisy = s.equity + (rng() * 2 - 1) * noise;
    scored.sort((a, b) => b.noisy - a.noisy);
  }
  const out = scored.map(({ id, equity }) => ({ id, equity }));
  return { id: out[0].id, equity: out[0].equity, scored: out };
}

/** The equity for `side`, about to roll: the average over the 21 rolls of `side`'s best play (at `plies`) */
export function rollEquity(game, pos, side, { plies = 1, filter = 4 } = {}) {
  const end = game.over?.(pos);
  if (end !== null && end !== undefined) return side === 0 ? end : -end;
  let sum = 0;
  for (const r of ROLLS) sum += r.p * best(game, pos, r.dice, side, { plies, filter }).equity;
  return sum;
}
