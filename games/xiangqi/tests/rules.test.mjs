import test from 'node:test';
import assert from 'node:assert/strict';
import rules, { create, legal, play, result, whyNotMove, setupProblems, repetitionWarning, describe, pointOf, nameOf, QUIET_LIMIT } from '../src/rules.js';
import { decode, legalMoves, START } from '../src/core.js';
import { Match } from '@board/shared/game/match.js';

/** Perft over core.js's mailbox, played and taken back in place */
function perft(b, side, depth) {
  const moves = legalMoves(b, side);
  if (depth === 1) return moves.length;
  let n = 0;
  for (const m of moves) {
    const from = m >> 7, to = m & 127, piece = b[from], cap = b[to];
    b[to] = piece; b[from] = 0;
    n += perft(b, side ^ 1, depth - 1);
    b[from] = piece; b[to] = cap;
  }
  return n;
}

const setup = (pieces, turn = 0) => ({ setup: { pieces, turn } });
const at = (pieces, turn = 0) => create(setup(pieces, turn));
/** A match from a set-up, with these moves played */
const matchOf = (pieces, turn, moves = []) => new Match(rules, { options: setup(pieces, turn), moves });

test('perft from the start matches the published counts', () => {
  const b = decode(START);
  for (const [d, want] of [[1, 44], [2, 1920], [3, 79666]]) assert.equal(perft(b, 0, d), want, `depth ${d}`);
});

test('moves are named by their points, files a–i and ranks 0–9 from Red', () => {
  const ids = legal(create()).map((m) => m.id);
  assert.equal(ids.length, 44);
  for (const id of ['h2e2', 'b2e2', 'h0g2', 'b0c2', 'c3c4', 'g3g4', 'a0a1', 'i0i2', 'c0e2', 'g0e2', 'e0e1', 'd0e1']) assert.ok(ids.includes(id), id);
  assert.equal(nameOf(pointOf('e9')), 'e9');
  assert.equal(describe(legal(create()).find((m) => m.id === 'h2e2')), 'Cannon h2–e2');
});

test('a horse whose leg is taken can’t go that way, and says so', () => {
  // Red horse b0 with its own soldier... the start: the horse's forward leg b1 is free, so b0a2 and b0c2 are legal
  const s = create();
  assert.ok(legal(s).some((m) => m.id === 'b0c2'));
  const blocked = at('Kd0 Nb0 Pb1 ke9');
  assert.ok(!legal(blocked).some((m) => m.id === 'b0c2'));
  assert.match(whyNotMove(blocked, pointOf('b0'), pointOf('c2')), /horse’s leg is blocked: there’s a piece on b1/);
  assert.match(whyNotMove(blocked, pointOf('b0'), pointOf('b2')), /horse moves one point straight, then one diagonally/);
});

test('elephants stay home and need their eye free; advisors and the general stay in the palace', () => {
  const s = at('Kd0 Bc4 Ae1 Pd5 ke9');
  assert.ok(!legal(s).some((m) => m.id === 'c4e6'));
  assert.match(whyNotMove(s, pointOf('c4'), pointOf('e6')), /can’t cross the river/);
  const eye = at('Kd0 Bc0 Pd1 ke9');
  assert.match(whyNotMove(eye, pointOf('c0'), pointOf('e2')), /eye is blocked/);
  assert.equal(whyNotMove(s, pointOf('e1'), pointOf('f2')), null);
  assert.match(whyNotMove(s, pointOf('d0'), pointOf('c0')), /never leaves the palace/);
  assert.match(whyNotMove(s, pointOf('d0'), pointOf('d2')), /one point straight/);
});

test('a cannon moves like a chariot and captures over exactly one piece', () => {
  const s = at('Kd0 Ca2 Pa5 pa7 pa8 ke9');
  const ids = legal(s).map((m) => m.id);
  assert.ok(ids.includes('a2a4'));
  assert.ok(!ids.includes('a2a5')); // its own soldier: not a capture
  assert.ok(ids.includes('a2a7')); // over a5 onto a7
  assert.ok(!ids.includes('a2a8'));
  assert.match(whyNotMove(s, pointOf('a2'), pointOf('a8')), /exactly one piece to jump: here there are more/);
  assert.match(whyNotMove(s, pointOf('a2'), pointOf('a6')), /only jumps when it captures/);
  const bare = at('Kd0 Ca2 pa7 ke9');
  assert.match(whyNotMove(bare, pointOf('a2'), pointOf('a7')), /needs exactly one piece to jump over to capture/);
});

test('soldiers go forward, and sideways only once across the river', () => {
  const home = at('Kd0 Pc3 ke9');
  assert.deepEqual(legal(home).filter((m) => m.from === pointOf('c3')).map((m) => m.id), ['c3c4']);
  assert.match(whyNotMove(home, pointOf('c3'), pointOf('b3')), /sideways only after crossing the river/);
  assert.match(whyNotMove(home, pointOf('c3'), pointOf('c2')), /never move backward/);
  const across = at('Kd0 Pc5 ke9');
  assert.deepEqual(legal(across).filter((m) => m.from === pointOf('c5')).map((m) => m.id).sort(), ['c5b5', 'c5c6', 'c5d5']);
  // Black's soldiers go down the board
  const black = at('Kd0 ke9 pc6', 1);
  assert.deepEqual(legal(black).filter((m) => m.from === pointOf('c6')).map((m) => m.id), ['c6c5']);
});

test('the generals may never face each other on an open file', () => {
  // a piece between the generals on the e-file is pinned: it can't step aside
  const s = at('Ke0 Re4 ke9');
  assert.ok(!legal(s).some((m) => m.id === 'e4d4'));
  assert.ok(legal(s).some((m) => m.id === 'e4e8'));
  assert.match(whyNotMove(s, pointOf('e4'), pointOf('d4')), /generals would face each other/);
  // nor may a general step onto the open file
  const g = at('Kd0 ke9');
  assert.ok(!legal(g).some((m) => m.id === 'd0e0'));
});

test('check must be answered, in plain words when it isn’t', () => {
  const c = at('Kd0 Pa3 rd5 ke9', 0);
  assert.equal(c.check, true);
  assert.ok(!legal(c).some((m) => m.id === 'a3a4'));
  assert.match(whyNotMove(c, pointOf('a3'), pointOf('a4')), /in check: that move doesn’t save your general/);
  assert.equal(at('Kd0 Pa3 re5 ke9', 0).check, false);
});

test('checkmate wins, and so does leaving the other side no move at all (stalemate loses)', () => {
  // two chariots: Red mates on the back rank (Black's general e9, its advisors gone)
  const m = matchOf('Ke0 Ra8 Rb7 kd9', 0, ['b7b9']);
  assert.deepEqual(m.result, { winner: 0, reason: 'checkmate' });
  // Black to move, not in check, with no legal move (Red's soldier on e8 covers d8 and e9): Black loses
  const st = matchOf('Ke0 Pe8 kd9', 1);
  assert.equal(st.state.check, false);
  assert.equal(st.legal().length, 0);
  assert.deepEqual(st.result, { winner: 0, reason: 'stalemate' });
});

test('perpetual check loses on the third time round, with a warning on the second', () => {
  // Red's chariot checks along rank 9, then rank 8, then 9 again, as Black's general steps between them
  const cycle = ['a8a9', 'e9e8', 'a9a8', 'e8e9'];
  const moves = [...cycle, ...cycle]; // the start comes round a second time after 4 plies, a third after 8
  const m = matchOf('Kd0 Ra8 ke9', 0);
  for (let i = 0; i < moves.length; i++) {
    assert.equal(m.result, null, `over after ${i} plies`);
    m.play(moves[i]);
    if (i === 3) assert.deepEqual(repetitionWarning(m.states), { count: 2, winner: 1, reason: 'perpetual-check' });
  }
  assert.deepEqual(m.result, { winner: 1, reason: 'perpetual-check' });
});

test('perpetual chase of an unprotected piece loses; a plain repetition draws', () => {
  // Black's cannon steps between b7 and c7; Red's chariot follows it, attacking it each time
  const cycle = ['b7c7', 'b2c2', 'c7b7', 'c2b2'];
  const m = matchOf('Kd0 Rb2 ke9 cb7', 1);
  for (const id of [...cycle, ...cycle]) { assert.equal(m.result, null); m.play(id); }
  assert.deepEqual(m.result, { winner: 1, reason: 'perpetual-chase' });
  // the generals shuffling, with neither checking nor chasing: a draw
  const shuffle = ['d0d1', 'f9f8', 'd1d0', 'f8f9'];
  const d = matchOf('Kd0 Pa5 kf9 pi4', 0);
  for (const id of [...shuffle, ...shuffle]) { assert.equal(d.result, null); d.play(id); }
  assert.deepEqual(d.result, { winner: null, reason: 'repetition' });
});

test('sixty moves each without a capture, or no attackers left on either side, is a draw', () => {
  const s = { ...at('Kd0 Pa5 kf9 pi4'), quiet: QUIET_LIMIT };
  assert.deepEqual(result(s), { winner: null, reason: 'sixty' });
  assert.deepEqual(result(at('Kd0 Ae1 Bc0 kf9 ae8')), { winner: null, reason: 'material' });
  assert.equal(result(at('Kd0 Pa5 kf9')), null); // a soldier can still cross
});

test('a capture is reported with its point; the state survives JSON', () => {
  const s = at('Kd0 Ca2 Pa5 pa7 ke9');
  const mv = legal(s).find((m) => m.id === 'a2a7');
  assert.deepEqual(mv.capturePoints, [pointOf('a7')]);
  const { state, rec } = play(s, mv);
  assert.deepEqual(rec.change.removes, [pointOf('a7')]);
  assert.equal(state.quiet, 0);
  assert.deepEqual(JSON.parse(JSON.stringify(state)), state);
});

test('set-ups are checked: generals, where pieces may stand, counts, check on the side not to move', () => {
  assert.deepEqual(setupProblems({ pieces: 'Kd0 ke9', turn: 0 }), []);
  assert.ok(setupProblems({ pieces: 'Kd0', turn: 0 }).some((p) => /Black has 0 generals/.test(p)));
  assert.ok(setupProblems({ pieces: 'Kd0 Ba1 ke9', turn: 0 }).some((p) => /elephant can't stand on a1/.test(p)));
  assert.ok(setupProblems({ pieces: 'Kd0 Pa1 ke9', turn: 0 }).some((p) => /soldier can't stand on a1/.test(p)));
  assert.ok(setupProblems({ pieces: 'Kd0 Ad0 ke9', turn: 0 }).some((p) => /two pieces on d0/.test(p)));
  assert.ok(setupProblems({ pieces: 'Kd0 rd5 ke9', turn: 1 }).some((p) => /not to move is in check/.test(p)));
});

test('a long random game keeps the rules’ invariants (one general each, legal moves only)', () => {
  let seed = 7;
  const rng = () => ((seed = (seed * 1103515245 + 12345) >>> 0) / 2 ** 32);
  const m = new Match(rules);
  for (let ply = 0; ply < 300 && !m.result; ply++) {
    const moves = m.legal();
    const mv = moves[Math.floor(rng() * moves.length)];
    m.play(mv.id);
    const b = m.state.b;
    assert.equal((b.match(/K/g) || []).length, 1);
    assert.equal((b.match(/k/g) || []).length, 1);
  }
});
