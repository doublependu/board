// The line grid (Go, Connect 5, Xiangqi): play on the intersections. Lines, star points and coordinates are painted into the board's
// texture; Xiangqi adds the river, the palaces' diagonals and the position marks. The size is a parameter (5×5 to 19×19, and Xiangqi's
// 9×10). A goban gets thickness and legs. Points are intersections: id = y * cols + x, y = 0 nearest side 0.
import { Group, Mesh, PlaneGeometry, BoxGeometry, MeshLambertMaterial, CanvasTexture, SRGBColorSpace, CylinderGeometry } from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { patchWarp } from '../materials.js';
import { Highlights } from './highlight.js';

/** Go's star points (hoshi) for a square board */
export function starPoints(n) {
  if (n < 7) return n === 5 ? [[2, 2]] : [];
  const e = n >= 13 ? 3 : 2;
  const m = (n - 1) / 2;
  const pts = [[e, e], [n - 1 - e, e], [e, n - 1 - e], [n - 1 - e, n - 1 - e]];
  if (n % 2 === 1) pts.push([m, m]);
  if (n >= 15 && n % 2 === 1) pts.push([m, e], [m, n - 1 - e], [e, m], [n - 1 - e, m]);
  return pts;
}

/** Go's column letters: A–T without I */
export const GO_LETTERS = 'ABCDEFGHJKLMNOPQRSTUVWXYZ';

export class LineBoard {
  /**
   * @param o.cols, o.rows   intersections across and down
   * @param o.width          the board's outer width in world units (the cell follows), or o.cell
   * @param o.margin         from the outer lines to the board's edge, in cells
   * @param o.wood, o.line   colours
   * @param o.stars          [[x, y]] star points
   * @param o.labels         { cols: string|fn, rows: fn } or null
   * @param o.thickness      the slab's thickness; o.legs adds four legs under it (a goban)
   * @param o.xiangqi        { river: (ctx, x, y, w, h, turn, tabletop) => void, marks: [[x, y]] } adds the river gap, palaces and
   *                         position marks (tabletop: the players sit at both ends, so the river may read for each)
   */
  constructor({ cols = 19, rows = 19, width = 9.4, cell = null, margin = 0.85, wood = '#dcb36a', line = 'rgba(40, 24, 10, 0.88)', edge = '#b68a45',
    stars = null, labels = 'go', labelColor = 'rgba(60, 36, 14, 0.75)', thickness = 0.5, legs = false, xiangqi = null, textureSize = 2048, receiveShadow = true } = {}) {
    this.kind = 'lines';
    this.cols = cols; this.rows = rows;
    this.cell = cell ?? width / (Math.max(cols, rows) - 1 + margin * 2);
    this.margin = margin;
    this.hx = ((cols - 1) / 2 + margin) * this.cell;
    this.hz = ((rows - 1) / 2 + margin) * this.cell;
    this.style = { wood, line, edge, stars: stars ?? (cols === rows ? starPoints(cols) : []), labels, labelColor, xiangqi, textureSize };
    this.group = new Group();
    this.textures = [null, null, null, null]; // by orientation, then at a tabletop (2 + orientation)
    this.orientation = 0;
    this.tabletop = false;
    this.showLabels = true;
    this.top = new Mesh(new PlaneGeometry(this.hx * 2, this.hz * 2), patchWarp(new MeshLambertMaterial({ map: this.texture(0) }), 'board'));
    this.top.rotation.x = -Math.PI / 2;
    this.top.receiveShadow = receiveShadow;
    this.group.add(this.top);
    const parts = [new BoxGeometry(this.hx * 2, thickness, this.hz * 2).translate(0, -thickness / 2 - 0.012, 0)];
    if (legs) {
      const lh = 0.55, lr = Math.min(this.hx, this.hz) * 0.09;
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
        parts.push(new CylinderGeometry(lr * 0.8, lr, lh, 10).translate(sx * this.hx * 0.72, -thickness - lh / 2, sz * this.hz * 0.72).toNonIndexed());
      }
      parts[0] = parts[0].toNonIndexed();
    }
    const slabGeo = mergeGeometries(parts.map((g) => { if (g.attributes.uv) g.deleteAttribute('uv'); if (legs && g.index) return g.toNonIndexed(); return g; }));
    this.slab = new Mesh(slabGeo, patchWarp(new MeshLambertMaterial({ color: edge }), 'slab'));
    this.slab.receiveShadow = receiveShadow;
    this.slab.castShadow = legs;
    this.group.add(this.slab);
    this.hl = new Highlights({ cols, rows, cell: this.cell, mark: { dot: 0.16, ring: [0.34, 0.44] }, max: Math.max(64, cols * rows) });
    this.group.add(this.hl.group);
  }

  get extent() { return { hx: this.hx, hz: this.hz }; }

  texture(orientation, tabletop = this.tabletop) {
    const k = (tabletop ? 2 : 0) + orientation;
    if (!this.textures[k]) this.textures[k] = this.paint(orientation, this.showLabels, tabletop);
    return this.textures[k];
  }

  paint(turn, labels, tabletop = false) {
    const { cols, rows, style: S } = this;
    const W = S.textureSize;
    const H = Math.round(W * (this.hz / this.hx));
    const c = document.createElement('canvas');
    c.width = W; c.height = H;
    const g = c.getContext('2d');
    const px = W / (this.hx * 2 / this.cell); // pixels per cell
    const ox = this.margin * px, oy = this.margin * px;
    const X = (x) => ox + x * px, Y = (y) => H - oy - y * px; // y = 0 at the near (bottom) edge
    // the wood, with grain running across
    g.fillStyle = S.wood;
    g.fillRect(0, 0, W, H);
    let seed = 11;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let k = 0; k < 90; k++) {
      g.strokeStyle = `rgba(120, 70, 20, ${0.025 + rnd() * 0.05})`;
      g.lineWidth = 1 + rnd() * W * 0.004;
      const y0 = rnd() * H;
      g.beginPath();
      g.moveTo(0, y0);
      for (let x = 0; x <= W; x += W / 12) g.lineTo(x, y0 + Math.sin(x / W * 6 + k) * H * 0.006 * (1 + rnd()));
      g.stroke();
    }
    g.strokeStyle = S.line;
    g.lineCap = 'square';
    const thin = Math.max(1.2, px * 0.035), thick = thin * 2;
    const line = (x0, y0, x1, y1, w) => { g.lineWidth = w; g.beginPath(); g.moveTo(X(x0), Y(y0)); g.lineTo(X(x1), Y(y1)); g.stroke(); };
    const xq = S.xiangqi;
    for (let x = 0; x < cols; x++) {
      const edgeLine = x === 0 || x === cols - 1;
      if (xq && !edgeLine) {
        // Xiangqi's files stop at the river
        line(x, 0, x, 4, thin);
        line(x, 5, x, rows - 1, thin);
      } else line(x, 0, x, rows - 1, edgeLine ? thick : thin);
    }
    for (let y = 0; y < rows; y++) line(0, y, cols - 1, y, y === 0 || y === rows - 1 ? thick : thin);
    if (xq) {
      // the palaces' diagonals
      for (const [y0, y1] of [[0, 2], [7, 9]]) { line(3, y0, 5, y1, thin); line(5, y0, 3, y1, thin); }
      // position marks: small corner ticks round the cannons' and soldiers' points
      const t = px * 0.09, l = px * 0.2;
      for (const [x, y] of xq.marks ?? []) {
        for (const sx of [-1, 1]) for (const sy of [-1, 1]) {
          if ((x === 0 && sx < 0) || (x === cols - 1 && sx > 0)) continue;
          const cx = X(x) + sx * t, cy = Y(y) + sy * t;
          g.lineWidth = thin;
          g.beginPath(); g.moveTo(cx + sx * l, cy); g.lineTo(cx, cy); g.lineTo(cx, cy + sy * l); g.stroke();
        }
      }
      xq.river?.(g, X(0), Y(5), X(cols - 1) - X(0), Y(4) - Y(5), turn, tabletop);
    }
    g.fillStyle = S.line;
    for (const [x, y] of S.stars) {
      g.beginPath();
      g.arc(X(x), Y(y), Math.max(2.5, px * 0.09), 0, Math.PI * 2);
      g.fill();
    }
    if (labels && S.labels) {
      g.fillStyle = S.labelColor;
      g.font = `600 ${Math.round(Math.min(px * 0.36, oy * 0.55))}px Georgia, serif`;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      const colName = (x) => (S.labels === 'go' ? GO_LETTERS[x] : typeof S.labels.cols === 'function' ? S.labels.cols(x) : String(x + 1));
      const rowName = (y) => (S.labels === 'go' ? String(y + 1) : typeof S.labels.rows === 'function' ? S.labels.rows(y) : String(y + 1));
      const put = (text, x, y) => { g.save(); g.translate(x, y); if (turn) g.rotate(Math.PI); g.fillText(text, 0, 0); g.restore(); };
      for (let x = 0; x < cols; x++) { put(colName(x), X(x), H - oy * 0.45); put(colName(x), X(x), oy * 0.45); }
      for (let y = 0; y < rows; y++) { put(rowName(y), ox * 0.45, Y(y)); put(rowName(y), W - ox * 0.45, Y(y)); }
    }
    const tex = new CanvasTexture(c);
    tex.colorSpace = SRGBColorSpace;
    tex.anisotropy = 8;
    return tex;
  }

  /** Repaints for the side at the bottom; `tabletop` (optional) for players at both ends, passed on to the river painter */
  setOrientation(side, { tabletop = false } = {}) {
    if (side === this.orientation && !!tabletop === !!this.tabletop) return;
    this.orientation = side;
    this.tabletop = !!tabletop;
    this.top.material.map = this.texture(side);
    this.top.material.needsUpdate = true;
  }

  setLabels(on) {
    if (on === this.showLabels) return;
    this.showLabels = on;
    for (const t of this.textures) t?.dispose();
    this.textures = [null, null, null, null]; // by orientation, then at a tabletop (2 + orientation)
    this.top.material.map = this.texture(this.orientation);
    this.top.material.needsUpdate = true;
  }

  // ---- points ----
  xy(id) { return [id % this.cols, Math.floor(id / this.cols)]; }
  id(x, y) { return x < 0 || y < 0 || x >= this.cols || y >= this.rows ? null : y * this.cols + x; }
  pos(id) {
    const [x, y] = this.xy(id);
    return { x: (x - (this.cols - 1) / 2) * this.cell, z: ((this.rows - 1) / 2 - y) * this.cell };
  }
  /** The nearest intersection to a world point, within reach (0.5 cell) */
  at(x, z, reach = 0.5) {
    const fx = x / this.cell + (this.cols - 1) / 2;
    const fy = (this.rows - 1) / 2 - z / this.cell;
    const ix = Math.round(fx), iy = Math.round(fy);
    if (Math.hypot(fx - ix, fy - iy) > reach * 1.42) return null;
    return this.id(ix, iy);
  }

  highlight(marks) {
    this.hl.setCells(marks.filter(([id]) => id !== null && id !== undefined).map(([id, kind]) => [...this.xy(id), kind]));
  }
  markers(quiet, captures) { this.hl.setMarkers(quiet.map((id) => this.pos(id)), captures.map((id) => this.pos(id))); }
  glow(ids) { this.hl.setGlow(ids.map((id) => this.pos(id))); }
  arrows(list) { this.hl.setArrows(list.map(([a, b]) => ({ from: this.pos(a), to: this.pos(b) }))); }

  update(time) { this.hl.update(time); }

  dispose() {
    this.group.removeFromParent();
    this.hl.dispose();
    for (const t of this.textures) t?.dispose();
    this.top.geometry.dispose(); this.slab.geometry.dispose();
  }
}
