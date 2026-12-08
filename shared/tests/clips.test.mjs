// Reverse time depends on clips being pure: apply(t) must give the same pose whatever was applied before, so playing a clip
// backward is the same frames in the other order.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Group, Scene, Vector3 } from 'three';
import { slideClip, crownClip, sequence } from '../src/anim/clips.js';

function fakeView(id = 3) {
  const root = new Group(), body = new Group(), idleG = new Group(), topG = new Group();
  root.add(body); body.add(idleG); idleG.add(topG);
  let stacked = false, flash = 0;
  return {
    id, root, body, idleG, topG, facing: 0, height: 0.15, inClip: 0, phase: 0, lift: 0,
    setStacked: (on) => { stacked = on; }, setFlash: (v) => { flash = v; },
    get stacked() { return stacked; }, get flash() { return flash; }
  };
}

const stage = { scene: new Scene(), tier: { particles: 1 } };
const snap = (v) => JSON.stringify([v.root.position.toArray(), v.body.position.toArray(), v.body.rotation.toArray(), v.body.scale.toArray(),
  v.topG.position.toArray(), v.stacked, v.flash].flat().map((x) => (typeof x === 'number' ? +x.toFixed(6) : x)));

test('a slide is a pure function of time', () => {
  const v = fakeView();
  const A = new Vector3(0, 0, 0), B = new Vector3(1, 0, 1);
  const c = slideClip(stage, v, A, B, {});
  c.begin(false);
  const times = Array.from({ length: 23 }, (_, i) => (i / 22) * c.duration);
  const forward = times.map((t) => { c.apply(t); return snap(v); });
  const backward = [...times].reverse().map((t) => { c.apply(t); return snap(v); }).reverse();
  assert.deepEqual(backward, forward);
  c.apply(0);
  assert.ok(v.root.position.distanceTo(A) < 1e-9);
  c.dispose();
  assert.equal(v.inClip, 0);
});

test('a slide then a crowning reverses exactly, as one sequence', () => {
  const v = fakeView();
  const A = new Vector3(0, 0, 0), B = new Vector3(-1, 0, 1);
  const c = sequence([slideClip(stage, v, A, B, {}), crownClip(stage, v, B, {})]);
  c.begin(false);
  const times = Array.from({ length: 41 }, (_, i) => (i / 40) * c.duration);
  const forward = times.map((t) => { c.apply(t); return snap(v); });
  // jump around: each time must give the same pose it gave going forward
  const order = times.map((_, i) => i).sort((a, b) => ((a * 7919) % 41) - ((b * 7919) % 41));
  for (const i of order) { c.apply(times[i]); assert.equal(snap(v), forward[i], `t=${times[i]}`); }
  c.apply(0);
  assert.equal(v.stacked, false);
  assert.ok(v.root.position.distanceTo(A) < 1e-9);
  c.apply(c.duration);
  assert.equal(v.stacked, true);
  assert.ok(v.root.position.distanceTo(B) < 1e-9);
  c.dispose();
});
