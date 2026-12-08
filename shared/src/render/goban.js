// The goban, for the games played with stones on Go's board (Go; Connect 5 could use it too: see ai/next_0/go.md): the shared line
// board (5×5 to 19×19, on legs, with Go's coordinates), its instanced slate and shell stones, the flagstone terrace and the two bowls
// it stands beside (env.dress), and a base view that does what every stone game's view does: show a position, drop a stone (pure in
// time, so the rewind is exact), the ghost stone, the last stone's marker, the keyboard cursor, picking, and the scene check.
//
//   import { GobanView, dressGoban } from '@board/shared/render/goban.js';
//   class MyView extends GobanView {
//     stoneAt(state, point) → -1 | 0 | 1;  sizeOf(state) → n;  lastOf(state) → point | null;  nextColour(match) → 0 | 1
//     forward(rec, opts), again(opts), backward()   (the base's dropClip(point, colour, opts) is the placed stone's clip)
//   }
//   boot({ createView: (stage) => new MyView(stage, { n: 9 }), env: { dress: dressGoban, … } })
import { Vector3, Mesh, LatheGeometry, Vector2, SphereGeometry, CylinderGeometry, Group } from 'three';
import { LineBoard } from './boards/lines.js';
import { StoneSet, STONE_LOOKS } from './pieces/stones.js';
import { createToonMaterial, createPieceMaterial } from './materials.js';
import { dropClip } from '../anim/clips.js';
import { Clip } from '../anim/timeline.js';

// margin: from the outer lines to the board's edge, in cells. At 0.85 the coordinates (0.47 cells out) sat under the edge stones (0.48
// cells round), and the far row's were hidden by the stones' height; at 1.15 they show beside them
export const GOBAN = { width: 9.4, margin: 1.15, wood: '#dcb36a', edge: '#a97a3c', thickness: 0.42 };
/** World units per cell for a board size (the tools' tap-target checks) */
export const gobanCell = (n) => GOBAN.width / (n - 1 + GOBAN.margin * 2);

/**
 * The goban's surroundings (env.dress): a flagstone terrace on the plateau and a bowl of stones at each player's right hand. The
 * board's top is at y = 0 like every board, and the plateau only 0.14 below it, so the goban's legs stand inside the plateau.
 */
export function dressGoban(group, tier, { width = GOBAN.width, looks = STONE_LOOKS, terrace = '#a99c8a', bowl = '#7a4a24' } = {}) {
  const half = width / 2;
  const flag = createToonMaterial({ color: terrace }, 'terrace');
  const floor = new Mesh(new CylinderGeometry(6.7, 6.8, 0.07, 8, 1).rotateY(Math.PI / 8), flag);
  floor.position.y = -0.115;
  floor.receiveShadow = tier.shadows !== 'blob';
  group.add(floor);
  const bowlGeo = new LatheGeometry([[0, 0], [0.5, 0.02], [0.62, 0.15], [0.64, 0.34], [0.58, 0.4], [0.53, 0.35]].map(([x, y]) => new Vector2(x, y)), Math.max(12, tier.segments ?? 20));
  const wood = createToonMaterial({ color: bowl }, 'bowl');
  looks.forEach((look, i) => {
    const g = new Group();
    const b = new Mesh(bowlGeo, wood);
    b.castShadow = tier.shadows !== 'blob';
    const heap = new Mesh(new SphereGeometry(0.5, 16, 6, 0, Math.PI * 2, 0, Math.PI / 2), createPieceMaterial(look));
    heap.scale.y = 0.4;
    heap.position.y = 0.28;
    g.add(b, heap);
    g.position.set(i === 0 ? half + 0.75 : -half - 0.75, -0.08, i === 0 ? 2.3 : -2.3);
    group.add(g);
  });
}

export class GobanView {
  /** @param o.n the first board size; o.pitch the camera's pitch ({ portrait, landscape }, degrees) */
  constructor(stage, { n = 19, pitch = { portrait: 74, landscape: 64 } } = {}) {
    this.stage = stage;
    this.n = n;
    this.cells = new Int8Array(n * n).fill(-1);
    this.history = [];
    this.orientation = 0;
    this.labels = true;
    this.ghostPoint = null;
    this.ghostColour = 0;
    stage.rig.setPitch(pitch);
    this.build(stage.tier);
  }

  // ---- what a game says about its state (override)
  stoneAt(state, point) { return state.cells?.[point] ?? -1; }
  sizeOf(state) { return state.n; }
  lastOf() { return null; }
  /** The colour of the next stone (the ghost's), from the match */
  nextColour(match) { return match.turn; }

  build(tier) {
    const stage = this.stage, n = this.n;
    this.board = new LineBoard({
      cols: n, rows: n, width: GOBAN.width, margin: GOBAN.margin, wood: GOBAN.wood, edge: GOBAN.edge, legs: true, thickness: GOBAN.thickness,
      labels: 'go', textureSize: Math.max(1024, tier.boardTex ?? 1024) * (n >= 15 && tier.name !== 'low' ? 2 : 1), receiveShadow: tier.shadows !== 'blob'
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

  /** A graphics level change: everything rebuilt, the same stones (the history's clips can't be replayed on the new meshes) */
  rebuild(tier) {
    this.dispose();
    this.build(tier);
    this.history = this.history.map((h) => ({ ...h, stale: true }));
  }

  resize(n) {
    if (n === this.n) return false;
    this.dispose();
    this.n = n;
    this.cells = new Int8Array(n * n).fill(-1);
    this.build(this.stage.tier);
    this.stage.rig.refit();
    return true;
  }

  pos(point, y = 0) { const p = this.board.pos(point); return new Vector3(p.x, y, p.z); }

  reset(state) {
    this.resize(this.sizeOf(state));
    for (let p = 0; p < this.n * this.n; p++) this.cells[p] = this.stoneAt(state, p);
    this.stones.settle();
    this.stones.set(this.cells);
    this.stones.setLast(this.lastOf(state));
    this.history = [];
  }

  settle() {
    this.stones.settle();
    this.stones.set(this.cells);
  }

  /** A stone of `colour` drops onto `point` with a clack and a ripple; before it falls (t = 0) it isn't there, so the rewind ends with it gone */
  dropClip(point, colour, { audio, height = 0.8 } = {}) {
    const mesh = this.stones.lift(point, colour);
    const drop = dropClip(this.stage, mesh, this.pos(point), { audio, height });
    return new Clip({
      name: 'stone', duration: drop.duration, blocking: drop.blocking, events: drop.events,
      begin: (r) => drop.begin(r), dispose: () => drop.dispose(),
      apply: (t) => { drop.apply(t); mesh.visible = t > 0; }
    });
  }

  setOrientation(side) { this.orientation = side; this.board.setOrientation(side); }
  setLabels(on) { this.labels = on; this.board.setLabels(on); }

  /** The point under the pointer: the board's intersection (stones don't need picking) */
  pick(x, y) { return this.floor(x, y); }
  floor(x, y) {
    const p = this.stage.boardPoint(x, y, 0);
    return p ? this.board.at(p.x, p.z) : null;
  }

  /** The two-tap ghost, in the next stone's colour */
  ghost(point, side) {
    this.ghostPoint = point ?? null;
    this.stones.setGhost(point, this.ghostColour ?? side);
    this.stage.requestRender();
  }

  /** The marks every stone game shows: the hint, the keyboard cursor, a lesson's glow and arrows, the last stone, the ghost */
  baseMarks({ last, cursor, ghost, hint, glow, arrows, match }, marks = []) {
    if (match) this.ghostColour = this.nextColour(match);
    if (hint?.at !== undefined) marks.push([hint.at, 'hint']);
    if (cursor !== null && cursor !== undefined) marks.push([cursor, 'hover']);
    this.board.highlight(marks);
    this.board.markers([], []);
    this.board.glow(glow ?? []);
    this.board.arrows(arrows ?? []);
    this.stones.setLast(last?.at ?? null);
    if (ghost !== null && ghost !== undefined) this.ghost(ghost);
  }

  highlight(o) { this.baseMarks(o); }

  update(dt, time) {
    this.board.update(time);
    this.stones.update(time);
  }

  /** The last stone's marker pulses: keep frames coming while a ghost shows */
  get animating() { return this.ghostPoint !== null && this.ghostPoint !== undefined; }

  /** A refused tap: the ghost shivers */
  shake() {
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
    const n = this.sizeOf(state);
    if (n !== this.n) return [`board ${this.n}×${this.n} for a ${n}×${n} game`];
    for (let p = 0; p < n * n; p++) {
      const want = this.stoneAt(state, p);
      if (this.cells[p] !== want) problems.push(`${p}: ${this.cells[p]} vs ${want}`);
      if (this.stones.board_[p] !== want) problems.push(`${p}: shown ${this.stones.board_[p]} vs ${want}`);
      if (problems.length > 5) break;
    }
    if (!animating && !over && this.stones.loose.size) problems.push(`${this.stones.loose.size} stones left out of place`);
    return problems;
  }

  /** Where a point is on screen; null for no point (a pass: the play tools' look at another move must not aim at NaN) */
  screenOf(point, y = 0.05) {
    if (!Number.isInteger(point) || point < 0 || point >= this.n * this.n) return null;
    const p = this.board.pos(point);
    return this.stage.toScreen(p.x, y, p.z);
  }
}
