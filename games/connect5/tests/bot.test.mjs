import test from 'node:test';
import assert from 'node:assert/strict';
import rules, { pointOf, nameOf } from '../src/rules.js';
import { Match } from '@board/shared/game/match.js';
import { Board, boardFrom, vcf, vct, P, T } from '../src/bot/engine.js';
import { createBrain } from '../src/bot/brain.js';

const brain = createBrain();
const setup = (black, white, turn = 0, extra = {}) => ({ options: { setup: { black, white, turn }, ...extra }, seed: 1, moves: [] });
const boardOf = (black, white, turn = 0, n = 15, exact = false) => boardFrom(new Match(rules, { options: { size: n, exact, setup: { black, white, turn } } }).state);
const pt = (b, name) => b.q(pointOf(b.n, name));
const dirs = (b, name, c) => [0, 1, 2, 3].map((d) => b.pat[pt(b, name) * 8 + d * 2 + c]);

test('line patterns: five, open four, four, open three', () => {
  const b = boardOf(['F8', 'G8', 'H8', 'J8'], ['A1']);
  assert.equal(dirs(b, 'E8', 0)[0], P.FIVE);
  assert.equal(dirs(b, 'K8', 0)[0], P.FIVE);
  assert.equal(b.count(T.FIVE, 0), 2);
  const three = boardOf(['G8', 'H8', 'J8'], ['A1']);
  assert.equal(dirs(three, 'F8', 0)[0], P.F4, 'an open three makes an open four');
  assert.equal(dirs(three, 'K8', 0)[0], P.F4);
  assert.equal(dirs(three, 'E8', 0)[0], P.B4, 'and a four from further out');
  assert.ok(dirs(three, 'F8', 1)[0] <= P.B1, 'white has next to nothing there');
  const blocked = boardOf(['G8', 'H8', 'J8'], ['F8']);
  assert.equal(dirs(blocked, 'K8', 0)[0], P.B4, 'a three closed at one end makes only a four');
  const split = boardOf(['G8', 'J8', 'K8'], ['A1']);
  assert.equal(dirs(split, 'H8', 0)[0], P.F4, 'filling a split three makes an open four');
  const two = boardOf(['H8', 'J8'], ['A1']);
  assert.equal(dirs(two, 'G8', 0)[0], P.F3);
});

test('exactly five: a six is no five', () => {
  const free = boardOf(['D8', 'E8', 'F8', 'H8', 'J8'], ['A1'], 0, 15, false);
  assert.equal(dirs(free, 'G8', 0)[0], P.FIVE);
  const exact = boardOf(['D8', 'E8', 'F8', 'H8', 'J8'], ['A1'], 0, 15, true);
  assert.notEqual(dirs(exact, 'G8', 0)[0], P.FIVE);
  const five = boardOf(['D8', 'E8', 'F8', 'G8'], ['A1'], 0, 15, true);
  assert.equal(dirs(five, 'H8', 0)[0], P.FIVE);
  assert.equal(dirs(five, 'C8', 0)[0], P.FIVE);
});

test('make and unmake leave the board exactly as it was', () => {
  for (const n of [9, 15, 19]) {
    const m = new Match(rules, { options: { size: n } });
    let seed = 7 * n;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    while (m.ply < Math.min(40, n * n - 5) && !m.over) {
      const legal = m.legal();
      m.play(legal[Math.floor(rnd() * legal.length)].id);
    }
    const b = boardFrom(m.state);
    const snap = () => JSON.stringify([Array.from(b.pat), Array.from(b.type), Array.from(b.val), Array.from(b.cnt), Array.from(b.sum), Array.from(b.four), Array.from(b.near), b.hash, b.side]);
    const before = snap();
    const played = [];
    for (let k = 0; k < 12; k++) {
      const cands = b.candidates({ wide: true });
      if (!cands.length) break;
      const mv = cands[Math.floor(rnd() * cands.length)];
      b.make(mv);
      played.push(mv);
      if (b.lastFive) break;
    }
    // a fresh board from the same position agrees with the incremental one
    const fresh = boardFrom(new Match(rules, { options: m.options, moves: [...m.ids, ...played.map((q) => nameOf(n, b.p(q & 1023)))] }).state);
    assert.deepEqual(Array.from(fresh.type), Array.from(b.type), `${n}: types after ${played.length} moves`);
    assert.deepEqual(Array.from(fresh.sum), Array.from(b.sum));
    while (played.length) b.unmake(played.pop());
    assert.equal(snap(), before, `${n}×${n}: the board after make and unmake`);
  }
});

test('the bot makes five and blocks a four, at every level', () => {
  for (const elo of [300, 800, 1500, 2420]) {
    const win = brain.choose({ ...setup(['F8', 'G8', 'H8', 'J8'], ['F9', 'G9', 'H9'], 0), elo });
    assert.ok(['E8', 'K8'].includes(win.id), `elo ${elo} wins with ${win.id}`);
    const block = brain.choose({ ...setup(['F8', 'G8', 'H8', 'A1'], ['F9', 'G9', 'H9', 'J9'], 0), elo });
    assert.ok(['E9', 'K9'].includes(block.id), `elo ${elo} blocks with ${block.id}`);
  }
});

test('VCF: a win by continuous fours is found', () => {
  // Black to move: two closed threes (E8 F8 G8 against D8, H5 H6 H7 against H4) meet at H8: a four-four
  const b = boardOf(['E8', 'F8', 'G8', 'H5', 'H6', 'H7'], ['D8', 'H4', 'A1', 'C15', 'O1', 'O15'], 0);
  const q = vcf(b, 8);
  assert.ok(q >= 0, 'found');
  assert.equal(nameOf(15, b.p(q)), 'H8', 'the four-four point');
  const none = boardOf(['H8', 'J9'], ['G7'], 0);
  assert.equal(vcf(none, 8), -1);
});

test('VCT: an open three plus a three makes a win', () => {
  // Black: F8 G8 (a row) and H6 H7 (a column): H8 makes two open threes at once, and White can stop only one
  const b = boardOf(['F8', 'G8', 'H6', 'H7'], ['A1', 'C15', 'O1', 'O15'], 0);
  const q = vct(b, 3, { nodes: 30000 });
  assert.equal(q >= 0 ? nameOf(15, b.p(q)) : null, 'H8');
  // a longer one: VCF with a four first, then the three-three
  assert.equal(vct(boardOf(['H8', 'J9'], ['G7', 'A1'], 0), 3, { nodes: 30000 }), -1, 'nothing yet on an open board');
});

test('every level answers with a legal move, through a game', () => {
  const m = new Match(rules, { seed: 5 });
  const elos = [300, 700, 1200, 1700, 2420];
  let k = 0;
  while (!m.over && m.ply < 30) {
    const r = brain.choose({ options: {}, seed: 5 + m.ply, moves: m.ids, elo: elos[k++ % elos.length] });
    assert.ok(m.find(r.id), `${r.id} at ply ${m.ply}`);
    m.play(r.id);
  }
});

test('the Swap opening: Black places three, the bot decides, the stones are graded only after', () => {
  const opts = { swap: true };
  const m = new Match(rules, { options: opts, seed: 3 });
  for (let i = 0; i < 3; i++) {
    const r = brain.choose({ options: opts, seed: 3, moves: m.ids, elo: 2000 });
    assert.ok(m.find(r.id) && r.id !== 'swap', `ply ${i}: ${r.id}`);
    assert.equal(brain.grade({ options: opts, seed: 3, moves: m.ids }).choices, 1, 'not graded');
    m.play(r.id);
  }
  const r = brain.choose({ options: opts, seed: 3, moves: m.ids, elo: 2420 });
  assert.ok(m.find(r.id), r.id);
  const g = brain.grade({ options: opts, seed: 3, moves: m.ids });
  assert.ok(g.scores.swap !== undefined, 'swap is graded');
});

test('analyze, hint and grade agree on a won position', () => {
  const req = setup(['G8', 'H8', 'J8'], ['A1', 'A3'], 0);
  const a = brain.analyze(req);
  assert.ok(a.score >= 2000, JSON.stringify(a));
  const h = brain.hint(req);
  assert.ok(['F8', 'K8', 'E8', 'L8'].includes(h.best), h.best);
  const g = brain.grade(req);
  assert.ok(g.choices > 10);
  assert.ok(g.scores.F8 >= g.scores.A15 || g.scores.A15 === undefined);
  assert.ok(g.best >= 2000);
  // missing an open three is graded as a big loss
  const def = brain.grade(setup(['G8', 'H8', 'J8', 'A1'], ['G9', 'A3', 'A5'], 1));
  assert.ok(def.best - (def.scores.M13 ?? def.scores.H12 ?? -3000) >= 600 || def.best - Math.min(...Object.values(def.scores)) >= 600);
});

test('the seat edge: each level stays stronger than the one below in either seat, freestyle and Swap', async () => {
  const { seatEdge } = await import('../src/skill.js');
  for (const swap of [false, true]) {
    for (const sign of [-1, 1]) {
      let prev = -Infinity;
      for (let e = 300; e <= 2400; e += 5) {
        const v = e + sign * seatEdge(e, swap);
        assert.ok(v >= prev, `swap ${swap}, sign ${sign}, elo ${e}`);
        prev = v;
      }
    }
  }
  assert.ok(seatEdge(1200) > 0 && seatEdge(1800, true) < 0); // freestyle: Black's edge; the Swap opening: the chooser's
});
