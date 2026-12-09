// The Backgammon board and pieces on the stage: the shared points board (a wooden case on the table, felt, the 24 points, the bar and
// the tray), 15 lacquered checkers a side, two dice a side and the doubling cube. The view interface is in shared/API.md.
//
// The bookkeeping is the view's own: a stack of checkers per point (ids 0–23, the bars 24/25, the trays 26/27, as the rules number
// them), the dice lying on the board (the last roll, until the play that used them is made; a roll with no play stays until the next
// roll), and the cube (its value, owner, and the side it is offered to). Every clip is a pure function of time over positions taken
// when the move was made, so a rewind plays the same frames backward. A play being made step by step (the game's input, src/input.js)
// moves its checkers at once as "pending" steps; the play itself, when it comes, keeps them where they are.
import { Vector3, Quaternion, CanvasTexture, SRGBColorSpace } from 'three';
import { PointsBoard, BAR, OFF } from '@board/shared/render/boards/points.js';
import { DiscFactory, DiscView, idleDiscs, pose } from '@board/shared/render/pieces/disc.js';
import { DieView, CubeView, throwClip } from '@board/shared/render/pieces/dice.js';
import { bakeDice, faceTurn } from '@board/shared/destruction/dice.js';
import { sequence } from '@board/shared/anim/clips.js';
import { Clip, parallel, seg, smooth } from '@board/shared/anim/timeline.js';
import { CHECKERS, DICE, CUBE } from './rules.js';

export const LOOKS = [
  { color: '#f7f3ea', rim: 0.2, rimColor: '#ffffff' }, // White: ivory
  { color: '#3a2a2e', rim: 0.45, rimColor: '#ffad8a' } // Black: dark lacquer
];
const DICE_LOOKS = [{ base: '#f6efe2', pip: '#2a1d24' }, { base: '#3a2a2e', pip: '#f3e6cf' }];
const STILL = { move: 0, wait: 0, breathe: 0, bob: 0, rate: 0, sway: 0 };
const DIE = 0.36;
const CUBE_SIZE = 0.4;
const TAU = Math.PI * 2;

/** The points board with the numbers as the player at the table counts them: White's from the near side, Black's turned round */
export class BackgammonBoard extends PointsBoard {
  constructor(o) {
    super(o);
    this.labels = true;
  }

  texture(orientation) {
    // the base constructor asks before this.labels is set: labels on
    const on = this.labels !== false;
    const k = orientation * 2 + (on ? 1 : 0);
    this.textures[k] ??= this.paint(orientation, on);
    return this.textures[k];
  }

  paint(orientation = 0, labels = true) {
    const S = this.style;
    const W = S.textureSize, H = Math.round(W * (this.hz / this.hx));
    const c = document.createElement('canvas');
    c.width = W; c.height = H;
    const g = c.getContext('2d');
    const sx = W / (this.hx * 2), X = (x) => (x + this.hx) * sx, Z = (z) => (z + this.hz) * sx;
    g.fillStyle = S.wood;
    g.fillRect(0, 0, W, H);
    g.fillStyle = S.felt;
    const fz = Z(-this.hz + this.rimW), fh = (this.hz - this.rimW) * 2 * sx;
    g.fillRect(X(this.x0), fz, this.fieldW * sx, fh);
    g.fillRect(X(this.x0 + this.fieldW + this.barW), fz, this.fieldW * sx, fh);
    g.fillRect(X(this.trayX - this.trayW / 2), fz, this.trayW * sx, fh);
    // a faint weave on the felt
    g.globalAlpha = 0.05;
    g.fillStyle = '#000';
    for (let y = fz; y < fz + fh; y += 3) g.fillRect(X(this.x0), y, (this.hx * 2 - this.rimW * 2) * sx, 1);
    g.globalAlpha = 1;
    const len = this.r * 2 * 5;
    for (let id = 0; id < 24; id++) {
      const { x, near } = this.column(id);
      const base = near ? this.hz - this.rimW : -this.hz + this.rimW;
      const tip = near ? base - len : base + len;
      const grd = g.createLinearGradient(X(x), Z(base), X(x), Z(tip));
      const col = id % 2 ? S.pointA : S.pointB;
      grd.addColorStop(0, col); grd.addColorStop(1, shade(col, -0.12));
      g.fillStyle = grd;
      g.beginPath();
      g.moveTo(X(x - this.col * 0.47), Z(base));
      g.lineTo(X(x + this.col * 0.47), Z(base));
      g.lineTo(X(x), Z(tip));
      g.closePath();
      g.fill();
      if (!labels) continue;
      g.save();
      g.fillStyle = 'rgba(255, 240, 210, 0.75)';
      g.font = `600 ${Math.round(this.col * sx * 0.3)}px Georgia, serif`;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.translate(X(x), Z(near ? this.hz - this.rimW * 0.5 : -this.hz + this.rimW * 0.5));
      if (orientation === 1) g.rotate(Math.PI);
      g.fillText(String(orientation === 1 ? 24 - id : id + 1), 0, 0);
      g.restore();
    }
    const tex = new CanvasTexture(c);
    tex.colorSpace = SRGBColorSpace;
    tex.anisotropy = 4;
    return tex;
  }

  setOrientation(side) {
    this.orientation = side === 1 ? 1 : 0;
    this.top.material.map = this.texture(this.orientation);
    this.top.material.needsUpdate = true;
  }

  setLabels(on) {
    this.labels = !!on;
    this.setOrientation(this.orientation);
  }
}

function shade(hex, k) {
  const n = parseInt(hex.slice(1), 16);
  const f = (v) => Math.max(0, Math.min(255, Math.round(v * (1 + k))));
  return `rgb(${f(n >> 16)}, ${f((n >> 8) & 255)}, ${f(n & 255)})`;
}

function hashKey(key) {
  let h = 2166136261;
  for (let i = 0; i < key.length; i++) h = Math.imul(h ^ key.charCodeAt(i), 16777619);
  return h >>> 0;
}

const _p = new Vector3();
const _q = new Quaternion();

/** A checker's hop from A to B (an arc, higher for longer moves), tipping onto its edge if it lands in the tray */
function stepClip(view, A, B, { audio, tilt0 = 0, tilt1 = 0 } = {}) {
  const dist = Math.hypot(B.x - A.x, B.z - A.z);
  const dur = Math.min(0.62, 0.3 + dist * 0.045);
  const h = Math.min(1.1, 0.35 + dist * 0.09);
  const yaw = view.facing ?? 0;
  return new Clip({
    name: 'step', duration: dur + 0.08, blocking: dur,
    events: [{ at: dur - 0.03, fn: () => audio?.clack(0.6) }],
    begin: () => { view.inClip++; },
    dispose: () => { view.inClip--; },
    apply: (t) => {
      const u = smooth(seg(t, 0.03, dur));
      _p.lerpVectors(A, B, u);
      const sy = 1 - 0.1 * Math.max(0, 1 - Math.abs(t - dur) / 0.06);
      pose(view, _p, yaw, { hop: h * 4 * u * (1 - u), sy, tiltX: tilt0 + (tilt1 - tilt0) * u });
    }
  });
}

/** A hit blot knocked spinning to the bar, landing exactly on its slot there */
function hitClip(view, from, to, { audio, delay = 0 } = {}) {
  const dur = 0.6;
  const yaw = view.facing ?? 0;
  const dx = to.x - from.x, dz = to.z - from.z, l = Math.hypot(dx, dz) || 1;
  return new Clip({
    name: 'hit', duration: delay + dur + 0.05, blocking: delay + dur,
    events: [{ at: delay, fn: () => audio?.knock?.(1, 1.1) }, { at: delay + dur - 0.04, fn: () => audio?.clack(0.5) }],
    begin: () => { view.inClip++; },
    dispose: () => { view.inClip--; },
    apply: (t) => {
      const u = seg(t, delay, delay + dur);
      const e = 1 - (1 - u) * (1 - u);
      _p.lerpVectors(from, to, e);
      const arc = Math.sin(u * Math.PI);
      pose(view, _p, yaw, { hop: 1.1 * arc, spin: TAU * 2 * e, tiltX: (dz / l) * 1.1 * arc, tiltZ: (-dx / l) * 1.1 * arc });
    }
  });
}

export class BackgammonView {
  constructor(stage) {
    this.stage = stage;
    this.sideToMove = 0;
    this.history = [];
    this.pending = [];
    this.stacks = Array.from({ length: 28 }, () => []);
    this.dice = null; // { side, values, rest: [{ p, q, up }] | null }
    this.cube = { value: 1, owner: -1, offered: -1, on: true };
    this.orientation = 0;
    this.labels = true;
    this.selected = null;
    stage.rig.setPitch({ portrait: 66, landscape: 54 });
    this.build(stage.tier);
  }

  build(tier) {
    const stage = this.stage;
    this.board = new BackgammonBoard({ width: 9.6, felt: '#2d5a45', pointA: '#e9d3a6', pointB: '#9c3b2f', wood: '#7a4a2a', rimWood: '#5b3420', textureSize: Math.max(1024, tier.boardTex ?? 1024), receiveShadow: tier.shadows !== 'blob' });
    this.board.labels = this.labels;
    this.board.setOrientation(this.orientation);
    stage.scene.add(this.board.group);
    stage.setBoard({ hx: this.board.hx, hz: this.board.hz, height: 0.5 });
    this.r = this.board.r * 0.96;
    this.shape = { r: this.r, h: 0.1, dish: 0.07, edge: 0.3 };
    this.factory = new DiscFactory({ segments: tier.segments, blobShadows: tier.shadows === 'blob', outlineThickness: 0.01 });
    this.views = [];
    for (let i = 0; i < CHECKERS * 2; i++) {
      const side = i < CHECKERS ? 0 : 1;
      const v = new DiscView(this.factory, { shape: this.shape, side, look: LOOKS[side], id: i });
      v.facing = side === 1 ? Math.PI : 0;
      v.index = i;
      stage.scene.add(v.root);
      this.views.push(v);
    }
    this.dieViews = [0, 1].map((s) => [0, 1].map(() => {
      const d = new DieView({ size: DIE, base: DICE_LOOKS[s].base, pip: DICE_LOOKS[s].pip, outlines: tier.name !== 'low' });
      d.root.visible = false;
      stage.scene.add(d.root);
      return d;
    }));
    this.cubeView = new CubeView({ size: CUBE_SIZE, outlines: tier.name !== 'low' });
    stage.scene.add(this.cubeView.root);
    this.settle();
  }

  rebuild(tier) {
    this.dispose();
    this.build(tier);
    // clips made before hold the old views: a rewind past here snaps instead
    this.history = this.history.map((h) => ({ ...h, stale: true }));
  }

  dispose() {
    this.board.dispose();
    for (const v of this.views) v.dispose();
    this.factory.dispose();
    for (const pair of this.dieViews) for (const d of pair) d.dispose();
    this.cubeView.dispose();
  }

  // ------------------------------------------------------------------ where things go

  /** Where the k-th checker of a stack rests: a Vector3, and whether it stands on edge (the tray) */
  slot(id, k) {
    const s = this.board.slot(id, k);
    if (id === OFF[0] || id === OFF[1]) return { at: new Vector3(s.x, 0.02 + this.r, s.z), edge: true };
    if (id === BAR[0] || id === BAR[1]) {
      // on the bar's top, out from the centred cube: four a row, then a second layer
      const z = (id === BAR[0] ? 1 : -1) * (CUBE_SIZE / 2 + 0.06 + this.r + (k % 4) * this.r * 2);
      return { at: new Vector3(s.x, 0.15 + Math.floor(k / 4) * this.shape.h, z), edge: false };
    }
    return { at: new Vector3(s.x, Math.floor(k / 5) * this.shape.h * 0.98, s.z), edge: false };
  }

  place(v, id, k) {
    const { at, edge } = this.slot(id, k);
    v.placeAt(at.x, at.z, at.y);
    if (edge) v.body.rotation.x = Math.PI / 2;
    v.point = id;
  }

  /** The middle of a side's dice strip: the gap between the point rows in its right-hand quarter */
  stripX(side) {
    const b = this.board;
    const right = b.barX + b.barW / 2 + b.fieldW / 2;
    const left = b.x0 + b.fieldW / 2;
    return side === 0 ? right : left;
  }

  diceRestDefault(side) {
    const x = this.stripX(side);
    return [-1, 1].map((d) => ({ p: new Vector3(x + d * DIE * 0.9, DIE / 2, d * 0.06), q: new Quaternion(), up: 2 }));
  }

  cubePlace({ owner, offered }) {
    const b = this.board;
    if (offered === 0 || offered === 1) return new Vector3(b.barX, 0.75, offered === 0 ? 1.7 : -1.7);
    if (owner === 0 || owner === 1) return new Vector3(b.barX, 0.15 + CUBE_SIZE / 2, (owner === 0 ? 1 : -1) * (b.hz - 0.75));
    return new Vector3(b.barX, 0.15 + CUBE_SIZE / 2, 0);
  }

  cubeFace(c) { return c.offered >= 0 ? c.value * 2 : c.value; }

  // ------------------------------------------------------------------ the bookkeeping

  reset(state) {
    this.history = [];
    this.pending = [];
    for (const s of this.stacks) s.length = 0;
    const next = [0, CHECKERS];
    const put = (id, side, n) => { for (let k = 0; k < n; k++) this.stacks[id].push(next[side]++); };
    for (let id = 0; id < 24; id++) { const v = state.p[id]; if (v) put(id, v > 0 ? 0 : 1, Math.abs(v)); }
    for (const s of [0, 1]) { put(BAR[s], s, state.bar[s]); put(OFF[s], s, state.off[s]); }
    this.dice = state.phase === 'move' && state.dice ? { side: state.turn, values: state.dice.slice(), rest: null } : null;
    this.cube = { value: state.cube, owner: state.owner, offered: state.phase === 'doubled' ? state.turn : -1, on: state.opt?.cube !== false };
    this.settle();
  }

  /** One checker's step, in the bookkeeping: the entry keeps what a clip needs (the views and where they were and went) */
  applyStep(st) {
    const from = this.stacks[st.fromId], to = this.stacks[st.toId];
    const kFrom = from.length - 1;
    const mover = from.pop();
    const A = this.slot(st.fromId, kFrom);
    let victim = null, vA = null, vB = null, barId = null;
    if (st.hit) {
      victim = to.pop();
      const vs = victim < CHECKERS ? 0 : 1;
      barId = BAR[vs];
      vA = this.slot(st.toId, to.length).at;
      this.stacks[barId].push(victim);
      vB = this.slot(barId, this.stacks[barId].length - 1).at;
    }
    to.push(mover);
    const B = this.slot(st.toId, to.length - 1);
    return { fromId: st.fromId, toId: st.toId, hit: !!st.hit, mover, victim, barId, A: A.at, B: B.at, tilt0: A.edge ? Math.PI / 2 : 0, tilt1: B.edge ? Math.PI / 2 : 0, vA, vB };
  }

  undoStep(e) {
    this.stacks[e.toId].pop();
    if (e.victim !== null) { this.stacks[e.barId].pop(); this.stacks[e.toId].push(e.victim); }
    this.stacks[e.fromId].push(e.mover);
  }

  /** The checkers' counts, by stack: to compare a play with the pending steps */
  tally(stacks = this.stacks) { return stacks.map((s) => s.length + (s.length ? (s[0] < CHECKERS ? 'w' : 'b') : '')).join(','); }

  tallyAfter(steps, base) {
    const st = base.map((s) => s.slice());
    for (const x of steps) {
      const m = st[x.fromId].pop();
      if (x.hit) { const v = st[x.toId].pop(); st[BAR[v < CHECKERS ? 0 : 1]].push(v); }
      st[x.toId].push(m);
    }
    return this.tally(st);
  }

  // ------------------------------------------------------------------ moves

  forward(rec, opts = {}) {
    const entry = { rec, dice: this.dice, cube: { ...this.cube } };
    switch (rec.kind) {
      case 'roll': {
        const key = opts.key ?? `roll:${rec.side}:${rec.roll}`;
        entry.bake = this.bake(rec.side, key);
        this.dice = { side: rec.side, values: rec.dice.slice(), rest: entry.bake.rest };
        break;
      }
      case 'double': this.cube = { ...this.cube, offered: rec.side ^ 1 }; break;
      case 'take': this.cube = { ...this.cube, value: rec.value, owner: rec.side, offered: -1 }; break;
      case 'drop': break;
      default: {
        // a play: the steps already made on the board (the input's pending ones) stay, if they come to the same
        const pend = this.pending;
        this.pending = [];
        if (pend.length) {
          const now = this.tally();
          for (let i = pend.length - 1; i >= 0; i--) this.undoStep(pend[i]);
          const same = this.tallyAfter(rec.steps, this.stacks) === now;
          if (same) { entry.steps = pend.map((e) => this.applyStep(e)); entry.premade = true; }
        }
        entry.steps ??= rec.steps.map((st) => this.applyStep(st));
        this.dice = null;
      }
    }
    this.history.push(entry);
    if (opts.silent) return null;
    return this.clipFor(entry, opts, true);
  }

  again(opts = {}) {
    const h = this.history[this.history.length - 1];
    if (!h || h.stale) return null;
    return this.clipFor(h, opts, false);
  }

  backward() {
    const h = this.history.pop();
    if (!h) return;
    if (h.steps) for (let i = h.steps.length - 1; i >= 0; i--) this.undoStep(h.steps[i]);
    this.dice = h.dice;
    this.cube = h.cube;
  }

  /** A throw for a side's dice (the analytic tumble, cached by key so a rewind throws the same): its frames and where the dice end */
  bake(side, key) {
    this.bakes ??= new Map();
    if (this.bakes.has(key)) return this.bakes.get(key);
    const b = this.board;
    const x = this.stripX(side), dir = side === 0 ? -1 : 1;
    const half = b.fieldW / 2 - 0.12;
    const r = bakeDice({
      count: 2, size: DIE, from: [x - dir * (half - 0.35), 0.75, 0], toward: [x + dir * half, 0],
      tray: { x, z: 0, hx: half, hz: 0.5, floor: 0 }, seed: hashKey(key), duration: 1.5
    }, null);
    const n = r.count, o = (r.frames - 1) * n * 7;
    r.rest = [0, 1].map((i) => ({
      p: new Vector3(r.bake[o + i * 7], r.bake[o + i * 7 + 1], r.bake[o + i * 7 + 2]),
      q: new Quaternion(r.bake[o + i * 7 + 3], r.bake[o + i * 7 + 4], r.bake[o + i * 7 + 5], r.bake[o + i * 7 + 6]),
      up: r.up[i]
    }));
    this.bakes.set(key, r);
    while (this.bakes.size > 64) this.bakes.delete(this.bakes.keys().next().value);
    return r;
  }

  clipFor(entry, { audio } = {}, fresh) {
    const rec = entry.rec;
    if (rec.kind === 'roll') {
      const dice = this.dieViews[rec.side];
      const throwC = throwClip(this.stage, dice, entry.bake, rec.dice, { audio, delay: 0.05 });
      // the dice that lay on the board before are picked up as these are thrown
      const prev = entry.dice ? this.dieViews[entry.dice.side] : null;
      const prevRest = entry.dice ? (entry.dice.rest ?? this.diceRestDefault(entry.dice.side)) : null;
      const pick = new Clip({
        name: 'pickup', duration: 0.2,
        apply: (t) => {
          if (!prev) return;
          const s = 1 - smooth(t / 0.2);
          prev.forEach((d, i) => {
            if (prev === dice && t >= 0.2) return; // the same pair is thrown again: the throw has them now
            d.root.visible = s > 0.01;
            d.root.position.copy(prevRest[i].p);
            d.root.quaternion.copy(prevRest[i].q);
            d.inner.quaternion.copy(faceTurn(entry.dice.values[i], prevRest[i].up));
            d.root.scale.setScalar(Math.max(0.01, s));
          });
        }
      });
      return sequence([pick, throwC], { name: 'roll' });
    }
    if (rec.kind === 'double' || rec.kind === 'take') {
      const c0 = entry.cube, c1 = rec.kind === 'double' ? { ...c0, offered: rec.side ^ 1 } : { ...c0, value: rec.value, owner: rec.side, offered: -1 };
      return this.cubeClip(c0, c1, audio);
    }
    if (rec.kind === 'drop') return null;
    // a play: each step a hop (a hit knocks the blot to the bar as the checker lands), then the dice are picked up
    const parts = [];
    if (!(fresh && entry.premade)) {
      for (const e of entry.steps) {
        const mover = this.views[e.mover];
        const hop = stepClip(mover, e.A, e.B, { audio, tilt0: e.tilt0, tilt1: e.tilt1 });
        if (e.victim === null) { parts.push(hop); continue; }
        const knock = hitClip(this.views[e.victim], e.vA, e.vB, { audio, delay: hop.blocking * 0.8 });
        parts.push(parallel([{ clip: hop }, { clip: knock }], { name: 'hit', blocking: hop.blocking + 0.15 }));
      }
    }
    const used = entry.dice;
    if (used) {
      const dice = this.dieViews[used.side];
      const rest = used.rest ?? this.diceRestDefault(used.side);
      parts.push(new Clip({
        name: 'pickup', duration: 0.3, blocking: 0.3,
        apply: (t) => dice.forEach((d, i) => {
          const s = 1 - smooth(t / 0.3);
          d.root.visible = s > 0.01;
          d.root.position.copy(rest[i].p).setY(rest[i].p.y + (1 - s) * 0.3);
          d.root.quaternion.copy(rest[i].q);
          d.inner.quaternion.copy(faceTurn(used.values[i], rest[i].up));
          d.root.scale.setScalar(Math.max(0.01, s));
        })
      }));
    }
    if (!parts.length) return null;
    return parts.length === 1 ? parts[0] : sequence(parts, { name: 'play' });
  }

  /** The cube moves (an arc) and turns to its new face */
  cubeClip(c0, c1, audio) {
    const A = this.cubePlace(c0), B = this.cubePlace(c1);
    const q0 = faceTurn(faceOf(this.cubeFace(c0)), 2), q1 = faceTurn(faceOf(this.cubeFace(c1)), 2);
    const cv = this.cubeView;
    return new Clip({
      name: 'cube', duration: 0.7, blocking: 0.7,
      events: [{ at: 0.66, fn: () => audio?.clack(0.5) }],
      apply: (t) => {
        const u = smooth(seg(t, 0, 0.7));
        cv.root.visible = c0.on !== false;
        cv.root.position.lerpVectors(A, B, u);
        cv.root.position.y += Math.sin(u * Math.PI) * 0.6;
        cv.root.quaternion.identity();
        cv.inner.quaternion.copy(_q.copy(q0).slerp(q1, u));
      }
    });
  }

  // ------------------------------------------------------------------ the steps of a play being made (src/input.js)

  /** Makes one step now and shows it: `st` { fromId, toId, hit } */
  previewStep(st, { audio } = {}) {
    const e = this.applyStep(st);
    this.pending.push(e);
    const mover = this.views[e.mover];
    const hop = stepClip(mover, e.A, e.B, { audio, tilt0: e.tilt0, tilt1: e.tilt1 });
    const clip = e.victim === null ? hop : parallel([{ clip: hop }, { clip: hitClip(this.views[e.victim], e.vA, e.vB, { audio, delay: hop.blocking * 0.8 }) }], { name: 'hit' });
    const h = this.stage.animator.play(clip, { speed: 1.4 });
    h.done.then(() => { if (!this.stage.animator.active) this.settle(); });
    return h;
  }

  /** Takes the last pending step back, with its hop backward */
  unpreview({ audio } = {}) {
    const e = this.pending.pop();
    if (!e) return null;
    this.undoStep(e);
    const mover = this.views[e.mover];
    const hop = stepClip(mover, e.A, e.B, { audio, tilt0: e.tilt0, tilt1: e.tilt1 });
    const clip = e.victim === null ? hop : parallel([{ clip: hop }, { clip: hitClip(this.views[e.victim], e.vA, e.vB, { delay: hop.blocking * 0.8 }) }], { name: 'hit' });
    const h = this.stage.animator.play(clip, { reverse: true, speed: 1.6 });
    h.done.then(() => { if (!this.stage.animator.active) this.settle(); });
    return h;
  }

  /** Drops the pending steps at once (a new game, a takeback, the input cleared) */
  dropPending() {
    if (!this.pending.length) return;
    for (let i = this.pending.length - 1; i >= 0; i--) this.undoStep(this.pending[i]);
    this.pending = [];
    this.settle();
  }

  // ------------------------------------------------------------------ at rest

  settle() {
    for (const v of this.views) v.root.visible = false;
    this.stacks.forEach((stack, id) => stack.forEach((i, k) => {
      const v = this.views[i];
      if (v.inClip) return;
      this.place(v, id, k);
      v.root.visible = true;
    }));
    for (const v of this.views) if (v.inClip) v.root.visible = true;
    this.dieViews.forEach((pair, s) => pair.forEach((d, i) => {
      const on = this.dice?.side === s;
      d.root.visible = on;
      if (!on) return;
      const rest = this.dice.rest ?? this.diceRestDefault(s);
      d.root.position.copy(rest[i].p);
      d.root.quaternion.copy(rest[i].q);
      d.root.scale.setScalar(1);
      d.inner.quaternion.copy(faceTurn(this.dice.values[i], rest[i].up));
    }));
    const cv = this.cubeView;
    cv.root.visible = this.cube.on !== false;
    cv.root.position.copy(this.cubePlace(this.cube));
    cv.root.quaternion.identity();
    cv.showValue(this.cubeFace(this.cube));
  }

  setOrientation(side) { this.orientation = side === 1 ? 1 : 0; this.board.setOrientation(this.orientation); }
  setLabels(on) { this.labels = !!on; this.board.setLabels(on); }

  // ------------------------------------------------------------------ input

  /** The point under the pointer: the dice, the cube, a point, the bar or the tray */
  pick(x, y) {
    const p = this.stage.boardPoint(x, y, 0.15);
    if (!p) return null;
    if (this.dice) {
      const rest = this.dice.rest ?? this.diceRestDefault(this.dice.side);
      if (rest.some((r) => Math.hypot(r.p.x - p.x, r.p.z - p.z) < DIE * 1.1)) return DICE;
    }
    const c = this.cubePlace(this.cube);
    const pc = this.stage.boardPoint(x, y, c.y);
    if (pc && Math.abs(pc.x - c.x) < CUBE_SIZE * 0.8 && Math.abs(pc.z - c.z) < CUBE_SIZE * 0.8) return CUBE;
    return this.floor(x, y);
  }

  floor(x, y) {
    const p = this.stage.boardPoint(x, y, 0);
    this.lastFloor = p ? { x: p.x, z: p.z } : null;
    if (!p) return null;
    const b = this.board;
    if (Math.abs(p.x) > b.hx || Math.abs(p.z) > b.hz) return null;
    // the gap between the point rows in the roller's quarter: the dice's place
    const dx = Math.abs(p.x - this.stripX(this.sideToMove));
    if (Math.abs(p.z) < 0.5 && dx < b.fieldW / 2) return DICE;
    return b.at(p.x, p.z);
  }

  /** A drag: the point's top checker lifts and follows the finger over the board; dragEnd puts it back (the step then hops it) */
  dragStart(point) {
    const s = this.stacks[point];
    if (!s?.length) return null;
    return { v: this.views[s[s.length - 1]], id: point, k: s.length - 1 };
  }

  dragMove(d, x, y) {
    if (!d) return;
    const p = this.stage.boardPoint(x, y, 0.35);
    if (!p) return;
    const b = this.board;
    d.v.root.position.set(Math.max(-b.hx, Math.min(b.hx, p.x)), 0.35, Math.max(-b.hz, Math.min(b.hz, p.z)));
    d.v.body.position.y = 0;
    d.v.body.rotation.x = 0;
  }

  dragEnd(d) { if (d && this.stacks[d.id]?.[d.k] !== undefined && this.views[this.stacks[d.id][d.k]] === d.v) this.place(d.v, d.id, d.k); }

  /** The tap's magnet: of the points `ids`, the one nearest where the last tap met the board (in its half, for a point; the bar and
   *  the tray by their x), if within 1.25 columns of it; else null. A point is a column about 20–26 CSS px wide on a phone */
  nearest(ids) {
    const p = this.lastFloor, b = this.board;
    if (!p || Math.abs(p.z) > b.hz + b.col) return null;
    let best = null, bd = Infinity;
    for (const id of ids) {
      let x;
      if (id === BAR[0] || id === BAR[1]) x = b.barX;
      else if (id === OFF[0] || id === OFF[1]) x = b.trayX;
      else if (id >= 0 && id < 24) {
        const c = b.column(id);
        if (c.near ? p.z < -0.1 : p.z > 0.1) continue;
        x = c.x;
      } else continue;
      const d = Math.abs(p.x - x);
      if (d < bd) { bd = d; best = id; }
    }
    return bd <= b.col * 1.25 ? best : null;
  }

  highlight({ selected, targets, hint, glow, arrows }) {
    const b = this.board;
    b.markers((targets?.quiet ?? []).filter((id) => id < 28), (targets?.captures ?? []).filter((id) => id < 28));
    b.glow([...(glow ?? []), ...(selected ?? [])].filter((id) => id < 28));
    let arr = arrows ?? [];
    if (!arrows?.length && hint?.steps) arr = hint.steps.map((s) => [s.fromId, s.toId]);
    b.arrows(arr);
    const top = (id) => { const s = this.stacks[id]; return s?.length ? this.views[s[s.length - 1]] : null; };
    this.selected = selected?.length ? top(selected[0]) : null;
  }

  update(dt, time) {
    this.board.update(time);
    idleDiscs(this.views, { params: STILL, time, dt, sideToMove: this.sideToMove, selected: this.selected, frozen: this.stage.frozen });
    // the offered cube turns slowly above the bar
    if (this.cube.offered >= 0 && !this.stage.animator.busy) this.cubeView.root.rotation.y = (time * 0.8) % TAU;
  }

  get animating() { return !!this.selected || this.cube.offered >= 0; }

  shake(point) {
    const s = this.stacks[point];
    const v = s?.length ? this.views[s[s.length - 1]] : null;
    if (!v) return;
    const start = performance.now();
    const tick = () => {
      const t = (performance.now() - start) / 1000;
      v.idleG.position.x = t < 0.3 ? Math.sin(t * 60) * 0.05 * (1 - t / 0.3) : 0;
      this.stage.requestRender();
      if (t < 0.3) requestAnimationFrame(tick);
    };
    tick();
  }

  /** The keyboard cursor: along the points as the screen shows them, the bar and the tray at the ends */
  step(cursor, dx, dy, side) {
    const order = [];
    for (let k = 0; k < 12; k++) order.push(11 - k); // near row, left to right: ids 11..0
    const far = [];
    for (let k = 0; k < 12; k++) far.push(12 + k); // far row, left to right: ids 12..23
    if (cursor === null || cursor === undefined || cursor >= 24) return side === 1 ? 18 : 5;
    const near = cursor < 12;
    const row = near ? order : far;
    let i = row.indexOf(cursor) + dx * (side === 1 ? -1 : 1);
    i = Math.max(0, Math.min(11, i));
    const flip = dy !== 0 && ((dy < 0) === (side === 1 ? !near : near));
    if (flip) return (near ? far : order)[i];
    return row[i];
  }

  // ------------------------------------------------------------------ tests

  /** The scene against the rules (the playtests): every stack as the state says, every checker on its slot, nothing else showing */
  checkScene(state, { animating } = {}) {
    const problems = [];
    const want = (id) => {
      if (id < 24) { const v = state.p[id]; return [Math.abs(v), v > 0 ? 0 : 1]; }
      if (id === BAR[0] || id === BAR[1]) { const s = id - 24; return [state.bar[s], s]; }
      const s = id - 26;
      return [state.off[s], s];
    };
    for (let id = 0; id < 28; id++) {
      const [n, side] = want(id);
      const stack = this.stacks[id];
      if (stack.length !== n) { problems.push(`${id}: ${stack.length} checkers, the rules say ${n}`); continue; }
      stack.forEach((i, k) => {
        const v = this.views[i];
        if (v.side !== side) problems.push(`${id}: a checker of side ${v.side}`);
        if (!v.root.visible) problems.push(`${id}: invisible`);
        if (!animating) {
          const { at } = this.slot(id, k);
          if (Math.hypot(v.root.position.x - at.x, v.root.position.z - at.z) > 0.05) problems.push(`${id}/${k}: misplaced`);
        }
      });
    }
    if (!animating && this.pending.length) problems.push(`${this.pending.length} pending steps`);
    if (!animating) {
      const shown = state.phase === 'move' ? state.turn : null;
      if (shown !== null && this.dice?.side !== shown) problems.push(`the dice: side ${this.dice?.side} shown, ${shown} to move`);
      if (this.dice && shown !== null && this.dice.values.join() !== state.dice.join()) problems.push(`the dice: ${this.dice.values} shown, ${state.dice}`);
      if (state.opt?.cube !== false && (this.cube.value !== state.cube || this.cube.owner !== state.owner)) problems.push(`the cube: ${this.cube.value}/${this.cube.owner} vs ${state.cube}/${state.owner}`);
    }
    return problems;
  }

  /** Where a point is on screen (the test hooks, Pip): a point's top checker or its middle, the dice, the cube */
  screenOf(point, y = 0.1) {
    if (point === DICE) {
      const x = this.stripX(this.dice?.side ?? this.sideToMove);
      const rest = this.dice?.rest;
      const p = rest ? rest[0].p.clone().add(rest[1].p).multiplyScalar(0.5) : new Vector3(x, 0, 0);
      return this.stage.toScreen(p.x, DIE / 2, p.z);
    }
    if (point === CUBE) { const c = this.cubePlace(this.cube); return this.stage.toScreen(c.x, c.y, c.z); }
    const s = this.stacks[point];
    if (s?.length && point < 24) {
      const { at } = this.slot(point, Math.min(s.length, 5) - 1);
      return this.stage.toScreen(at.x, at.y + y, at.z);
    }
    if (point >= 24 && point < 28) { const { at } = this.slot(point, 0); return this.stage.toScreen(at.x, at.y + y, at.z); }
    const p = this.board.pos(point);
    return this.stage.toScreen(p.x, y, p.z);
  }
}

/** The cube's value → the die face that shows it (2 → 1, 4 → 2 … 64 → 6) */
const faceOf = (v) => (v <= 1 ? 6 : Math.round(Math.log2(v)));
