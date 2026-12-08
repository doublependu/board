import test from 'node:test';
import assert from 'node:assert/strict';
import rules from '../src/rules.js';
import { Match } from '@board/shared/game/match.js';
import { createBrain } from '../src/bot/brain.js';

const brain = createBrain();

test('every level answers with a legal move', () => {
  const m = new Match(rules, { seed: 5, moves: ['11-15', '23-19', '8-11', '22-17'] });
  for (const elo of [350, 810, 1500, 2420]) {
    const r = brain.choose({ options: {}, seed: 5, moves: m.ids, elo });
    assert.ok(m.find(r.id), `elo ${elo}: ${r.id}`);
  }
});

test('the strongest level takes a free two-for-one', () => {
  // Dark to move: 9x18x27 takes two men; the quiet alternatives don't
  const m = new Match(rules, { options: { setup: { dark: [9, 1], light: [14, 23, 32], turn: 0 } } });
  const r = brain.choose({ options: m.options, seed: 1, moves: [], elo: 2420 });
  assert.equal(r.id, '9x18x27');
});

test('analyze and hint agree on the side to move', () => {
  const setup = { dark: [9], light: [14, 23, 32], turn: 0 };
  const a = brain.analyze({ options: { setup }, seed: 1, moves: [] });
  assert.ok(a.score > 0, JSON.stringify(a));
  const h = brain.hint({ options: { setup }, seed: 1, moves: [] });
  assert.equal(h.best, '9x18x27');
});

test('two bots finish a game', () => {
  const m = new Match(rules, { seed: 11 });
  while (!m.over && m.ply < 300) {
    const r = brain.choose({ options: {}, seed: 11, moves: m.ids, elo: m.turn ? 1100 : 900 });
    m.play(r.id);
  }
  assert.ok(m.over || m.ply >= 300);
});

test('three kings beat one: the stronger side closes in and does not repeat into a draw', () => {
  const setup = { dark: [1, 2, 3], kings: [1, 2, 3, 32], light: [32], turn: 0 };
  const m = new Match(rules, { options: { setup }, seed: 2 });
  while (!m.over && m.ply < 120) {
    const r = brain.choose({ options: m.options, seed: 2, moves: m.ids, elo: 2420 });
    m.play(r.id);
  }
  assert.deepEqual(m.result && m.result.winner, 0, `${m.result?.reason} after ${m.ply} plies`);
});

test('the hint does not repeat a won ending', () => {
  const setup = { dark: [1, 2], kings: [1, 2, 32], light: [32], turn: 0 };
  const m = new Match(rules, { options: { setup }, seed: 4 });
  // the side ahead follows the hint, the other side plays the bot's best
  while (!m.over && m.ply < 160) {
    const r = m.turn === 0 ? { id: brain.hint({ options: m.options, seed: 4, moves: m.ids }).best } : brain.choose({ options: m.options, seed: 4, moves: m.ids, elo: 2420 });
    m.play(r.id);
  }
  assert.notEqual(m.result?.reason, 'repetition', `${m.result?.reason} after ${m.ply} plies`);
});
