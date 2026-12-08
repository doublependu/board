// The view's own clips are pure functions of time (the rewind plays them backward): the stone drop, the Swap opening's flip and the
// finale's lit five. Runs the real view in Node over a fake 2D canvas (the board texture) and a fake stage.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Scene } from 'three';
import { Match } from '@board/shared/game/match.js';
import rules from '../src/rules.js';

const any = new Proxy(function () {}, { get: (t, k) => (k === Symbol.toPrimitive ? () => 0 : any), apply: () => any, set: () => true });
globalThis.document ??= { createElement: () => ({ width: 0, height: 0, style: {}, getContext: () => any }) };
const { Connect5View } = await import('../src/view.js');

function fakeStage() {
  return {
    scene: new Scene(), tier: { name: 'medium', particles: 1, segments: 16, shadows: 'hard', boardTex: 512 },
    rig: { setPitch() {}, refit() {} }, setBoard() {}, requestRender() {}
  };
}

const r6 = (x) => +x.toFixed(6);
function snap(view) {
  const out = [];
  for (const [p, m] of [...view.stones.loose].sort((a, b) => a[0] - b[0])) {
    out.push(p, m.visible, ...m.position.toArray().map(r6), ...m.rotation.toArray().slice(0, 3).map(r6), ...m.scale.toArray().map(r6),
      m.material.color.getHexString(), m.material.emissive ? m.material.emissive.getHexString() : '');
  }
  return JSON.stringify(out);
}

function checkPure(view, clip, label) {
  clip.begin(false);
  const n = 37;
  const times = Array.from({ length: n }, (_, i) => (i / (n - 1)) * (clip.duration + 0.3));
  const forward = times.map((t) => { clip.apply(t); return snap(view); });
  const backward = [...times].reverse().map((t) => { clip.apply(t); return snap(view); }).reverse();
  assert.deepEqual(backward, forward, `${label}: backward`);
  const order = times.map((_, i) => i).sort((a, b) => ((a * 7919) % n) - ((b * 7919) % n));
  for (const i of order) { clip.apply(times[i]); assert.equal(snap(view), forward[i], `${label} at t=${times[i].toFixed(2)}`); }
  clip.dispose();
  return forward;
}

test('a stone drops in as a pure function of time, hidden before it falls', () => {
  const view = new Connect5View(fakeStage());
  const m = new Match(rules, {});
  view.reset(m.state);
  const rec = m.play('H8');
  const clip = view.forward(rec, {});
  const frames = checkPure(view, clip, 'drop');
  assert.ok(frames[0].includes('false'), 'not shown at t = 0');
  assert.equal(view.stones.board_[rec.at], 0);
});

test('the swap flips the stones over, and back, the same frames', () => {
  const view = new Connect5View(fakeStage());
  const m = new Match(rules, { options: { swap: true }, moves: ['H8', 'J9', 'H9'] });
  view.reset(m.state);
  const rec = m.play('swap');
  const clip = view.forward(rec, {});
  checkPure(view, clip, 'swap');
  assert.deepEqual([...view.cells].filter((c) => c >= 0).sort(), [0, 1, 1]);
  view.backward();
  assert.deepEqual([...view.cells].filter((c) => c >= 0).sort(), [0, 0, 1]);
  view.settle();
  assert.deepEqual(view.checkScene(new Match(rules, { options: { swap: true }, moves: ['H8', 'J9', 'H9'] }).state, {}), []);
});

test('the finale lights the five, purely in time', () => {
  const view = new Connect5View(fakeStage());
  const m = new Match(rules, { moves: ['H8', 'A1', 'H9', 'A3', 'H10', 'A5', 'H11', 'A7'] });
  view.reset(m.state);
  view.forward(m.play('H12'), { silent: true });
  assert.ok(m.over);
  const clip = view.finale(m, {});
  const frames = checkPure(view, clip, 'finale');
  assert.notEqual(frames[0], frames.at(-1));
  assert.deepEqual(view.checkScene(m.state, { over: true }), []);
});

test('a new size rebuilds the board; the scene matches the rules', () => {
  const view = new Connect5View(fakeStage());
  for (const size of [9, 19, 13, 15]) {
    const m = new Match(rules, { options: { size }, moves: ['A1', 'B2'] });
    view.reset(m.state);
    assert.equal(view.n, size);
    assert.equal(view.board.cols, size);
    assert.deepEqual(view.checkScene(m.state, {}), []);
  }
});
