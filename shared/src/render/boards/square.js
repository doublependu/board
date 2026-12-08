// The square grid (Checkers), chess's board generalized to N×N: a slab set into the plateau, the squares painted into one texture with
// a little grain, coordinates on the rim, and the shared highlights. Points are cells: id = row * N + col, row 0 nearest side 0.
import { Group, Mesh, PlaneGeometry, BoxGeometry, MeshLambertMaterial, CanvasTexture, SRGBColorSpace } from 'three';
import { patchWarp } from '../materials.js';
import { Highlights } from './highlight.js';

export class SquareBoard {
  /**
   * @param o.size cells per side (8)
   * @param o.cell world size of a cell (1)
   * @param o.light, o.dark the squares' colours; o.rim [from, to]
   * @param o.files, o.ranks coordinate labels (null for none)
   */
  constructor({ size = 8, cell = 1, light = '#dcc196', dark = '#7d5c86', rim = ['#5a3d2e', '#3b2620'], slab = '#46302a', labelColor = 'rgba(255, 233, 196, 0.85)',
    files = 'abcdefghijklmnopqrstuvwxyz', ranks = null, textureSize = 1024, receiveShadow = true, rimWidth = 0.62, cellLabel = null,
    cellLabelColor = 'rgba(255, 236, 200, 0.55)' } = {}) {
    this.kind = 'square';
    this.size = size;
    this.cell = cell;
    this.rimWidth = rimWidth * cell;
    this.half = (size * cell) / 2 + this.rimWidth;
    this.style = { light, dark, rim, labelColor, files, ranks, textureSize, cellLabel, cellLabelColor };
    this.group = new Group();
    this.textures = [null, null];
    this.orientation = 0;
    this.showLabels = true;
    const total = this.half * 2;
    this.top = new Mesh(new PlaneGeometry(total, total), patchWarp(new MeshLambertMaterial({ map: this.texture(0) }), 'board'));
    this.top.rotation.x = -Math.PI / 2;
    this.top.receiveShadow = receiveShadow;
    this.group.add(this.top);
    this.slab = new Mesh(new BoxGeometry(total, 0.5, total), patchWarp(new MeshLambertMaterial({ color: slab }), 'slab'));
    this.slab.position.y = -0.262;
    this.slab.receiveShadow = receiveShadow;
    this.group.add(this.slab);
    this.hl = new Highlights({ cols: size, rows: size, cell, mark: { dot: 0.15, ring: [0.36, 0.46] } });
    this.group.add(this.hl.group);
  }

  /** For the camera fit and the physics bake */
  get extent() { return { hx: this.half, hz: this.half }; }

  texture(orientation) {
    if (!this.textures[orientation]) this.textures[orientation] = this.paint(orientation === 1 ? 2 : 0, this.showLabels);
    return this.textures[orientation];
  }

  /** Paints the squares and coordinates; `turn` rotates the labels to read upright from that side (0, 1 = flipped, 2 = flipped) */
  paint(turn, labels) {
    const { size: N, style: S } = this;
    const px0 = S.textureSize;
    const c = document.createElement('canvas');
    c.width = c.height = px0;
    const g = c.getContext('2d');
    const total = N + (this.rimWidth / this.cell) * 2;
    const px = px0 / total;
    const rimPx = (this.rimWidth / this.cell) * px;
    const rim = g.createLinearGradient(0, 0, px0, px0);
    rim.addColorStop(0, S.rim[0]); rim.addColorStop(1, S.rim[1]);
    g.fillStyle = rim;
    g.fillRect(0, 0, px0, px0);
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let r = 0; r < N; r++) {
      for (let f = 0; f < N; f++) {
        const light = (f + r) % 2 === 1;
        const x = rimPx + f * px, y = rimPx + (N - 1 - r) * px;
        g.fillStyle = light ? S.light : S.dark;
        g.fillRect(x, y, px + 0.5, px + 0.5);
        for (let k = 0; k < 18; k++) {
          g.fillStyle = light ? `rgba(160,120,80,${0.04 + rnd() * 0.05})` : `rgba(40,20,30,${0.05 + rnd() * 0.07})`;
          const s = px * (0.08 + rnd() * 0.25);
          g.beginPath();
          g.ellipse(x + rnd() * px, y + rnd() * px, s, s * (0.4 + rnd() * 0.6), rnd() * 3, 0, Math.PI * 2);
          g.fill();
        }
      }
    }
    if (labels && S.cellLabel) {
      // a small label in a corner of each cell (Checkers' square numbers), turned to read upright from the viewer's side
      g.fillStyle = S.cellLabelColor;
      g.font = `600 ${Math.round(px * 0.2)}px Georgia, serif`;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      for (let r = 0; r < N; r++) for (let f = 0; f < N; f++) {
        const text = S.cellLabel(f, r);
        if (!text) continue;
        const x = rimPx + f * px, y = rimPx + (N - 1 - r) * px;
        g.save();
        if (turn) { g.translate(x + px * 0.82, y + px * 0.82); g.rotate(Math.PI); } else g.translate(x + px * 0.18, y + px * 0.18);
        g.fillText(text, 0, 0);
        g.restore();
      }
    }
    g.strokeStyle = 'rgba(255, 220, 160, 0.55)';
    g.lineWidth = Math.max(1, px * 0.04);
    g.strokeRect(rimPx, rimPx, N * px, N * px);
    if (labels && S.files) {
      g.fillStyle = S.labelColor;
      g.font = `600 ${Math.round(px * 0.34)}px Georgia, serif`;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      const label = (text, x, y) => {
        g.save();
        g.translate(x, y);
        if (turn) g.rotate(Math.PI);
        g.fillText(text, 0, 0);
        g.restore();
      };
      for (let i = 0; i < N; i++) {
        const file = S.files[i];
        const rank = S.ranks ? S.ranks[N - 1 - i] : String(N - i);
        label(file, rimPx + (i + 0.5) * px, rimPx * 0.5);
        label(file, rimPx + (i + 0.5) * px, px0 - rimPx * 0.5);
        label(rank, rimPx * 0.5, rimPx + (i + 0.5) * px);
        label(rank, px0 - rimPx * 0.5, rimPx + (i + 0.5) * px);
      }
    }
    const tex = new CanvasTexture(c);
    tex.colorSpace = SRGBColorSpace;
    tex.anisotropy = 4;
    return tex;
  }

  /** 0: side 0's view, 1: side 1's (the coordinates turn to read upright) */
  setOrientation(side) {
    if (side === this.orientation) return;
    this.orientation = side;
    this.top.material.map = this.texture(side);
    this.top.material.needsUpdate = true;
  }

  setLabels(on) {
    if (on === this.showLabels) return;
    this.showLabels = on;
    for (const t of this.textures) t?.dispose();
    this.textures = [null, null];
    this.top.material.map = this.texture(this.orientation);
    this.top.material.needsUpdate = true;
  }

  // ---- points ----
  colRow(id) { return [id % this.size, Math.floor(id / this.size)]; }
  id(col, row) { return col < 0 || row < 0 || col >= this.size || row >= this.size ? null : row * this.size + col; }
  pos(id) {
    const [c, r] = this.colRow(id);
    return { x: (c - (this.size - 1) / 2) * this.cell, z: ((this.size - 1) / 2 - r) * this.cell };
  }
  /** The cell under a world point, or null */
  at(x, z) {
    const c = Math.floor(x / this.cell + this.size / 2);
    const r = Math.floor(this.size / 2 - z / this.cell);
    return this.id(c, r);
  }

  /** marks: [[id, kind]] */
  highlight(marks) {
    this.hl.setCells(marks.filter(([id]) => id !== null && id !== undefined).map(([id, kind]) => [...this.colRow(id), kind]));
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
