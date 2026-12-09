// The words the game says (src/explain.js through the definition): the banners after a move, the refusals, a hint's reason and the
// result card's turning point.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Match } from '../../../shared/src/game/match.js';
import def from '../src/def.js';
import rules, { pointOf } from '../src/rules.js';

const P = pointOf;
const setup = (pieces, turn = 0, moves = []) => {
  const m = new Match(rules, { options: { setup: { pieces, turn } }, seed: 1 });
  for (const id of moves) m.play(id);
  return m;
};

test('a check raises the banner', () => {
  const m = setup('Kd0 Ra8 ke9');
  const rec = m.play('a8a9');
  assert.equal(def.alert(m, rec), 'Check!');
  const quiet = m.play('e9e8');
  assert.equal(def.alert(m, quiet), null);
});

test('the second time round by perpetual check: the warning names the checker', () => {
  const m = setup('Kd0 Ra8 ke9', 0, ['a8a9', 'e9e8', 'a9a8']);
  const rec = m.play('e8e9');
  assert.match(def.alert(m, rec), /^Red is repeating checks: a third time loses/);
});

test('the second time round with no check or chase: a draw warning', () => {
  const m = setup('Kd0 Pa5 kf9 pi4', 0, ['d0d1', 'f9f8', 'd1d0']);
  const rec = m.play('f8f9');
  assert.match(def.alert(m, rec), /third time is a draw/);
});

test('refusals: a picked-up piece that can’t go there, in plain words', () => {
  const m = new Match(rules, { seed: 1 });
  assert.match(def.whyNotMove(m, P('h0'), P('f1')), /leg is blocked: there’s a piece on g0/);
  assert.match(def.whyNotMove(m, P('c0'), P('e2')) ?? '', /^$/); // legal: no word
  assert.match(def.whyNotMove(m, P('b2'), P('b9')) ?? 'legal', /legal/); // the cannon jumps b7 to take the horse
  assert.match(def.whyNotMove(m, P('b2'), P('b8')), /only jumps when it captures/);
  assert.match(def.whyNotMove(m, P('e0'), P('e2')), /one point straight/);
  assert.match(def.whyNotMove(m, P('c3'), P('b3')), /sideways only after crossing the river/);
  assert.match(def.whyNotMove(m, P('a0'), P('a4')), /can’t jump over pieces/);
});

test('a tapped piece with no move says why; a piece that can move says nothing', () => {
  const m = setup('Ke0 Na0 Ra1 Rb0 kf9 pa6');
  const legal = m.legal();
  assert.match(def.whyNot(m, P('a0'), legal), /horse’s legs are blocked/);
  assert.equal(def.whyNot(m, P('a1'), legal), null);
  assert.equal(def.whyNot(m, P('f9'), legal), null); // the other side's piece
});

test('every hint has a reason, in every position of a few games', () => {
  for (const seed of [1, 2, 3]) {
    const m = new Match(rules, { seed });
    let rng = seed * 7919;
    for (let ply = 0; ply < 60 && !m.over; ply++) {
      const legal = m.legal();
      for (const mv of legal.slice(0, 12)) {
        const why = def.explainHint(m, mv);
        assert.ok(typeof why === 'string' && why.length > 3, `${mv.id}: ${why}`);
      }
      rng = (rng * 16807) % 2147483647;
      m.play(legal[rng % legal.length].id);
    }
  }
});

test('the turning point: a piece left hanging, and a mate', () => {
  const m = setup('Ke0 Ad0 Af0 Rb2 Ng4 Pe3 ke9 ad9 af9 rb7 nc9 pg6 pi6', 0);
  const rec = m.play('g4f6');
  const reply = m.play('b7b2');
  assert.match(def.explain(m, rec, reply), /Chariot b2 unprotected|chariot on b2 unprotected/i);
  const k = setup('Kd0 Ra1 Rb2 ke9', 0, ['a1a8']);
  const r1 = k.play('e9f9');
  const r2 = k.play('b2b9');
  assert.match(def.explain(k, r1, r2), /was checkmate/);
});
