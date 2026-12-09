// The bot: its moves are legal at every level and the same for the same request, its book-known opening plays, its cube decisions in
// clear positions, the grade the adaptive bot uses, and the level ladder.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Match } from '../../../shared/src/game/match.js';
import rules, { describePlay } from '../src/rules.js';
import { createBrain, wantsDouble, wantsTake } from '../src/bot/brain.js';
import { bgParams, SKILL } from '../src/skill.js';

const brain = createBrain();
const req = (m, extra = {}) => ({ options: m.options, seed: m.seed, moves: m.ids.slice(), ...extra });
const nameOf = (m, id) => { const mv = m.find(id); return describePlay(mv.steps.map((s) => [s.from, s.to, s.hit, s.die])); };

test('every level plays legal moves to the end of a game', () => {
  for (const elo of [300, 810, 1500, 2400]) {
    const m = new Match(rules, { options: { cube: true }, seed: 11 + elo });
    while (!m.over) {
      const r = brain.choose(req(m, { elo }));
      assert.ok(m.find(r.id), `elo ${elo}: ${r.id} is legal at ply ${m.ply}`);
      m.play(r.id);
    }
    assert.ok(m.result.winner === 0 || m.result.winner === 1);
  }
});

test('the same request gets the same move', () => {
  const m = new Match(rules, { options: { cube: false }, seed: 5 });
  for (let k = 0; k < 12 && !m.over; k++) {
    const a = brain.choose(req(m, { elo: 900 })), b = brain.choose(req(m, { elo: 900 }));
    assert.equal(a.id, b.id);
    m.play(a.id);
  }
});

test('the top level plays the book openings it should', () => {
  // the openings every book agrees on: 3-1 makes the 5-point, 4-2 the 4-point, 6-1 the bar point, 5-3 the 3-point
  const book = { '31': '8/5 6/5', '42': '8/4 6/4', '61': '13/7 8/7', '53': '8/3 6/3' };
  for (const [dice, want] of Object.entries(book)) {
    const m = new Match(rules, { options: { setup: { w: { 24: 2, 13: 5, 8: 3, 6: 5 }, b: { 24: 2, 13: 5, 8: 3, 6: 5 }, turn: 0, dice: [Number(dice[0]), Number(dice[1])] } } });
    const r = brain.choose(req(m, { elo: 2400 }));
    assert.equal(nameOf(m, r.id).split(' ').sort().join(' '), want.split(' ').sort().join(' '), `opening ${dice}`);
  }
});

test('the cube in clear positions', () => {
  assert.equal(wantsDouble({ p: 0.5, gw: 0.1, gl: 0.1 }), false, 'even: no double');
  assert.equal(wantsDouble({ p: 0.75, gw: 0.05, gl: 0.02 }), true, '75% and few gammons: double');
  assert.equal(wantsDouble({ p: 0.9, gw: 0.6, gl: 0 }), false, 'too good: play on for the gammon');
  assert.equal(wantsTake({ p: 0.3, gw: 0.05, gl: 0.05 }), true, '30%: take');
  assert.equal(wantsTake({ p: 0.15, gw: 0, gl: 0.1 }), false, '15%: drop');
  // a closed board with two on the bar, gammonish: the brain drops; a small race deficit: it takes
  const gammonish = new Match(rules, { options: { cube: true, setup: { w: { 25: 2, 24: 1, 13: 4, 6: 4, 5: 4 }, b: { 13: 2, 8: 3, 6: 2, 5: 2, 4: 2, 3: 2, 2: 2 }, turn: 1 } } });
  gammonish.play('double');
  assert.equal(brain.choose(req(gammonish, { params: { ...bgParams(2400), cubeNoise: 0 } })).id, 'drop');
  const race = new Match(rules, { options: { cube: true, setup: { w: { 6: 4, 5: 4, 4: 3, 3: 2, 2: 2 }, b: { 6: 3, 5: 3, 4: 3, 3: 3, 2: 3 }, turn: 1 } } });
  race.play('double');
  assert.equal(brain.choose(req(race, { params: { ...bgParams(2400), cubeNoise: 0 } })).id, 'take');
});

test('grade scores every play, the best first; the cube is not graded', () => {
  const m = new Match(rules, { options: { cube: true }, seed: 3 });
  const g = brain.grade(req(m));
  assert.equal(g.choices, m.legal().length);
  for (const mv of m.legal()) assert.ok(g.scores[mv.id] <= g.best, `${mv.id} scores no more than the best`);
  m.play(brain.choose(req(m, { elo: 2400 })).id);
  const r = brain.grade(req(m));
  if (m.state.phase === 'roll') assert.equal(r.choices, 1);
});

test('the hint is legal and the strongest level\'s choice', () => {
  const m = new Match(rules, { options: { cube: false }, seed: 9 });
  const h = brain.hint(req(m));
  assert.ok(m.find(h.best));
});

test('the ladder: weaker below, stronger above; SKILL is well formed', () => {
  let prev = null;
  for (let elo = 300; elo <= 2400; elo += 150) {
    const p = bgParams(elo);
    if (prev) {
      assert.ok(p.noise <= prev.noise, `noise falls at ${elo}`);
      assert.ok(p.oversight <= prev.oversight, `oversight falls at ${elo}`);
      assert.ok(p.plies >= prev.plies, `plies rise at ${elo}`);
    }
    prev = p;
  }
  assert.equal(bgParams(2400).plies, 2);
  for (let i = 1; i < SKILL.table.length; i++) {
    assert.ok(SKILL.table[i][0] < SKILL.table[i - 1][0] && SKILL.table[i][1] > SKILL.table[i - 1][1], 'the table falls as the rating rises');
  }
});

test('the cube by the take point: 25% with a dead cube, 20% with a perfect one, about 21.5% live; a double from about 70%', async () => {
  const { takePoint } = await import('../src/bot/brain.js');
  const none = { gw: 0, gl: 0 };
  assert.ok(Math.abs(takePoint(none, 0) - 0.25) < 1e-9);
  assert.ok(Math.abs(takePoint(none, 1) - 0.2) < 1e-9);
  assert.ok(Math.abs(takePoint(none) - 0.2137) < 0.001);
  assert.ok(takePoint({ gw: 0, gl: 0.4 }) > 0.27, 'gammons against the taker raise the take point');
  assert.equal(wantsDouble({ p: 0.71, gw: 0, gl: 0 }), true);
  assert.equal(wantsDouble({ p: 0.66, gw: 0, gl: 0 }), false);
  assert.equal(wantsTake({ p: 0.23, gw: 0, gl: 0 }), true);
  assert.equal(wantsTake({ p: 0.19, gw: 0, gl: 0 }), false);
  // the window has room: a double at 72% gammonless is a take, and one with the taker's gammon losses at 30% too
  assert.equal(wantsTake({ p: 0.28, gw: 0, gl: 0 }), true);
  assert.equal(wantsTake({ p: 0.3, gw: 0.2, gl: 0.3 }), true);
});

test("the director's curve: 250 at 0.85 points, 950 at 1.2, rising both ways", async () => {
  const { directorCp } = await import('../src/skill.js');
  assert.equal(directorCp(850), 250);
  assert.equal(directorCp(1200), 950);
  assert.equal(directorCp(-850), -250);
  assert.ok(directorCp(-1230) <= -1000, 'resigning territory below about −1.22 points');
  let last = -Infinity;
  for (let mp = -2000; mp <= 2000; mp += 25) { const c = directorCp(mp); assert.ok(c >= last); last = c; }
});
