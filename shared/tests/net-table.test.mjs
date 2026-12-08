// The table in a room (net/table.js), with Checkers' rules as the game: chess's table tests, ported, and what the generalization adds
// (move ids checked by the rules, the options every page plays by, the game's own ops).
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { Table, LINE_MAX, plain } from '../src/net/table.js';
import { seedOf } from '../src/rng.js';
import rules from '../../games/checkers/src/rules.js';

const ADA = 'ada-player-id-0001';
const GRACE = 'grace-player-id-002';
const ED = 'edsger-player-id-03';
const LIN = 'lin-player-id-00004';
const MO = 'mo-player-id-000005';

const DEF = { id: 'checkers', rules, options: () => ({}), roomVersion: 1 };
/** Dark plays 10-15 (or 10-14), and Light takes its last man: Light wins on the second ply */
const LIGHT_WINS = { setup: { dark: [10], light: [18], turn: 0 } };
/** Dark takes Light's last man at once: 14x23 */
const DARK_WINS = { setup: { dark: [14], light: [18], turn: 0 } };
/** A legal opening, ply by ply */
const OPENING = ['11-15', '23-19', '8-11', '22-17', '9-13', '17-14', '10x17', '21x14'];

/** A table with Ada on seat 0 (Dark) and Grace on seat 1 (Light); `o`, Ada's options, sets the rules */
function seated(o, def = DEF) {
  const t = new Table(def);
  t.apply({ t: 'sit', c: 0, name: 'Ada', o }, ADA);
  t.apply({ t: 'sit', c: 1, name: 'Grace' }, GRACE);
  return t;
}

const move = (t, m, pid) => t.apply({ t: 'move', n: t.n, ply: t.moves.length, m }, pid);
/** Plays ids from ply 0, each by whoever sits on the side to move */
const playAll = (t, ids) => { for (const m of ids) assert.ok(move(t, m, t.seats[t.turn]), `${m} at ply ${t.moves.length}`); };

/** A table from `ops`, a snapshot of it after `cut` ops, and the rest of the ops: must give what the ops alone give */
function agreesAtEveryCut(ops, def = DEF) {
  const all = new Table(def);
  for (const [op, pid] of ops) all.apply(op, pid);
  const twin = new Table(def);
  for (const [op, pid] of ops) twin.apply(JSON.parse(JSON.stringify(op)), pid);
  assert.equal(twin.fingerprint(), all.fingerprint(), 'two pages, the same log');
  for (let cut = 0; cut <= ops.length; cut++) {
    const before = new Table(def);
    for (const [op, pid] of ops.slice(0, cut)) before.apply(op, pid);
    const after = new Table(def, JSON.parse(JSON.stringify(before.save())));
    for (const [op, pid] of ops.slice(cut)) after.apply(op, pid);
    assert.equal(after.fingerprint(), all.fingerprint(), `cut at ${cut}`);
    assert.deepEqual(after.save(), all.save(), `cut at ${cut}`);
  }
  return all;
}

describe('the table in a room', () => {
  it('seats: first come, one each, and nobody in two', () => {
    const t = new Table(DEF);
    assert.deepEqual(t.apply({ t: 'sit', c: 0, name: 'Ada' }, ADA), { t: 'sit', c: 0 });
    // Taken, and Ada cannot have the other one too.
    assert.equal(t.apply({ t: 'sit', c: 0, name: 'Grace' }, GRACE), null);
    assert.equal(t.apply({ t: 'sit', c: 1, name: 'Ada' }, ADA), null);
    assert.deepEqual(t.apply({ t: 'sit', c: 1, name: 'Grace' }, GRACE), { t: 'sit', c: 1 });
    assert.deepEqual(t.seats, [ADA, GRACE]);
    assert.deepEqual(t.names, ['Ada', 'Grace']);
    assert.equal(t.seatOf(ED), -1);
    assert.equal(t.apply({ t: 'sit', c: 2 }, ED), null);
    // A name is cleaned up; no name is "Player".
    const u = new Table(DEF);
    u.apply({ t: 'sit', c: 0, name: '  A\u0000da \n' }, ADA);
    u.apply({ t: 'sit', c: 1, name: 5 }, GRACE);
    assert.deepEqual(u.names, ['Ada', 'Player']);
  });

  it('moves: only the side on move, only the next ply, only ids the rules have', () => {
    const t = seated();
    assert.equal(move(t, '23-19', GRACE), null);
    assert.equal(move(t, '11-15', ED), null);
    // An illegal id, or one that is not a move at all, is ignored.
    assert.equal(move(t, '11-16x', ADA), null);
    assert.equal(move(t, '23-19', ADA), null);
    assert.equal(move(t, 'x'.repeat(100), ADA), null);
    assert.equal(t.apply({ t: 'move', n: 1, ply: 0, m: 1115 }, ADA), null);
    assert.equal(t.apply({ t: 'move', n: 1, ply: 0, uci: '11-15' }, ADA), null);
    const what = move(t, '11-15', ADA);
    assert.equal(what.t, 'move');
    assert.equal(what.rec.id, '11-15');
    // The same ply twice (a resend): the second is too late, and takes no ply.
    assert.equal(t.apply({ t: 'move', n: 1, ply: 0, m: '11-15' }, ADA), null);
    assert.equal(t.apply({ t: 'move', n: 1, ply: 0, m: '9-14' }, ADA), null);
    assert.equal(t.apply({ t: 'move', n: 1, ply: 1, m: '23-19' }, ADA), null);
    assert.ok(move(t, '23-19', GRACE));
    assert.deepEqual(t.moves, ['11-15', '23-19']);
    // Rubbish is ignored.
    for (const op of [null, 5, 'move', [], {}, { t: 5 }, { t: 'move', n: 1, ply: 2, m: '8-11; drop' }, { t: 'fly' }, { t: 'toString' }, { t: '__proto__' }]) {
      assert.equal(t.apply(op, ADA), null);
    }
    assert.equal(t.apply({ t: 'move', n: 1, ply: 2, m: '8-11' }, ''), null);
    assert.deepEqual(t.moves, ['11-15', '23-19']);
  });

  it('a game ends by the rules, by resignation, or by a draw both agree to', () => {
    const won = seated(DARK_WINS);
    assert.ok(move(won, '14x23', ADA));
    assert.deepEqual(won.result, { winner: 0, reason: 'captured' });
    assert.equal(won.over, true);
    assert.equal(won.ended, null);
    assert.deepEqual(won.finished, [ADA, GRACE]);
    assert.equal(won.apply({ t: 'resign', n: 1 }, GRACE), null);

    const resigned = seated();
    move(resigned, '11-15', ADA);
    assert.equal(resigned.apply({ t: 'resign', n: 1 }, ED), null);
    assert.equal(resigned.apply({ t: 'resign', n: 2 }, GRACE), null);
    assert.deepEqual(resigned.apply({ t: 'resign', n: 1 }, GRACE), { t: 'resign', c: 1 });
    assert.deepEqual(resigned.result, { winner: 0, reason: 'resign', by: 1 });
    assert.equal(move(resigned, '23-19', GRACE), null);

    const drawn = seated();
    move(drawn, '11-15', ADA);
    // Accepting an offer that was not made, or your own, does nothing.
    assert.equal(drawn.apply({ t: 'accept', n: 1, ply: 1 }, GRACE), null);
    assert.deepEqual(drawn.apply({ t: 'offer', n: 1, ply: 1 }, ADA), { t: 'offer', c: 0 });
    assert.equal(drawn.apply({ t: 'offer', n: 1, ply: 1 }, ADA), null);
    assert.deepEqual(drawn.offer, { by: 0, ply: 1 });
    assert.equal(drawn.apply({ t: 'accept', n: 1, ply: 1 }, ADA), null);
    assert.equal(drawn.apply({ t: 'accept', n: 1, ply: 1 }, ED), null);
    assert.deepEqual(drawn.apply({ t: 'accept', n: 1, ply: 1 }, GRACE), { t: 'accept', c: 1 });
    assert.deepEqual(drawn.result, { winner: null, reason: 'agreed' });

    // An offer lapses with the next move.
    const lapsed = seated();
    lapsed.apply({ t: 'offer', n: 1, ply: 0 }, GRACE);
    move(lapsed, '11-15', ADA);
    assert.equal(lapsed.offer, null);
    assert.equal(lapsed.apply({ t: 'accept', n: 1, ply: 0 }, ADA), null);

    // A game without draws by agreement has no offers.
    const none = seated(undefined, { ...DEF, draws: false });
    assert.equal(none.apply({ t: 'offer', n: 1, ply: 0 }, ADA), null);
  });

  it('the end the controller sees: its match, decided with `ended`, has the table\'s result', () => {
    for (const end of [(t) => t.apply({ t: 'resign', n: 1 }, GRACE), (t) => t.apply({ t: 'stand' }, ADA),
      (t) => { t.apply({ t: 'offer', n: 1, ply: 1 }, GRACE); t.apply({ t: 'accept', n: 1, ply: 1 }, ADA); }]) {
      const t = seated();
      move(t, '11-15', ADA);
      const shown = t.copy();
      end(t);
      assert.equal(shown.over, false);
      shown.decide(t.ended);
      assert.deepEqual(shown.result, t.result);
      assert.deepEqual(t.copy().result, t.result);
      assert.deepEqual(t.copy().ids, t.moves);
    }
  });

  it('the next game: when this one is over or not begun, with sides changed', () => {
    const t = seated();
    move(t, '11-15', ADA);
    assert.equal(t.apply({ t: 'new', n: 1 }, ADA), null);
    t.apply({ t: 'resign', n: 1 }, ADA);
    assert.equal(t.apply({ t: 'new', n: 1 }, ED), null);
    assert.deepEqual(t.apply({ t: 'new', n: 1 }, GRACE), { t: 'new', n: 2 });
    assert.deepEqual(t.seats, [GRACE, ADA]);
    assert.deepEqual(t.moves, []);
    assert.deepEqual(t.history, [{ names: ['Ada', 'Grace'], winner: 1, reason: 'resign', plies: 1 }]);
    // An op for the old game does nothing to the new one.
    assert.equal(t.apply({ t: 'move', n: 1, ply: 0, m: '11-15' }, GRACE), null);
    assert.equal(t.apply({ t: 'new', n: 1 }, GRACE), null);
    assert.equal(t.match.seed, seedOf(2));
    assert.ok(move(t, '11-15', GRACE));
  });

  it('getting up: the seat is free, and a game begun is lost', () => {
    const t = seated();
    assert.equal(t.apply({ t: 'stand' }, ED), null);
    assert.deepEqual(t.apply({ t: 'stand' }, GRACE), { t: 'stand', c: 1, lost: false });
    t.apply({ t: 'sit', c: 1, name: 'Edsger' }, ED);
    move(t, '11-15', ADA);
    assert.deepEqual(t.apply({ t: 'stand' }, ED), { t: 'stand', c: 1, lost: true });
    assert.deepEqual(t.result, { winner: 0, reason: 'resign', by: 1 });
    assert.deepEqual(t.seats, [ADA, null]);
  });

  it('a snapshot, and the ops after it, give the table that the ops alone give', () => {
    agreesAtEveryCut([
      [{ t: 'sit', c: 0, name: 'Ada' }, ADA], [{ t: 'sit', c: 1, name: 'Grace' }, GRACE],
      [{ t: 'move', n: 1, ply: 0, m: '11-15' }, ADA], [{ t: 'offer', n: 1, ply: 1 }, ADA],
      [{ t: 'move', n: 1, ply: 1, m: '23-19' }, GRACE], [{ t: 'resign', n: 1 }, GRACE], [{ t: 'new', n: 1 }, ADA],
      [{ t: 'move', n: 2, ply: 0, m: '9-14' }, GRACE], [{ t: 'move', n: 2, ply: 1, m: '22-18' }, ADA]
    ]);
  });

  it('a snapshot that is not one gives an empty table, and a move that will not play ends the list there', () => {
    assert.deepEqual(new Table(DEF, { n: 'x' }).save(), new Table(DEF).save());
    assert.deepEqual(new Table(DEF, null).save(), new Table(DEF).save());
    const t = new Table(DEF, { n: 3, seats: [ADA, 5], names: ['Ada', 'x'], moves: ['11-15', '11-15', '23-19'], history: [], options: 'big', ended: { winner: 7 } });
    assert.deepEqual(t.seats, [ADA, null]);
    assert.deepEqual(t.moves, ['11-15']);
    assert.deepEqual(t.options, {});
    assert.equal(t.ended, null);
    assert.equal(t.copy().state.key, t.match.state.key);
    assert.equal(t.match.seed, seedOf(3));
  });
});

describe('the rules every page plays by', () => {
  it('the first to sit at an empty table sets them; nobody after', () => {
    const t = new Table(DEF);
    assert.deepEqual(t.apply({ t: 'sit', c: 1, name: 'Ada', o: DARK_WINS }, ADA), { t: 'sit', c: 1, rules: true });
    assert.deepEqual(t.options, DARK_WINS);
    assert.deepEqual(t.match.legal().map((m) => m.id), ['14x23']);
    // Grace has rules of her own: the table's stay.
    assert.deepEqual(t.apply({ t: 'sit', c: 0, name: 'Grace', o: LIGHT_WINS }, GRACE), { t: 'sit', c: 0 });
    assert.deepEqual(t.options, DARK_WINS);
    // Both get up before a move: the table is empty again, and the next one to sit sets them.
    t.apply({ t: 'stand' }, ADA);
    t.apply({ t: 'stand' }, GRACE);
    t.apply({ t: 'sit', c: 0, name: 'Ed', o: {} }, ED);
    assert.deepEqual(t.options, {});
    assert.equal(t.match.legal().length, 7);
    // Once a game has begun, a sit at an empty table changes nothing: the moves were played by those rules.
    t.apply({ t: 'sit', c: 1, name: 'Lin' }, LIN);
    move(t, '11-15', ED);
    t.apply({ t: 'stand' }, ED);
    t.apply({ t: 'stand' }, LIN);
    t.apply({ t: 'sit', c: 0, name: 'Mo', o: DARK_WINS }, MO);
    assert.deepEqual(t.options, {});
    assert.deepEqual(t.moves, ['11-15']);
  });

  it('only plain JSON that the rules take', () => {
    const check = (o) => o?.bad ? null : o;
    const def = { ...DEF, checkOptions: check };
    for (const o of [5, 'x', null, [1], { f: () => 1 }, { x: Infinity }, { x: NaN }, { d: new Date(0) }, { big: 'x'.repeat(5000) },
      { bad: true }, { setup: { dark: 5 } }, JSON.parse('{"__proto__":{"evil":1}}')]) {
      const t = new Table(def);
      assert.deepEqual(t.apply({ t: 'sit', c: 0, name: 'Ada', o }, ADA), { t: 'sit', c: 0 }, JSON.stringify(o));
      assert.deepEqual(t.options, {});
    }
    // A copy: changing the op afterwards changes nothing.
    const o = { setup: { dark: [14], light: [18], turn: 0 } };
    const t = new Table(def);
    t.apply({ t: 'sit', c: 0, name: 'Ada', o }, ADA);
    o.setup.dark.push(1);
    assert.deepEqual(t.options, DARK_WINS);
    assert.equal(plain({ a: [1, 'b', null, { c: true }] }).a[3].c, true);
    assert.equal(plain(new Map()), undefined);
  });

  it('`new` may change them for the next game, and the snapshot carries them', () => {
    const t = seated(DARK_WINS);
    move(t, '14x23', ADA);
    // Rubbish in `o` keeps the rules as they were.
    t.apply({ t: 'new', n: 1, o: { f: 'x'.repeat(3000) } }, ADA);
    assert.equal(t.n, 2);
    assert.deepEqual(t.options, DARK_WINS);
    // Grace (seat 0 now) plays 14x23 and wins; she starts game 3 with the usual rules.
    move(t, '14x23', GRACE);
    t.apply({ t: 'new', n: 2, o: {} }, GRACE);
    assert.deepEqual(t.history.map((h) => [h.names[h.winner], h.reason]), [['Ada', 'captured'], ['Grace', 'captured']]);
    assert.deepEqual(t.options, {});
    playAll(t, OPENING.slice(0, 3));
    const copy = new Table(DEF, JSON.parse(JSON.stringify(t.save())));
    assert.deepEqual(copy.options, {});
    assert.equal(copy.fingerprint(), t.fingerprint());
    const custom = new Table(DEF, JSON.parse(JSON.stringify(seated(LIGHT_WINS).save())));
    assert.deepEqual(custom.options, LIGHT_WINS);
    assert.deepEqual(custom.copy().legal().map((m) => m.id), ['10-15', '10-14']);
  });
});

describe('taking turns: the line', () => {
  /** Ada on seat 0, Grace on seat 1, and Ed then Lin in line */
  function waiting(o) {
    const t = seated(o);
    t.apply({ t: 'line', name: 'Ed' }, ED);
    t.apply({ t: 'line', name: 'Lin' }, LIN);
    return t;
  }
  const names = (t) => t.line.map((e) => e.name);

  it('getting in line: once, in order, and not from a seat', () => {
    const t = seated();
    assert.deepEqual(t.apply({ t: 'line', name: 'Ed' }, ED), { t: 'line', pid: ED, place: 0 });
    assert.equal(t.apply({ t: 'line', name: 'Ed again' }, ED), null);
    assert.equal(t.apply({ t: 'line', name: 'Ada' }, ADA), null);
    assert.deepEqual(t.apply({ t: 'line', name: 'Lin' }, LIN), { t: 'line', pid: LIN, place: 1 });
    assert.deepEqual(names(t), ['Ed', 'Lin']);
    assert.equal(t.placeOf(LIN), 1);
    assert.deepEqual(t.apply({ t: 'unline' }, ED), { t: 'unline', pid: ED });
    assert.equal(t.apply({ t: 'unline' }, ED), null);
    assert.deepEqual(names(t), ['Lin']);
  });

  it('the line is not longer than LINE_MAX', () => {
    const t = seated();
    for (let i = 0; i < LINE_MAX + 3; i++) t.apply({ t: 'line', name: `P${i}` }, `player-${i}`);
    assert.equal(t.line.length, LINE_MAX);
  });

  it('a free seat goes to the first in line, at once, and only to them', () => {
    const t = waiting();
    // Grace gets up before a move: Ed sits down in her place, and the game is still to play.
    assert.deepEqual(t.apply({ t: 'stand' }, GRACE), { t: 'stand', c: 1, lost: false, filled: [{ c: 1, pid: ED }] });
    assert.deepEqual(t.seats, [ADA, ED]);
    assert.deepEqual(names(t), ['Lin']);
    // Getting in line with a seat free is sitting down.
    const empty = new Table(DEF);
    empty.apply({ t: 'sit', c: 0, name: 'Ada' }, ADA);
    assert.deepEqual(empty.apply({ t: 'line', name: 'Ed' }, ED), { t: 'line', pid: ED, place: 0, filled: [{ c: 1, pid: ED }] });
    assert.deepEqual(empty.line, []);
    // A seat does not go to somebody behind the first in line (as when a sit and a stand cross).
    const t2 = seated();
    t2.apply({ t: 'line', name: 'Ed' }, ED);
    t2.seats[1] = null;
    assert.equal(t2.apply({ t: 'sit', c: 1, name: 'Mo' }, MO), null);
    assert.deepEqual(t2.apply({ t: 'sit', c: 1, name: 'Ed' }, ED), { t: 'sit', c: 1 });
    assert.deepEqual(t2.line, []);
  });

  it('the next game: the winner stays and changes sides, the loser goes to the back, the first in line comes in', () => {
    const t = waiting(LIGHT_WINS);
    move(t, '10-15', ADA);
    t.apply({ t: 'resign', n: 1 }, GRACE);
    assert.equal(t.leaving(), 1);
    // Somebody further back cannot start it; the first in line can.
    assert.equal(t.apply({ t: 'new', n: 1 }, LIN), null);
    assert.deepEqual(t.apply({ t: 'new', n: 1 }, ED), { t: 'new', n: 2, out: { c: 1, pid: GRACE, name: 'Grace' } });
    assert.deepEqual(t.seats, [ED, ADA]);
    assert.deepEqual(t.names, ['Ed', 'Ada']);
    assert.deepEqual(names(t), ['Lin', 'Grace']);
    assert.deepEqual(t.since, [2, 1]);
    // Ada (Light now) wins by the rules: Lin comes in for Ed, and Ada stays, changing sides again.
    playAll(t, ['10-15', '18x11']);
    assert.deepEqual(t.result, { winner: 1, reason: 'captured' });
    assert.equal(t.leaving(), 0);
    t.apply({ t: 'new', n: 2 }, ADA);
    assert.deepEqual(t.seats, [ADA, LIN]);
    assert.deepEqual(names(t), ['Grace', 'Ed']);
  });

  it('after a draw the one who has sat longer goes; sat down together, seat 0', () => {
    const t = waiting();
    move(t, '11-15', ADA);
    t.apply({ t: 'offer', n: 1, ply: 1 }, GRACE);
    t.apply({ t: 'accept', n: 1, ply: 1 }, ADA);
    // Both sat down for game 1: seat 0 (Ada) goes.
    assert.equal(t.leaving(), 0);
    t.apply({ t: 'new', n: 1 }, GRACE);
    assert.deepEqual(t.seats, [GRACE, ED]);
    assert.deepEqual(t.since, [1, 2]);
    // Another draw: Grace has sat since game 1, Ed since game 2, so Grace goes, though she has seat 0 again.
    move(t, '11-15', GRACE);
    t.apply({ t: 'offer', n: 2, ply: 1 }, ED);
    t.apply({ t: 'accept', n: 2, ply: 1 }, GRACE);
    assert.equal(t.leaving(), 0);
    t.apply({ t: 'new', n: 2 }, ED);
    // Ed stays and changes sides; Lin takes the other one.
    assert.deepEqual(t.seats, [ED, LIN]);
    assert.deepEqual(names(t), ['Ada', 'Grace']);
  });

  it('nobody waiting, or a game without moves: the two play on, as before there was a line', () => {
    const t = seated();
    move(t, '11-15', ADA);
    t.apply({ t: 'resign', n: 1 }, ADA);
    assert.equal(t.leaving(), -1);
    t.apply({ t: 'new', n: 1 }, ADA);
    assert.deepEqual(t.seats, [GRACE, ADA]);
    const fresh = waiting();
    assert.deepEqual(fresh.apply({ t: 'new', n: 1 }, ADA), { t: 'new', n: 2 });
    assert.deepEqual(fresh.seats, [GRACE, ADA]);
    assert.deepEqual(names(fresh), ['Ed', 'Lin']);
  });

  it("a loser who already got up is not sent out again: the seat is the newcomer's", () => {
    const t = waiting();
    move(t, '11-15', ADA);
    // Grace gives up her seat in a game begun: she loses it, and Ed takes the seat.
    assert.deepEqual(t.apply({ t: 'stand' }, GRACE), { t: 'stand', c: 1, lost: true, filled: [{ c: 1, pid: ED }] });
    assert.equal(t.leaving(), -1);
    t.apply({ t: 'new', n: 1 }, ED);
    assert.deepEqual(t.seats, [ED, ADA]);
    // Grace is not put in line: she got up.
    assert.deepEqual(names(t), ['Lin']);
  });

  it('skipping somebody who is not there: only while somebody waits, by the other player or the line', () => {
    const t = seated();
    assert.equal(t.apply({ t: 'skip', n: 1, c: 1 }, ADA), null);
    t.apply({ t: 'line', name: 'Ed' }, ED);
    t.apply({ t: 'line', name: 'Lin' }, LIN);
    assert.equal(t.apply({ t: 'skip', n: 1, c: 1 }, GRACE), null);
    assert.equal(t.apply({ t: 'skip', n: 1, c: 1 }, MO), null);
    assert.equal(t.apply({ t: 'skip', n: 2, c: 1 }, ADA), null);
    // Before a move: Grace goes, not into the line, and Ed sits down for the same game.
    assert.deepEqual(t.apply({ t: 'skip', n: 1, c: 1 }, LIN), { t: 'skip', c: 1, pid: GRACE, name: 'Grace', lost: false, filled: [{ c: 1, pid: ED }] });
    assert.deepEqual(t.seats, [ADA, ED]);
    assert.deepEqual(names(t), ['Lin']);
    assert.equal(t.over, false);
    // In a game begun, it counts as a loss for the one who is gone.
    move(t, '11-15', ADA);
    assert.deepEqual(t.apply({ t: 'skip', n: 1, c: 1 }, ADA), { t: 'skip', c: 1, pid: ED, name: 'Ed', lost: true, filled: [{ c: 1, pid: LIN }] });
    assert.deepEqual(t.result, { winner: 0, reason: 'resign', by: 1 });
    t.apply({ t: 'new', n: 1 }, LIN);
    assert.deepEqual(t.seats, [LIN, ADA]);
    assert.deepEqual(t.line, []);
  });

  it('a line that names a seated player, or somebody twice, is cleaned up', () => {
    const base = { n: 4, seats: [ADA, GRACE], names: ['Ada', 'Grace'], moves: ['11-15'], ended: { winner: 0, reason: 'resign', by: 1 }, offer: null, history: [] };
    const t = new Table(DEF, base);
    assert.deepEqual(t.line, []);
    assert.deepEqual(t.since, [4, 4]);
    assert.deepEqual(t.finished, [ADA, GRACE]);
    t.apply({ t: 'new', n: 4 }, ADA);
    assert.deepEqual(t.seats, [GRACE, ADA]);
    const odd = new Table(DEF, { ...base, line: [{ pid: ADA, name: 'Ada' }, { pid: ED, name: 'Ed' }, { pid: ED, name: 'Ed' }, { pid: 5 }] });
    assert.deepEqual(odd.line, [{ pid: ED, name: 'Ed' }]);
  });

  it('pages that see the same log, duplicates and all, agree; and a snapshot anywhere changes nothing', () => {
    const all = agreesAtEveryCut([
      [{ t: 'sit', c: 0, name: 'Ada' }, ADA], [{ t: 'sit', c: 1, name: 'Grace' }, GRACE],
      [{ t: 'line', name: 'Ed' }, ED], [{ t: 'line', name: 'Ed' }, ED], [{ t: 'line', name: 'Lin' }, LIN],
      [{ t: 'move', n: 1, ply: 0, m: '11-15' }, ADA], [{ t: 'move', n: 1, ply: 0, m: '11-15' }, ADA],
      [{ t: 'move', n: 1, ply: 1, m: '23-19' }, GRACE], [{ t: 'move', n: 1, ply: 1, m: '23-19' }, GRACE],
      [{ t: 'resign', n: 1 }, GRACE], [{ t: 'resign', n: 1 }, GRACE], [{ t: 'new', n: 1 }, ADA], [{ t: 'new', n: 1 }, ED], [{ t: 'new', n: 1 }, ADA],
      [{ t: 'line', name: 'Mo' }, MO], [{ t: 'unline' }, LIN], [{ t: 'skip', n: 2, c: 0 }, ADA],
      [{ t: 'move', n: 2, ply: 0, m: '9-14' }, GRACE], [{ t: 'offer', n: 2, ply: 1 }, ADA], [{ t: 'offer', n: 2, ply: 1 }, ADA],
      [{ t: 'accept', n: 2, ply: 1 }, GRACE], [{ t: 'accept', n: 2, ply: 1 }, GRACE],
      [{ t: 'line', name: 'Lin' }, LIN], [{ t: 'new', n: 2 }, MO], [{ t: 'new', n: 2 }, MO]
    ]);
    assert.equal(all.n, 3);
    assert.equal(all.history.length, 2);
  });
});

describe("the game's own ops (def.ops)", () => {
  /** A made-up game on Checkers' rules: a forced move by op, a note kept in `data`, and a decided score */
  const GAME = {
    ...DEF,
    ops: {
      // The side on move plays its only move: `table.play`
      forced(t, op, pid) {
        if (t.seatOf(pid) !== t.turn || op.ply !== t.moves.length) return null;
        const legal = t.match.legal();
        return legal.length === 1 && t.play(legal[0].id) ? { id: legal[0].id } : null;
      },
      // A player's note: `table.data`, once per ply
      note(t, op, pid) {
        const c = t.seatOf(pid);
        if (c === -1 || typeof op.text !== 'string' || op.ply !== t.moves.length) return null;
        t.data.notes ??= [];
        if (t.data.notes.some((x) => x.ply === op.ply && x.c === c)) return null;
        t.data.notes.push({ c, ply: op.ply, text: op.text.slice(0, 20) });
        return true;
      },
      // Both players agree on a score: `table.decide`
      score(t, op, pid) {
        const c = t.seatOf(pid);
        if (c === -1 || !Array.isArray(op.score)) return null;
        const s = (t.data.score ??= {});
        if (s.n !== t.n) { s.n = t.n; s.by = []; }
        s[c] = op.score.join(':');
        if (!s.by.includes(c)) s.by.push(c);
        if (s.by.length < 2 || s[0] !== s[1]) return { agreed: false };
        return t.decide({ winner: op.score[0] > op.score[1] ? 0 : 1, reason: 'score', score: op.score }) ? { agreed: true } : null;
      },
      boom() { throw new Error('a bug in a handler'); },
      // A game op cannot take a built-in's name
      move() { return true; }
    }
  };

  it("validates and applies an op of its own type; anything else is ignored", () => {
    const t = seated(undefined, GAME);
    assert.equal(t.apply({ t: 'note', n: 1, ply: 0, text: 'hi' }, ED), null);
    assert.deepEqual(t.apply({ t: 'note', n: 1, ply: 0, text: 'hi' }, ADA), { t: 'note' });
    assert.equal(t.apply({ t: 'note', n: 1, ply: 0, text: 'again' }, ADA), null);
    assert.equal(t.apply({ t: 'note', n: 2, ply: 0, text: 'old' }, GRACE), null);
    assert.equal(t.apply({ t: 'note', ply: 0, text: 'no n' }, GRACE), null);
    assert.deepEqual(t.data, { notes: [{ c: 0, ply: 0, text: 'hi' }] });
    assert.equal(t.apply({ t: 'boom', n: 1 }, ADA), null);
    assert.equal(t.apply({ t: 'unknown', n: 1 }, ADA), null);
    assert.equal(t.apply({ t: 'hasOwnProperty', n: 1 }, ADA), null);
    // `move` is still the table's: a move op without an id is not a move.
    assert.equal(t.apply({ t: 'move', n: 1, ply: 0 }, ADA), null);
    assert.deepEqual(t.moves, []);
    // Without `ops`, a game has none.
    assert.equal(seated().apply({ t: 'note', n: 1, ply: 0, text: 'hi' }, ADA), null);
  });

  it('plays a move of the rules through the table, once, which the controller follows like any', () => {
    const t = seated(DARK_WINS, GAME);
    assert.equal(t.apply({ t: 'forced', n: 1, ply: 0 }, GRACE), null);
    assert.deepEqual(t.apply({ t: 'forced', n: 1, ply: 0 }, ADA), { t: 'forced', id: '14x23' });
    assert.equal(t.apply({ t: 'forced', n: 1, ply: 0 }, ADA), null);
    assert.deepEqual(t.moves, ['14x23']);
    assert.deepEqual(t.result, { winner: 0, reason: 'captured' });
    assert.deepEqual(t.finished, [ADA, GRACE]);
    assert.deepEqual(t.copy().ids, ['14x23']);
    // Nothing plays on a game that is over.
    assert.equal(t.play('14x23'), null);
  });

  it('ends a game outside the rules, as every page sees it', () => {
    const t = seated(undefined, GAME);
    move(t, '11-15', ADA);
    const shown = t.copy();
    assert.deepEqual(t.apply({ t: 'score', n: 1, score: [3, 1] }, ADA), { t: 'score', agreed: false });
    assert.deepEqual(t.apply({ t: 'score', n: 1, score: [2, 1] }, GRACE), { t: 'score', agreed: false });
    assert.equal(t.over, false);
    assert.deepEqual(t.apply({ t: 'score', n: 1, score: [2, 1] }, ADA), { t: 'score', agreed: true });
    assert.deepEqual(t.result, { winner: 0, reason: 'score', score: [2, 1] });
    assert.deepEqual(t.ended, t.result);
    shown.decide(t.ended);
    assert.deepEqual(shown.result, t.result);
    // A result that is not one is refused.
    const u = seated(undefined, GAME);
    assert.equal(u.decide({ winner: 2, reason: 'x' }), false);
    assert.equal(u.decide({ winner: 0 }), false);
    assert.equal(u.decide({ winner: null, reason: 'x', f: () => 1 }), false);
    assert.equal(u.over, false);
  });

  it("the game's data and end go into the snapshot and the fingerprint", () => {
    const ops = [
      [{ t: 'sit', c: 0, name: 'Ada', o: LIGHT_WINS }, ADA], [{ t: 'sit', c: 1, name: 'Grace', o: DARK_WINS }, GRACE],
      [{ t: 'note', n: 1, ply: 0, text: 'good luck' }, GRACE], [{ t: 'note', n: 1, ply: 0, text: 'good luck' }, GRACE],
      [{ t: 'move', n: 1, ply: 0, m: '10-14' }, ADA], [{ t: 'forced', n: 1, ply: 1 }, GRACE], [{ t: 'forced', n: 1, ply: 1 }, GRACE],
      [{ t: 'new', n: 1 }, GRACE], [{ t: 'move', n: 2, ply: 0, m: '10-15' }, GRACE],
      [{ t: 'score', n: 2, score: [0, 5] }, ADA], [{ t: 'score', n: 2, score: [0, 5] }, GRACE], [{ t: 'score', n: 2, score: [0, 5] }, GRACE],
      [{ t: 'line', name: 'Ed' }, ED], [{ t: 'new', n: 2, o: {} }, ADA], [{ t: 'move', n: 3, ply: 0, m: '11-15' }, ADA],
      [{ t: 'note', n: 3, ply: 1, text: 'hm' }, ED], [{ t: 'note', n: 3, ply: 1, text: 'from the line' }, GRACE]
    ];
    const all = agreesAtEveryCut(ops, GAME);
    assert.equal(all.n, 3);
    assert.deepEqual(all.history.map((h) => [h.winner, h.reason]), [[1, 'captured'], [1, 'score']]);
    // Ada won game 2 (the score): she stays, changing sides; Grace goes to the back of the line, and Ed comes in.
    assert.deepEqual(all.seats, [ADA, ED]);
    assert.deepEqual(all.line, [{ pid: GRACE, name: 'Grace' }]);
    assert.deepEqual(all.moves, ['11-15']);
    assert.deepEqual(all.options, {});
    assert.equal(all.data.notes.length, 2);
    // A different note is a different table.
    const other = new Table(GAME);
    for (const [op, pid] of ops) other.apply(op.t === 'note' && op.n === 3 ? { ...op, text: 'hmm' } : op, pid);
    assert.notEqual(other.fingerprint(), all.fingerprint());
  });
});
