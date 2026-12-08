import test from 'node:test';
import assert from 'node:assert/strict';
import rules, { generate, apply, create, pieces, pointOf, squareOf, material } from '../src/rules.js';
import { Match } from '@board/shared/game/match.js';

function perft(b0, b1, k, side, depth) {
  if (depth === 0) return 1;
  let n = 0;
  for (const m of generate(b0, b1, k, side)) {
    if (depth === 1) { n++; continue; }
    const [a, b, kk] = apply(b0, b1, k, side, m);
    n += perft(a, b, kk, side ^ 1, depth - 1);
  }
  return n;
}

test('perft from the start matches the published counts', () => {
  const s = create();
  const want = [1, 7, 49, 302, 1469, 7361, 36768];
  for (let d = 1; d < want.length; d++) assert.equal(perft(s.b[0], s.b[1], s.k, 0, d), want[d], `depth ${d}`);
});

test('square numbers and board points round-trip', () => {
  for (let s = 0; s < 32; s++) assert.equal(squareOf(pointOf(s)), s);
  // 32 distinct points, all of one colour; the other 32 are no square
  const points = new Set(Array.from({ length: 32 }, (_, s) => pointOf(s)));
  assert.equal(points.size, 32);
  const colour = new Set([...points].map((p) => ((p >> 3) + (p & 7)) % 2));
  assert.equal(colour.size, 1);
  for (let p = 0; p < 64; p++) if (!points.has(p)) assert.equal(squareOf(p), -1);
});

test('the opening moves are the seven known ones', () => {
  const m = new Match(rules);
  assert.deepEqual(m.legal().map((x) => x.id).sort(), ['10-14', '10-15', '11-15', '11-16', '12-16', '9-13', '9-14'].sort());
});

test('captures are forced, and any capture may be chosen', () => {
  // Dark 9 can jump 14 (to 18); Dark 15 can jump 18? no: Dark 10 jumps 14 too (to 17); a quiet move 15-19 is not offered
  const m = new Match(rules, { options: { setup: { dark: [9, 10, 15], light: [14], turn: 0 } } });
  const ids = m.legal().map((x) => x.id).sort();
  assert.deepEqual(ids, ['10x17', '9x18']);
});

test('a multi-jump must be finished', () => {
  // Dark man on 9; Light men on 14 and 23 with 18 and 27 empty: 9x18x27
  const m = new Match(rules, { options: { setup: { dark: [9], light: [14, 23], turn: 0 } } });
  assert.deepEqual(m.legal().map((x) => x.id), ['9x18x27']);
  m.play('9x18x27');
  assert.equal(material(m.state).men[1], 0);
  assert.deepEqual(m.result, { winner: 0, reason: 'captured' });
});

test('a man crowned by a jump ends the move there', () => {
  // Dark man on 22 jumps 26 → 31 (crowns); a further jump from 31 as a king over 27 to 24 is not allowed this move
  const m = new Match(rules, { options: { setup: { dark: [22], light: [26, 27, 1], turn: 0 } } });
  const ids = m.legal().map((x) => x.id);
  assert.ok(ids.includes('22x31'), ids.join());
  const rec = m.play('22x31');
  assert.equal(rec.crown, true);
  assert.equal(m.turn, 1);
  assert.ok(pieces(m.state).some((p) => p.point === pointOf(30) && p.piece.king));
});

test('kings move backward; men do not', () => {
  const men = new Match(rules, { options: { setup: { dark: [18], light: [1], turn: 0 } } });
  assert.deepEqual(men.legal().map((x) => x.id).sort(), ['18-22', '18-23'].sort());
  const king = new Match(rules, { options: { setup: { dark: [18], kings: [18], light: [1], turn: 0 } } });
  assert.deepEqual(king.legal().map((x) => x.id).sort(), ['18-14', '18-15', '18-22', '18-23'].sort());
});

test('a blocked side loses', () => {
  // Light's only man on 29 can step only to 25, or jump 25 to 22: both are filled
  const m = new Match(rules, { options: { setup: { dark: [25, 22], light: [29], turn: 1 } } });
  assert.equal(m.legal().length, 0);
  assert.deepEqual(m.result, { winner: 0, reason: 'blocked' });
});

test('threefold repetition and the 40-move rule draw', () => {
  const m = new Match(rules, { options: { setup: { dark: [1], kings: [1, 32], light: [32], turn: 0 } } });
  const cycle = ['1-5', '32-28', '5-1', '28-32'];
  for (let i = 0; i < 2 && !m.over; i++) for (const id of cycle) if (!m.over) m.play(id);
  assert.deepEqual(m.result, { winner: null, reason: 'repetition' });
  const q = new Match(rules, { options: { setup: { dark: [1], kings: [1, 32], light: [32], turn: 0 } } });
  // walk the kings around without repeating three times: count quiet plies instead
  q.states[q.states.length - 1].quiet = 79;
  q.play(q.legal()[0].id);
  assert.equal(q.result?.reason, 'forty');
});

test('the record names what the view animates', () => {
  const m = new Match(rules, { options: { setup: { dark: [9], light: [14, 23], turn: 0 } } });
  const rec = m.play('9x18x27');
  assert.deepEqual(rec.change.moves, [[pointOf(8), pointOf(26)]]);
  assert.deepEqual(rec.change.removes.sort(), [pointOf(13), pointOf(22)].sort());
  assert.equal(rec.captured.length, 2);
});
