import test from 'node:test';
import assert from 'node:assert/strict';
import rules, { create, pointOf, nameOf, pieces, at, checkOptions, SIZES } from '../src/rules.js';
import { Match } from '@board/shared/game/match.js';

const play = (m, ...ids) => { for (const id of ids) m.play(id); return m; };

test('point names round-trip on every size, Go style (no I)', () => {
  for (const n of SIZES) {
    for (let p = 0; p < n * n; p++) assert.equal(pointOf(n, nameOf(n, p)), p);
    assert.equal(pointOf(n, 'I1'), -1);
  }
  assert.equal(nameOf(15, 7 * 15 + 7), 'H8'); // the centre of 15×15
  assert.equal(pointOf(15, 'P15'), 224);
  assert.equal(pointOf(15, 'Q1'), -1);
  assert.equal(pointOf(19, 'T19'), 360);
});

test('an empty board: every point is a move, Black first', () => {
  for (const n of SIZES) {
    const m = new Match(rules, { options: { size: n } });
    assert.equal(m.legal().length, n * n);
    assert.equal(m.turn, 0);
  }
  assert.throws(() => create({ size: 11 }));
});

test('the turn alternates and stones take their colour', () => {
  const m = play(new Match(rules), 'H8', 'J9', 'G7');
  assert.equal(m.turn, 1);
  assert.equal(at(m.state, pointOf(15, 'H8')), 0);
  assert.equal(at(m.state, pointOf(15, 'J9')), 1);
  assert.equal(at(m.state, pointOf(15, 'G7')), 0);
  assert.ok(!m.find('H8'), 'an occupied point is no move');
  assert.equal(m.legal().length, 225 - 3);
});

test('five in a row wins in each direction', () => {
  const lines = [['D8', 'E8', 'F8', 'G8', 'H8'], ['H4', 'H5', 'H6', 'H7', 'H8'], ['D4', 'E5', 'F6', 'G7', 'H8'], ['D12', 'E11', 'F10', 'G9', 'H8']];
  for (const line of lines) {
    const m = new Match(rules);
    const filler = ['A1', 'A3', 'A5', 'A7', 'A9'];
    for (let i = 0; i < 5; i++) { m.play(line[i]); if (i < 4) m.play(filler[i]); }
    assert.equal(m.result?.winner, 0, line.join());
    assert.equal(m.result.reason, 'five');
    assert.deepEqual([...m.result.line].sort((a, b) => a - b), line.map((s) => pointOf(15, s)).sort((a, b) => a - b));
    assert.equal(m.legal().length, 0);
  }
});

test('four is not enough; White wins too', () => {
  const m = play(new Match(rules), 'A1', 'H8', 'A3', 'H9', 'A5', 'H10', 'A7', 'H11');
  assert.equal(m.result, null);
  m.play('O15');
  m.play('H12');
  assert.equal(m.result.winner, 1);
});

test('an overline wins in freestyle, not with exactly five', () => {
  // Black: D8 E8 F8 _ H8 J8, then G8 makes six
  const setup = { black: ['D8', 'E8', 'F8', 'H8', 'J8'], white: ['A1', 'A3', 'A5', 'A7', 'A9'], turn: 0 };
  const free = new Match(rules, { options: { setup } });
  free.play('G8');
  assert.equal(free.result?.winner, 0);
  assert.equal(free.result.line.length, 6);
  const exact = new Match(rules, { options: { setup, exact: true } });
  exact.play('G8');
  assert.equal(exact.result, null, 'six in a row is not five');
  // exactly five still wins
  const five = new Match(rules, { options: { setup: { black: ['D8', 'E8', 'F8', 'G8'], white: ['A1'], turn: 0 }, exact: true } });
  five.play('H8');
  assert.equal(five.result?.winner, 0);
  // and a five next to a gap is five
  const gap = new Match(rules, { options: { setup: { black: ['D8', 'E8', 'F8', 'G8', 'K8'], white: ['A1'], turn: 0 }, exact: true } });
  gap.play('H8');
  assert.equal(gap.result?.winner, 0);
});

test('a full board is a draw', () => {
  // 9×9 filled in a pattern with no five: columns in pairs, rows shifted
  const n = 9;
  const black = [], white = [];
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) ((Math.floor(x / 2) + y) % 2 === 0 ? black : white).push(nameOf(n, y * n + x));
  // leave one black point empty and play it last
  const lastB = black.pop();
  const m = new Match(rules, { options: { size: n, setup: { black, white, turn: 0 } } });
  assert.equal(m.result, null);
  m.play(lastB);
  assert.deepEqual(m.result, { winner: null, reason: 'full' });
});

test('the Swap opening: Black places three, White keeps or swaps', () => {
  const m = new Match(rules, { options: { swap: true } });
  assert.equal(m.turn, 0);
  m.play('H8');
  assert.equal(m.turn, 0, 'Black places the second stone too');
  m.play('J9');
  assert.equal(at(m.state, pointOf(15, 'J9')), 1, 'the second stone is white');
  m.play('G9');
  assert.equal(m.turn, 1);
  assert.ok(m.find('swap'));
  const keep = m.copy();
  keep.play('J7');
  assert.equal(keep.turn, 0);
  assert.ok(!keep.find('swap'));
  const rec = m.play('swap');
  assert.equal(rec.change.changes.length, 3);
  assert.equal(at(m.state, pointOf(15, 'H8')), 1);
  assert.equal(at(m.state, pointOf(15, 'G9')), 1);
  assert.equal(at(m.state, pointOf(15, 'J9')), 0);
  assert.equal(m.turn, 0, 'Black, now with one stone, moves next');
  m.play('J7');
  assert.equal(at(m.state, pointOf(15, 'J7')), 0);
  assert.equal(m.turn, 1);
  assert.ok(!m.find('swap'));
  // undo restores the colours
  m.undo(); m.undo();
  assert.equal(at(m.state, pointOf(15, 'H8')), 0);
  assert.ok(m.find('swap'));
});

test('no swap without the option, or in a set-up position', () => {
  const m = play(new Match(rules), 'H8', 'J9', 'G9');
  assert.ok(!m.find('swap'));
  const s = new Match(rules, { options: { swap: true, setup: { black: ['H8', 'G9'], white: ['J9'], turn: 1 } } });
  assert.ok(!s.find('swap'));
});

test('options are checked, and pieces match the board', () => {
  assert.deepEqual(checkOptions({ size: 19, exact: 1, setup: { black: [] } }), { size: 19, exact: true, swap: false });
  assert.throws(() => checkOptions({ size: 10 }));
  const m = play(new Match(rules, { options: { size: 9 } }), 'E5', 'D4');
  assert.deepEqual(pieces(m.state), [{ point: pointOf(9, 'D4'), piece: { side: 1 } }, { point: pointOf(9, 'E5'), piece: { side: 0 } }]);
  assert.throws(() => create({ setup: { black: ['H8'], white: ['H8'] } }));
});

test('the record names what the view animates', () => {
  const m = new Match(rules);
  const rec = m.play('H8');
  assert.deepEqual(rec.change.adds, [{ point: pointOf(15, 'H8'), piece: { side: 0 } }]);
  assert.equal(rec.at, pointOf(15, 'H8'));
  assert.equal(rec.colour, 0);
});
