// The Connect 5 board and stones on the stage: Go's goban (the shared line board, 9–19, on legs, on a stone terrace beside two bowls)
// and its instanced slate and shell stones. The clips: a stone drops with a clack; in the Swap opening the stones flip over and change
// colour; the game's finale lights up the winning five one by one, and a gust sweeps the island. The last stone is marked, and the
// winning five stay lit. The view interface is in shared/API.md.
import { Vector3, Color, Mesh, LatheGeometry, Vector2, SphereGeometry, CylinderGeometry, Group } from 'three';
import { LineBoard } from '@board/shared/render/boards/lines.js';
import { StoneSet, STONE_LOOKS } from '@board/shared/render/pieces/stones.js';
import { dropClip } from '@board/shared/anim/clips.js';
import { Clip, seg, bump, smooth } from '@board/shared/anim/timeline.js';
import { Burst, Shockwave, Streaks } from '@board/shared/render/fx/particles.js';
import { gust, gustDir } from '@board/shared/destruction/wind.js';
import { createToonMaterial, createPieceMaterial } from '@board/shared/render/materials.js';
import { at as stoneAt } from './rules.js';

export const BOARD_WIDTH = 9.4;
export const MARGIN = 0.85;
/** World units per cell for a board size (the tools' tap-target checks) */
export const cellOf = (n) => BOARD_WIDTH / (n - 1 + MARGIN * 2);
const WOOD = '#dcb36a', EDGE = '#a97a3c';
const GLOW = new Color('#ffd27a');

/**
 * The goban's surroundings (env.dress): a flagstone terrace on the plateau and a bowl of stones at each player's right hand. The
 * board's top is at y = 0 like every board, and the plateau only 0.14 below it, so the goban's legs stand inside the plateau (a raised
 * goban needs the stage to know the board's height: a shared request).
 */
export function dressGoban(group, tier) {
  const half = BOARD_WIDTH / 2;
  const flag = createToonMaterial({ color: '#a99c8a' }, 'terrace');
  const terrace = new Mesh(new CylinderGeometry(6.7, 6.8, 0.07, 8, 1).rotateY(Math.PI / 8), flag);
  terrace.position.y = -0.115;
  terrace.receiveShadow = tier.shadows !== 'blob';
  group.add(terrace);
  const bowlGeo = new LatheGeometry([[0, 0], [0.5, 0.02], [0.62, 0.15], [0.64, 0.34], [0.58, 0.4], [0.53, 0.35]].map(([x, y]) => new Vector2(x, y)), Math.max(12, tier.segments ?? 20));
  const wood = createToonMaterial({ color: '#7a4a24' }, 'bowl');
  STONE_LOOKS.forEach((look, i) => {
    const g = new Group();
    const bowl = new Mesh(bowlGeo, wood);
    bowl.castShadow = tier.shadows !== 'blob';
    const heap = new Mesh(new SphereGeometry(0.5, 16, 6, 0, Math.PI * 2, 0, Math.PI / 2), createPieceMaterial(look));
    heap.scale.y = 0.4;
    heap.position.y = 0.28;
    g.add(bowl, heap);
    g.position.set(i === 0 ? half + 0.75 : -half - 0.75, -0.08, i === 0 ? 2.3 : -2.3);
    group.add(g);
  });
}

export class Connect5View {
  constructor(stage) {
    this.stage = stage;
    this.n = 15;
    this.cells = new Int8Array(15 * 15).fill(-1);
    this.history = [];
    this.nextColour = 0;
    this.orientation = 0;
    this.labels = true;
    stage.rig.setPitch({ portrait: 74, landscape: 64 });
    this.build(stage.tier);
  }

  build(tier) {
    const stage = this.stage, n = this.n;
    this.board = new LineBoard({
      cols: n, rows: n, width: BOARD_WIDTH, margin: MARGIN, wood: WOOD, edge: EDGE, legs: true, thickness: 0.42, labels: 'go',
      textureSize: Math.max(1024, tier.boardTex ?? 1024) * (n >= 15 && tier.name !== 'low' ? 2 : 1), receiveShadow: tier.shadows !== 'blob'
    });
    this.board.setOrientation(this.orientation);
    this.board.setLabels(this.labels);
    stage.scene.add(this.board.group);
    stage.setBoard({ hx: this.board.hx, hz: this.board.hz, height: 0.25 });
    // Low leaves the outline hulls out of 19×19, where they'd be under a pixel
    this.stones = new StoneSet(this.board, { segments: Math.min(24, tier.segments ?? 20), outlines: tier.name !== 'low' || n < 19 });
    stage.scene.add(this.stones.group);
    this.stones.set(this.cells);
  }

  dispose() {
    this.stones.dispose();
    this.board.dispose();
  }

  /** A graphics level change: everything rebuilt, the same stones */
  rebuild(tier) {
    this.dispose();
    this.build(tier);
    this.history = this.history.map((h) => ({ ...h, stale: true }));
  }

  resize(n) {
    if (n === this.n) return;
    this.dispose();
    this.n = n;
    this.cells = new Int8Array(n * n).fill(-1);
    this.build(this.stage.tier);
    this.stage.rig.refit();
  }

  pos(point, y = 0) { const p = this.board.pos(point); return new Vector3(p.x, y, p.z); }

  reset(state) {
    this.resize(state.n);
    for (let p = 0; p < state.n * state.n; p++) this.cells[p] = stoneAt(state, p);
    this.stones.settle();
    this.stones.set(this.cells);
    this.stones.setLast(state.last >= 0 ? state.last : null);
    this.nextColour = state.stone;
    this.history = [];
  }

  /** The bookkeeping changes at once; the clip shows it */
  forward(rec, opts = {}) {
    const before = rec.swap ? this.cells.slice() : null;
    if (rec.swap) for (const { point, piece } of rec.change.changes) this.cells[point] = piece.side;
    else this.cells[rec.at] = rec.colour;
    this.history.push({ rec, before });
    this.stones.set(this.cells);
    if (opts.silent) return null;
    return this.clipFor(rec, before, opts);
  }

  again(opts = {}) {
    const h = this.history[this.history.length - 1];
    if (!h || h.stale) return null;
    return this.clipFor(h.rec, h.before, opts);
  }

  backward() {
    const h = this.history.pop();
    if (!h) return;
    if (h.rec.swap) this.cells.set(h.before);
    else this.cells[h.rec.at] = -1;
    this.stones.settle();
    this.stones.set(this.cells);
  }

  clipFor(rec, before, { audio } = {}) {
    if (rec.swap) return this.flipClip(before, { audio });
    const mesh = this.stones.lift(rec.at, rec.colour);
    const drop = dropClip(this.stage, mesh, this.pos(rec.at), { audio, height: 0.8 });
    // before it falls the stone isn't there: hidden at t = 0, so the rewind ends with it gone
    return new Clip({
      name: 'stone', duration: drop.duration, blocking: drop.blocking, events: drop.events,
      begin: (r) => drop.begin(r), dispose: () => drop.dispose(),
      apply: (t) => { drop.apply(t); mesh.visible = t > 0; }
    });
  }

  /** The swap: every stone rises, turns over and lands the other colour */
  flipClip(before, { audio }) {
    const pts = [];
    for (let p = 0; p < before.length; p++) if (before[p] >= 0) pts.push(p);
    const mats = [];
    const items = pts.map((p, i) => {
      const from = before[p];
      const mesh = this.stones.lift(p, from);
      const a = mesh.material, b = this.stones.mats[from ^ 1].clone();
      mats.push(b);
      return { mesh, a, b, at: this.pos(p), delay: i * 0.12, yaw: mesh.rotation.y };
    });
    const dur = 0.75 + items.length * 0.12;
    return new Clip({
      name: 'swap', duration: dur + 0.1, blocking: dur,
      events: items.map((it) => ({ at: it.delay + 0.55, fn: () => audio?.clack(0.6) })).concat([{ at: 0.05, fn: () => audio?.whoosh(0.4) }]),
      dispose: () => { for (const it of items) if (it.mesh.material !== it.a) it.mesh.material = it.a; mats.forEach((m) => m.dispose()); },
      apply: (t) => {
        for (const it of items) {
          const u = seg(t, it.delay, it.delay + 0.6);
          it.mesh.position.set(it.at.x, 0.002 + 0.5 * bump(u, 0, 1), it.at.z);
          it.mesh.rotation.set(Math.PI * smooth(u), it.yaw, 0);
          it.mesh.material = u < 0.5 ? it.a : it.b;
          // upside down, the stone's flat underside would show: keep it the right way up once it has turned
          if (u >= 1) it.mesh.rotation.set(0, it.yaw, 0);
        }
      }
    });
  }

  /** The winning five light up one after another, then a gust sweeps the island */
  finale(match, { audio } = {}) {
    const r = match.result;
    if (!r || r.reason !== 'five' || !r.line) return null;
    const line = r.line.slice();
    const colour = this.cells[line[0]];
    const items = line.map((p, i) => {
      const mesh = this.stones.lift(p, colour);
      return { mesh, at: this.pos(p), delay: 0.12 + i * 0.14 };
    });
    const lit = 0.12 + line.length * 0.14 + 0.25;
    const centre = items.reduce((v, it) => v.add(it.at), new Vector3()).multiplyScalar(1 / items.length);
    const gdir = gustDir(centre.x, centre.z);
    const scale = this.stage.tier.particles;
    let fx = [];
    const clip = new Clip({
      name: 'finale', duration: lit + 2.6, blocking: lit + 0.5,
      events: [...items.map((it, i) => ({ at: it.delay, fn: () => audio?.clack(0.35 + i * 0.12) })), { at: lit, fn: () => { audio?.chime?.(); audio?.wind(1.1); } }],
      begin: () => {
        items.forEach((it, i) => { it.mesh = this.stones.lift(line[i], colour); });
        fx = [
          new Shockwave(centre.clone().setY(0.02), '#ffe0a0', 4.5, 0.8),
          new Burst({ origin: centre.clone().setY(0.4), seed: line[0] + 1, count: Math.round(60 * scale), speed: 4.5, up: 3, gravity: -5, life: 1.1, size: 0.09, color: '#ffd27a', additive: true, drag: 2 }),
          new Streaks({ count: Math.round(60 * scale), seed: line[0] + 2, dir: gdir, start: 0.2, span: 2.2 })
        ];
        for (const f of fx) this.stage.scene.add(f.object);
      },
      // the five stay lit after the clip (they are lifted out of the instances until the next game or the rewind)
      dispose: () => { fx.forEach((f) => f.dispose()); fx = []; },
      apply: (t) => {
        for (const it of items) {
          const u = seg(t, it.delay, it.delay + 0.35);
          const glow = u > 0 ? 0.45 + 0.55 * bump(u, 0, 1) - 0.15 * seg(t, lit + 0.4, lit + 1.4) : 0;
          it.mesh.position.set(it.at.x, 0.002 + 0.22 * bump(u, 0, 1), it.at.z);
          it.mesh.material.emissive?.copy(GLOW).multiplyScalar(glow * 0.55);
        }
        const te = t - lit;
        for (const f of fx) f.setTime(te);
        clip.wind = te >= 0 ? gust(te) : 0;
        clip.shake = te >= 0 ? Math.max(0, 1 - te / 0.5) * 0.5 : 0;
      }
    });
    return clip;
  }

  settle() {
    this.stones.settle();
    this.stones.set(this.cells);
  }

  setOrientation(side) { this.orientation = side; this.board.setOrientation(side); }
  setLabels(on) { this.labels = on; this.board.setLabels(on); }

  /** The point under the pointer: the board's intersection (stones don't need picking) */
  pick(x, y) { return this.floor(x, y); }
  floor(x, y) {
    const p = this.stage.boardPoint(x, y, 0);
    return p ? this.board.at(p.x, p.z) : null;
  }

  /** The two-tap ghost: the colour of the next stone (in the Swap opening Black also places a white one) */
  ghost(point, side) {
    this.ghostPoint = point;
    this.stones.setGhost(point, this.nextColour ?? side);
    this.stage.requestRender();
  }

  highlight({ last, cursor, ghost, hint, glow, arrows, match }) {
    if (match) this.nextColour = match.state.stone;
    const marks = [];
    const result = match?.result;
    if (result?.line) for (const p of result.line) marks.push([p, 'selected']);
    if (hint?.at !== undefined) marks.push([hint.at, 'hint']);
    if (cursor !== null && cursor !== undefined) marks.push([cursor, 'hover']);
    this.board.highlight(marks);
    this.board.markers([], []);
    this.board.glow(glow ?? []);
    this.board.arrows(arrows ?? []);
    this.stones.setLast(last?.at ?? null);
    // the ghost takes the next stone's colour (in the Swap opening Black places a white stone too)
    if (ghost !== null && ghost !== undefined) this.ghost(ghost);
  }

  update(dt, time) {
    this.board.update(time);
    this.stones.update(time);
  }

  /** The last stone's marker pulses: keep frames coming while a ghost or marker shows */
  get animating() { return this.ghostPoint !== null && this.ghostPoint !== undefined; }

  /** A refused tap: the ghost (or the point) shivers */
  shake(point) {
    const g = this.stones.ghost;
    if (!g.visible) return;
    const x0 = g.position.x, start = performance.now();
    const tick = () => {
      const t = (performance.now() - start) / 1000;
      g.position.x = x0 + (t < 0.3 ? Math.sin(t * 60) * 0.04 * (1 - t / 0.3) : 0);
      this.stage.requestRender();
      if (t < 0.3) requestAnimationFrame(tick);
    };
    tick();
  }

  /** The keyboard cursor: arrows move it a point, as the screen shows the board */
  step(cursor, dx, dy, side) {
    const n = this.n, mid = (n >> 1) * n + (n >> 1);
    if (cursor === null || cursor === undefined) return mid;
    const s = side === 1 ? -1 : 1;
    const x = Math.max(0, Math.min(n - 1, (cursor % n) + dx * s)), y = Math.max(0, Math.min(n - 1, Math.floor(cursor / n) + dy * s));
    return y * n + x;
  }

  /** The scene against the rules: a stone of the right colour on every point that has one, and nothing else */
  checkScene(state, { animating, over } = {}) {
    const problems = [];
    if (state.n !== this.n) return [`board ${this.n}×${this.n} for a ${state.n}×${state.n} game`];
    for (let p = 0; p < state.n * state.n; p++) {
      const want = stoneAt(state, p);
      if (this.cells[p] !== want) problems.push(`${p}: ${this.cells[p]} vs ${want}`);
      if (this.stones.board_[p] !== want) problems.push(`${p}: shown ${this.stones.board_[p]} vs ${want}`);
      if (problems.length > 5) break;
    }
    if (!animating && !over && this.stones.loose.size) problems.push(`${this.stones.loose.size} stones left out of place`);
    return problems;
  }

  screenOf(point, y = 0.05) { const p = this.board.pos(point); return this.stage.toScreen(p.x, y, p.z); }
}
