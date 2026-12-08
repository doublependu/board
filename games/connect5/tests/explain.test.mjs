// Why?, hints and the refused tap, in plain words, and the shapes they're built on (src/shape.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { Match } from '@board/shared/game/match.js';
import rules, { pointOf } from '../src/rules.js';
import { threatAt, shapesAt, threatPoints } from '../src/shape.js';
import { explain, explainHint, whyNot } from '../src/explain.js';
import def from '../src/def.js';

const at = (setup, opts = {}) => new Match(rules, { options: { ...opts, setup }, seed: 1 });
const P = (name, n = 15) => pointOf(n, name);

test('shapes: five, open four, four, open three, three, and the double threats', () => {
  const m = at({ black: ['G8', 'H8', 'J8'], white: ['A1'], turn: 0 });
  assert.equal(threatAt(m.state, P('K8'), 0), 'open4');
  assert.equal(threatAt(m.state, P('F8'), 0), 'open4');
  assert.equal(threatAt(m.state, P('L8'), 0), 'four', 'a split four');
  assert.equal(threatAt(m.state, P('K8'), 1), null);
  const closed = at({ black: ['G8', 'H8', 'J8'], white: ['F8'], turn: 0 });
  assert.equal(threatAt(closed.state, P('K8'), 0), 'four');
  const two = at({ black: ['H8', 'J8'], white: ['A1'], turn: 0 });
  assert.equal(threatAt(two.state, P('G8'), 0), 'open3');
  assert.deepEqual(shapesAt(two.state, P('G8'), 0), ['open3']);
  const f3 = at({ black: ['E8', 'F8', 'G8', 'H6', 'H7'], white: ['D8'], turn: 0 });
  assert.equal(threatAt(f3.state, P('H8'), 0), 'four3');
  const d3 = at({ black: ['F8', 'G8', 'H6', 'H7'], white: ['A1'], turn: 0 });
  assert.equal(threatAt(d3.state, P('H8'), 0), 'double3');
  const d4 = at({ black: ['E8', 'F8', 'G8', 'H5', 'H6', 'H7'], white: ['D8', 'H4'], turn: 0 });
  assert.equal(threatAt(d4.state, P('H8'), 0), 'double4');
  assert.ok(threatPoints(d4.state, 0, 'four').some((t) => t.p === P('H8') && t.threat === 'double4'));
});

test('exactly five: six is no five, and a four that only makes six is no four', () => {
  const six = { black: ['D8', 'E8', 'F8', 'H8', 'J8'], white: ['A1'], turn: 0 };
  assert.equal(threatAt(at(six).state, P('G8'), 0), 'five');
  assert.notEqual(threatAt(at(six, { exact: true }).state, P('G8'), 0), 'five');
});

test('a hint says why', () => {
  const m = at({ black: ['G8', 'H8', 'J8', 'K8'], white: ['G9', 'H9', 'J9'], turn: 0 });
  assert.match(explainHint(m, m.find('F8')), /five in a row/);
  const b = at({ black: ['G8', 'H8', 'J8', 'A1'], white: ['G9', 'H9', 'J9', 'K9'], turn: 0 });
  assert.match(explainHint(b, b.find('F9')), /blocks the four/);
  const o = at({ black: ['G8', 'H8', 'J8'], white: ['A1', 'A3'], turn: 0 });
  assert.match(explainHint(o, o.find('K8')), /open four/);
  const s = at({ black: ['G8', 'H8', 'A1'], white: ['G9', 'H9', 'J9'], turn: 0 });
  assert.match(explainHint(s, s.find('F9')), /open three/);
  const f3 = at({ black: ['E8', 'F8', 'G8', 'H6', 'H7'], white: ['D8', 'A1', 'A3', 'A5'], turn: 0 });
  assert.match(explainHint(f3, f3.find('H8')), /four-three/);
  const sw = new Match(rules, { options: { swap: true }, moves: ['H8', 'J9', 'J7'] });
  assert.match(explainHint(sw, sw.find('swap')), /swap|take them/i);
});

test('Why?: a missed block, a missed win, the double threat that won', () => {
  // White had a four; Black played elsewhere and White made five
  const a = new Match(rules, { options: { setup: { black: ['H8', 'A1', 'A3'], white: ['G9', 'H9', 'J9', 'K9'], turn: 0 } } });
  const rec = a.play('M3');
  const reply = a.play('L9');
  assert.match(explain(a, rec, reply), /four/);
  // Black had an open four point and played elsewhere
  const b = new Match(rules, { options: { setup: { black: ['G8', 'H8', 'J8'], white: ['A1', 'A3'], turn: 0 } } });
  const r2 = b.play('M12');
  assert.match(explain(b, r2, null), /would have made an open four|five/);
  // White's open three was ignored: it became an open four
  const c = new Match(rules, { options: { setup: { black: ['H8', 'A1'], white: ['G9', 'H9', 'J9'], turn: 0 } } });
  const r3 = c.play('M3');
  const rep3 = c.play('K9');
  assert.match(explain(c, r3, rep3), /open three/);
  // a quiet move, and a four-three in reply
  const d = new Match(rules, { options: { setup: { black: ['A1', 'A3', 'C1'], white: ['E8', 'F8', 'G8', 'H6', 'H7'], turn: 0 } } });
  const r4 = d.play('N13');
  const rep4 = d.play('H8');
  assert.match(explain(d, r4, rep4), /four-three|four/);
});

test('a tap on a stone is refused with a reason; the labels and caps read well', () => {
  const m = new Match(rules, { moves: ['H8'] });
  assert.match(whyNot(m, P('H8')), /taken/);
  assert.equal(whyNot(m, P('J9')), null);
  assert.equal(def.label(m), 'Move 2 · White to move');
  assert.deepEqual(def.caps(m), ['1 stone', '0 stones']);
  const sw = new Match(rules, { options: { swap: true }, moves: ['H8'] });
  assert.match(def.label(sw), /places a white stone/);
  assert.equal(def.describe(sw.find('J9'), sw), 'J9 (white stone)');
  sw.play('J9'); sw.play('J7');
  assert.match(def.label(sw), /may swap/);
  assert.equal(def.describe(sw.find('swap'), sw), 'Swap');
  assert.deepEqual(def.options({ rules: { size: 19, swap: true } }), { size: 19, exact: false, swap: true });
  assert.deepEqual(def.options({}), { size: 15, exact: false, swap: false });
});

test('the banner calls a four', () => {
  const m = at({ black: ['G8', 'H8', 'J8', 'A1'], white: ['F8', 'A3', 'A5', 'A7'], turn: 0 });
  const rec = m.play('K8');
  assert.equal(def.alert(m, rec), 'Four!');
  const o = at({ black: ['G8', 'H8', 'J8'], white: ['A3', 'A5', 'A7'], turn: 0 });
  assert.equal(def.alert(o, o.play('K8')), 'Open four!');
  const q = new Match(rules, { moves: ['H8'] });
  assert.equal(def.alert(q, q.play('J9')), null);
});
