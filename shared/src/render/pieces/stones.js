// Go and Connect 5 stones: lens-shaped, slate and shell. Each colour is one InstancedMesh with an instanced outline hull, so 361 stones
// cost 4 draw calls. A stone can be lifted out of its instance slot for a clip (dropped, pressed, crumbled) and put back.
// Also the ghost stone (the first tap of two on a touch screen) and the last stone's pulsing marker.
import { InstancedMesh, Object3D, Mesh, MeshBasicMaterial, RingGeometry, Color, Matrix4, DoubleSide } from 'three';
import { toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';
import { buildShape, toGeometry } from './geometry.js';
import { createPieceMaterial, createOutlineMaterial, patchWarp } from '../materials.js';

export const STONE_LOOKS = [
  { color: '#2b2b33', rim: 0.45, rimColor: '#9aa6c8' }, // slate (black)
  { color: '#f2ede2', rim: 0.2, rimColor: '#fff6e0' } // shell (white)
];

export class StoneSet {
  /**
   * @param board a LineBoard (for positions)
   * @param o.radius stone radius (default: 0.47 of a cell), o.height
   * @param o.outlines draw the outline hulls (Low leaves them out of big boards when they would be under a pixel)
   */
  constructor(board, { radius = null, height = null, segments = 20, outlines = true, looks = STONE_LOOKS } = {}) {
    this.board = board;
    this.r = radius ?? board.cell * 0.47;
    this.h = height ?? this.r * 0.55;
    const max = board.cols * board.rows;
    const solid = toGeometry(buildShape({ kind: 'stone', r: this.r, h: this.h }, segments));
    this.geo = toCreasedNormals(solid.clone(), (55 * Math.PI) / 180);
    this.outlineGeo = solid;
    this.mats = looks.map((l) => createPieceMaterial(l));
    this.outlineMat = createOutlineMaterial({ thickness: 0.008, foot: this.h * 0.2, floor: 0.004, instanced: true });
    this.meshes = [0, 1].map((c) => {
      const m = new InstancedMesh(this.geo, this.mats[c], max);
      m.count = 0;
      m.castShadow = true;
      m.frustumCulled = false;
      return m;
    });
    this.hulls = [0, 1].map(() => {
      const m = new InstancedMesh(this.outlineGeo, this.outlineMat, max);
      m.count = 0;
      m.frustumCulled = false;
      return m;
    });
    this.group = new Object3D();
    this.group.add(...this.meshes);
    this.outlines = outlines;
    if (outlines) this.group.add(...this.hulls);
    // loose stones: clips move these (one mesh each), outside the instances
    this.loose = new Map();
    this.ghost = new Mesh(this.geo, patchWarp(new MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.45, depthWrite: false }), 'ghost'));
    this.ghost.visible = false;
    this.ghost.renderOrder = 3;
    this.group.add(this.ghost);
    this.marker = new Mesh(new RingGeometry(this.r * 0.32, this.r * 0.46, 24), patchWarp(new MeshBasicMaterial({ color: '#ff5a3c', side: DoubleSide, transparent: true, depthWrite: false }), 'last'));
    this.marker.rotation.x = -Math.PI / 2;
    this.marker.visible = false;
    this.marker.renderOrder = 4;
    this.group.add(this.marker);
    this.board_ = new Int8Array(max).fill(-1);
    this.dummy = new Object3D();
    this.hidden = new Set();
    this.lastPoint = null;
  }

  /** Shows a board: an array (one per point) of -1 empty, 0 black, 1 white */
  set(cells) {
    for (let i = 0; i < cells.length; i++) this.board_[i] = cells[i];
    this.refresh();
  }

  refresh() {
    const counts = [0, 0];
    const d = this.dummy;
    for (let i = 0; i < this.board_.length; i++) {
      const c = this.board_[i];
      if (c < 0 || this.hidden.has(i)) continue;
      const p = this.board.pos(i);
      d.position.set(p.x, 0.002, p.z);
      d.rotation.set(0, (i * 2.399) % (Math.PI * 2), 0);
      d.scale.setScalar(1);
      d.updateMatrix();
      this.meshes[c].setMatrixAt(counts[c], d.matrix);
      this.hulls[c].setMatrixAt(counts[c], d.matrix);
      counts[c]++;
    }
    for (const c of [0, 1]) {
      this.meshes[c].count = counts[c];
      this.hulls[c].count = counts[c];
      this.meshes[c].instanceMatrix.needsUpdate = true;
      this.hulls[c].instanceMatrix.needsUpdate = true;
      this.meshes[c].computeBoundingSphere?.();
    }
    this.placeMarker();
  }

  /** Lifts a stone out of the instances into a mesh of its own, for a clip; returns it */
  lift(point, color) {
    let m = this.loose.get(point);
    if (!m) {
      m = new Mesh(this.geo, this.mats[color].clone());
      m.castShadow = true;
      if (this.outlines) m.add(new Mesh(this.outlineGeo, createOutlineMaterial({ thickness: 0.008, foot: this.h * 0.2, floor: 0.004 })));
      const p = this.board.pos(point);
      m.position.set(p.x, 0.002, p.z);
      m.rotation.y = (point * 2.399) % (Math.PI * 2);
      this.group.add(m);
      this.loose.set(point, m);
    }
    this.hidden.add(point);
    this.refresh();
    return m;
  }

  /** Puts lifted stones back into the instances */
  settle() {
    for (const [, m] of this.loose) {
      m.removeFromParent();
      m.material.dispose();
      m.children.forEach((c) => c.material.dispose());
    }
    this.loose.clear();
    this.hidden.clear();
    this.refresh();
  }

  setGhost(point, color) {
    if (point === null || point === undefined) { this.ghost.visible = false; return; }
    const p = this.board.pos(point);
    this.ghost.position.set(p.x, 0.003, p.z);
    this.ghost.material.color.set(color === 0 ? '#20202a' : '#ffffff');
    this.ghost.material.opacity = color === 0 ? 0.55 : 0.6;
    this.ghost.visible = true;
  }

  setLast(point) {
    this.lastPoint = point;
    this.placeMarker();
  }

  placeMarker() {
    const p = this.lastPoint;
    if (p === null || p === undefined || this.board_[p] < 0 || this.hidden.has(p)) { this.marker.visible = false; return; }
    const pos = this.board.pos(p);
    this.marker.position.set(pos.x, this.h + 0.004, pos.z);
    this.marker.material.color.set(this.board_[p] === 0 ? '#ff8a5c' : '#e0452a');
    this.marker.visible = true;
  }

  setOutlines(on) {
    if (on === this.outlines) return;
    this.outlines = on;
    for (const h of this.hulls) { if (on) this.group.add(h); else h.removeFromParent(); }
  }

  update(time) {
    if (this.marker.visible) this.marker.material.opacity = 0.7 + Math.sin(time * 4) * 0.25;
  }

  /** The world position of a stone standing on a point */
  stonePos(point) {
    const p = this.board.pos(point);
    return { x: p.x, y: 0.002, z: p.z };
  }

  dispose() {
    this.settle();
    this.group.removeFromParent();
    this.geo.dispose(); this.outlineGeo.dispose();
    this.mats.forEach((m) => m.dispose());
    this.outlineMat.dispose();
  }
}

export { Matrix4, Color };
