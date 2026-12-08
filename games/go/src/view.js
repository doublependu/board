// The Go board and stones on the stage: the shared goban (shared/src/render/goban.js: the line board 5–19 on legs, on a stone terrace
// beside two bowls, and its instanced slate and shell stones). The clips: a stone drops with a clack and a ripple; a captured chain
// trembles, cracks and crumbles into pebbles that the gust blows off the island (shared crumbleClip: analytic paths, so 30 stones at
// once cost nothing to bake). After two passes the count shows on the board: small squares on every point each side holds, dead stones
// included; the game's end counts them in, sweeping across the board. The score estimate (a setting) shows the same squares while
// you play. All clips are pure in time (tests/view.test.mjs), so the rewind is exact.
import { Mesh, InstancedMesh, PlaneGeometry, MeshBasicMaterial, Object3D, Color, Vector3, Group } from 'three';
import { GobanView } from '@board/shared/render/goban.js';
import { STONE_LOOKS } from '@board/shared/render/pieces/stones.js';
import { crumbleClip, parallel } from '@board/shared/anim/clips.js';
import { Clip, seg, smooth } from '@board/shared/anim/timeline.js';
import { Streaks, Shockwave } from '@board/shared/render/fx/particles.js';
import { gust, gustDir } from '@board/shared/destruction/wind.js';
import { patchWarp } from '@board/shared/render/materials.js';
import { areaMap, estimateDead } from './board.js';
import { live } from './live.js';

const MARK_COLOURS = ['#17171d', '#fbf7ee'];

/** The count's squares: one instanced square per colour (two draw calls), on the empty points each side holds and on dead stones */
class Territory {
  constructor(board, stoneHeight) {
    this.board = board;
    this.top = stoneHeight + 0.012;
    const s = board.cell * 0.34;
    const geo = new PlaneGeometry(s, s).rotateX(-Math.PI / 2);
    const max = board.cols * board.rows;
    this.group = new Group();
    this.meshes = MARK_COLOURS.map((c, i) => {
      const m = new InstancedMesh(geo, patchWarp(new MeshBasicMaterial({ color: new Color(c), transparent: true, opacity: i ? 0.92 : 0.85, depthWrite: false }), `territory${i}`), max);
      m.count = 0;
      m.renderOrder = 5;
      m.frustumCulled = false;
      this.group.add(m);
      return m;
    });
    this.dummy = new Object3D();
    this.items = [[], []]; // per colour: [{ point, y, x }] in the order they're counted (left to right)
    this.shown = [1, 1];
  }

  /** owner: per point 1 Black, 2 White, 0 nobody; stones: the cells (-1 empty) */
  set(owner, cells) {
    this.items = [[], []];
    if (owner) {
      for (let p = 0; p < owner.length; p++) {
        if (!owner[p]) continue;
        const c = owner[p] - 1;
        if (cells[p] === c) continue; // a live stone counts itself: no square
        const at = this.board.pos(p);
        this.items[c].push({ x: at.x, z: at.z, y: cells[p] >= 0 ? this.top : 0.006 });
      }
      for (const list of this.items) list.sort((a, b) => a.x - b.x || b.z - a.z);
    }
    this.draw();
  }

  /** How much of each colour's count shows (the finale counts them in) */
  reveal(black, white) { this.shown = [black, white]; this.draw(); }

  draw() {
    const d = this.dummy;
    this.items.forEach((list, c) => {
      const k = Math.round(list.length * this.shown[c]);
      for (let i = 0; i < k; i++) {
        d.position.set(list[i].x, list[i].y, list[i].z);
        d.updateMatrix();
        this.meshes[c].setMatrixAt(i, d.matrix);
      }
      this.meshes[c].count = k;
      this.meshes[c].instanceMatrix.needsUpdate = true;
    });
  }

  get total() { return this.items[0].length + this.items[1].length; }

  dispose() {
    this.group.removeFromParent();
    this.meshes[0].geometry.dispose();
    this.meshes.forEach((m) => m.material.dispose());
  }
}

/** A move with nothing to animate (a pass, the marking): the controller always plays a clip */
const still = (name) => new Clip({ name, duration: 0, apply: () => {} });

export class GoView extends GobanView {
  constructor(stage) {
    super(stage, { n: 9 });
    this.countKey = null;
  }

  stoneAt(state, point) { return state.b[point] ? state.b[point] - 1 : -1; }
  sizeOf(state) { return state.n; }
  nextColour(match) { return match.turn; }

  build(tier) {
    super.build(tier);
    this.territory = new Territory(this.board, this.stones.h);
    this.stage.scene.add(this.territory.group);
    this.countKey = null;
  }

  dispose() {
    this.territory?.dispose();
    super.dispose();
  }

  reset(state) {
    super.reset(state);
    this.countKey = null;
    this.showCount(state);
  }

  /** The bookkeeping changes at once; the clip shows it */
  forward(rec, opts = {}) {
    this.history.push({ rec });
    if (rec.at !== undefined && !rec.mark) {
      this.cells[rec.at] = rec.color - 1;
      for (const q of rec.captured) this.cells[q] = -1;
      this.stones.set(this.cells);
    }
    if (opts.silent) return null;
    return this.clipFor(rec, opts);
  }

  again(opts = {}) {
    const h = this.history[this.history.length - 1];
    if (!h || h.stale) return null;
    if (h.rec.at === undefined || h.rec.mark) return null;
    return this.clipFor(h.rec, opts);
  }

  backward() {
    const h = this.history.pop();
    if (!h) return;
    const rec = h.rec;
    if (rec.at !== undefined && !rec.mark) {
      this.cells[rec.at] = -1;
      for (const q of rec.captured) this.cells[q] = 2 - rec.color; // the other colour: (3 - color) - 1
      this.stones.settle();
      this.stones.set(this.cells);
    }
  }

  clipFor(rec, { audio, key } = {}) {
    if (rec.at === undefined || rec.mark) return still(rec.pass ? 'pass' : 'mark');
    const drop = this.dropClip(rec.at, rec.color - 1, { audio });
    if (!rec.captured.length) return drop;
    const colour = 2 - rec.color;
    const from = this.pos(rec.at);
    // the captured chain cracks from the stone that took it outwards
    const order = rec.captured.slice().sort((a, b) => this.pos(a).distanceTo(from) - this.pos(b).distanceTo(from));
    const stones = order.map((p, i) => ({ mesh: this.stones.lift(p, colour), at: this.pos(p), color: colour, delay: 0.22 + Math.min(0.5, i * 0.035) }));
    const seed = String(key ?? rec.at).split('').reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7);
    const crumble = crumbleClip(this.stage, stones, { audio, looks: STONE_LOOKS, radius: this.stones.r, seed, pebbles: Math.round(3 + this.stage.tier.particles * 5) });
    // the crumble starts with the drop (so every part is posed at every t); its stones' delays, and its sounds, wait for the landing
    const crack = new Clip({
      name: 'crumble', duration: crumble.duration, blocking: crumble.blocking, events: crumble.events.map((e) => ({ ...e, at: e.at + 0.22 })),
      begin: (r) => crumble.begin(r), dispose: () => crumble.dispose(),
      apply: (t) => { crumble.apply(t); crack.wind = crumble.wind; crack.shake = crumble.shake; }
    });
    return parallel([{ clip: drop }, { clip: crack }], { name: 'capture' });
  }

  /** The count on the board: after two passes (the marking), at the end, or the score estimate while you play (a setting) */
  showCount(state, { force = false } = {}) {
    live.estimate = !!this.stage.settings?.rules?.estimate;
    const estimate = live.estimate && state.mode === 'go' && state.phase === 'play';
    const key = state.phase !== 'play' ? `${state.key}` : estimate ? `e:${state.hash}` : 'none';
    if (key === this.countKey && !force) return;
    this.countKey = key;
    if (state.phase === 'play' && !estimate) { this.territory.set(null); return; }
    if (state.mode === 'capture') { this.territory.set(null); return; }
    const dead = state.phase === 'play' ? estimateDead(state.b, state.n, state.turn + 1) : state.dead;
    this.territory.set(areaMap(state.b, state.n, dead), this.cells);
  }

  highlight(o) {
    if (o.match) this.showCount(o.match.state);
    this.baseMarks(o);
  }

  /** The end by the count: the squares sweep in across the board, Black's then White's, and the gust lifts the petals */
  finale(match, { audio } = {}) {
    const r = match.result;
    if (!r || !r.score) return null;
    this.showCount(match.state, { force: true });
    const total = this.territory.total;
    const sweep = Math.min(2.2, 0.6 + total * 0.02);
    const centre = new Vector3();
    const gdir = gustDir(0, 0);
    let fx = [];
    const clip = new Clip({
      name: 'count', duration: sweep * 2 + 2.4, blocking: sweep * 2 + 0.6,
      events: [
        ...Array.from({ length: 6 }, (_, i) => ({ at: (i * sweep * 2) / 6 + 0.05, fn: () => audio?.clack(0.25 + i * 0.05) })),
        { at: sweep * 2 + 0.1, fn: () => { audio?.chime?.(); audio?.wind(0.9); } }
      ],
      begin: () => {
        fx = [new Shockwave(centre.clone().setY(0.03), '#ffe0a0', 5, 0.9), new Streaks({ count: Math.round(50 * this.stage.tier.particles), seed: 5, dir: gdir, start: 0.1, span: 2 })];
        for (const f of fx) this.stage.scene.add(f.object);
      },
      dispose: () => { fx.forEach((f) => f.dispose()); fx = []; this.territory.reveal(1, 1); },
      apply: (t) => {
        this.territory.reveal(smooth(seg(t, 0, sweep)), smooth(seg(t, sweep, sweep * 2)));
        const te = t - sweep * 2;
        for (const f of fx) f.setTime(te);
        clip.wind = te >= 0 ? gust(te) * 0.8 : 0;
      }
    });
    return clip;
  }

  update(dt, time) {
    super.update(dt, time);
  }
}

export { dressGoban } from '@board/shared/render/goban.js';
