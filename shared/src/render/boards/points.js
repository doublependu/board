// The points board (Backgammon): a wooden case open on the table, 24 points painted into the playing field, the bar down the middle and
// a tray for borne-off checkers on the right. Side 0 sits at +z; its home board is bottom right.
// Point ids: 0..23 are the points as side 0 counts them, 1..24 (id = point - 1; id 0 is side 0's 1-point, bottom right; id 23 its
// 24-point, top right). BAR[side] = 24 + side, OFF[side] = 26 + side.
import { Group, Mesh, PlaneGeometry, BoxGeometry, MeshLambertMaterial, CanvasTexture, SRGBColorSpace } from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { patchWarp } from '../materials.js';
import { Highlights } from './highlight.js';

export const BAR = [24, 25];
export const OFF = [26, 27];

export class PointsBoard {
  constructor({ width = 9.6, felt = '#2f5d46', pointA = '#e9d3a6', pointB = '#9c3b2f', wood = '#7a4a2a', rimWood = '#5b3420', textureSize = 1024, receiveShadow = true, checker = null } = {}) {
    this.kind = 'points';
    this.col = width / 14.2; // 12 point columns, the bar and the tray
    this.r = checker ?? this.col * 0.46;
    const c = this.col;
    this.fieldW = c * 6; // one quarter
    this.barW = c * 0.9;
    this.trayW = c * 1.1;
    this.rimW = c * 0.35;
    this.fieldH = this.r * 2 * 5 * 2 + c * 1.6; // two rows of 5 checkers, and a gap
    this.hx = (this.fieldW * 2 + this.barW + this.trayW + this.rimW * 3) / 2;
    this.hz = this.fieldH / 2 + this.rimW;
    // the left edge of the playing field
    this.x0 = -this.hx + this.rimW;
    this.style = { felt, pointA, pointB, wood, rimWood, textureSize };
    this.group = new Group();
    this.orientation = 0;
    this.textures = [null, null];
    this.top = new Mesh(new PlaneGeometry(this.hx * 2, this.hz * 2), patchWarp(new MeshLambertMaterial({ map: this.texture(0) }), 'board'));
    this.top.rotation.x = -Math.PI / 2;
    this.top.receiveShadow = receiveShadow;
    this.group.add(this.top);
    // The case: a base under the field, raised rims round it and between the halves (the bar), the tray's walls
    const h = 0.16, parts = [new BoxGeometry(this.hx * 2, 0.4, this.hz * 2).translate(0, -0.21, 0)];
    const wall = (x, z, w, d) => parts.push(new BoxGeometry(w, h, d).translate(x, h / 2 - 0.01, z));
    wall(0, -this.hz + this.rimW / 2, this.hx * 2, this.rimW);
    wall(0, this.hz - this.rimW / 2, this.hx * 2, this.rimW);
    wall(-this.hx + this.rimW / 2, 0, this.rimW, this.hz * 2);
    wall(this.hx - this.rimW / 2, 0, this.rimW, this.hz * 2);
    wall(this.barX, 0, this.barW, this.hz * 2);
    wall(this.trayX - this.trayW / 2 - this.rimW / 2, 0, this.rimW, this.hz * 2);
    const geo = mergeGeometries(parts.map((g) => { g.deleteAttribute('uv'); return g.toNonIndexed(); }));
    geo.computeVertexNormals();
    this.case = new Mesh(geo, patchWarp(new MeshLambertMaterial({ color: rimWood, flatShading: true }), 'case'));
    this.case.receiveShadow = receiveShadow;
    this.case.castShadow = true;
    this.group.add(this.case);
    this.hl = new Highlights({ cols: 1, rows: 1, cell: c, mark: { dot: 0.2, ring: [0.42, 0.55] }, max: 32 });
    this.hl.group.children[0].visible = false; // no cell texture: the points are triangles
    this.group.add(this.hl.group);
  }

  /** A point column's width: the board's cell, for what sizes things by it (viewports, Pip's clearance round a point) */
  get cell() { return this.col; }

  get barX() { return this.x0 + this.fieldW + this.barW / 2; }
  get trayX() { return this.hx - this.rimW - this.trayW / 2; }
  get extent() { return { hx: this.hx, hz: this.hz }; }

  /** The column centre x of point id (0..23) and whether it is on the near (+z) half */
  column(id) {
    const near = id < 12;
    const k = near ? 11 - id : id - 12; // 0..11 from the left
    const x = this.x0 + this.col * (k + 0.5) + (k >= 6 ? this.barW : 0);
    return { x, near };
  }

  /** Where the k-th checker on a point stands (5 to a row, then a second layer on top) */
  slot(id, k, side = 0) {
    const r = this.r;
    if (id === BAR[0] || id === BAR[1]) {
      const sgn = id === BAR[0] ? 1 : -1;
      return { x: this.barX, y: 0.02 + Math.floor(k / 4) * 0.12, z: sgn * (r * 1.4 + (k % 4) * r * 2) };
    }
    if (id === OFF[0] || id === OFF[1]) {
      // standing on edge in the tray, side by side
      const sgn = id === OFF[0] ? 1 : -1;
      return { x: this.trayX, y: 0.02, z: sgn * (this.hz - this.rimW - 0.1 - k * 0.11), onEdge: true };
    }
    const { x, near } = this.column(id);
    const layer = Math.floor(k / 5), i = k % 5;
    const dz = r * 2 * i + r + layer * r;
    return { x, y: layer * 0.13, z: near ? this.hz - this.rimW - dz : -this.hz + this.rimW + dz };
  }

  texture(orientation) {
    if (!this.textures[orientation]) this.textures[orientation] = this.paint(orientation);
    return this.textures[orientation];
  }

  paint() {
    const S = this.style;
    const W = S.textureSize, H = Math.round(W * (this.hz / this.hx));
    const c = document.createElement('canvas');
    c.width = W; c.height = H;
    const g = c.getContext('2d');
    const sx = W / (this.hx * 2), X = (x) => (x + this.hx) * sx, Z = (z) => (z + this.hz) * sx;
    g.fillStyle = S.wood;
    g.fillRect(0, 0, W, H);
    g.fillStyle = S.felt;
    g.fillRect(X(this.x0), Z(-this.hz + this.rimW), this.fieldW * sx, (this.hz - this.rimW) * 2 * sx);
    g.fillRect(X(this.x0 + this.fieldW + this.barW), Z(-this.hz + this.rimW), this.fieldW * sx, (this.hz - this.rimW) * 2 * sx);
    g.fillRect(X(this.trayX - this.trayW / 2), Z(-this.hz + this.rimW), this.trayW * sx, (this.hz - this.rimW) * 2 * sx);
    const len = this.r * 2 * 5;
    for (let id = 0; id < 24; id++) {
      const { x, near } = this.column(id);
      const base = near ? this.hz - this.rimW : -this.hz + this.rimW;
      const tip = near ? base - len : base + len;
      g.fillStyle = id % 2 ? S.pointA : S.pointB;
      g.beginPath();
      g.moveTo(X(x - this.col * 0.47), Z(base));
      g.lineTo(X(x + this.col * 0.47), Z(base));
      g.lineTo(X(x), Z(tip));
      g.closePath();
      g.fill();
      g.fillStyle = 'rgba(255, 240, 210, 0.55)';
      g.font = `600 ${Math.round(this.col * sx * 0.3)}px Georgia, serif`;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(String(id + 1), X(x), Z(near ? this.hz - this.rimW * 0.5 : -this.hz + this.rimW * 0.5));
    }
    const tex = new CanvasTexture(c);
    tex.colorSpace = SRGBColorSpace;
    tex.anisotropy = 4;
    return tex;
  }

  setOrientation() {}
  setLabels() {}

  /** The point (0..23), bar or tray under a world point */
  at(x, z) {
    if (Math.abs(x - this.barX) < this.barW / 2) return z > 0 ? BAR[0] : BAR[1];
    if (Math.abs(x - this.trayX) < this.trayW / 2 + this.rimW) return z > 0 ? OFF[0] : OFF[1];
    for (let id = 0; id < 24; id++) {
      const { x: cx, near } = this.column(id);
      if (Math.abs(x - cx) <= this.col / 2 && (near ? z > 0 : z <= 0) && Math.abs(z) < this.hz) return id;
    }
    return null;
  }

  pos(id) {
    if (id >= 24) return this.slot(id, 0);
    const { x, near } = this.column(id);
    return { x, z: near ? this.hz - this.rimW - this.r * 3 : -this.hz + this.rimW + this.r * 3 };
  }

  highlight() {}
  markers(quiet, captures) { this.hl.setMarkers(quiet.map((id) => this.pos(id)), captures.map((id) => this.pos(id))); }
  glow(ids) { this.hl.setGlow(ids.map((id) => this.pos(id))); }
  arrows(list) { this.hl.setArrows(list.map(([a, b]) => ({ from: this.pos(a), to: this.pos(b) }))); }
  update(time) { this.hl.update(time); }

  dispose() {
    this.group.removeFromParent();
    this.hl.dispose();
    for (const t of this.textures) t?.dispose();
  }
}
