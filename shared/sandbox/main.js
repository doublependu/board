// The sandbox: any board kind and size, discs or stones on it, and every capture clip on demand, each one rewindable (played backward
// exactly, then the pieces put back). For checking the shared pieces on every graphics level without a game's rules.
// ?test exposes window.__sandbox for scripts: setBoard(kind), fill(), slide(), leap(), attack(style), drop(), crumble(n), rewind(),
// state() (every piece's pose), setTier(name), busy.
import { Vector3 } from 'three';
import { probeDevice, chooseTier, TIERS } from '../src/quality.js';
import { Stage, IDLE } from '../src/render/stage.js';
import { DEFAULT_SETTINGS } from '../src/save/slots.js';
import { SquareBoard } from '../src/render/boards/square.js';
import { LineBoard } from '../src/render/boards/lines.js';
import { PointsBoard } from '../src/render/boards/points.js';
import { DiscFactory, DiscView, idleDiscs, discParts } from '../src/render/pieces/disc.js';
import { StoneSet, STONE_LOOKS } from '../src/render/pieces/stones.js';
import { slideClip, leapClip, attackClip, crownClip, dropClip, crumbleClip, sequence, staticsOf, ATTACK } from '../src/anim/clips.js';
import { Synth } from '../src/audio/synth.js';

const BOARDS = {
  'square 8 (Checkers)': { kind: 'square', size: 8 },
  'square 10': { kind: 'square', size: 10 },
  'lines 9': { kind: 'lines', cols: 9, rows: 9, stones: true },
  'lines 13': { kind: 'lines', cols: 13, rows: 13, stones: true },
  'lines 15 (Connect 5)': { kind: 'lines', cols: 15, rows: 15, stones: true },
  'lines 19 (Go)': { kind: 'lines', cols: 19, rows: 19, stones: true },
  'lines 9×10 (Xiangqi)': { kind: 'lines', cols: 9, rows: 10, xiangqi: true },
  'points (Backgammon)': { kind: 'points' }
};
const LOOKS = [{ color: '#4a2f35', rim: 0.45, rimColor: '#ffb98a' }, { color: '#f1e2c2', rim: 0.25, rimColor: '#fff4dc' }];
const SHAPE = { r: 0.4, h: 0.15, dish: 0.1, edge: 0.24 };

let seed = 1;
const rand = () => { seed = (seed + 0x6d2b79f5) | 0; let x = Math.imul(seed ^ (seed >>> 15), 1 | seed); x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x; return ((x ^ (x >>> 14)) >>> 0) / 4294967296; };
const pick = (a) => a[Math.floor(rand() * a.length)];

class SandboxView {
  constructor(stage) {
    this.stage = stage;
    this.spec = BOARDS['square 8 (Checkers)'];
    this.discs = new Map(); // point → DiscView
    this.removed = new Set(); // taken discs, kept (hidden) for the rewind
    this.cells = null; // stones: Int8Array
    this.history = [];
    this.build(stage.tier);
  }

  get animating() { return false; }

  build(tier) {
    const s = this.spec;
    const stage = this.stage;
    if (s.kind === 'square') {
      this.board = new SquareBoard({ size: s.size, cell: 1, light: '#e4cc9c', dark: '#6a4128', rim: ['#4a2c1c', '#2e1a12'], slab: '#3e2618', textureSize: tier.boardTex ?? 1024, receiveShadow: tier.shadows !== 'blob' });
    } else if (s.kind === 'lines') {
      this.board = new LineBoard({ cols: s.cols, rows: s.rows, legs: !s.xiangqi, labels: s.xiangqi ? null : 'go', margin: s.xiangqi ? 0.7 : 0.85, textureSize: tier.boardTex ?? 2048, receiveShadow: tier.shadows !== 'blob' });
    } else {
      this.board = new PointsBoard({ textureSize: tier.boardTex ?? 1024 });
    }
    stage.scene.add(this.board.group);
    const ext = this.board.extent ?? { hx: this.board.half, hz: this.board.half };
    stage.setBoard({ hx: ext.hx, hz: ext.hz, height: 0.45 });
    this.factory = new DiscFactory({ segments: tier.segments, blobShadows: tier.shadows === 'blob', outlineThickness: 0.012 });
    this.stones = s.stones ? new StoneSet(this.board, { segments: tier.segments ?? 20, outlines: tier.name !== 'low' || s.cols < 19 }) : null;
    if (this.stones) stage.scene.add(this.stones.group);
    this.cellSize = this.board.cell ?? 1;
  }

  clear() {
    for (const v of [...this.discs.values(), ...this.removed]) { v.root.removeFromParent(); v.dispose(); }
    this.discs.clear();
    this.removed.clear();
    this.cells?.fill(-1);
    this.stones?.settle();
    this.stones?.set(this.cells ?? []);
    this.history = [];
  }

  dispose() {
    this.clear();
    this.board.dispose();
    this.factory.dispose();
    if (this.stones) { this.stones.dispose(); this.stones.group.removeFromParent(); }
  }

  setSpec(name) {
    this.dispose();
    this.spec = BOARDS[name];
    this.build(this.stage.tier);
    this.stage.rig.refit?.();
  }

  rebuild(tier) {
    const discs = [...this.discs].map(([p, v]) => [p, v.side, v.king]);
    const cells = this.cells?.slice();
    this.dispose();
    this.build(tier);
    for (const [p, side, king] of discs) this.addDisc(p, side, king);
    if (cells) { this.cells = cells; this.stones.set(cells); }
  }

  points() {
    if (this.spec.kind === 'square') return Array.from({ length: this.spec.size * this.spec.size }, (_, i) => i);
    if (this.spec.kind === 'lines') return Array.from({ length: this.spec.cols * this.spec.rows }, (_, i) => i);
    return Array.from({ length: 24 }, (_, i) => i);
  }

  posOf(point, k = 0) {
    if (this.spec.kind === 'points') { const p = this.board.slot(point, k); return new Vector3(p.x, 0, p.z); }
    const p = this.board.pos(point);
    return new Vector3(p.x, 0, p.z);
  }

  addDisc(point, side, king = false) {
    const v = new DiscView(this.factory, { shape: { ...SHAPE, r: SHAPE.r * Math.min(1, this.cellSize) }, side, look: LOOKS[side], id: point });
    v.side = side; v.king = king;
    v.setStacked(king);
    const p = this.posOf(point);
    v.placeAt(p.x, p.z);
    this.stage.scene.add(v.root);
    this.discs.set(point, v);
    return v;
  }

  /** Pieces on the board; full: every point of a line board holds a stone (the perf case: 361 on 19×19) */
  fill({ full = false } = {}) {
    this.clear();
    seed = 1;
    if (this.stones) {
      const n = this.spec.cols * this.spec.rows;
      this.cells = new Int8Array(n).fill(-1);
      if (full) {
        for (let i = 0; i < n; i++) this.cells[i] = ((i % this.spec.cols) + Math.floor(i / this.spec.cols)) % 3 === 0 ? 1 : 0;
        this.stones.set(this.cells);
        return;
      }
      // a black group in the middle (to crumble) and scattered stones
      const c = Math.floor(this.spec.cols / 2), r = Math.floor(this.spec.rows / 2);
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) if (Math.abs(dx) + Math.abs(dy) <= 3) this.cells[(r + dy) * this.spec.cols + c + dx] = 0;
      for (let i = 0; i < n * 0.35; i++) { const p = Math.floor(rand() * n); if (this.cells[p] < 0) this.cells[p] = rand() < 0.5 ? 0 : 1; }
      this.stones.set(this.cells);
      return;
    }
    if (this.spec.kind === 'points') {
      for (const [p, side] of [[0, 1], [5, 0], [7, 0], [11, 1], [12, 0], [16, 1], [18, 1], [23, 0]]) this.addDisc(p, side);
      return;
    }
    const all = this.points().filter((p) => this.spec.kind !== 'square' || (((p >> 0) % this.spec.size) + Math.floor(p / this.spec.size)) % 2 === 1);
    for (const p of all) if (rand() < 0.4) this.addDisc(p, rand() < 0.5 ? 0 : 1, rand() < 0.15);
  }

  update(dt, time) {
    const stage = this.stage;
    idleDiscs([...this.discs.values()], { params: IDLE[stage.settings.idleMotion === 'off' ? 'off' : 'calm'], time, dt, sideToMove: 0, selected: null, frozen: stage.frozen });
    this.stones?.update(time);
  }

  // ---- the actions: each makes a clip (and can make it again, for the rewind) and says how to undo its bookkeeping ----
  /**
   * @param o.make  () → a clip; called again for the rewind (the same seed and destruction key, so the same shards)
   * @param o.done  the bookkeeping after the clip has played
   * @param o.undo  the bookkeeping put back after the clip has played backward
   * @param o.prep  what the reversed clip needs first (stones lifted out of the instances again)
   */
  async run({ make, done = () => {}, undo, prep = () => {} }) {
    const clip = make();
    this.history.push({ make, undo, prep });
    await this.stage.animator.play(clip).done;
    done();
  }

  emptyNear(target) {
    const occupied = new Set(this.discs.keys());
    const at = target instanceof Vector3 ? target : this.posOf(target);
    return this.points().filter((p) => !occupied.has(p)).sort((a, b) => this.posOf(a).distanceTo(at) - this.posOf(b).distanceTo(at))[0];
  }

  async slide() {
    if (!this.discs.size) return;
    const [from, v] = pick([...this.discs]);
    const to = this.emptyNear(from);
    const A = this.posOf(from), B = this.posOf(to);
    this.discs.delete(from); this.discs.set(to, v);
    await this.run({
      make: () => slideClip(this.stage, v, A, B, { audio }),
      undo: () => { this.discs.delete(to); this.discs.set(from, v); v.placeAt(A.x, A.z); }
    });
  }

  /** A disc leaps over its nearest neighbour to the empty point nearest the far side; the jumped one shatters */
  async leap({ crown = false } = {}) {
    const list = [...this.discs];
    if (list.length < 2) return;
    const [from, v] = list[0];
    const [over, victim] = list.slice(1).sort((a, b) => this.posOf(a[0]).distanceTo(this.posOf(from)) - this.posOf(b[0]).distanceTo(this.posOf(from)))[0];
    const A = this.posOf(from), C = this.posOf(over);
    const to = this.emptyNear(C.clone().multiplyScalar(2).sub(A));
    const B = this.posOf(to);
    const wasKing = !!v.king;
    const key = `sandbox:leap:${from}:${over}`;
    const make = () => {
      const victims = [{ view: victim, at: C, parts: discParts({ ...SHAPE, stack: victim.king ? 2 : 1 }), look: LOOKS[victim.side] }];
      const clip = leapClip(this.stage, v, [A, B], victims, { audio, key, seed: from * 31 + over, statics: staticsOf([...this.discs.values()], [v, victim]) });
      return crown ? sequence([clip, crownClip(this.stage, v, B, { audio })]) : clip;
    };
    this.discs.delete(from); this.discs.delete(over); this.discs.set(to, v);
    this.removed.add(victim);
    await this.run({
      make,
      done: () => { if (crown) v.king = true; },
      undo: () => {
        this.discs.delete(to); this.discs.set(from, v); this.discs.set(over, victim); this.removed.delete(victim);
        victim.root.visible = true; v.placeAt(A.x, A.z); v.setStacked(wasKing); v.king = wasKing;
      }
    });
  }

  /** A Xiangqi-style attack: the attacker strikes and takes the victim's point */
  async attack(styleName = 'headbutt') {
    const list = [...this.discs];
    if (list.length < 2) return;
    const [from, v] = list[0];
    const [at, victim] = list[list.length - 1];
    const A = this.posOf(from), B = this.posOf(at);
    const key = `sandbox:attack:${styleName}:${from}:${at}`;
    this.discs.delete(from); this.discs.set(at, v);
    this.removed.add(victim);
    await this.run({
      make: () => attackClip(this.stage, v, A, B, { view: victim, at: B, parts: discParts({ ...SHAPE, stack: victim.king ? 2 : 1 }), look: LOOKS[victim.side] },
        ATTACK[styleName], { audio, key, seed: from * 17 + at, statics: staticsOf([...this.discs.values()], [v, victim]) }),
      undo: () => { this.discs.set(from, v); this.discs.set(at, victim); this.removed.delete(victim); victim.root.visible = true; v.placeAt(A.x, A.z); }
    });
  }

  async drop() {
    if (!this.stones) return;
    const empty = this.points().filter((p) => this.cells[p] < 0);
    if (!empty.length) return;
    const p = pick(empty), color = rand() < 0.5 ? 0 : 1;
    await this.run({
      make: () => dropClip(this.stage, this.stones.lift(p, color), this.posOf(p), { audio }),
      done: () => { this.cells[p] = color; this.stones.settle(); this.stones.set(this.cells); },
      undo: () => { this.cells[p] = -1; this.stones.settle(); this.stones.set(this.cells); }
    });
  }

  /** The first n black stones crumble (a captured group), from the first one outward */
  async crumble(n = 30) {
    if (!this.stones) return;
    const pts = this.points().filter((p) => this.cells[p] === 0).slice(0, n);
    if (!pts.length) return;
    const before = this.cells.slice();
    const centre = this.posOf(pts[0]);
    const make = () => crumbleClip(this.stage, pts.map((p) => ({ mesh: this.stones.lift(p, 0), at: this.posOf(p), color: 0, delay: Math.min(0.5, this.posOf(p).distanceTo(centre) * 0.05) })),
      { audio, looks: STONE_LOOKS, radius: this.stones.r, seed: pts.length * 7 });
    await this.run({
      make,
      done: () => { for (const p of pts) this.cells[p] = -1; this.stones.settle(); this.stones.set(this.cells); },
      prep: () => { this.cells.set(before); this.stones.set(this.cells); },
      undo: () => { this.stones.settle(); this.cells.set(before); this.stones.set(this.cells); }
    });
  }

  /** The last action played backward (the same clip made again, reversed), then the bookkeeping put back */
  async rewind() {
    const h = this.history.pop();
    if (!h) return false;
    const stage = this.stage;
    stage.frozen = true;
    h.prep();
    const clip = h.make();
    if (clip.prepared) await clip.prepared;
    await stage.animator.play(clip, { reverse: true, speed: 1.6 }).done;
    h.undo();
    stage.frozen = false;
    return true;
  }

  /** Every piece's pose and visibility, for checking that a rewind lands exactly where the action started */
  state() {
    const r = (x) => Math.round(x * 1e4) / 1e4;
    return {
      board: Object.keys(BOARDS).find((k) => BOARDS[k] === this.spec),
      discs: [...this.discs].map(([p, v]) => [p, v.side, !!v.king, v.root.visible, r(v.root.position.x), r(v.root.position.z), r(v.body.scale.y)]).sort((a, b) => a[0] - b[0]),
      stones: this.cells ? Array.from(this.cells).join('') : null,
      history: this.history.length
    };
  }
}

// ---- boot ----
const info = probeDevice();
const params = new URLSearchParams(location.search);
const tierName = TIERS[params.get('quality')] ? params.get('quality') : chooseTier(info);
const stage = new Stage(document.getElementById('gl'), { tierName, info, settings: { ...DEFAULT_SETTINGS }, env: { palette: params.get('palette') || 'dusk' } });
const audio = new Synth();
const view = new SandboxView(stage);
stage.setView(view);
stage.rig.intro = 0;
stage.start();
stage.destruction.start({ physics: params.get('physics') !== 'off' });
view.fill();

// ---- the panel ----
const ui = document.getElementById('ui');
const panel = document.createElement('div');
panel.id = 'panel';
ui.append(panel);
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const log = el('div', { id: 'log' });
const say = (s) => { log.textContent = s; };
let busy = false;
const act = (label, fn) => el('button', { onclick: async () => { if (busy) return; busy = true; audio.ensure?.(); try { await fn(); } finally { busy = false; say(JSON.stringify(view.state().discs.length) + ' discs · history ' + view.history.length); } } }, label);
const boardSel = el('select', { onchange: () => { view.setSpec(boardSel.value); view.fill(); } }, ...Object.keys(BOARDS).map((k) => el('option', { value: k }, k)));
const tierSel = el('select', { onchange: () => stage.setTier(tierSel.value) }, ...['low', 'medium', 'high'].map((k) => el('option', { value: k, selected: k === tierName }, k)));
const styleSel = el('select', {}, ...Object.keys(ATTACK).map((k) => el('option', { value: k }, k)));
panel.append(
  el('h1', {}, 'Board sandbox'),
  el('label', {}, 'Board', boardSel),
  el('label', {}, 'Graphics level', tierSel),
  el('div', { className: 'row' }, act('Fill', async () => view.fill()), act('Clear', async () => view.clear())),
  el('div', { className: 'row' }, act('Slide', () => view.slide()), act('Leap ×', () => view.leap())),
  el('div', { className: 'row' }, act('Leap + crown', () => view.leap({ crown: true })), act('Drop stone', () => view.drop())),
  el('label', {}, 'Attack style', styleSel),
  el('div', { className: 'row' }, act('Attack', () => view.attack(styleSel.value)), act('Crumble 30', () => view.crumble(30))),
  act('⏪ Rewind last', () => view.rewind()),
  log
);

if (params.has('test')) {
  window.__sandbox = {
    boards: Object.keys(BOARDS), attacks: Object.keys(ATTACK),
    setBoard: (name) => { view.setSpec(name); view.fill(); return view.state(); },
    fill: (o) => view.fill(o), slide: () => view.slide(), leap: (o) => view.leap(o), attack: (s) => view.attack(s), drop: () => view.drop(),
    crumble: (n) => view.crumble(n), rewind: () => view.rewind(), state: () => view.state(), get busy() { return busy || stage.animator.busy; },
    setTier: (t) => stage.setTier(t), tier: () => stage.tierName,
    renderInfo: () => ({ calls: stage.renderer.info.render.calls, triangles: stage.renderer.info.render.triangles }),
    frameStats: () => ({ ema: stage.governor.ema, scale: stage.governor.scale, cpuUpdate: stage.cpuUpdate, cpuRender: stage.cpuRender, frames: stage.frames }),
    holdClock: (on) => { stage.clock = on ? stage.time : null; }
  };
}
