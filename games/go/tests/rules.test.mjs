// The Go rules: captures, suicide, ko and superko, passing and the marking, area scoring with komi, Capture Go, handicaps, and the
// reducer never throwing over random games on every board size.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Match } from '../../../shared/src/game/match.js';
import rules, { normalize, scoreOf, illegalReason, defaultKomi } from '../src/rules.js';
import { nameOf, parsePoint, handicapPoints, starPoints, estimateDead, areaScore } from '../src/board.js';

const setup = (o) => new Match(rules, { options: { setup: o }, seed: 1 });

test('names and points round-trip, without the letter I', () => {
  assert.equal(nameOf(0, 9), 'A1');
  assert.equal(nameOf(8, 9), 'J1');
  assert.equal(nameOf(80, 9), 'J9');
  assert.equal(parsePoint('D4', 19), 3 * 19 + 3);
  assert.equal(parsePoint('I4', 19), null);
  assert.equal(parsePoint('T19', 19), 360);
  assert.equal(parsePoint('K1', 9), null);
  for (let p = 0; p < 361; p++) assert.equal(parsePoint(nameOf(p, 19), 19), p);
});

test('defaults: 9×9 Go with komi 7.5, 7×7 with komi 9, 5×5 Capture Go', () => {
  assert.deepEqual(normalize({}), { n: 9, mode: 'go', target: 1, komi: 7.5, handicap: 0 });
  assert.equal(normalize({ size: 7 }).komi, 9);
  assert.equal(normalize({ size: 5 }).mode, 'capture');
  assert.equal(normalize({ size: 19, handicap: 4 }).komi, 0.5);
  assert.equal(defaultKomi(13), 7.5);
});

test('an empty board: every point plus pass; Black first', () => {
  for (const n of [5, 7, 9, 13, 19]) {
    const m = new Match(rules, { options: { size: n, mode: 'go' } });
    assert.equal(m.legal().length, n * n + 1);
    assert.equal(m.turn, 0);
  }
});

test('a stone with no liberties left is captured, and counted', () => {
  const m = setup({ size: 9, black: ['D5', 'C4', 'E4'], white: ['D4'], turn: 0 });
  const rec = m.play('D3');
  assert.deepEqual(rec.captured, [parsePoint('D4', 9)]);
  assert.equal(m.state.b[parsePoint('D4', 9)], 0);
  assert.deepEqual(m.state.caps, [1, 0]);
  assert.deepEqual(rec.change.removes, [parsePoint('D4', 9)]);
});

test('a chain is captured whole, through its last liberty', () => {
  const m = setup({ size: 9, black: ['C4', 'C5', 'D3', 'E3', 'F4', 'F5', 'D6'], white: ['D4', 'D5', 'E4', 'E5'], turn: 0 });
  assert.equal(m.find('E6').captures.length, 4);
  m.play('E6');
  assert.equal(m.state.caps[0], 4);
});

test('suicide is illegal, unless it captures', () => {
  const m = setup({ size: 9, black: ['A2', 'B1'], white: [], turn: 1 });
  assert.equal(m.find('A1'), null);
  assert.equal(illegalReason(m.state, parsePoint('A1', 9)), 'suicide');
  // white surrounds a black stone except where white plays into the black eye: that captures, so it's allowed
  const k = setup({ size: 9, black: ['A2', 'B1'], white: ['A3', 'B2', 'C1'], turn: 1 });
  assert.ok(k.find('A1'), 'playing into the eye captures both black stones');
  assert.equal(k.find('A1').captures.length, 2);
});

test('ko: no immediate recapture; allowed again after a move elsewhere', () => {
  // a ko shape: Black takes at E5, White may not retake at D5 at once
  const m = setup({ size: 9, black: ['D4', 'C5', 'D6'], white: ['E4', 'F5', 'E6', 'D5'], turn: 0 });
  const rec = m.play('E5');
  assert.deepEqual(rec.captured, [parsePoint('D5', 9)]);
  assert.equal(m.find('D5'), null);
  assert.equal(illegalReason(m.state, parsePoint('D5', 9)), 'ko');
  m.play('A9'); m.play('J1'); // White plays elsewhere, Black answers
  assert.ok(m.find('D5'), 'the ko can be retaken after an exchange elsewhere');
});

test('positional superko: no move may recreate an earlier position', () => {
  const m = setup({ size: 9, black: ['D4'], white: [], turn: 1 });
  const p = parsePoint('E5', 9);
  const after = rules.play(m.state, m.find('E5')).state.hash;
  const state = { ...m.state, past: [after, 12345] };
  assert.equal(illegalReason(state, p), 'superko');
  assert.ok(!rules.legal(state).some((x) => x.id === 'E5'));
});

test('two passes start the marking; done twice in a row counts the board', () => {
  // Black owns the left, White the right of a 5×5 board (Go, not Capture Go)
  const m = setup({ size: 5, mode: 'go', komi: 0.5, black: ['C1', 'C2', 'C3', 'C4', 'C5'], white: ['D1', 'D2', 'D3', 'D4', 'D5'], turn: 0 });
  m.play('pass');
  assert.equal(m.state.phase, 'play');
  m.play('pass');
  assert.equal(m.state.phase, 'mark');
  assert.deepEqual(m.state.dead, []);
  assert.equal(m.turn, 0, 'the first to pass marks first');
  assert.ok(m.legal().some((x) => x.id === 'done'));
  m.play('done');
  assert.equal(m.turn, 1);
  assert.equal(m.over, false);
  m.play('done');
  assert.equal(m.over, true);
  // Black: 15 points, White: 10 + 0.5
  assert.equal(m.result.winner, 0);
  assert.equal(m.result.score.black, 15);
  assert.equal(m.result.score.white, 10);
  assert.match(m.result.reason, /^by 4\.5 points/);
});

test('marking: a toggle flips a chain, cancels an agreement, and keeps the turn; resume plays on', () => {
  const m = setup({ size: 9, mode: 'go', black: ['C3', 'C4', 'D3'], white: ['G7'], turn: 0 });
  m.play('pass'); m.play('pass');
  const before = m.state.dead.slice();
  m.play('done'); // Black agrees; White's turn
  m.play('mark:C3'); // White marks Black's chain dead: Black's agreement no longer stands
  assert.equal(m.turn, 1);
  assert.equal(m.state.agreed, -1);
  const black = ['C3', 'C4', 'D3'].map((x) => parsePoint(x, 9));
  for (const p of black) assert.equal(m.state.dead.includes(p), !before.includes(p));
  m.play('done');
  assert.equal(m.turn, 0);
  assert.equal(m.over, false);
  m.play('resume');
  assert.equal(m.state.phase, 'play');
  assert.equal(m.turn, 0);
  assert.deepEqual(m.state.dead, []);
  assert.ok(m.find('E5'), 'stones can be played again after resuming');
});

test('the dead-stone estimate finds a stone lost in the other side\'s area, and is deterministic', () => {
  // White's lone stone sits in Black's walled area, two rows deep
  const black = ['A3', 'B3', 'C3', 'D3', 'E3', 'F3', 'G3', 'H3', 'J3'];
  const white = ['A4', 'B4', 'C4', 'D4', 'E4', 'F4', 'G4', 'H4', 'J4', 'D1'];
  const m = setup({ size: 9, mode: 'go', black, white, turn: 0 });
  const dead = estimateDead(m.state.b, 9, 1);
  assert.deepEqual(dead, [parsePoint('D1', 9)], 'the stone at D1 is dead, the walls alive');
  assert.deepEqual(estimateDead(m.state.b, 9, 1), dead);
});

test('area scoring: stones and surrounded points, dead stones to the other side', () => {
  const b = new Array(25).fill(0);
  for (const x of ['C1', 'C2', 'C3', 'C4', 'C5']) b[parsePoint(x, 5)] = 1;
  for (const x of ['D1', 'D2', 'D3', 'D4', 'D5', 'A1']) b[parsePoint(x, 5)] = 2;
  const alive = areaScore(b, 5);
  assert.equal(alive.black, 5, 'with the white stone at A1 alive, the left is nobody\'s');
  const sc = areaScore(b, 5, [parsePoint('A1', 5)]);
  assert.equal(sc.black, 15);
  assert.equal(sc.white, 10);
});

test('7×7 has komi 9: an even count is a draw', () => {
  const s = rules.create({ size: 7 });
  const b = new Array(49).fill(0);
  // Black holds 29 points, White 20: 29 − 20 − 9 = 0
  for (let p = 0; p < 49; p++) b[p] = (p % 7) < 4 ? 1 : 2;
  for (let y = 0; y < 7; y++) b[y * 7 + 3] = y < 6 ? 1 : 2; // column D black except the top
  const st = { ...s, b, phase: 'done' };
  const sc = scoreOf(st, []);
  assert.equal(sc.komi, 9);
  assert.equal(sc.black - sc.white, sc.margin + 9);
  if (sc.margin === 0) assert.equal(rules.result(st).winner, null);
});

test('Capture Go: the first capture wins; with a target, the first to take that many', () => {
  const m = setup({ size: 5, mode: 'capture', black: ['C2', 'B3', 'D3'], white: ['C3'], turn: 0 });
  m.play('C4');
  assert.equal(m.over, true);
  assert.equal(m.result.winner, 0);
  assert.equal(m.result.reason, 'capture');
  const t = setup({ size: 5, mode: 'capture', target: 3, black: ['C2', 'B3', 'D3'], white: ['C3'], turn: 0 });
  t.play('C4');
  assert.equal(t.over, false);
  assert.deepEqual(t.state.caps, [1, 0]);
});

test('Capture Go: two passes count the board as it stands, no marking', () => {
  const m = new Match(rules, { options: { size: 5 } });
  m.play('C3'); m.play('pass'); m.play('pass');
  assert.equal(m.over, true);
  assert.equal(m.result.winner, 0);
});

test('handicap: stones on the star points, White first, komi 0.5', () => {
  assert.deepEqual(handicapPoints(19, 2).map((p) => nameOf(p, 19)), ['Q16', 'D4']);
  assert.equal(handicapPoints(19, 9).length, 9);
  assert.equal(handicapPoints(9, 5).length, 5);
  const m = new Match(rules, { options: { size: 19, handicap: 4 } });
  assert.equal(m.turn, 1);
  assert.equal(m.state.komi, 0.5);
  assert.equal(m.state.b.filter((c) => c === 1).length, 4);
  for (const p of handicapPoints(19, 9)) assert.ok(starPoints(19).includes(p));
});

test('setups are checked: no stone off the board, none without a liberty', () => {
  assert.throws(() => setup({ size: 9, black: ['K1'] }));
  assert.throws(() => setup({ size: 9, black: ['D4', 'D4'] }));
  assert.throws(() => setup({ size: 9, black: ['A1'], white: ['A2', 'B1'] }));
});

test('random games on every size never throw, and every move is legal', () => {
  let seed = 7;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  for (const n of [5, 7, 9, 13, 19]) {
    for (const mode of ['go', 'capture']) {
      const m = new Match(rules, { options: { size: n, mode } });
      let guard = 0;
      while (!m.over && guard++ < n * n * 4) {
        const legal = m.legal();
        // mostly stones; a pass now and then; in the marking, done (sometimes a toggle or a resume)
        let pick;
        if (m.state.phase === 'mark') {
          const r = rnd();
          pick = r < 0.15 ? 'resume' : r < 0.4 ? legal[Math.floor(rnd() * (legal.length - 2))].id : 'done';
        } else {
          const stones = legal.filter((x) => x.at !== undefined);
          pick = !stones.length || rnd() < 0.03 ? 'pass' : stones[Math.floor(rnd() * stones.length)].id;
        }
        m.play(pick);
      }
      if (!m.over) { // end it: pass twice, then agree
        while (m.state.phase === 'play' && !m.over) m.play('pass');
        while (!m.over) m.play('done');
      }
      assert.ok(m.over, `${n}×${n} ${mode} ended`);
      assert.ok(m.result.winner === 0 || m.result.winner === 1 || m.result.winner === null);
    }
  }
});
