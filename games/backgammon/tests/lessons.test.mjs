// Runs every Backgammon lesson against the real rules, with a fake lesson engine (no board, no coach): every position must be valid,
// every move a lesson asks for or scripts must be legal at that moment, and every glow or arrow must name a point. A lesson that lets
// you choose (several moves, or any move) is run once for every choice, so the script after it must work whichever one you pick.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Match } from '../../../shared/src/game/match.js';
import rules from '../src/rules.js';
import def from '../src/def.js';
import { TRACKS } from '../src/lessons/index.js';

const isPoint = (p) => Number.isInteger(p) && p >= 0 && p <= 29;

function fakeLesson(id, choices = [], seen = []) {
  const where = () => `${id}${L.match ? ` (ply ${L.match.ply})` : ''}`;
  const playId = (moveId, what) => {
    assert.ok(L.match, `${where()}: ${what} ${moveId} before any setup`);
    assert.ok(!L.match.over, `${where()}: ${what} ${moveId} after the game ended`);
    const legal = L.match.legal().map((m) => m.id);
    assert.ok(legal.includes(moveId), `${where()}: ${what} ${moveId} is illegal; legal: ${legal.slice(0, 12).join(' | ')}`);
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
    match: null, says: 0, asks: 0, glows: 0,
    point(n) {
      const p = def.lessonPoint(n);
      assert.ok(isPoint(p) && (typeof n !== 'number' || (n >= 1 && n <= 24)), `${where()}: point(${n})`);
      return p;
    },
    async setup(setup, { options = null } = {}) {
      L.match = new Match(rules, { options: options ?? { setup }, seed: 1 });
      assert.ok(!L.match.over, `${id}: the set-up position is already over`);
      const st = L.match.state;
      const count = (s) => st.p.reduce((a, v) => a + (s === 0 ? Math.max(0, v) : Math.max(0, -v)), 0) + st.bar[s] + st.off[s];
      assert.equal(count(0), 15, `${id}: White has ${count(0)} checkers`);
      assert.equal(count(1), 15, `${id}: Black has ${count(1)} checkers`);
      if (setup.dice) assert.equal(st.phase, 'move', `${id}: the set-up dice ${setup.dice} have no play`);
    },
    async say(text) {
      assert.ok(typeof text === 'string' || (Array.isArray(text) && text.every((t) => typeof t === 'string')), `${where()}: say text`);
      L.says++;
    },
    glow(points) {
      assert.ok(Array.isArray(points) && points.length > 0, `${where()}: glow needs a list of points`);
      for (const p of points) assert.ok(isPoint(p), `${where()}: glow point ${JSON.stringify(p)}`);
      L.glows++;
    },
    arrow(from, to) { assert.ok(isPoint(from) && isPoint(to), `${where()}: arrow ${from} → ${to}`); },
    unmark() {},
    async ask({ moves = null, any = false } = {}) {
      L.asks++;
      assert.ok(L.match && !L.match.over, `${where()}: ask with no game to play`);
      const legal = L.match.legal().map((m) => m.id);
      if (any) { L.match.play(legal[choose(legal.length)]); return; }
      assert.ok(Array.isArray(moves) && moves.length > 0, `${where()}: ask needs moves or any`);
      for (const m of moves) assert.ok(legal.includes(m), `${where()}: asks for ${m}, which is illegal; legal: ${legal.slice(0, 12).join(' | ')}`);
      playId(moves.length > 1 ? moves[choose(moves.length)] : moves[0], 'ask');
    },
    async bot(id) { playId(id, 'bot'); },
    async play(ids) { for (const id of ids) playId(id, 'play'); },
    async quiz(question, options, right) {
      assert.ok(typeof question === 'string' && Array.isArray(options) && options.length >= 2, `${where()}: quiz`);
      assert.ok(Number.isInteger(right) && right >= 0 && right < options.length, `${where()}: quiz answer index`);
    },
    check(fn) { if (typeof fn === 'function') assert.ok(fn(L.match), `${where()}: check failed`); }
  };
  return L;
}

async function runAllChoices(lesson) {
  const pending = [[]];
  let runs = 0;
  while (pending.length) {
    const choices = pending.pop();
    const seen = [];
    await lesson.run(fakeLesson(lesson.id, choices, seen));
    runs++;
    for (let k = choices.length; k < seen.length; k++) {
      for (let i = 1; i < seen[k]; i++) pending.push([...choices, ...Array(k - choices.length).fill(0), i]);
    }
    assert.ok(runs < 500, `${lesson.id}: too many branches`);
  }
  return runs;
}

test('four tracks, 6/5/5/4 lessons, unique ids', () => {
  assert.deepEqual(TRACKS.map((t) => t.id), ['basics', 'beginner', 'intermediate', 'advanced']);
  assert.deepEqual(TRACKS.map((t) => t.lessons.length), [6, 5, 5, 4]);
  assert.deepEqual(TRACKS.map((t) => t.practice), [2, 4, 6, 8]);
  const ids = TRACKS.flatMap((t) => t.lessons.map((l) => l.id));
  assert.equal(new Set(ids).size, ids.length, 'lesson ids are unique');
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
      assert.ok(L.glows >= 1, `${lesson.id}: glows key points`);
    });
    test(`${track.id}/${lesson.id}: plays legally whichever move you choose`, async () => {
      assert.ok((await runAllChoices(lesson)) >= 1);
    });
  }
}
