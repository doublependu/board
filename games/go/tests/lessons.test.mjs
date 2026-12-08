// Runs every Go lesson against the real rules, with a fake lesson engine (no board, no coach): every position must be valid, every
// move a lesson asks for or scripts must be legal at that moment, and every glow or arrow must name a point. A lesson that lets you
// choose (several moves) is run once for every choice, so the script after it must work whichever one you pick. While a lesson waits
// for a move, the glowing points must be exactly the moves it accepts (what the lessons walker plays), and a move with no point (Pass,
// Done) asks with nothing glowing. Then what the lessons claim is checked: the captures, the ladder, the net, the race, the count.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Match } from '@board/shared/game/match.js';
import rules from '../src/rules.js';
import { parsePoint, nameOf } from '../src/board.js';
import { TRACKS } from '../src/lessons/index.js';

const isPoint = (p, n) => Number.isInteger(p) && p >= 0 && p < n * n;

/**
 * A fake L. `choices` picks the alternative at each choice point in order (default 0: the first listed move); `seen` records how
 * many alternatives each choice point had; `log` gets every position and move.
 */
function fakeLesson(id, choices = [], seen = [], log = []) {
  const where = () => `${id}${L.match ? ` (ply ${L.match.ply})` : ''}`;
  const playId = (moveId, what) => {
    assert.ok(L.match, `${where()}: ${what} ${moveId} before any setup`);
    assert.ok(!L.match.over, `${where()}: ${what} ${moveId} after the game ended`);
    assert.ok(L.match.find(moveId), `${where()}: ${what} ${moveId} is illegal`);
    const rec = L.match.play(moveId);
    log.push({ what, id: moveId, rec });
    return rec;
  };
  const choose = (n) => {
    const k = seen.length;
    seen.push(n);
    const i = choices[k] ?? 0;
    assert.ok(i < n, `${where()}: choice ${i} of ${n}`);
    return i;
  };
  const L = {
    match: null, says: 0, asks: 0, glowing: null,
    point(name) {
      assert.ok(L.match, `${where()}: point(${name}) before any setup`);
      const p = parsePoint(name, L.match.state.n);
      assert.ok(isPoint(p, L.match.state.n), `${where()}: point(${name}) is not a point on ${L.match.state.n}×${L.match.state.n}`);
      return p;
    },
    async setup(setup, { options = null } = {}) {
      assert.ok(setup && Array.isArray(setup.black) && Array.isArray(setup.white), `${id}: setup needs black and white lists`);
      assert.ok(setup.turn === 0 || setup.turn === 1, `${id}: setup turn`);
      assert.ok(options?.size === setup.size && options?.setup === setup, `${id}: options name the size and the setup (the settings mustn't change a lesson)`);
      L.match = new Match(rules, { options, seed: 1 }); // rules.create throws on a bad or doubled point, or a chain with no liberty
      assert.ok(!L.match.over, `${id}: the set-up position is already over`);
      L.glowing = null;
      log.push({ what: 'setup', state: L.match.state });
    },
    async say(text) {
      assert.ok(typeof text === 'string' || (Array.isArray(text) && text.every((t) => typeof t === 'string')), `${where()}: say text`);
      L.says++;
    },
    glow(points) {
      assert.ok(Array.isArray(points) && points.length > 0, `${where()}: glow needs a list of points`);
      for (const p of points) assert.ok(isPoint(p, L.match.state.n), `${where()}: glow point ${p}`);
      L.glowing = points.slice();
    },
    arrow(from, to) { assert.ok(isPoint(from, L.match.state.n) && isPoint(to, L.match.state.n), `${where()}: arrow ${from} → ${to}`); },
    unmark() { L.glowing = null; },
    async ask({ moves = null, any = false } = {}) {
      L.asks++;
      assert.ok(L.match && !L.match.over, `${where()}: ask with no game to play`);
      assert.ok(!any, `${where()}: ask any: list the moves (and glow them), so the lessons walker finds them`);
      assert.ok(Array.isArray(moves) && moves.length > 0, `${where()}: ask needs moves`);
      for (const m of moves) assert.ok(L.match.find(m), `${where()}: asks for ${m}, which is illegal`);
      // the walker's view: the glowing points are the moves asked for
      const at = moves.map((m) => L.match.find(m).at).filter((p) => p !== undefined);
      if (at.length) assert.deepEqual([...(L.glowing ?? [])].sort((a, b) => a - b), at.sort((a, b) => a - b), `${where()}: the glow (${(L.glowing ?? []).map((p) => nameOf(p, L.match.state.n))}) is the moves asked for (${moves})`);
      else assert.equal(L.glowing, null, `${where()}: nothing glows when asking for ${moves}`);
      const id = moves.length > 1 ? moves[choose(moves.length)] : moves[0];
      return playId(id, 'ask');
    },
    async bot(id) { assert.ok(typeof id === 'string', `${where()}: bot needs a move id (got ${id})`); playId(id, 'bot'); },
    async play(ids) { for (const id of ids) playId(id, 'play'); },
    async quiz(question, options, right, explain = []) {
      assert.ok(typeof question === 'string' && Array.isArray(options) && options.length >= 2, `${where()}: quiz`);
      assert.ok(Number.isInteger(right) && right >= 0 && right < options.length, `${where()}: quiz answer index`);
      assert.ok(explain.length <= options.length, `${where()}: quiz explanations`);
    },
    check(fn) { if (typeof fn === 'function') assert.ok(fn(L.match), `${where()}: check failed`); }
  };
  return L;
}

/** Every combination of choices, depth first */
async function runAllChoices(lesson) {
  const pending = [[]];
  const runs = [];
  while (pending.length) {
    const choices = pending.pop();
    const seen = [], log = [];
    const L = fakeLesson(lesson.id, choices, seen, log);
    await lesson.run(L);
    runs.push({ L, log });
    for (let k = choices.length; k < seen.length; k++) {
      for (let i = 1; i < seen[k]; i++) pending.push([...choices, ...Array(k - choices.length).fill(0), i]);
    }
    assert.ok(runs.length < 500, `${lesson.id}: too many branches`);
  }
  return runs;
}

const all = TRACKS.flatMap((t) => t.lessons);
const byId = Object.fromEntries(all.map((l) => [l.id, l]));

test('four tracks, 6/5/5/5 lessons, unique ids', () => {
  assert.deepEqual(TRACKS.map((t) => t.id), ['basics', 'beginner', 'intermediate', 'advanced']);
  assert.deepEqual(TRACKS.map((t) => t.lessons.length), [6, 5, 5, 5]);
  assert.deepEqual(TRACKS.map((t) => t.practice), [2, 4, 6, 8]);
  const ids = all.map((l) => l.id);
  assert.equal(new Set(ids).size, ids.length, 'lesson ids are unique');
  for (const l of all) {
    assert.match(l.id, /^[a-z0-9]+(-[a-z0-9]+)*$/, `${l.id} is short kebab-case`);
    assert.ok(typeof l.title === 'string' && l.title.length > 0 && typeof l.run === 'function');
  }
});

for (const lesson of all) {
  test(`lesson ${lesson.id} plays through, every choice`, async () => {
    const runs = await runAllChoices(lesson);
    for (const { L } of runs) {
      assert.ok(L.says > 0, `${lesson.id}: Pip says something`);
      assert.ok(L.asks > 0, `${lesson.id}: asks for at least one move`);
    }
  });
}

/** The moves of a lesson's first run */
async function movesOf(id) {
  const [{ log, L }] = await runAllChoices(byId[id]);
  return { moves: log.filter((e) => e.what !== 'setup'), L };
}
const named = (moves, n) => moves.map((e) => [e.id, e.rec.captured.length]);

test('the captures the lessons talk about take what they say', async () => {
  const { moves: ladder } = await movesOf('g-ladder');
  assert.deepEqual(ladder.at(-1).id, 'J9');
  assert.equal(ladder.at(-1).rec.captured.length, 8, 'the ladder takes the whole chain at the edge');
  // every white move in the ladder leaves it two liberties, every black one ataris (the rules say atari)
  for (const e of ladder.slice(0, -1)) if (e.rec.color === 1) assert.ok(e.rec.atari.length, `${e.id} is an atari`);
  const { moves: net } = await movesOf('g-net');
  assert.deepEqual(named(net), [['F6', 0], ['E6', 0], ['E7', 0], ['F5', 0], ['G5', 3]]);
  const { moves: race } = await movesOf('a-races');
  assert.deepEqual(named(race), [['B2', 0], ['E2', 0], ['B1', 3]]);
  const { moves: snap } = await movesOf('a-tesuji');
  assert.deepEqual(named(snap), [['D1', 0], ['E1', 1], ['D1', 5]]);
  const { moves: ko } = await movesOf('i-ko-fight');
  assert.deepEqual(named(ko).filter(([, k]) => k), [['F5', 1], ['E5', 1], ['F5', 1]]);
  const { moves: kill } = await movesOf('i-killing');
  assert.equal(kill.find((e) => e.id === 'E1').rec.captured.length, 8);
});

test('the games the lessons finish end the way Pip says', async () => {
  const { L: cg } = await movesOf('b-capture-go');
  assert.ok(cg.match.over && cg.match.result.winner === 0 && cg.match.result.reason === 'capture');
  const { L: pass } = await movesOf('b-passing');
  assert.equal(pass.match.result.winner, 0);
  assert.deepEqual(pass.match.result.score, { black: 15, white: 10, komi: 0.5 });
  for (const { L } of await runAllChoices(byId['b-counting'])) {
    assert.deepEqual(L.match.result.score, { black: 28, white: 21, komi: 0.5 });
    assert.deepEqual(L.match.state.dead.map((p) => nameOf(p, 7)), ['A6']);
  }
});
