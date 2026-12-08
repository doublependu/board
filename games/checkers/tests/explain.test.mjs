import test from 'node:test';
import assert from 'node:assert/strict';
import rules from '../src/rules.js';
import { Match } from '@board/shared/game/match.js';
import { explain, explainHint, whyNot } from '../src/explain.js';

test('a man left open is explained', () => {
  // Dark 18-22?? no: Dark plays 15-19, Light 23x16 jumps it
  const m = new Match(rules, { options: { setup: { dark: [15, 1], light: [23, 32], turn: 0 } } });
  const rec = m.play('15-19');
  const reply = m.play('23x16');
  assert.match(explain(m, rec, reply), /19 open: 23x16/);
});

test('a two-for-one is named', () => {
  // Dark plays 5-9, and Light's 21 jumps 17 and 9: 21x14x5
  const m = new Match(rules, { options: { setup: { dark: [5, 17], light: [21, 32], turn: 0 } } });
  const rec = m.play('5-9');
  const reply = m.play('21x14x5');
  assert.match(explain(m, rec, reply), /^Two-for-one: after 5-9, 21x14x5 jumped 2 men/);
});

test('hints have a reason, and a forced jump explains a refused tap', () => {
  const m = new Match(rules, { options: { setup: { dark: [9, 1], light: [14, 23, 32], turn: 0 } } });
  assert.equal(explainHint(m, m.find('9x18x27')), 'it jumps 2 men');
  const start = new Match(rules);
  for (const mv of start.legal()) assert.equal(typeof explainHint(start, mv), 'string');
  const moves = m.legal();
  assert.match(whyNot(m, moves[0].path[0] + 99, moves), /jump is forced/);
  assert.equal(whyNot(start, 0, start.legal()), null);
});
