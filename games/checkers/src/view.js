// The Checkers board and pieces on the stage: the shared square board in walnut and maple with the square numbers, lacquered discs
// (a king is two stacked men with a crown inlay), and the clips: a slide, a leap that stomps each man it jumps (they shatter), and
// a crowning that drops a second man on top. The view interface is in shared/API.md.
import { Vector3, Raycaster, Color } from 'three';
import { SquareBoard } from '@board/shared/render/boards/square.js';
import { DiscFactory, DiscView, idleDiscs, discParts, PICK_LAYER } from '@board/shared/render/pieces/disc.js';
import { PieceSet } from '@board/shared/render/pieces/set.js';
import { slideClip, leapClip, crownClip, sequence, staticsOf } from '@board/shared/anim/clips.js';
import { squareOf, numberOf, pieces as piecesOf } from './rules.js';

export const LOOKS = [
  { color: '#4a2f35', rim: 0.45, rimColor: '#ffb98a' }, // dark lacquer
  { color: '#f1e2c2', rim: 0.25, rimColor: '#fff4dc' } // light lacquer
];
const SHAPE = { r: 0.4, h: 0.15, dish: 0.1, edge: 0.24 };

/** The crown inlay drawn on a king's top */
function crownCanvas(side) {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  g.translate(64, 66);
  g.fillStyle = side === 0 ? '#e8b65a' : '#b8862e';
  g.strokeStyle = side === 0 ? '#ffe3a0' : '#6e4a14';
  g.lineWidth = 3;
  g.beginPath();
  g.moveTo(-34, 18); g.lineTo(-38, -16); g.lineTo(-18, 2); g.lineTo(0, -28); g.lineTo(18, 2); g.lineTo(38, -16); g.lineTo(34, 18);
  g.closePath();
  g.fill(); g.stroke();
  for (const x of [-38, 0, 38]) { g.beginPath(); g.arc(x, x ? -18 : -30, 5, 0, Math.PI * 2); g.fill(); }
  return c;
}

export class CheckersView {
  constructor(stage) {
    this.stage = stage;
    this.sideToMove = 0;
    this.history = [];
    this.build(stage.tier);
    this.raycaster = new Raycaster();
    this.raycaster.layers.set(PICK_LAYER);
  }

  build(tier) {
    const stage = this.stage;
    this.board = new SquareBoard({
      size: 8, cell: 1, light: '#e4cc9c', dark: '#6a4128', rim: ['#4a2c1c', '#2e1a12'], slab: '#3e2618', files: null,
      textureSize: tier.boardTex ?? 1024, receiveShadow: tier.shadows !== 'blob',
      cellLabel: (c, r) => { const s = squareOf(r * 8 + c); return s >= 0 ? String(numberOf(s)) : null; }
    });
    stage.scene.add(this.board.group);
    stage.setBoard({ hx: this.board.half, hz: this.board.half, height: 0.45 });
    this.factory = new DiscFactory({ segments: tier.segments, blobShadows: tier.shadows === 'blob', outlineThickness: 0.012 });
    this.crowns = [crownCanvas(0), crownCanvas(1)];
    const pieces = this.set?.byPoint ? [...this.set.byPoint].map(([point, v]) => ({ point, piece: v.piece })) : null;
    this.set = new PieceSet({
      create: (piece, point) => {
        const v = new DiscView(this.factory, { shape: SHAPE, side: piece.side, look: LOOKS[piece.side], id: point, label: null });
        v.facing = piece.side === 1 ? Math.PI : 0;
        this.style(v, piece);
        stage.scene.add(v.root);
        return v;
      },
      place: (v, point) => { const p = this.board.pos(point); v.placeAt(p.x, p.z); },
      restyle: (v, piece) => this.style(v, piece)
    });
    if (pieces) this.set.reset(pieces);
  }

  style(v, piece) {
    v.setStacked(!!piece.king);
    v.setLabel(piece.king ? this.crowns[piece.side] : null);
  }

  /** A graphics level change: everything rebuilt, the same pieces on the same squares */
  rebuild(tier) {
    const pieces = [...this.set.byPoint].map(([point, v]) => ({ point, piece: v.piece }));
    const history = this.history;
    this.set.clear();
    this.board.dispose();
    this.factory.dispose();
    this.set = null;
    this.build(tier);
    this.set.reset(pieces);
    this.history = history.map((h) => ({ ...h, stale: true }));
  }

  pos(point, y = 0) { const p = this.board.pos(point); return new Vector3(p.x, y, p.z); }

  reset(state) {
    this.set.reset(piecesOf(state));
    this.history = [];
  }

  /** The clip for a move; the bookkeeping changes at once */
  forward(rec, opts = {}) {
    const inv = this.set.apply(rec.change);
    this.history.push({ rec, inv });
    if (opts.silent) return null;
    return this.clipFor(rec, inv, opts);
  }

  /** The clip for the last move again, to play it backwards */
  again(opts = {}) {
    const h = this.history[this.history.length - 1];
    if (!h || h.stale) return null;
    return this.clipFor(h.rec, h.inv, opts);
  }

  backward() {
    this.set.undo();
    this.history.pop();
  }

  clipFor(rec, inv, { audio, key = 'move' } = {}) {
    const mover = inv.movers[0];
    const path = rec.path.map((p) => this.pos(p));
    const clips = [];
    if (rec.captures.length) {
      const victims = rec.captured.map((c, i) => ({
        view: inv.removed[i], at: this.pos(c.point), parts: discParts({ ...SHAPE, stack: c.king ? 2 : 1 }), look: LOOKS[c.side]
      }));
      const statics = staticsOf(this.set.views, [mover, ...inv.removed]);
      clips.push(leapClip(this.stage, mover, path, victims, { audio, key, seed: hashKey(key), statics }));
    } else {
      clips.push(slideClip(this.stage, mover, path[0], path[path.length - 1], { audio }));
    }
    if (rec.crown) clips.push(crownClip(this.stage, mover, path[path.length - 1], { audio }));
    return clips.length === 1 ? clips[0] : sequence(clips, { name: 'move+crown' });
  }

  /** Snaps everything to the rules' state */
  settle() { this.set.syncAll(); }

  setOrientation(side) { this.board.setOrientation(side); }
  setLabels(on) { this.board.setLabels(on); }

  /** The point under the pointer: a piece first (its body may stand over the next square), else the board */
  pick(x, y) {
    const hits = this.stage.pickObjects(x, y, this.set.views.filter((v) => v.root.visible).map((v) => v.pick));
    if (hits.length) return hits[0].object.userData.view.point;
    return this.floor(x, y);
  }

  floor(x, y) {
    const p = this.stage.boardPoint(x, y, 0);
    return p ? this.board.at(p.x, p.z) : null;
  }

  highlight({ last, selected, targets, must, cursor, hint, glow, arrows }) {
    const marks = [];
    if (last) for (const p of last.path) marks.push([p, 'last']);
    if (hint) for (const p of hint.path) marks.push([p, 'hint']);
    if (selected) for (const p of selected) marks.push([p, 'selected']);
    if (must) for (const p of must) marks.push([p, 'must']);
    if (cursor !== null && cursor !== undefined) marks.push([cursor, 'hover']);
    this.board.highlight(marks);
    this.board.markers(targets?.quiet ?? [], targets?.captures ?? []);
    this.board.glow(glow ?? []);
    this.board.arrows(arrows ?? (hint ? [[hint.path[0], hint.path[hint.path.length - 1]]] : []));
    this.must = must ? new Set(must.map((p) => this.set.at(p)).filter(Boolean)) : null;
    this.selectedView = selected ? this.set.at(selected[0]) : null;
  }

  update(dt, time) {
    this.board.update(time);
    idleDiscs(this.set.views, {
      params: this.stage.idle(), time, dt, sideToMove: this.sideToMove, selected: this.selectedView, frozen: this.stage.frozen, danger: null
    });
    if (this.must) for (const v of this.must) if (!v.inClip && v !== this.selectedView) v.setFlash(0.25 + Math.sin(time * 5) * 0.15, MUST);
  }

  /** A lifted piece or glowing ones keep the frame rate up */
  get animating() { return !!this.selectedView || !!this.must?.size; }

  shake(point) {
    const v = point === null || point === undefined ? null : this.set.at(point);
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

  dragStart(point) { return this.set.at(point); }
  dragMove(v, x, y) {
    if (!v) return;
    const p = this.stage.boardPoint(x, y, 0.3);
    if (!p) return;
    const h = this.board.half - 0.3;
    v.root.position.set(Math.max(-h, Math.min(h, p.x)), 0, Math.max(-h, Math.min(h, p.z)));
    v.body.position.y = 0.25;
  }
  dragEnd(v) { if (v) { const p = this.board.pos(v.point); v.placeAt(p.x, p.z); } }

  /** The keyboard cursor: arrows move it a square, as the screen shows the board */
  step(cursor, dx, dy, side) {
    if (cursor === null || cursor === undefined) return side === 1 ? 5 * 8 + 5 : 2 * 8 + 2;
    const s = side === 1 ? -1 : 1;
    const c = (cursor & 7) + dx * s, r = (cursor >> 3) + dy * s;
    return this.board.id(Math.max(0, Math.min(7, c)), Math.max(0, Math.min(7, r)));
  }

  /** The scene against the rules (the playtests): a view on every piece's square, of the right side and kind, and no others */
  checkScene(state, { animating }) {
    const problems = [];
    const pieces = piecesOf(state);
    for (const { point, piece } of pieces) {
      const v = this.set.at(point);
      if (!v) { problems.push(`no piece on ${point}`); continue; }
      if (v.side !== piece.side) problems.push(`${point}: side ${v.side} vs ${piece.side}`);
      if (!!v.stacked !== !!piece.king && !animating) problems.push(`${point}: king ${v.stacked} vs ${piece.king}`);
      if (!v.root.visible) problems.push(`${point}: invisible`);
      const p = this.board.pos(point);
      if (!animating && Math.hypot(v.root.position.x - p.x, v.root.position.z - p.z) > 0.05) problems.push(`${point}: misplaced`);
    }
    const visible = this.set.views.filter((v) => v.root.visible && v.alive).length;
    if (!animating && visible !== pieces.length) problems.push(`visible ${visible} != pieces ${pieces.length}`);
    return problems;
  }

  /** Where a point is on screen (the test hooks) */
  screenOf(point, y = 0.1) { const p = this.board.pos(point); return this.stage.toScreen(p.x, y, p.z); }
}

const MUST = new Color(1, 0.6, 0.25);

function hashKey(key) {
  let h = 2166136261;
  for (let i = 0; i < key.length; i++) h = Math.imul(h ^ key.charCodeAt(i), 16777619);
  return h >>> 0;
}

