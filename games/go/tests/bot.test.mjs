// The Go bot: the engine's board against the rules' (captures, liberties, ko, legality), the ladder reader, the playouts' tactics, the
// brain's moves at every level and size (always legal, the same for the same request), passing at the end, the marking, and the grade.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Match } from '@board/shared/game/match.js';
import { mulberry32 } from '@board/shared/bots/strength.js';
import rules from '../src/rules.js';
import { parsePoint, nameOf } from '../src/board.js';
import { fromState, play as engPlay, legalAt, isEye, fixAtari, policyMove, libs, prior } from '../src/engine.js';
import { createBrain, endgame, searchOf, markMove } from '../src/bot/brain.js';
import { goParams, directorScore, seatEdge } from '../src/skill.js';

const setup = (o) => new Match(rules, { options: { setup: o }, seed: 1 });
const brain = createBrain();
const req = (m, extra = {}) => ({ options: m.options, seed: m.seed, moves: m.ids.slice(), ...extra });

test('the engine and the rules agree: the same stones after every move of random games, and the same legal points', () => {
  const rng = mulberry32(5);
  for (const n of [5, 9, 13]) {
    const m = new Match(rules, { options: { size: n, mode: 'go' }, seed: 3 });
    const pos = fromState(m.state);
    for (let k = 0; k < n * n * 2 && !m.over && m.state.phase === 'play'; k++) {
      const color = pos.turn + 1;
      const legal = m.legal().filter((x) => x.at !== undefined);
      // every rules-legal point is engine-legal (the engine checks simple ko only, so it may allow a superko point the rules refuse)
      for (const x of legal) assert.ok(legalAt(pos, pos.index(x.at), color), `${n}×${n} ply ${m.ply}: ${x.id} legal by the rules, not the engine`);
      const pick = legal.length ? legal[Math.floor(rng() * legal.length)] : null;
      if (!pick) break;
      m.play(pick.id);
      engPlay(pos, pos.index(pick.at));
      for (let p = 0; p < n * n; p++) assert.equal(pos.board[pos.index(p)], m.state.b[p], `${n}×${n} ply ${m.ply}: ${nameOf(p, n)} differs`);
      assert.deepEqual(pos.caps, m.state.caps);
    }
  }
});

test('the engine counts liberties right: every chain of a random position', () => {
  const rng = mulberry32(9);
  const pos = fromState(rules.create({ size: 9 }));
  for (let k = 0; k < 120; k++) engPlay(pos, policyMove(pos, rng));
  const st = { n: 9, b: Array.from({ length: 81 }, (_, p) => pos.board[pos.index(p)]) };
  for (let p = 0; p < 81; p++) {
    if (!st.b[p]) continue;
    const i = pos.index(p);
    // the rules' flood fill against the engine's liberties (up to three)
    const seen = new Set([p]), stack = [p], lib = new Set();
    while (stack.length) {
      const q = stack.pop();
      const x = q % 9, y = Math.floor(q / 9);
      for (const [a, b] of [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]]) {
        if (a < 0 || b < 0 || a > 8 || b > 8) continue;
        const r = b * 9 + a;
        if (!st.b[r]) lib.add(r);
        else if (st.b[r] === st.b[p] && !seen.has(r)) { seen.add(r); stack.push(r); }
      }
    }
    assert.equal(libs(pos, pos.head[i], 3).length, Math.min(3, lib.size), `${nameOf(p, 9)}`);
  }
});

test('ladders: running from atari into a lost ladder is no escape; a stone that spoils the ladder makes it one', () => {
  // Black's C3 is in atari (B3, C2, D3 White; D4 White too): running at C4 gives two liberties, and White's ladder runs it to the edge
  const base = { size: 9, black: ['C3'], white: ['B3', 'C2', 'D3', 'D4'], turn: 0 };
  const m = setup(base);
  const pos = fromState(m.state);
  const r = fixAtari(pos, pos.index(parsePoint('C3', 9)), { single: true, ladders: true });
  assert.ok(r.atari);
  assert.deepEqual(r.moves, [], 'C4 is a lost ladder');
  // and from White's side, after Black runs at C4, the ladder's next atari is found
  const run = m.copy();
  run.play('C4');
  const pr = fromState(run.state);
  const attack = fixAtari(pr, pr.index(parsePoint('C3', 9)), { ladders: true });
  assert.deepEqual(attack.moves.map((x) => nameOf(pr.point(x), 9)), ['C5'], 'White chases with C5 (B4 lets it out)');
  // a black stone at A3 (it threatens White's B3 and sits on the ladder's last line) spoils the ladder: C4 escapes
  const mb = setup({ ...base, black: ['C3', 'A3'] });
  const pb = fromState(mb.state);
  const rb = fixAtari(pb, pb.index(parsePoint('C3', 9)), { single: true, ladders: true });
  assert.deepEqual(rb.moves.map((x) => nameOf(pb.point(x), 9)), ['C4']);
});

test('an own eye is never filled by the playouts', () => {
  const m = setup({ size: 5, black: ['A2', 'B1', 'B2'], white: ['D4'], turn: 0 });
  const pos = fromState(m.state);
  assert.ok(isEye(pos, pos.index(parsePoint('A1', 5)), 1));
  const rng = mulberry32(2);
  for (let k = 0; k < 200; k++) assert.notEqual(policyMove(pos, rng), pos.index(parsePoint('A1', 5)));
});

test('the brain always plays a legal move, at every level and size, and the same move for the same request', () => {
  for (const n of [5, 7, 9, 13, 19]) {
    for (const elo of [300, 800, 1400, 2000]) {
      const m = new Match(rules, { options: { size: n }, seed: 11 });
      for (let k = 0; k < 6; k++) {
        const r = brain.choose(req(m, { elo: Math.min(elo, n >= 13 ? 1100 : elo) }));
        assert.ok(m.find(r.id), `${n}×${n} elo ${elo}: ${r.id} isn't legal`);
        m.play(r.id);
      }
      const a = brain.choose(req(m, { elo: 1200 })), b = brain.choose(req(m, { elo: 1200 }));
      assert.equal(a.id, b.id, 'deterministic');
    }
  }
});

test('the seat edge: the bot plays White below the level and Black above it; not with edge: false, nor at the ends of the scale', () => {
  const brain = createBrain();
  const m = new Match(rules, { options: { size: 9 }, seed: 3 });
  assert.equal(brain.choose(req(m, { elo: 800 })).elo, 830);
  assert.equal(brain.choose(req(m, { elo: 800, edge: false })).elo, 800);
  assert.equal(brain.choose(req(m, { elo: 310 })).elo, 320);
  m.play('E5');
  assert.equal(brain.choose(req(m, { elo: 800 })).elo, 770);
  assert.equal(brain.choose(req(m, { elo: 310 })).elo, 300);
  assert.equal(brain.choose(req(m, { elo: 2400 })).elo, 2400);
  // at the top it turns round, within the room: at 2360 White plays 40 above and Black 40 below
  assert.equal(brain.choose(req(m, { elo: 2360 })).elo, 2400);
  const b = new Match(rules, { options: { size: 9 }, seed: 3 });
  assert.equal(brain.choose(req(b, { elo: 2360 })).elo, 2320);
});

test('Capture Go: the bot takes the stone in atari (the capture wins)', () => {
  const m = setup({ size: 5, mode: 'capture', black: ['C3', 'B2'], white: ['B3', 'C2', 'D3'], turn: 1 });
  // White to move: Black's C3 has one liberty left, C4
  for (const elo of [900, 1500, 2400]) assert.equal(brain.choose(req(m, { elo })).id, 'C4');
});

test('levels: more playouts and fewer slips as the elo rises', () => {
  let last = goParams(300, 9);
  for (let e = 400; e <= 2400; e += 100) {
    const p = goParams(e, 9);
    assert.ok(p.playouts >= last.playouts && p.oversight <= last.oversight && p.temperature <= last.temperature, `${e}`);
    last = p;
  }
  assert.equal(goParams(2400, 9).oversight, 0);
  assert.equal(goParams(2400, 9).temperature, 0);
  // the floor's slips are careless (any stone); they grow sensible up to 410, then thin out
  assert.equal(goParams(300, 9).care, 0);
  assert.ok(goParams(350, 9).care > 0.3 && goParams(350, 9).care < 0.7 && goParams(350, 9).oversight === 1);
  assert.equal(goParams(410, 9).care, 1);
  for (let e = 300; e < 1500; e += 10) {
    const [a, b] = [goParams(e, 9), goParams(e + 10, 9)];
    assert.ok(b.care >= a.care && b.oversight <= a.oversight, `${e}`);
  }
  // the director's view: clearly ahead (250) at 85%, the window wide open (950) at 97.5%, hopeless (−1000) below about 2.3%
  assert.equal(directorScore(0.5), 0);
  assert.equal(directorScore(0.85), 250);
  assert.equal(directorScore(0.975), 950);
  assert.equal(directorScore(0.1), -directorScore(0.9));
  assert.ok(directorScore(0.03) > -1000 && directorScore(0.02) < -1000 && directorScore(1) === 1500);
  for (let w = 0; w < 1; w += 0.01) assert.ok(directorScore(w + 0.01) >= directorScore(w), `${w}`);
  // the seat edge: White (komi) has it up to 1500, then it fades out by 1800
  assert.equal(seatEdge(800), 30);
  assert.equal(seatEdge(1650), 15);
  assert.equal(seatEdge(1800), 0);
  assert.equal(seatEdge(2200), -40);
  // every board's budget grows with the elo, and the top is the size's own
  for (const n of [5, 7, 13, 19]) assert.ok(goParams(2400, n).playouts > goParams(1500, n).playouts && goParams(1500, n).playouts >= goParams(300, n).playouts, `${n}`);
});

test('the end: after a pass on a settled board the winning bot passes; early on it never does', () => {
  // a finished 5×5 game (Go, komi 0.5): Black holds three columns, White two
  const black = ['C1', 'C2', 'C3', 'C4', 'C5'], white = ['D1', 'D2', 'D3', 'D4', 'D5'];
  const m = setup({ size: 5, mode: 'go', komi: 0.5, black, white, turn: 1 });
  m.play('pass');
  const r = brain.choose(req(m, { elo: 2000 }));
  assert.equal(r.id, 'pass', 'Black wins the count: it passes');
  const e = new Match(rules, { options: { size: 9 }, seed: 2 });
  e.play('pass');
  assert.notEqual(brain.choose(req(e, { elo: 2000 })).id, 'pass', 'an empty board: it plays');
});

test('the marking: the bot agrees with a right marking, and toggles a chain it sees otherwise', () => {
  const black = ['C1', 'C2', 'C3', 'C4', 'C5'], white = ['D1', 'D2', 'D3', 'D4', 'D5', 'A4'];
  const m = setup({ size: 5, mode: 'go', komi: 0.5, black, white, turn: 0 });
  m.play('pass'); m.play('pass');
  assert.equal(m.state.phase, 'mark');
  assert.deepEqual(m.state.dead, [parsePoint('A4', 5)], 'the rules\' estimate marks White\'s lone stone dead');
  assert.equal(markMove(m, 2000, 1), 'done');
  // Black agrees; White says its stone lives: the bot (Black) marks it dead again
  m.play('done');
  m.play('mark:A4');
  m.play('done');
  assert.equal(m.turn, 0);
  assert.equal(markMove(m, 2000, 1), 'mark:A4');
  // and when White insists, the bot plays it out
  m.play('mark:A4'); m.play('done');
  m.play('mark:A4'); m.play('done');
  assert.equal(markMove(m, 2000, 1), 'resume');
});

test('the marking: after two Play ons the bot accepts the other side\'s marking, so a disputed count always ends', () => {
  const black = ['C1', 'C2', 'C3', 'C4', 'C5'], white = ['D1', 'D2', 'D3', 'D4', 'D5', 'A4'];
  const m = setup({ size: 5, mode: 'go', komi: 0.5, black, white, turn: 0 });
  // the count, with White saying its dead A4 lives: Black (the bot) to answer
  const dispute = () => {
    m.play('pass'); m.play('pass');
    assert.equal(m.state.phase, 'mark');
    m.play('done'); m.play('mark:A4'); m.play('done');
    assert.equal(m.turn, 0);
  };
  dispute();
  assert.equal(markMove(m, 2000, 1), 'mark:A4', 'no Play on yet: the bot marks A4 dead again');
  m.play('resume');
  dispute();
  assert.equal(markMove(m, 2000, 1), 'mark:A4', 'one Play on: still');
  m.play('resume');
  dispute();
  assert.equal(markMove(m, 2000, 1), 'done', 'two Play ons: the bot accepts');
  m.play('done');
  assert.ok(m.over, 'the count ends');
});

test('the grade: every legal move is scored, the best is the highest, and a pass early is the worst', () => {
  const m = new Match(rules, { options: { size: 9 }, seed: 4 });
  m.play('E5'); m.play('C3');
  const g = brain.grade(req(m, { playouts: 1500 }));
  assert.equal(g.ply, 2);
  for (const x of m.legal()) assert.ok(typeof g.scores[x.id] === 'number', `${x.id} scored`);
  assert.equal(Math.max(...Object.values(g.scores)), g.best);
  assert.equal(g.scores.pass, Math.min(...Object.values(g.scores)));
});

test('a small search (fewer playouts than moves) plays a move it tried, not the prior\'s favourite', () => {
  const m = new Match(rules, { options: { size: 9 }, seed: 3 });
  for (const id of ['E5', 'C4', 'D3', 'F4', 'D4', 'C5', 'E3', 'E4']) m.play(id);
  for (const playouts of [8, 20, 60]) {
    const s = searchOf(m, playouts, 12345);
    const best = s.children[0];
    assert.ok(best.visits > prior(s.pos, best.move)[0], `${playouts} playouts: the best was searched`);
    for (const c of s.children.slice(1)) assert.ok(c.visits <= best.visits);
  }
});

test('endgame: nothing to say early in the game', () => {
  const m = new Match(rules, { options: { size: 9 }, seed: 4 });
  m.play('E5');
  const s = searchOf(m, 300, 1);
  assert.equal(endgame(m, s), null);
});
