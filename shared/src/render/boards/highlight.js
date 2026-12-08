// What every board shows over its surface, in one draw call each: a cell highlight from a data texture (the last move, the selected
// piece, hints, check), pulsing markers for legal targets (dots for moves, rings for captures), a lesson's glow and arrows.
import {
  Mesh, PlaneGeometry, MeshBasicMaterial, DataTexture, RGBAFormat, NearestFilter, SRGBColorSpace, InstancedMesh, RingGeometry,
  CircleGeometry, Object3D, Color, DoubleSide, Group, ShapeGeometry, Shape
} from 'three';
import { patchWarp } from '../materials.js';

export const HIGHLIGHT = {
  last: [255, 214, 120, 95],
  selected: [255, 196, 80, 150],
  danger: [255, 70, 60, 170],
  hover: [255, 255, 255, 60],
  hint: [130, 230, 160, 140],
  glow: [120, 220, 255, 150],
  must: [255, 150, 60, 130]
};

/**
 * @param cols, rows  the cells (or intersections) the texture covers
 * @param cell        world size of one
 * @param y           height over the board surface
 * @param mark        marker sizes (relative to the cell)
 */
export class Highlights {
  constructor({ cols, rows, cell, y = 0.004, centerZ = 0, mark = { dot: 0.15, ring: [0.36, 0.46] }, max = 64 }) {
    this.group = new Group();
    this.cols = cols; this.rows = rows; this.cell = cell;
    this.data = new Uint8Array(cols * rows * 4);
    this.tex = new DataTexture(this.data, cols, rows, RGBAFormat);
    this.tex.magFilter = this.tex.minFilter = NearestFilter;
    this.tex.colorSpace = SRGBColorSpace;
    this.tex.needsUpdate = true;
    const plane = new Mesh(new PlaneGeometry(cols * cell, rows * cell), patchWarp(new MeshBasicMaterial({ map: this.tex, transparent: true, depthWrite: false }), 'hl'));
    plane.rotation.x = -Math.PI / 2;
    plane.position.set(0, y, centerZ);
    plane.renderOrder = 1;
    this.group.add(plane);
    this.dummy = new Object3D();
    this.markMat = patchWarp(new MeshBasicMaterial({ color: new Color('#ffd27a'), transparent: true, opacity: 0.85, depthWrite: false, side: DoubleSide }), 'mark');
    this.capMat = patchWarp(new MeshBasicMaterial({ color: new Color('#ff7b5c'), transparent: true, opacity: 0.9, depthWrite: false, side: DoubleSide }), 'mark2');
    this.glowMat = patchWarp(new MeshBasicMaterial({ color: new Color('#7fe0ff'), transparent: true, opacity: 0.85, depthWrite: false, side: DoubleSide }), 'mark3');
    this.dots = new InstancedMesh(new CircleGeometry(mark.dot * cell, 20), this.markMat, max);
    this.rings = new InstancedMesh(new RingGeometry(mark.ring[0] * cell, mark.ring[1] * cell, 32), this.capMat, max);
    this.glows = new InstancedMesh(new RingGeometry(0.42 * cell, 0.5 * cell, 32), this.glowMat, max);
    for (const m of [this.dots, this.rings, this.glows]) {
      m.count = 0;
      m.renderOrder = 2;
      m.frustumCulled = false;
      this.group.add(m);
    }
    this.markY = y + 0.008;
    this.arrows = new Group();
    this.group.add(this.arrows);
    this.arrowMat = patchWarp(new MeshBasicMaterial({ color: new Color('#7fe0ff'), transparent: true, opacity: 0.8, depthWrite: false, side: DoubleSide }), 'arrow');
  }

  /** cells: Map of [col, row] key `${col},${row}` → kind (HIGHLIGHT) */
  setCells(entries) {
    this.data.fill(0);
    for (const [col, row, kind] of entries) {
      if (col < 0 || row < 0 || col >= this.cols || row >= this.rows) continue;
      // The plane's v runs from the near edge (+z) up: row 0 is the near row
      const i = (row * this.cols + col) * 4;
      const c = HIGHLIGHT[kind] || HIGHLIGHT.hover;
      if (this.data[i + 3] < c[3]) { this.data[i] = c[0]; this.data[i + 1] = c[1]; this.data[i + 2] = c[2]; this.data[i + 3] = c[3]; }
    }
    this.tex.needsUpdate = true;
  }

  place(mesh, points) {
    const d = this.dummy;
    d.rotation.set(-Math.PI / 2, 0, 0);
    let i = 0;
    for (const p of points) {
      if (i >= mesh.instanceMatrix.count) break;
      d.position.set(p.x, p.y ?? this.markY, p.z);
      d.scale.setScalar(p.s ?? 1);
      d.updateMatrix();
      mesh.setMatrixAt(i++, d.matrix);
    }
    mesh.count = i;
    mesh.instanceMatrix.needsUpdate = true;
  }

  /** World positions [{x, z}] of quiet targets and of captures */
  setMarkers(quiet, captures) {
    this.place(this.dots, quiet);
    this.place(this.rings, captures);
  }

  /** A lesson's glowing points */
  setGlow(points) { this.place(this.glows, points); }

  /** A lesson's arrows: [{ from: {x,z}, to: {x,z} }] */
  setArrows(list) {
    for (const c of this.arrows.children) c.geometry.dispose();
    this.arrows.clear();
    for (const { from, to } of list) {
      const dx = to.x - from.x, dz = to.z - from.z;
      const len = Math.hypot(dx, dz);
      if (len < 1e-3) continue;
      const w = this.cell * 0.12, head = this.cell * 0.32;
      const s = new Shape();
      s.moveTo(0, -w / 2); s.lineTo(len - head, -w / 2); s.lineTo(len - head, -head * 0.7); s.lineTo(len, 0);
      s.lineTo(len - head, head * 0.7); s.lineTo(len - head, w / 2); s.lineTo(0, w / 2); s.closePath();
      const m = new Mesh(new ShapeGeometry(s), this.arrowMat);
      m.rotation.set(-Math.PI / 2, 0, Math.atan2(-dz, dx));
      m.position.set(from.x, this.markY + 0.004, from.z);
      m.renderOrder = 3;
      this.arrows.add(m);
    }
  }

  update(time) {
    this.markMat.opacity = 0.65 + Math.sin(time * 4) * 0.2;
    this.glowMat.opacity = 0.6 + Math.sin(time * 3) * 0.3;
  }

  dispose() {
    this.group.removeFromParent();
    this.group.traverse((o) => { o.geometry?.dispose(); });
    this.tex.dispose();
  }
}
