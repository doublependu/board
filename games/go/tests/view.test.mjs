// The view's own clips are pure functions of time (the rewind plays them backward): the stone drop, a capture (the chain cracks and
// crumbles to pebbles), and the finale's count sweeping in. Runs the real view in Node over a fake 2D canvas and a fake stage.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Scene } from 'three';
import { Match } from '@board/shared/game/match.js';
import rules from '../src/rules.js';

const any = new Proxy(function () {}, { get: (t, k) => (k === Symbol.toPrimitive ? () => 0 : any), apply: () => any, set: () => true });
globalThis.document ??= { createElement: () => ({ width: 0, height: 0, style: {}, getContext: () => any }) };
const { GoView } = await import('../src/view.js');

function fakeStage(settings = {}) {
  return {
    scene: new Scene(), tier: { name: 'medium', particles: 1, segments: 16, shadows: 'hard', boardTex: 512, debrisLife: 2.4 },
    rig: { setPitch() {}, refit() {} }, setBoard() {}, requestRender() {}, settings
  };
}

const r6 = (x) => +x.toFixed(6);
function snap(view) {
  const out = [];
  for (const [p, m] of [...view.stones.loose].sort((a, b) => a[0] - b[0])) {
    out.push(p, m.visible, ...m.position.toArray().map(r6), ...m.rotation.toArray().slice(0, 3).map(r6), ...m.scale.toArray().map(r6));
  }
  // the pebbles and the count's squares: every instanced mesh in the scene, its count and its first matrices
  view.stage.scene.traverse((o) => {
    if (!o.isInstancedMesh || !o.visible) return;
    out.push(o.count, ...Array.from(o.instanceMatrix.array.slice(0, Math.min(o.count, 6) * 16), r6));
  });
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
  const view = new GoView(fakeStage());
  const m = new Match(rules, { options: { size: 9 } });
  view.reset(m.state);
  const rec = m.play('E5');
  const clip = view.forward(rec, {});
  const frames = checkPure(view, clip, 'drop');
  assert.ok(frames[0].includes('false'), 'not shown at t = 0');
  assert.equal(view.stones.board_[rec.at], 0);
});

test('a captured chain crumbles purely in time; backward puts it back', () => {
  const view = new GoView(fakeStage());
  // White's two stones on D5 E5, surrounded but for F5
  const moves = ['C5', 'D5', 'D4', 'E5', 'E4', 'A1', 'D6', 'A2', 'E6', 'A3'];
  const m = new Match(rules, { options: { size: 9 }, moves });
  view.reset(m.state);
  const rec = m.play('F5');
  assert.equal(rec.captured.length, 2);
  const clip = view.forward(rec, { key: 'k' });
  const frames = checkPure(view, clip, 'capture');
  assert.notEqual(frames[0], frames[frames.length >> 1]);
  view.settle();
  assert.deepEqual(view.checkScene(m.state, {}), []);
  view.backward();
  view.settle();
  assert.deepEqual(view.checkScene(new Match(rules, { options: { size: 9 }, moves }).state, {}), []);
});

test('a pass, the marking and Done are still clips (the controller plays every move)', () => {
  const view = new GoView(fakeStage());
  const m = new Match(rules, { options: { size: 5, mode: 'go' }, moves: ['C3', 'B2'] });
  view.reset(m.state);
  for (const id of ['pass', 'pass']) {
    const clip = view.forward(m.play(id), {});
    assert.equal(clip.duration, 0);
  }
  assert.equal(m.state.phase, 'mark');
  const mark = m.legal().find((x) => x.mark);
  assert.equal(view.forward(m.play(mark.id), {}).duration, 0);
  assert.equal(view.forward(m.play('done'), {}).duration, 0);
  assert.equal(view.forward(m.play('done'), { silent: true }), null);
  assert.ok(m.over);
});

test('the count shows after two passes and sweeps in at the end, purely in time', () => {
  const view = new GoView(fakeStage());
  // a 5×5 split: Black's wall on C, White's on D
  const moves = ['C1', 'D1', 'C2', 'D2', 'C3', 'D3', 'C4', 'D4', 'C5', 'D5', 'pass', 'pass'];
  const m = new Match(rules, { options: { size: 5, mode: 'go', komi: 0.5 }, moves });
  view.reset(m.state);
  view.highlight({ match: m });
  assert.equal(view.territory.total, 15, 'A–B for Black, E for White');
  view.forward(m.play('done'), { silent: true });
  view.forward(m.play('done'), { silent: true });
  assert.ok(m.over && m.result.score);
  const clip = view.finale(m, {});
  const frames = checkPure(view, clip, 'count');
  assert.notEqual(frames[0], frames.at(-1));
});

test('a new size rebuilds the board; the scene matches the rules; a pass has no screen spot', () => {
  const view = new GoView(fakeStage());
  for (const size of [9, 19, 5, 13, 7]) {
    const m = new Match(rules, { options: { size }, moves: ['A1', 'B2'] });
    view.reset(m.state);
    assert.equal(view.n, size);
    assert.equal(view.board.cols, size);
    assert.deepEqual(view.checkScene(m.state, {}), []);
  }
  assert.equal(view.screenOf(undefined), null);
});
