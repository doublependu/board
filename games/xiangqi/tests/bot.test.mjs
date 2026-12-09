import test from 'node:test';
import assert from 'node:assert/strict';
import rules from '../src/rules.js';
import { decode, pointOf } from '../src/core.js';
import { Match } from '@board/shared/game/match.js';
import { createBrain, hangs } from '../src/bot/brain.js';
import { positionFrom } from '../src/bot/engine.js';

const brain = createBrain();
const setup = (pieces, turn = 0) => ({ setup: { pieces, turn } });

test('every level answers with a legal move, out of the book and in it', () => {
  const m = new Match(rules, { seed: 5, moves: ['h2e2', 'h9g7', 'h0g2', 'i9h9', 'i0h0', 'b9c7', 'c3c4', 'g6g5'] });
  for (const elo of [300, 350, 810, 1500, 2100, 2400]) {
    const r = brain.choose({ options: {}, seed: 5, moves: m.ids, elo });
    assert.ok(m.find(r.id), `elo ${elo}: ${r.id}`);
  }
  const start = brain.choose({ options: {}, seed: 1, moves: [], elo: 1500 });
  assert.ok(new Match(rules).find(start.id), start.id);
});

/** Whether the move ends the game at once with a win for the side playing it (mate, or no legal move left: both win in xiangqi) */
const winsAtOnce = (options, id) => {
  const m = new Match(rules, { options });
  const side = m.turn;
  m.play(id);
  return m.result?.winner === side;
};

test('the strongest level wins at once when it can', () => {
  // Black's general d9: the a8 chariot holds rank 8, Red's general the e-file; b7–b9 mates, and a quiet move leaves Black no move
  const options = setup('Ke0 Ra8 Rb7 kd9');
  const r = brain.choose({ options, seed: 1, moves: [], elo: 2400 });
  assert.ok(winsAtOnce(options, r.id), r.id);
  // and with the general on d0 (the d-file held): b2–b9 mates, b2–f2 leaves Black no move; either wins
  const two = setup('Kd0 Ra8 Rb2 ke9');
  const s = brain.choose({ options: two, seed: 1, moves: [], elo: 2400 });
  assert.ok(winsAtOnce(two, s.id), s.id);
});

test('a chariot beats a bare general, without repeating checks (which would lose)', () => {
  const m = new Match(rules, { options: setup('Kd0 Ra8 ke9'), seed: 2 });
  while (!m.over && m.ply < 80) m.play(brain.choose({ options: m.options, seed: 2, moves: m.ids, elo: 2400 }).id);
  assert.equal(m.result?.winner, 0, `${m.result?.reason} after ${m.ply} plies`);
  assert.ok(['checkmate', 'stalemate'].includes(m.result.reason), m.result.reason);
});

test('analyze and hint agree on the side to move', () => {
  const options = setup('Ke0 Ra8 Rb7 kd9');
  const a = brain.analyze({ options, seed: 1, moves: [] });
  assert.ok(a.score > 0, JSON.stringify(a));
  const h = brain.hint({ options, seed: 1, moves: [] });
  assert.ok(winsAtOnce(options, h.best), h.best);
});

test('a move that hangs a chariot is seen as hanging, and middle levels don’t play it', () => {
  // Red's chariot a0 to a7 walks into Black's chariot on b7; a0a1 is safe
  const m = new Match(rules, { options: setup('Ke0 Ra0 kd9 rb7 pi6') });
  const pos = positionFrom(m.state, []);
  assert.ok(hangs(pos, (pointOf('a0') << 7) | pointOf('a7')) >= 800);
  assert.ok(hangs(pos, (pointOf('a0') << 7) | pointOf('a1')) <= 0);
  for (let seed = 1; seed <= 6; seed++) {
    const r = brain.choose({ options: m.options, seed, moves: [], elo: 1300 });
    assert.notEqual(r.id, 'a0a7', `seed ${seed}`);
  }
  assert.ok(decode(m.state.b));
});

test('two bots finish a game', () => {
  const m = new Match(rules, { seed: 11 });
  while (!m.over && m.ply < 400) m.play(brain.choose({ options: {}, seed: (11 + m.ply * 7919) >>> 0, moves: m.ids, elo: m.turn ? 1100 : 900 }).id);
  assert.ok(m.over, `no result after ${m.ply} plies`);
});
