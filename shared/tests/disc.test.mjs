// A disc's label: a texture passed in stays the caller's (Xiangqi shares one per kind of piece); what the view makes from a canvas, it
// frees, when the label changes, when the disc is rebuilt (a new quality level) and when it's disposed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Texture } from 'three';
import { DiscFactory, DiscView } from '../src/render/pieces/disc.js';

const disc = (label = null) => new DiscView(new DiscFactory({}), { shape: { r: 0.4, h: 0.15 }, side: 0, look: { color: '#ddd' }, label });
const watch = (obj) => { const seen = { n: 0 }; obj.addEventListener('dispose', () => seen.n++); return seen; };
const fakeCanvas = () => ({ width: 8, height: 8 }); // CanvasTexture only keeps it until it's uploaded

test('a shared texture survives the label changing, a rebuild and disposal', () => {
  const shared = new Texture();
  const freed = watch(shared);
  const v = disc(shared);
  v.setLabel(new Texture());
  v.setLabel(shared);
  v.rebuild(v.factory);
  v.setLabel(null);
  v.setLabel(shared);
  v.dispose();
  assert.equal(freed.n, 0);
});

test('a label made from a canvas is freed with its geometry and material, each time', () => {
  const v = disc(fakeCanvas());
  const first = v.cap, tex = watch(first.material.map), mat = watch(first.material), geo = watch(first.geometry);
  v.setLabel(fakeCanvas());
  assert.deepEqual([tex.n, mat.n, geo.n], [1, 1, 1]);
  const second = v.cap, freed = [second.material.map, second.material, second.geometry].map(watch);
  v.rebuild(v.factory); // a new body: the cap is made again from the same canvas
  assert.deepEqual(freed.map((f) => f.n), [1, 1, 1]);
  assert.ok(v.cap && v.cap !== second);
  const third = v.cap, last = [third.material.map, third.material, third.geometry].map(watch);
  v.dispose();
  assert.deepEqual(last.map((f) => f.n), [1, 1, 1]);
});

test('the label sits on the top disc when stacked, and stays there through a rebuild', () => {
  const v = disc(new Texture());
  v.setStacked(true);
  assert.equal(v.cap.parent, v.topG);
  v.setLabel(new Texture());
  assert.equal(v.cap.parent, v.topG);
  v.rebuild(v.factory);
  assert.equal(v.cap.parent, v.topG);
});
