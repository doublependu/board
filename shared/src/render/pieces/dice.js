// Dice and the doubling cube: rounded cubes with inset pips (painted, with a soft inner shadow so they read as inset), toon-shaded and
// outlined. A die's pips sit in an inner group that faceTurn (destruction/dice.js) rotates so a decided number lands on top of a baked
// throw. The cube's numbers (2 to 64) are painted from glyph paths, or a serif font if none are given.
import { Group, Mesh, BoxGeometry, CanvasTexture, SRGBColorSpace, Quaternion, Vector3 } from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { createPieceMaterial, createOutlineMaterial } from '../materials.js';
import { FACE_AXIS, faceTurn } from '../../destruction/dice.js';
import { Clip, seg, smooth } from '../../anim/timeline.js';

const PIPS = {
  1: [[0.5, 0.5]], 2: [[0.25, 0.25], [0.75, 0.75]], 3: [[0.25, 0.25], [0.5, 0.5], [0.75, 0.75]],
  4: [[0.25, 0.25], [0.75, 0.25], [0.25, 0.75], [0.75, 0.75]], 5: [[0.25, 0.25], [0.75, 0.25], [0.5, 0.5], [0.25, 0.75], [0.75, 0.75]],
  6: [[0.25, 0.22], [0.75, 0.22], [0.25, 0.5], [0.75, 0.5], [0.25, 0.78], [0.75, 0.78]]
};
// BoxGeometry's material order: +x, -x, +y, -y, +z, -z (the axes of dice.js)
const VALUE_ON_AXIS = Object.fromEntries(Object.entries(FACE_AXIS).map(([v, a]) => [a, Number(v)]));

function faceCanvas(paint, size = 128, base = '#f6efe2') {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  g.fillStyle = base;
  g.fillRect(0, 0, size, size);
  paint(g, size);
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

function pipFace(value, pip, base) {
  return faceCanvas((g, s) => {
    for (const [x, y] of PIPS[value]) {
      const r = s * (value === 1 ? 0.13 : 0.095);
      const grd = g.createRadialGradient(x * s - r * 0.25, y * s - r * 0.25, r * 0.1, x * s, y * s, r);
      grd.addColorStop(0, pip); grd.addColorStop(0.75, pip); grd.addColorStop(1, 'rgba(0,0,0,0.35)');
      g.fillStyle = grd;
      g.beginPath(); g.arc(x * s, y * s, r, 0, Math.PI * 2); g.fill();
    }
  }, 128, base);
}

export class DieView {
  constructor({ size = 0.42, base = '#f6efe2', pip = '#2a1d24', outlines = true } = {}) {
    this.size = size;
    this.root = new Group();
    this.inner = new Group(); // turned by faceTurn
    this.root.add(this.inner);
    const geo = new RoundedBoxGeometry(size, size, size, 3, size * 0.16);
    // RoundedBoxGeometry has no groups per face: add them from each triangle's normal
    geo.clearGroups();
    const n = geo.attributes.normal, idx = geo.index;
    const tris = idx ? idx.count / 3 : n.count / 3;
    const order = [];
    for (let t = 0; t < tris; t++) {
      const a = idx ? idx.getX(t * 3) : t * 3;
      const x = n.getX(a), y = n.getY(a), z = n.getZ(a);
      const ax = Math.abs(x) > Math.abs(y) && Math.abs(x) > Math.abs(z) ? (x > 0 ? 0 : 1) : Math.abs(y) > Math.abs(z) ? (y > 0 ? 2 : 3) : (z > 0 ? 4 : 5);
      order.push(ax);
    }
    // sort triangles by face so each face is one group
    // (RoundedBoxGeometry is non-indexed in this three.js: its triangles are the vertices in order)
    const src = idx ? Array.from(idx.array) : Array.from({ length: n.count }, (_, i) => i);
    const byFace = [[], [], [], [], [], []];
    for (let t = 0; t < tris; t++) byFace[order[t]].push(t);
    const out = [];
    let start = 0;
    byFace.forEach((list, f) => {
      for (const t of list) out.push(src[t * 3], src[t * 3 + 1], src[t * 3 + 2]);
      geo.addGroup(start, list.length * 3, f);
      start += list.length * 3;
    });
    geo.setIndex(out);
    this.geo = geo;
    this.mats = [0, 1, 2, 3, 4, 5].map((a) => createPieceMaterial({ color: '#ffffff', rim: 0.15, map: pipFace(VALUE_ON_AXIS[a], pip, base) }));
    this.mesh = new Mesh(geo, this.mats);
    this.mesh.castShadow = true;
    this.inner.add(this.mesh);
    if (outlines) {
      this.outlineMat = createOutlineMaterial({ thickness: 0.01, foot: 0, floor: 0 });
      this.inner.add(new Mesh(new BoxGeometry(size * 0.98, size * 0.98, size * 0.98), this.outlineMat));
    }
    this.value = 1;
  }

  /** Shows `value` on top while the die rests flat */
  show(value) {
    this.value = value;
    this.inner.quaternion.copy(faceTurn(value, 2));
  }

  dispose() {
    this.root.removeFromParent();
    this.geo.dispose();
    this.mats.forEach((m) => { m.map?.dispose(); m.dispose(); });
  }
}

/** The doubling cube: the faces 2, 4, 8, 16, 32, 64 */
export class CubeView extends DieView {
  constructor({ size = 0.5, base = '#f3ead6', ink = '#3a2230', glyphs = null } = {}) {
    super({ size, base, pip: ink });
    const values = [2, 4, 8, 16, 32, 64];
    // the same axes as a die's 1–6 faces, so `show` works the same way
    this.mats.forEach((m, a) => {
      const v = values[VALUE_ON_AXIS[a] - 1];
      m.map?.dispose();
      m.map = faceCanvas((g, s) => {
        g.fillStyle = ink;
        g.font = `700 ${v > 9 ? s * 0.42 : s * 0.56}px Georgia, serif`;
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        g.fillText(String(v), s / 2, s / 2 + s * 0.03);
      }, 128, base);
      m.needsUpdate = true;
    });
    this.glyphs = glyphs;
  }

  /** Shows a cube value (1 shows 64, the cube's centred face) */
  showValue(v) { this.show(v <= 1 ? 6 : Math.round(Math.log2(v))); }
}

/**
 * Plays a baked throw (destruction/dice.js) on dice views, with each die turned so its decided value ends on top. Reversed, the dice
 * fly back into the cup. `cup` is where they start and end hidden.
 */
export function throwClip(stage, dice, result, values, { audio, delay = 0 } = {}) {
  const dur = (result.frames - 1) / result.fps;
  const n = result.count, b = result.bake;
  const q0 = new Quaternion(), q1 = new Quaternion(), v = new Vector3();
  return new Clip({
    name: 'dice', duration: delay + dur + 0.05, blocking: delay + dur,
    events: [{ at: delay, fn: () => audio?.rattle(0.5) }, { at: delay + dur * 0.35, fn: () => audio?.rattle(0.4, true) }],
    begin: () => dice.forEach((d, i) => d.inner.quaternion.copy(faceTurn(values[i], result.up[i]))),
    apply: (t) => {
      const lt = t - delay;
      const f = Math.max(0, Math.min(result.frames - 1, lt * result.fps));
      const i0 = Math.floor(f), i1 = Math.min(result.frames - 1, i0 + 1), a = f - i0;
      for (let k = 0; k < Math.min(n, dice.length); k++) {
        const o0 = (i0 * n + k) * 7, o1 = (i1 * n + k) * 7;
        const d = dice[k];
        d.root.visible = lt >= 0;
        v.set(b[o0], b[o0 + 1], b[o0 + 2]).lerp({ x: b[o1], y: b[o1 + 1], z: b[o1 + 2] }, a);
        d.root.position.copy(v);
        q0.set(b[o0 + 3], b[o0 + 4], b[o0 + 5], b[o0 + 6]);
        q1.set(b[o1 + 3], b[o1 + 4], b[o1 + 5], b[o1 + 6]);
        d.root.quaternion.copy(q0.slerp(q1, a));
        const s = smooth(seg(lt, 0, 0.12));
        d.root.scale.setScalar(Math.max(0.01, s));
      }
    }
  });
}
