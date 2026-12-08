// Runs every checkers lesson against the real rules, with a fake lesson engine (no board, no coach): every position must be
// valid, every move a lesson asks for or scripts must be legal at that moment, and every glow or arrow must name a square.
// A lesson that lets you choose (several moves, or any move) is run once for every choice, so the script after it must
// work whichever one you pick.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Match } from '../../../shared/src/game/match.js';
import rules from '../src/rules.js';
import { TRACKS } from '../src/lessons/index.js';

const isPoint = (p) => p !== null && typeof p === 'object' && Number.isInteger(p.sq) && p.sq >= 1 && p.sq <= 32;

/**
 * A fake L. `choices` picks the alternative at each choice point in order (default 0: the first listed move, or the first legal
 * move for `any`); `seen` records how many alternatives each choice point had.
 */
function fakeLesson(id, choices = [], seen = []) {
  const where = () => `${id}${L.match ? ` (ply ${L.match.ply})` : ''}`;
  const playId = (moveId, what) => {
    assert.ok(L.match, `${where()}: ${what} ${moveId} before any setup`);
    assert.ok(!L.match.over, `${where()}: ${what} ${moveId} after the game ended`);
    const legal = L.match.legal().map((m) => m.id);
    assert.ok(legal.includes(moveId), `${where()}: ${what} ${moveId} is illegal; legal: ${legal.join(' ')}`);
    L.match.play(moveId);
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
    point(n) {
      assert.ok(Number.isInteger(n) && n >= 1 && n <= 32, `${where()}: point(${n}) is not a square number`);
      return { sq: n };
    },
    async setup(setup) {
      const all = [...(setup.dark ?? []), ...(setup.light ?? [])];
      for (const n of [...all, ...(setup.kings ?? [])]) assert.ok(Number.isInteger(n) && n >= 1 && n <= 32, `${id}: setup square ${n}`);
      assert.equal(new Set(all).size, all.length, `${id}: setup puts two pieces on one square`);
      for (const n of setup.kings ?? []) assert.ok(all.includes(n), `${id}: king on empty square ${n}`);
      assert.ok(setup.turn === 0 || setup.turn === 1, `${id}: setup turn`);
      L.match = new Match(rules, { options: { setup }, seed: 1 });
      assert.ok(!L.match.over, `${id}: the set-up position is already over`);
    },
    async say(text) {
      assert.ok(typeof text === 'string' || (Array.isArray(text) && text.every((t) => typeof t === 'string')), `${where()}: say text`);
      L.says++;
    },
    glow(points) {
      assert.ok(Array.isArray(points) && points.length > 0, `${where()}: glow needs a list of points`);
      for (const p of points) assert.ok(isPoint(p), `${where()}: glow point ${JSON.stringify(p)} is not L.point(square)`);
      L.glows++;
    },
    arrow(from, to) {
      assert.ok(isPoint(from) && isPoint(to), `${where()}: arrow ${JSON.stringify(from)} → ${JSON.stringify(to)} needs L.point(square)`);
    },
    unmark() {},
    async ask({ moves = null, any = false } = {}) {
      L.asks++;
      assert.ok(L.match && !L.match.over, `${where()}: ask with no game to play`);
      const legal = L.match.legal().map((m) => m.id);
      if (any) {
        const id = legal[choose(legal.length)];
        L.match.play(id);
        return;
      }
      assert.ok(Array.isArray(moves) && moves.length > 0, `${where()}: ask needs moves or any`);
      for (const m of moves) assert.ok(legal.includes(m), `${where()}: asks for ${m}, which is illegal; legal: ${legal.join(' ')}`);
      const id = moves.length > 1 ? moves[choose(moves.length)] : moves[0];
      playId(id, 'ask');
    },
    async bot(id) { playId(id, 'bot'); },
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
  let runs = 0;
  let first = null;
  while (pending.length) {
    const choices = pending.pop();
    const seen = [];
    const L = fakeLesson(lesson.id, choices, seen);
    await lesson.run(L);
    runs++;
    first ??= L;
    for (let k = choices.length; k < seen.length; k++) {
      for (let i = 1; i < seen[k]; i++) pending.push([...choices, ...Array(k - choices.length).fill(0), i]);
    }
    assert.ok(runs < 500, `${lesson.id}: too many branches`);
  }
  return { runs, first };
}

test('four tracks, 5/5/5/4 lessons, unique ids', () => {
  assert.equal(TRACKS.length, 4);
  assert.deepEqual(TRACKS.map((t) => t.id), ['basics', 'beginner', 'intermediate', 'advanced']);
  assert.deepEqual(TRACKS.map((t) => t.lessons.length), [5, 5, 5, 4]);
  assert.deepEqual(TRACKS.map((t) => t.practice), [2, 4, 6, 8]);
  const ids = TRACKS.flatMap((t) => t.lessons.map((l) => l.id));
  assert.equal(new Set(ids).size, ids.length, 'lesson ids are unique');
  for (const t of TRACKS) assert.ok(typeof t.title === 'string' && t.title.length > 0);
  for (const l of TRACKS.flatMap((t) => t.lessons)) {
    assert.match(l.id, /^[a-z0-9]+(-[a-z0-9]+)*$/, `${l.id} is short kebab-case`);
    assert.ok(typeof l.title === 'string' && l.title.length > 0 && typeof l.run === 'function', `${l.id} has a title and run`);
  }
});

for (const track of TRACKS) {
  for (const lesson of track.lessons) {
    test(`${track.id}/${lesson.id}: plays legally (first choices)`, async () => {
      const L = fakeLesson(lesson.id);
      await lesson.run(L);
      assert.ok(L.says >= 2 && L.says <= 6, `${lesson.id}: ${L.says} Pip lines (want 2–6)`);
      assert.ok(L.asks >= 1, `${lesson.id}: asks for at least one move`);
      assert.ok(L.glows >= 1, `${lesson.id}: glows key squares`);
    });
    test(`${track.id}/${lesson.id}: plays legally whichever move you choose`, async () => {
      const { runs } = await runAllChoices(lesson);
      assert.ok(runs >= 1);
    });
  }
}
