import test from 'node:test';
import assert from 'node:assert/strict';
import { MCTS, pickByVisits } from '../src/bots/mcts.js';
import { best, rollEquity, ROLLS } from '../src/bots/expectimax.js';
import { hintFromRanked } from '../src/bots/hint.js';

// ---- MCTS on tic-tac-toe: cells 0..8, pos = { b: Int8Array(9) (-1 empty), turn } ----
const LINES = [[0, 1, 2], [3, 4, 5], [6, 7, 8], [0, 3, 6], [1, 4, 7], [2, 5, 8], [0, 4, 8], [2, 4, 6]];
const winner = (b) => { for (const [a, c, d] of LINES) if (b[a] >= 0 && b[a] === b[c] && b[a] === b[d]) return b[a]; return -1; };
const ttt = {
  clone: (p) => ({ b: Int8Array.from(p.b), turn: p.turn }),
  moves: (p) => (winner(p.b) >= 0 ? [] : [...p.b.keys()].filter((i) => p.b[i] < 0)),
  play: (p, m) => { p.b[m] = p.turn; p.turn ^= 1; },
  turn: (p) => p.turn,
  over: (p) => winner(p.b) >= 0 || p.b.every((x) => x >= 0),
  value: (p) => { const w = winner(p.b); return w < 0 ? 0.5 : w === 0 ? 1 : 0; },
  owner: (p) => Int8Array.from(p.b, (x) => (x === 0 ? 1 : x === 1 ? -1 : 0))
};
const pos = (cells, turn) => ({ b: Int8Array.from(cells), turn });

test('MCTS takes a win in one', () => {
  // X (0) has 0 and 1; 2 wins
  const m = new MCTS(ttt, { seed: 3 });
  const r = m.search(pos([0, 0, -1, 1, 1, -1, -1, -1, -1], 0), { playouts: 3000 });
  assert.equal(r.move, 2);
});

test('MCTS blocks a loss in one, and the ownership map is filled', () => {
  // O (1) to move; X threatens 0-4-8 at 8
  const m = new MCTS(ttt, { seed: 5 });
  const r = m.search(pos([0, -1, -1, -1, 0, 1, -1, -1, -1], 1), { playouts: 4000, points: 9 });
  assert.equal(r.move, 8);
  assert.ok(r.ownership[0] > 0.99 && r.ownership[4] > 0.99, Array.from(r.ownership).join());
});

test('MCTS reuses its tree after a move and is deterministic by seed', () => {
  const start = pos(Array(9).fill(-1), 0);
  const a = new MCTS(ttt, { seed: 9 }).search(start, { playouts: 1500 });
  const b = new MCTS(ttt, { seed: 9 }).search(start, { playouts: 1500 });
  assert.deepEqual(a.children.map((c) => c.visits), b.children.map((c) => c.visits));
  const m = new MCTS(ttt, { seed: 9 });
  m.search(start, { playouts: 1500 });
  m.advance(4);
  assert.ok(m.root && m.root.N > 0, 'kept the subtree');
  assert.equal(pickByVisits(a.children, 0, Math.random), a.move);
});

// ---- expectimax on a race: each side has `left` pips to go; a roll's total is taken off; first to 0 wins ----
const race = {
  plays: (p, dice) => {
    const total = dice[0] === dice[1] ? dice[0] * 4 : dice[0] + dice[1];
    const side = p.turn;
    // two plays: use the roll fully, or (a bad option) only the first die
    const full = { left: p.left.slice(), turn: side ^ 1 }; full.left[side] = Math.max(0, full.left[side] - total);
    const half = { left: p.left.slice(), turn: side ^ 1 }; half.left[side] = Math.max(0, half.left[side] - dice[0]);
    return [{ id: 'half', pos: half }, { id: 'full', pos: full }];
  },
  evaluate: (p, side) => Math.tanh((p.left[side ^ 1] - p.left[side]) / 20),
  over: (p) => (p.left[0] === 0 ? 1 : p.left[1] === 0 ? -1 : null)
};

test('the 21 rolls add up to one', () => {
  assert.equal(ROLLS.length, 21);
  assert.ok(Math.abs(ROLLS.reduce((a, r) => a + r.p, 0) - 1) < 1e-12);
});

test('expectimax plays the full roll at 1 and 2 plies, and a won race is worth 1', () => {
  const p = { left: [30, 30], turn: 0 };
  assert.equal(best(race, p, [3, 5], 0, { plies: 1 }).id, 'full');
  assert.equal(best(race, p, [3, 5], 0, { plies: 2 }).id, 'full');
  const r = best(race, { left: [4, 40], turn: 0 }, [2, 2], 0, { plies: 2 });
  assert.equal(r.equity, 1);
  const e = rollEquity(race, { left: [10, 60], turn: 0 }, 0);
  assert.ok(e > 0.5, String(e));
  const h = hintFromRanked(best(race, p, [6, 1], 0).scored);
  assert.equal(h.best, 'full');
  assert.ok(h.margin > 0);
});

test('updateAfterGame: streakCap leaves the default step alone and lets a long winning streak climb faster', async () => {
  const { newPlayerModel, updateAfterGame } = await import('../src/bots/skill.js');
  const run = (opts) => {
    let m = newPlayerModel(750);
    for (let g = 0; g < 7; g++) m = updateAfterGame(m, { aiElo: m.rating, score: 1, ...opts });
    return m.rating;
  };
  assert.equal(run({}), run({ streakCap: 2.5 }));
  assert.ok(run({ streakCap: 4 }) > run({}) + 100, `${run({ streakCap: 4 })} vs ${run({})}`);
});

test('a skill floor: a loss in the table\'s flat bottom pulls a rating above the floor down, and leaves one below it alone', async () => {
  const { newPlayerModel, updateAfterGame } = await import('../src/bots/skill.js');
  const { Director } = await import('../src/bots/director.js');
  const skill = { table: [[74, 700], [65, 810], [8, 2300]], floor: 700 };
  const after = (rating, games, opts) => updateAfterGame({ ...newPlayerModel(rating), games }, { aiElo: rating, score: 0.5, acpl: 78, samples: 40, ...opts }).rating;
  // a draw against an equal bot: only the moves move the rating
  assert.equal(after(400, 1, { skill: { table: skill.table } }) > 450, true, 'without a floor the flat bottom pulls up to 700');
  assert.equal(after(400, 1, { skill }), 400);
  assert.ok(after(1000, 1, { skill }) < 1000);
  assert.ok(after(1000, 1, { skill }) >= after(1000, 1, { skill: { table: skill.table } }));
  // above the flat bottom the table works as before
  assert.equal(after(400, 1, { skill, acpl: 65 }), after(400, 1, { skill: { table: skill.table }, acpl: 65 }));
  // the director's recalibration in the first games: a start below the floor stays where it is
  const d = new Director(450, 0, skill);
  for (let i = 0; i < 20; i++) d.observeLoss(80, { before: 0 });
  assert.equal(d.base, 450);
  const free = new Director(450, 0, { table: skill.table });
  for (let i = 0; i < 20; i++) free.observeLoss(80, { before: 0 });
  assert.ok(free.base > 500, `${free.base}`);
});

test('a skill\'s informative limit: a move counts while the best move scores less than it either way', async () => {
  const { Director } = await import('../src/bots/director.js');
  const { isInformative } = await import('../src/bots/skill.js');
  assert.ok(isInformative(599) && !isInformative(600) && isInformative(-899, 900) && !isInformative(900, 900));
  const plain = new Director(800, 0, null), wide = new Director(800, 0, { informative: 900 });
  for (const d of [plain, wide]) { d.observeLoss(50, { before: 700 }); d.observeLoss(50, { before: -300 }); }
  assert.equal(plain.losses.length, 1);
  assert.equal(wide.losses.length, 2);
});
