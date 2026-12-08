// Runs every Connect 5 lesson against the real rules, with a fake lesson engine (no board, no coach): every position must be valid,
// every move a lesson asks for or scripts must be legal at that moment, and every glow or arrow must name a point. A lesson that lets
// you choose (several moves) is run once for every choice, so the script after it must work whichever one you pick. Then the threats
// the lessons talk about are checked with src/shape.js: the four-three is a four-three, the VCF's fours are fours, and so on.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Match } from '@board/shared/game/match.js';
import rules, { pointOf, nameOf } from '../src/rules.js';
import { threatAt } from '../src/shape.js';
import { TRACKS } from '../src/lessons/index.js';

const isPoint = (p) => p !== null && typeof p === 'object' && typeof p.name === 'string' && Number.isInteger(p.at) && p.at >= 0;

/**
 * A fake L. `choices` picks the alternative at each choice point in order (default 0: the first listed move); `seen` records how
 * many alternatives each choice point had; `log` gets every position and move, for the threat checks.
 */
function fakeLesson(id, choices = [], seen = [], log = []) {
  const where = () => `${id}${L.match ? ` (ply ${L.match.ply})` : ''}`;
  const playId = (moveId, what) => {
    assert.ok(L.match, `${where()}: ${what} ${moveId} before any setup`);
    assert.ok(!L.match.over, `${where()}: ${what} ${moveId} after the game ended`);
    assert.ok(L.match.find(moveId), `${where()}: ${what} ${moveId} is illegal`);
    log.push({ what, id: moveId, before: L.match.state });
    return L.match.play(moveId);
  };
  const choose = (n) => {
    const k = seen.length;
    seen.push(n);
    const i = choices[k] ?? 0;
    assert.ok(i < n, `${where()}: choice ${i} of ${n}`);
    return i;
  };
  const L = {
    match: null,
    says: 0,
    asks: 0,
    glows: 0,
    point(name) {
      assert.ok(L.match, `${where()}: point(${name}) before any setup`);
      const p = pointOf(L.match.state.n, name);
      assert.ok(p >= 0, `${where()}: point(${name}) is not a point on ${L.match.state.n}×${L.match.state.n}`);
      return { name, at: p };
    },
    async setup(setup, { options = null } = {}) {
      assert.ok(setup && Array.isArray(setup.black) && Array.isArray(setup.white), `${id}: setup needs black and white lists`);
      assert.ok(setup.turn === 0 || setup.turn === 1, `${id}: setup turn`);
      const opts = options ?? { setup };
      L.match = new Match(rules, { options: opts, seed: 1 }); // rules.create throws on a bad or doubled point
      assert.ok(!L.match.over, `${id}: the set-up position is already over`);
      log.push({ what: 'setup', state: L.match.state });
    },
    async say(text) {
      assert.ok(typeof text === 'string' || (Array.isArray(text) && text.every((t) => typeof t === 'string')), `${where()}: say text`);
      L.says++;
    },
    glow(points) {
      assert.ok(Array.isArray(points) && points.length > 0, `${where()}: glow needs a list of points`);
      for (const p of points) assert.ok(isPoint(p), `${where()}: glow point ${JSON.stringify(p)} is not L.point(name)`);
      L.glows++;
    },
    arrow(from, to) {
      assert.ok(isPoint(from) && isPoint(to), `${where()}: arrow ${JSON.stringify(from)} → ${JSON.stringify(to)} needs L.point(name)`);
    },
    unmark() {},
    async ask({ moves = null, any = false } = {}) {
      L.asks++;
      assert.ok(L.match && !L.match.over, `${where()}: ask with no game to play`);
      assert.ok(!any, `${where()}: ask any: list the moves (and glow them), so the lessons walker finds them`);
      assert.ok(Array.isArray(moves) && moves.length > 0, `${where()}: ask needs moves`);
      for (const m of moves) assert.ok(L.match.find(m), `${where()}: asks for ${m}, which is illegal`);
      const id = moves.length > 1 ? moves[choose(moves.length)] : moves[0];
      return playId(id, 'ask');
    },
    async bot(id) { assert.ok(typeof id === 'string', `${where()}: bot needs a move id (got ${id})`); playId(id, 'bot'); },
    async play(ids) { for (const id of ids) playId(id, 'play'); },
    async quiz(question, options, right) {
      assert.ok(typeof question === 'string' && Array.isArray(options) && options.length >= 2, `${where()}: quiz`);
      assert.ok(Number.isInteger(right) && right >= 0 && right < options.length, `${where()}: quiz answer index`);
    },
    check(fn) {
      if (typeof fn === 'function') assert.ok(fn(L.match), `${where()}: check failed`);
    }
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

test('four tracks, 4/5/5/4 lessons, unique ids', () => {
  assert.equal(TRACKS.length, 4);
  assert.deepEqual(TRACKS.map((t) => t.id), ['basics', 'beginner', 'intermediate', 'advanced']);
  assert.deepEqual(TRACKS.map((t) => t.lessons.length), [4, 5, 5, 4]);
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

/** The moves a lesson makes (its first run), each with the position before it */
async function movesOf(id) {
  const [{ log }] = await runAllChoices(byId[id]);
  return log.filter((e) => e.what !== 'setup');
}
const threatOf = (e) => threatAt(e.before, e.before.b && pointOf(e.before.n, e.id), e.before.stone);

test('the shapes the lessons name are what they say', async () => {
  // basics: the fives and blocks
  const five = await movesOf('b-five');
  assert.equal(threatOf(five[0]), 'five');
  assert.equal(threatOf(five[1]), 'five');
  const block = await movesOf('b-blocking');
  for (const e of block.slice(0, 2)) assert.equal(threatAt(e.before, pointOf(e.before.n, e.id), e.before.stone ^ 1), 'five', `${e.id} blocks a five`);
  const full = await movesOf('b-full');
  assert.equal(full.length, 1);
  // beginner
  const threes = await movesOf('g-threes');
  assert.equal(threatOf(threes[0]), 'open3');
  const b3 = await movesOf('g-block3');
  assert.equal(threatAt(b3[0].before, pointOf(15, b3[0].id), 1), 'open4', 'the block stops an open four');
  const four = await movesOf('g-four');
  assert.equal(threatOf(four[0]), 'four');
  assert.equal(threatOf(four[2]), 'four', 'White\'s four');
  // intermediate
  const f3 = await movesOf('i-four3');
  assert.equal(threatOf(f3[0]), 'four3');
  const t3 = await movesOf('i-three3');
  assert.equal(threatOf(t3[0]), 'double3');
  const v = await movesOf('i-vcf');
  assert.deepEqual(v.slice(0, 5).map((e) => [e.id, e.what === 'ask' ? threatOf(e) : null]), [['H8', 'four'], ['J8', null], ['H7', 'four3'], ['H6', null], ['J7', 'open4']]);
  const d4 = await movesOf('i-defend4');
  assert.equal(threatOf(d4[0]), 'four');
  assert.equal(threatAt(d4[0].before, pointOf(15, 'F10'), 1), 'open4', 'F10 was White\'s open-four point');
  const tempo = await movesOf('i-tempo');
  assert.equal(threatOf(tempo[0]), 'open3');
  // advanced
  const vct = await movesOf('a-vct');
  assert.deepEqual(vct.slice(0, 3).map((e) => [e.id, e.what === 'ask' ? threatOf(e) : null]), [['G10', 'open3'], ['H9', null], ['G9', 'double3']]);
  const renju = await movesOf('a-renju');
  assert.equal(threatOf(renju[0]), 'four3');
});

test('every lesson that ends in a win ends with five in a row', async () => {
  for (const lesson of all) {
    for (const { L } of await runAllChoices(lesson)) {
      const m = L.match;
      if (m.over) assert.ok(['five', 'full'].includes(m.result.reason), `${lesson.id}: ${m.result.reason}`);
    }
  }
  const [{ L }] = await runAllChoices(byId['b-full']);
  assert.equal(L.match.result.reason, 'full');
  assert.equal(L.match.result.winner, null);
  assert.equal(nameOf(9, L.match.state.last), 'E5');
});
