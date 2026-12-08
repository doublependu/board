import test from 'node:test';
import assert from 'node:assert/strict';
import { Match, rewindPath } from '../src/game/match.js';
import rules from '../../games/checkers/src/rules.js';

test('a match plays, undoes and replays by id', () => {
  const m = new Match(rules, { seed: 7 });
  m.play('11-15'); m.play('23-19'); m.play('8-11');
  assert.equal(m.ply, 3);
  assert.equal(m.turn, 1);
  const rec = m.undo();
  assert.equal(rec.id, '8-11');
  assert.equal(m.ply, 2);
  const again = new Match(rules, { seed: 7, moves: m.ids });
  assert.equal(again.state.key, m.state.key);
});

test('an illegal move throws and changes nothing', () => {
  const m = new Match(rules);
  assert.throws(() => m.play('11-16x'));
  assert.equal(m.ply, 0);
});

test('resign, agree and decide end the match; undo clears them', () => {
  const m = new Match(rules);
  m.play('11-15');
  m.resign(1);
  assert.deepEqual(m.result, { winner: 0, reason: 'resign', by: 1 });
  assert.equal(m.legal().length, 0);
  m.undo();
  assert.equal(m.over, false);
  m.agree();
  assert.equal(m.result.winner, null);
  const c = m.copy();
  assert.deepEqual(c.result, m.result);
  assert.deepEqual(JSON.parse(JSON.stringify(m)), { options: {}, seed: 1, moves: [], ended: { winner: null, reason: 'agreed' } });
});

test('rewindPath finds the common prefix', () => {
  assert.deepEqual(rewindPath(['a', 'b', 'c'], ['a', 'b', 'x', 'y']), { common: 2, back: 1, forward: ['x', 'y'] });
  assert.deepEqual(rewindPath(['a'], ['a']), { common: 1, back: 0, forward: [] });
});
