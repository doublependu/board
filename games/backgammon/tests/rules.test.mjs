import test from 'node:test';
import assert from 'node:assert/strict';
import { Match } from '@board/shared/game/match.js';
import rules, {
  create, genPlays, posOf, keyOfPos, canStep, doStep, undoStep, pips, contact, playId, describePlay, diceFor, openingRoll,
  canDouble, W, BAR, OFF, DICE, CUBE, boardOf, bearOffPlay } from '../src/rules.js';

const sorted = (xs) => xs.slice().sort();

/** A naive generator: every order of the dice, every checker, no shortcuts; the rule on max dice and the higher die by hand */
function naive(pos, s, d1, d2) {
  const dice = d1 === d2 ? [d1, d1, d1, d1] : null;
  const finals = new Map();
  const walk = (left, used, p, firstDie) => {
    let any = false;
    const tried = new Set();
    for (let k = 0; k < left.length; k++) {
      const d = left[k];
      if (tried.has(d)) continue;
      tried.add(d);
      for (let i = 24; i >= 0; i--) {
        if (!canStep(p, s, i, d)) continue;
        any = true;
        const q = p.slice();
        doStep(q, s, i, d);
        walk(left.filter((_, j) => j !== k), used + 1, q, firstDie ?? d);
      }
    }
    if (!any) {
      const key = keyOfPos(p);
      const prev = finals.get(key);
      if (!prev || prev.used < used) finals.set(key, { used, firstDie });
    }
  };
  walk(dice ?? [d1, d2], 0, pos, null);
  let max = 0;
  for (const f of finals.values()) max = Math.max(max, f.used);
  if (max === 0) return [];
  let keys = [...finals].filter(([, f]) => f.used === max);
  if (!dice && max === 1) {
    const high = Math.max(d1, d2);
    const h = keys.filter(([, f]) => f.firstDie === high);
    if (h.length) keys = h;
  }
  return keys.map(([k]) => k);
}

function randomPosition(rng) {
  const pos = new Int8Array(2 * W);
  for (const s of [0, 1]) {
    let left = 15;
    const off = Math.floor(rng() * 4);
    pos[s * W + 25] = off;
    left -= off;
    if (rng() < 0.2) { const b = 1 + Math.floor(rng() * 2); pos[s * W + 24] = b; left -= b; }
    const homeOnly = rng() < 0.25;
    while (left > 0) {
      const i = homeOnly ? Math.floor(rng() * 6) : Math.floor(rng() * 24);
      // a point can't hold both sides
      if (pos[(1 - s) * W + 23 - i]) continue;
      const n = Math.min(left, 1 + Math.floor(rng() * 3));
      pos[s * W + i] += n;
      left -= n;
    }
  }
  return pos;
}

function mulberry(a) {
  return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

test('the generator finds exactly the positions a naive search does (random positions, every roll)', () => {
  const rng = mulberry(7);
  let checked = 0;
  for (let n = 0; n < 160; n++) {
    const pos = randomPosition(rng);
    const s = n % 2;
    for (let a = 1; a <= 6; a++) {
      for (let b = a; b <= 6; b++) {
        const fast = genPlays(pos.slice(), s, a, b).map((p) => p.key);
        const slow = naive(pos.slice(), s, a, b);
        assert.deepEqual(sorted(fast), sorted(slow), `position ${n}, side ${s}, roll ${a}-${b}`);
        checked++;
      }
    }
  }
  assert.ok(checked > 3000);
});

test('the start: 15 checkers each, 167 pips, and the opening roll decides who starts', () => {
  const s = create({}, 5);
  const pos = posOf(s);
  assert.equal(pips(pos, 0), 167);
  assert.equal(pips(pos, 1), 167);
  assert.equal(s.phase, 'move');
  assert.notEqual(s.dice[0], s.dice[1]);
  assert.equal(s.turn, s.dice[0] > s.dice[1] ? 0 : 1);
  assert.deepEqual(boardOf(pos), { p: s.p, bar: s.bar, off: s.off });
  for (let seed = 1; seed < 200; seed++) { const [a, b] = openingRoll(seed); assert.ok(a !== b && a >= 1 && b <= 6); }
});

test('opening 3-1: the 5-point play is there, and every opening roll has the known number of plays', () => {
  const m = new Match(rules, { options: { setup: { turn: 0, dice: [3, 1] } } });
  const ids = m.legal().map((x) => x.id);
  assert.ok(ids.includes('8/5 6/5'), ids.join(', '));
  // distinct plays (resulting positions) from the start: 3-1 has 16; 6-6 has 11 (two, one or none from 24, the rest split between
  // 13/7 and 8/2: Black holds White's 12 and 1); 5-5 has 4 (only 13/8 and 8/3 move: 24/19 and 6/1 are blocked)
  const counts = {};
  for (let a = 1; a <= 6; a++) for (let b = a; b <= 6; b++) counts[`${a}${b}`] = genPlays(posOf(create({ setup: { turn: 0, dice: [a, b] } })), 0, a, b).length;
  assert.equal(counts['13'], 16);
  assert.equal(counts['66'], 11);
  assert.equal(counts['55'], 4);
});

test('a checker on the bar must enter first; a closed board means no play, and the turn passes', () => {
  // White on the bar; Black has closed points 1–6 (White enters on Black's home board: White's 19–24)
  const closed = { 1: 2, 2: 2, 3: 2, 4: 2, 5: 2, 6: 2 };
  const m = new Match(rules, { options: { setup: { w: { 25: 1, 6: 14 }, b: closed, turn: 0 } } });
  assert.deepEqual(m.legal().map((x) => x.id), ['roll', 'double']);
  const rec = m.play('roll');
  assert.ok(rec.blocked);
  assert.equal(m.turn, 1);
  assert.equal(m.state.phase, 'roll');
  // with one point open, the only plays start from the bar
  const m2 = new Match(rules, { options: { setup: { w: { 25: 1, 6: 14 }, b: { 1: 2, 2: 2, 3: 2, 4: 2, 5: 2, 13: 5 }, turn: 0, dice: [6, 2] } } });
  for (const mv of m2.legal()) assert.equal(mv.steps[0].from, 24, mv.id);
  assert.ok(m2.legal().every((mv) => mv.id.startsWith('bar/19')), m2.legal().map((x) => x.id).join(' '));
});

test('both dice when possible; the higher die when only one can be played', () => {
  // (Black's point n is White's 25 − n.) White: one checker on 24, the rest on its 1-point, which can't move until all are home.
  // Black holds White's 18 (its 7) and keeps the rest on White's 13 (its 12). Roll 6-2: 24/18 is blocked, but 24/22/16 is open, so
  // the play must use both dice
  const both = new Match(rules, { options: { setup: { w: { 24: 1, 1: 14 }, b: { 7: 2, 12: 13 }, turn: 0, dice: [6, 2] } } });
  assert.deepEqual(both.legal().map((x) => x.id), ['24/22 22/16']);
  // Black holds White's 16 (its 9). Roll 5-3: 24/19/16 and 24/21/16 are both blocked, so only one die can be played, and either
  // alone could: the higher one must be
  const one = new Match(rules, { options: { setup: { w: { 24: 1, 1: 14 }, b: { 9: 2, 12: 13 }, turn: 0, dice: [5, 3] } } });
  const ids = one.legal().map((x) => x.id);
  assert.deepEqual(ids, ['24/19'], ids.join(' '));
});

test('bearing off: exact die, or a higher one from the highest point only', () => {
  // Black waits on White's 19 (its 6), out of the way. 6-1 with White on 5 and 2: the 6 bears off the 5 (the highest point), the 1
  // moves 2/1; or the 1 first, 5/4, and the 6 then bears off the 4. Never the 2 off with a checker still on the 5
  const m = new Match(rules, { options: { setup: { w: { 5: 1, 2: 1 }, b: { 6: 15 }, turn: 0, dice: [6, 1] } } });
  const ids = m.legal().map((x) => x.id);
  assert.deepEqual(ids.slice().sort(), ['5/4 4/off', '5/off 2/1'], ids.join(' '));
  // a checker outside the home board: it comes home first, and only then may another bear off
  const m2 = new Match(rules, { options: { setup: { w: { 7: 1, 2: 1 }, b: { 6: 15 }, turn: 0, dice: [6, 5] } } });
  const ids2 = m2.legal().map((x) => x.id);
  assert.ok(ids2.length && ids2.every((id) => id.includes('7/')), ids2.join(' '));
  assert.deepEqual(ids2.slice().sort(), ['7/1 2/off', '7/2 2/off'], ids2.join(' '));
});

test('hitting sends a blot to the bar; a win counts single, gammon or backgammon', () => {
  // Black's blot on its 20, White's 5: 8/5* hits it
  const m2 = new Match(rules, { options: { setup: { w: { 8: 2, 6: 13 }, b: { 20: 1, 1: 14 }, turn: 0, dice: [3, 1] } } });
  const hit = m2.legal().find((x) => x.id.includes('8/5*'));
  assert.ok(hit, m2.legal().map((x) => x.id).join(' '));
  m2.play(hit.id);
  assert.equal(m2.state.bar[1], 1);
  // the last checker off wins; Black has none off and a checker in White's home board: a backgammon, × the cube
  const g = new Match(rules, { options: { setup: { w: { 1: 1 }, b: { 20: 1, 1: 14 }, turn: 0, dice: [2, 1], cube: 2, owner: 0 } } });
  const win = g.legal().find((x) => x.id.includes('off'));
  g.play(win.id);
  assert.deepEqual(g.result, { winner: 0, reason: 'backgammon', kind: 3, points: 6 });
  const s = new Match(rules, { options: { setup: { w: { 1: 1 }, b: { 1: 14 }, turn: 0, dice: [2, 1] } } });
  s.play(s.legal()[0].id);
  assert.equal(s.result.reason, 'single');
});

test('the cube: double, take (the taker owns it at twice), drop (lose its value); the Crawford game has no doubling', () => {
  const m = new Match(rules, { options: { setup: { turn: 0 } } });
  assert.ok(m.legal().some((x) => x.id === 'double'));
  m.play('double');
  assert.equal(m.turn, 1);
  assert.deepEqual(m.legal().map((x) => x.id), ['take', 'drop']);
  m.play('take');
  assert.equal(m.state.cube, 2);
  assert.equal(m.state.owner, 1);
  assert.equal(m.turn, 0);
  assert.ok(!m.legal().some((x) => x.id === 'double'), 'only the owner may redouble');
  m.play('roll');
  m.play(m.legal()[0].id);
  assert.ok(m.legal().some((x) => x.id === 'double'), 'the owner redoubles');
  m.play('double');
  m.play('drop');
  assert.deepEqual(m.result, { winner: 1, reason: 'drop', kind: 1, points: 2 });
  const c = create({ match: { to: 5, score: [4, 2], crawford: true }, setup: { turn: 1 } });
  assert.ok(!canDouble(c));
  const off = create({ cube: false, setup: { turn: 0 } });
  assert.ok(!canDouble(off));
});

test('a takeback keeps the dice: roll k always gives the same dice, and a replayed game is the same game', () => {
  for (let k = 1; k < 30; k++) assert.deepEqual(diceFor(99, k), diceFor(99, k));
  const a = new Match(rules, { seed: 42 });
  const ids = [];
  for (let n = 0; n < 40 && !a.over; n++) { const mv = a.legal()[0]; ids.push(mv.id); a.play(mv.id); }
  const b = new Match(rules, { seed: 42, moves: ids });
  assert.equal(b.state.key, a.state.key);
  a.undo(); a.undo();
  const again = a.legal()[0];
  a.play(again.id);
  assert.deepEqual(a.state.dice ?? a.state.shown.dice, b.states[a.ply].dice ?? b.states[a.ply].shown.dice);
});

test('ids: the mover\'s own point numbers; the short form joins a checker\'s steps', () => {
  assert.equal(playId([[23, 17, false, 6], [12, 10, false, 2]]), '24/18 13/11');
  assert.equal(playId([[24, 21, true, 3], [5, -1, false, 6]]), 'bar/22* 6/off');
  assert.equal(describePlay([[23, 17, false, 6], [17, 12, false, 5]]), '24/13');
  assert.equal(describePlay([[23, 17, true, 6], [17, 12, false, 5]]), '24/18*/13');
  assert.equal(describePlay([[7, 4, false, 3], [7, 4, false, 3], [5, 2, false, 3], [5, 2, false, 3]]), '8/5(2) 6/3(2)');
  // Black's plays read the same from its side
  const m = new Match(rules, { options: { setup: { turn: 1, dice: [3, 1] } } });
  assert.ok(m.legal().some((x) => x.id === '8/5 6/5'));
  const mv = m.legal().find((x) => x.id === '8/5 6/5');
  assert.equal(mv.path.length, 4);
  assert.deepEqual([...new Set(mv.path.filter((_, i) => i % 2))], [19]);
  assert.deepEqual(mv.path.filter((_, i) => i % 2 === 0).sort(), [16, 18]);
  assert.equal(mv.steps[0].fromId + mv.steps[1].fromId, 16 + 18);
});

test('contact and races; random games always end, and every reached position is consistent', () => {
  assert.ok(contact(posOf(create({}, 1))));
  assert.ok(!contact(posOf(create({ setup: { w: { 6: 5, 3: 10 }, b: { 6: 5, 3: 10 }, turn: 0 } }))));
  const rng = mulberry(3);
  for (let g = 0; g < 60; g++) {
    const m = new Match(rules, { seed: 1000 + g });
    let n = 0;
    while (!m.over) {
      const legal = m.legal();
      assert.ok(legal.length, `game ${g}: no legal move at ply ${m.ply}`);
      const ids = legal.map((x) => x.id);
      assert.equal(new Set(ids).size, ids.length, 'ids are unique');
      m.play(legal[Math.floor(rng() * legal.length)].id);
      const st = m.state;
      const pos = posOf(st);
      for (const s of [0, 1]) { let t = 0; for (let i = 0; i < 26; i++) t += pos[s * W + i]; assert.equal(t, 15); }
      assert.ok(++n < 3000, 'a game ends');
    }
    assert.ok(['single', 'gammon', 'backgammon', 'drop'].includes(m.result.reason));
  }
});

test('the points to tap: dice, cube and the bars and trays are where the board says', () => {
  assert.deepEqual([BAR[0], BAR[1], OFF[0], OFF[1], DICE, CUBE], [24, 25, 26, 27, 28, 29]);
  const pos = posOf(create({}, 1));
  const t = pos.slice();
  const hit = doStep(t, 0, 23, 6);
  undoStep(t, 0, 23, 6, hit);
  assert.deepEqual([...t], [...pos]);
});

test('a half-made play: the steps that keep it legal, and its end found among the legal plays', async () => {
  const { nextSteps } = await import('../src/rules.js');
  // the opening 3-1 (White): 8/5 then 6/5 makes the 5-point
  const s = create({ setup: { turn: 0, dice: [3, 1] } });
  const first = nextSteps(s, []);
  assert.ok(first.steps.some((x) => x.from === 7 && x.die === 3), 'the 8 with the 3');
  assert.ok(first.steps.every((x) => x.from !== 0), 'nothing from the 1-point, where White has no checker');
  const after = nextSteps(s, [{ from: 7, die: 3 }]);
  assert.ok(after.steps.some((x) => x.from === 5 && x.die === 1 && x.to === 4));
  assert.ok(after.steps.every((x) => x.die === 1), 'only the 1 is left');
  const done = nextSteps(s, [{ from: 7, die: 3 }, { from: 5, die: 1 }]);
  assert.ok(done.done);
  assert.equal(playId(done.play.steps), '8/5 6/5');
  // the higher die when only one can be played: the 5 alone is offered, not the 3
  const one = create({ setup: { w: { 24: 1, 1: 14 }, b: { 9: 2, 12: 13 }, turn: 0, dice: [5, 3] } });
  assert.deepEqual(nextSteps(one, []).steps.map((x) => [x.from, x.die]), [[23, 5]]);
  // a step that would leave the other die unplayable isn't offered when both can be played: 24/22/16 only, not 24/18 (blocked)
  const both = create({ setup: { w: { 24: 1, 1: 14 }, b: { 7: 2, 12: 13 }, turn: 0, dice: [6, 2] } });
  assert.deepEqual(nextSteps(both, []).steps.map((x) => [x.from, x.die]), [[23, 2]]);
});

test('a resignation concedes what the position counts: single, gammon or backgammon, times the cube', async () => {
  const { kindNow, pointsOf } = await import('../src/rules.js');
  const start = create({}, 1);
  assert.equal(kindNow(start, 0), 'backgammon', 'Black still has checkers in White\'s home board');
  const g = create({ setup: { w: { 6: 15 }, b: { 6: 10, 13: 5 }, turn: 0, cube: 2, owner: 1 } });
  assert.equal(kindNow(g, 0), 'gammon');
  assert.equal(pointsOf(g, { winner: 0, reason: 'resign' }), 4);
  const s1 = create({ setup: { w: { 6: 15 }, b: { 6: 9 }, turn: 0 } });
  assert.equal(kindNow(s1, 0), 'single');
  assert.equal(pointsOf(s1, { winner: 0, reason: 'single', points: 1 }), 1);
});

test('automatic bearing off: the most off, then the fewest pips; nothing while there is contact or a checker outside home', () => {
  // White home with 6-2: off from the 6 and the 2
  let m = new Match(rules, { options: { setup: { w: { 6: 3, 4: 2, 2: 2 }, b: { 1: 2, 2: 3 }, turn: 0, dice: [6, 2] } } });
  assert.equal(m.find(bearOffPlay(m.state))?.id, '6/off 2/off');
  // 5-4 with checkers on the 6 only: none can go off, so the play that leaves the fewest pips (both from the 6)
  m = new Match(rules, { options: { setup: { w: { 6: 4 }, b: { 1: 2 }, turn: 0, dice: [5, 4] } } });
  assert.equal(m.find(bearOffPlay(m.state))?.id, '6/2 6/1');
  // a checker still on the 8: no automatic play
  m = new Match(rules, { options: { setup: { w: { 8: 1, 6: 4 }, b: { 1: 2 }, turn: 0, dice: [5, 4] } } });
  assert.equal(bearOffPlay(m.state), null);
  // contact (a Black checker on White's 3-point, which White's checkers still have to pass): no automatic play
  m = new Match(rules, { options: { setup: { w: { 6: 4 }, b: { 22: 1 }, turn: 0, dice: [5, 4] } } });
  assert.equal(bearOffPlay(m.state), null);
});
