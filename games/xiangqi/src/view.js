// The Xiangqi board and pieces on the stage: the shared line board (9 × 10 lines, the river with 楚河 漢界, the palaces' diagonals and
// the position marks) in pale wood; pale wooden discs engraved and inked in red or black (labels.js: the characters, Western symbols
// or both, the Pieces setting); and the clips: a slide, and a capture in chess's way, each kind of piece with its own strike (the
// horse and the cannon vault, the chariot rams, the elephant stomps). Checkmate shatters the general. The pavilion and lanterns are
// the island's dressing (pavilion.js). The view interface is in shared/API.md.
import { Vector3 } from 'three';
import { LineBoard } from '@board/shared/render/boards/lines.js';
import { DiscFactory, DiscView, idleDiscs, discParts } from '@board/shared/render/pieces/disc.js';
import { PieceSet } from '@board/shared/render/pieces/set.js';
import { slideClip, attackClip, finaleClip, ATTACK, staticsOf } from '@board/shared/anim/clips.js';
import { drawGlyphRow } from '@board/shared/render/pieces/glyphs.js';
import { pieces as piecesOf, FILES } from './rules.js';
import { GENERAL, ADVISOR, ELEPHANT, HORSE, CHARIOT, CANNON, SOLDIER, generalOf, decode } from './core.js';
import { labelTexture, glyphs, INK } from './labels.js';

export const LOOKS = [
  { color: '#ecd3a2', rim: 0.3, rimColor: '#fff3d6' }, // pale wood, inked red
  { color: '#e4c992', rim: 0.3, rimColor: '#fff3d6' } // pale wood, inked black
];
// the margin leaves room for the coordinates outside the back ranks' pieces
export const BOARD = { cols: 9, rows: 10, width: 9.8, margin: 1.05 };
export const CELL = BOARD.width / (Math.max(BOARD.cols, BOARD.rows) - 1 + BOARD.margin * 2);
// a disc a little under a point across: the pieces nearly touch, as on a real board
const SHAPE = { r: 0.45 * CELL, h: 0.19 * CELL, dish: 0.06, edge: 0.3 };
/** Each kind's strike when it takes (shared/src/anim/clips.js ATTACK), and whether it vaults over what's between */
const STRIKE = {
  [GENERAL]: [ATTACK.slam, false], [ADVISOR]: [ATTACK.slash, false], [ELEPHANT]: [ATTACK.stomp, false], [HORSE]: [ATTACK.vault, true],
  [CHARIOT]: [ATTACK.ram, false], [CANNON]: [ATTACK.vault, true], [SOLDIER]: [ATTACK.headbutt, false]
};
// the cannons' and soldiers' starting points, marked on the board
const MARKS = [[1, 2], [7, 2], [1, 7], [7, 7], ...[0, 2, 4, 6, 8].flatMap((x) => [[x, 3], [x, 6]])];

/**
 * 楚河 漢界 in the river, reading the right way for whoever sits at the bottom: the board's texture stays put and is painted once per
 * orientation (turn), so for Black each character turns round, each pair reads from the other end, and the pairs change places
 */
// 楚河 漢界 reads for whoever sits at the bottom; at a tabletop, 楚河 for Red and 漢界 for Black, each on its reader's left. A row
// turned round has its glyphs turned one by one, so it's written backward
function river(g, x, y, w, h, turn, tabletop = false) {
  const size = h * 0.5;
  const cy = y + h / 2;
  const pairs = tabletop ? [['楚河', 0.25, 0], ['界漢', 0.75, Math.PI]]
    : turn ? [['界漢', 0.25, Math.PI], ['河楚', 0.75, Math.PI]] : [['楚河', 0.25, 0], ['漢界', 0.75, 0]];
  for (const [text, at, rotate] of pairs) {
    drawGlyphRow(g, glyphs, text, x + w * at, cy, size, { fill: 'rgba(60, 34, 14, 0.78)', rotate, gap: 0.45 });
  }
}

export class XiangqiView {
  constructor(stage) {
    this.stage = stage;
    this.sideToMove = 0;
    this.history = [];
    this.labelStyle = 'chinese';
    this.orientation = 0;
    this.tabletop = false;
    this.build(stage.tier);
  }

  build(tier) {
    const stage = this.stage;
    this.board = new LineBoard({
      ...BOARD, wood: '#e2bf7e', edge: '#9c6a34', line: 'rgba(54, 30, 12, 0.9)', stars: [],
      labels: { cols: (x) => FILES[x], rows: (y) => String(y) }, labelColor: 'rgba(70, 40, 16, 0.7)',
      xiangqi: { river, marks: MARKS }, textureSize: tier.boardTex ?? 2048, receiveShadow: tier.shadows !== 'blob'
    });
    this.board.setOrientation(this.orientation, { tabletop: this.tabletop });
    if (this.showLabels === false) this.board.setLabels(false); // the coordinates setting, kept through a rebuild
    stage.scene.add(this.board.group);
    stage.setBoard({ hx: this.board.hx, hz: this.board.hz, height: 0.5 });
    this.factory = new DiscFactory({ segments: tier.segments, blobShadows: tier.shadows === 'blob', outlineThickness: 0.012 });
    this.labelSize = 256; // 14 textures at most: Low keeps the characters sharp too (its canvas is already coarse)
    this.set = new PieceSet({
      create: (piece, point) => {
        const v = new DiscView(this.factory, { shape: SHAPE, side: piece.side, look: LOOKS[piece.side], id: point, kind: piece.type, label: null });
        v.facing = 0;
        v.piece = piece;
        this.style(v);
        stage.scene.add(v.root);
        return v;
      },
      place: (v, point) => { const p = this.board.pos(point); v.placeAt(p.x, p.z); },
      restyle: (v) => this.style(v)
    });
  }

  /** A piece's label: the setting's style, facing whoever sits at the bottom (or its owner, at a tabletop) */
  style(v) {
    const side = v.side, type = v.kind;
    const towardOwner = this.tabletop || this.orientation === side;
    const faces = this.tabletop ? side : this.orientation; // the side the label's top points away from
    // the textures are shared and cached (labels.js): set one only when it changes (setLabel makes a new cap each time)
    const tex = labelTexture(side, type, this.labelStyle, towardOwner, this.labelSize);
    if (v.labelSrc !== tex) { v.labelYaw = faces === 1 ? Math.PI : 0; v.setLabel(tex); } else v.setLabelYaw(faces === 1 ? Math.PI : 0);
  }

  restyleAll() { for (const v of this.set.views) this.style(v); this.stage.requestRender(); }

  /** A graphics level change: everything rebuilt, the same pieces on the same points */
  rebuild(tier) {
    const pieces = [...this.set.byPoint].map(([point, v]) => ({ point, piece: { side: v.side, type: v.kind } }));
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
    this.fallen = null;
  }

  /** The clip for a move; the bookkeeping changes at once */
  forward(rec, opts = {}) {
    this.fallen = null;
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
    this.fallen = null;
    this.set.undo();
    this.history.pop();
  }

  clipFor(rec, inv, { audio, key = 'move' } = {}) {
    const mover = inv.movers[0];
    const A = this.pos(rec.from), B = this.pos(rec.to);
    if (!rec.captured) return slideClip(this.stage, mover, A, B, { audio, arc: rec.piece.type === HORSE || rec.piece.type === ELEPHANT ? 0.35 : null });
    const [style, vault] = STRIKE[rec.piece.type] ?? [ATTACK.headbutt, false];
    const victim = { view: inv.removed[0], at: B, parts: discParts(SHAPE), look: LOOKS[rec.captured.side] };
    const statics = staticsOf(this.set.views, [mover, ...inv.removed]);
    return attackClip(this.stage, mover, A, B, victim, style, { audio, key, seed: hashKey(key), statics, vaultOver: vault ? true : null });
  }

  /** Checkmate (or no move left): the losing general shatters */
  finale(match, { audio } = {}) {
    const r = match.result;
    if (!r || r.winner === null || !['checkmate', 'stalemate'].includes(r.reason)) return null;
    const g = generalOf(decode(match.state.b), r.winner ^ 1);
    const v = g >= 0 ? this.set.at(g) : null;
    if (!v) return null;
    this.fallen = g; // shattered: the scene check expects it gone
    return finaleClip(this.stage, v, { audio, key: `finale:${match.ply}`, seed: match.ply + 1, parts: discParts(SHAPE), look: LOOKS[v.side], glow: INK[0], statics: staticsOf(this.set.views, [v]) });
  }

  /** Snaps everything to the rules' state */
  settle() { this.set.syncAll(); }

  setOrientation(side, { tabletop = false } = {}) {
    const o = side === 1 ? 1 : 0;
    const changed = o !== this.orientation || tabletop !== this.tabletop;
    this.orientation = o;
    this.tabletop = !!tabletop;
    this.board.setOrientation(o, { tabletop: this.tabletop });
    if (changed) this.restyleAll();
  }

  setLabels(on) { this.showLabels = on; this.board.setLabels(on); }

  /** The point under the pointer: a piece first (its body stands over the point), else the board */
  pick(x, y) {
    const hits = this.stage.pickObjects(x, y, this.set.views.filter((v) => v.root.visible).map((v) => v.pick));
    if (hits.length) return hits[0].object.userData.view.point;
    return this.floor(x, y);
  }

  /**
   * The board point under the pointer, ignoring pieces. With a piece picked up, a tap that lands between points goes to the nearest
   * of its targets within 0.7 of a point's spacing (on a small phone the points are ~25 px apart); a tap on any other point is that
   * point, so tapping away still puts the piece down
   */
  floor(x, y) {
    const p = this.stage.boardPoint(x, y, 0);
    if (!p) return null;
    const near = this.board.at(p.x, p.z);
    if (!this.targets?.size || (near !== null && this.targets.has(near))) return near;
    if (near !== null) {
      const q = this.board.pos(near);
      if (Math.hypot(q.x - p.x, q.z - p.z) < 0.3 * CELL) return near;
    }
    let best = null, reach = 0.7 * CELL;
    for (const t of this.targets) {
      const q = this.board.pos(t), d = Math.hypot(q.x - p.x, q.z - p.z);
      if (d < reach) { reach = d; best = t; }
    }
    return best ?? near;
  }

  highlight({ last, selected, targets, cursor, hint, glow, arrows, match, settings }) {
    const style = settings?.rules?.labels ?? 'chinese';
    if (style !== this.labelStyle) { this.labelStyle = style; this.restyleAll(); }
    const marks = [];
    if (last) for (const p of last.path) marks.push([p, 'last']);
    if (hint) for (const p of hint.path) marks.push([p, 'hint']);
    if (selected) for (const p of selected) marks.push([p, 'selected']);
    if (cursor !== null && cursor !== undefined) marks.push([cursor, 'hover']);
    this.board.highlight(marks);
    this.board.markers(targets?.quiet ?? [], targets?.captures ?? []);
    // where the piece picked up can go, for the snap (from the rules, so it works with Show moves off too)
    this.targets = selected?.length === 1 && match ? new Set(match.legal().filter((m) => m.from === selected[0]).map((m) => m.to)) : null;
    this.board.glow(glow ?? []);
    this.board.arrows(arrows ?? (hint ? [[hint.path[0], hint.path[hint.path.length - 1]]] : []));
    this.selectedView = selected ? this.set.at(selected[0]) : null;
    // the general in check glows red
    const st = match?.state;
    const g = st?.check && !match.over ? generalOf(decode(st.b), st.turn) : -1;
    this.danger = g >= 0 && this.set.at(g) ? new Set([this.set.at(g)]) : null;
  }

  update(dt, time) {
    this.board.update(time);
    idleDiscs(this.set.views, {
      params: this.stage.idle(), time, dt, sideToMove: this.sideToMove, selected: this.selectedView, frozen: this.stage.frozen, danger: this.danger
    });
  }

  /** A lifted piece or a general in check keep the frame rate up */
  get animating() { return !!this.selectedView || !!this.danger; }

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
    const hx = this.board.hx - 0.3, hz = this.board.hz - 0.3;
    v.root.position.set(Math.max(-hx, Math.min(hx, p.x)), 0, Math.max(-hz, Math.min(hz, p.z)));
    v.body.position.y = 0.25;
  }
  dragEnd(v) { if (v) { const p = this.board.pos(v.point); v.placeAt(p.x, p.z); } }

  /** The keyboard cursor: arrows move it a point, as the screen shows the board */
  step(cursor, dx, dy, side) {
    if (cursor === null || cursor === undefined) return side === 1 ? 7 * 9 + 4 : 2 * 9 + 4;
    const s = side === 1 ? -1 : 1;
    const x = (cursor % 9) + dx * s, y = Math.floor(cursor / 9) + dy * s;
    return this.board.id(Math.max(0, Math.min(8, x)), Math.max(0, Math.min(9, y)));
  }

  /** The scene against the rules (the playtests): a view on every piece's point, of the right side and kind, and no others */
  checkScene(state, { animating }) {
    const problems = [];
    const pieces = piecesOf(state);
    for (const { point, piece } of pieces) {
      const v = this.set.at(point);
      if (!v) { problems.push(`no piece on ${point}`); continue; }
      if (v.side !== piece.side) problems.push(`${point}: side ${v.side} vs ${piece.side}`);
      if (v.kind !== piece.type) problems.push(`${point}: kind ${v.kind} vs ${piece.type}`);
      if (!v.root.visible && point !== this.fallen) problems.push(`${point}: invisible`);
      const p = this.board.pos(point);
      if (!animating && Math.hypot(v.root.position.x - p.x, v.root.position.z - p.z) > 0.05) problems.push(`${point}: misplaced`);
    }
    const visible = this.set.views.filter((v) => (v.root.visible || v.point === this.fallen) && v.alive).length;
    if (!animating && visible !== pieces.length) problems.push(`visible ${visible} != pieces ${pieces.length}`);
    return problems;
  }

  /** Where a point is on screen (the test hooks) */
  screenOf(point, y = 0.1) { const p = this.board.pos(point); return this.stage.toScreen(p.x, y, p.z); }
}

function hashKey(key) {
  let h = 2166136261;
  for (let i = 0; i < key.length; i++) h = Math.imul(h ^ key.charCodeAt(i), 16777619);
  return h >>> 0;
}
