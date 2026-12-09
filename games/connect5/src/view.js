// The Connect 5 board and stones on the stage: the shared goban (shared/src/render/goban.js: Go's board, 9–19, on legs, on a stone
// terrace beside two bowls, with its instanced slate and shell stones, the drop, the ghost, the marker, picking and the scene check).
// What's Connect 5's own: in the Swap opening the stones flip over and change colour, the game's finale lights up the winning five one
// by one and a gust sweeps the island, and the winning five stay lit. The view interface is in shared/API.md.
import { Vector3, Color } from 'three';
import { GobanView, dressGoban, gobanCell } from '@board/shared/render/goban.js';
import { Clip, seg, bump, smooth } from '@board/shared/anim/timeline.js';
import { Burst, Shockwave, Streaks } from '@board/shared/render/fx/particles.js';
import { gust, gustDir } from '@board/shared/destruction/wind.js';
import { at as stoneAt } from './rules.js';

export { dressGoban };
/** World units per cell for a board size (the tools' tap-target checks) */
export const cellOf = gobanCell;
const GLOW = new Color('#ffd27a');

export class Connect5View extends GobanView {
  constructor(stage) {
    super(stage, { n: 15 });
  }

  stoneAt(state, point) { return stoneAt(state, point); }
  sizeOf(state) { return state.n; }
  lastOf(state) { return state.last >= 0 ? state.last : null; }
  /** The ghost's colour: the next stone's (in the Swap opening Black also places a white one) */
  nextColour(match) { return match.state.stone; }

  reset(state) {
    super.reset(state);
    this.ghostColour = state.stone;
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
    return this.dropClip(rec.at, rec.colour, { audio });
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

  /** The winning five stay marked; the rest are every stone game's marks */
  highlight(o) {
    const marks = [];
    const result = o.match?.result;
    if (result?.line) for (const p of result.line) marks.push([p, 'selected']);
    this.baseMarks(o, marks);
  }
}
