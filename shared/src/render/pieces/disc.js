// Discs: Checkers men and kings (two men stacked, with a crown inlay), Xiangqi's wooden pieces with their characters, Backgammon's
// checkers. Procedural, manifold (so they can be fractured), toon-shaded and outlined, as chess's pieces are. Each disc is a view with
// three nested transforms, as in chess:
//   root   board position and facing (set by clips)
//   body   squash, stretch, tilt, hop (set by clips)
//   idleG  idle bob and breathing (set by the view's idle update)
import { Group, Mesh, BufferGeometry, CylinderGeometry, MeshBasicMaterial, PlaneGeometry, CircleGeometry, CanvasTexture, Color } from 'three';
import { mergeGeometries, toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';
import { buildShape, toGeometry } from './geometry.js';
import { createPieceMaterial, createOutlineMaterial, patchWarp } from '../materials.js';

export const PICK_LAYER = 1;
const WHITE = new Color(1, 1, 1);

/** A disc shape's solid parts: `stack` discs of radius r and height h, one on another */
export function discParts({ r, h, stack = 1, dish = 0.08, edge = 0.22 }) {
  const parts = [];
  for (let i = 0; i < stack; i++) parts.push({ kind: 'disc', r, h, y: i * h * 0.98, dish: i === stack - 1 ? dish : 0.02, edge, rings: true });
  return parts;
}

/** Builds and caches render and outline geometry per shape */
export class DiscFactory {
  constructor({ segments = 24, blobShadows = false, outlines = true, outlineThickness = 0.014 } = {}) {
    this.segments = segments;
    this.blobShadows = blobShadows;
    this.outlines = outlines;
    this.cache = new Map();
    this.outlineMat = createOutlineMaterial({ thickness: outlineThickness });
    this.pickMat = new MeshBasicMaterial({ visible: false });
    this.pickGeo = new CylinderGeometry(1, 1, 1, 12).translate(0, 0.5, 0);
    if (blobShadows) {
      const c = document.createElement('canvas');
      c.width = c.height = 64;
      const g = c.getContext('2d');
      const grd = g.createRadialGradient(32, 32, 2, 32, 32, 31);
      grd.addColorStop(0, 'rgba(20,10,30,0.55)'); grd.addColorStop(1, 'rgba(20,10,30,0)');
      g.fillStyle = grd; g.fillRect(0, 0, 64, 64);
      this.blobMat = patchWarp(new MeshBasicMaterial({ map: new CanvasTexture(c), transparent: true, depthWrite: false }), 'blob');
      this.blobGeo = new PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    }
  }

  get(shape) {
    const key = JSON.stringify(shape);
    if (this.cache.has(key)) return this.cache.get(key);
    const parts = discParts(shape);
    const solid = mergeGeometries(parts.map((p) => toGeometry(buildShape(p, this.segments))), false);
    const render = toCreasedNormals(solid.clone(), (40 * Math.PI) / 180);
    render.computeBoundingSphere();
    const height = parts.at(-1).y + shape.h;
    const entry = { render, outline: solid, height, radius: shape.r, parts };
    this.cache.set(key, entry);
    return entry;
  }

  dispose() {
    for (const e of this.cache.values()) { e.render.dispose(); e.outline.dispose(); }
    this.cache.clear();
    this.pickGeo.dispose();
  }
}

export class DiscView {
  /**
   * @param factory DiscFactory
   * @param o.shape { r, h, stack }
   * @param o.side 0 or 1
   * @param o.look { color, rim, rimColor } the toon material's colours
   * @param o.label a canvas or texture drawn on top (a character, a crown), or null
   */
  constructor(factory, { shape, side, look, label = null, kind = null, id = 0 }) {
    this.id = id;
    this.side = side;
    this.kind = kind;
    this.shape = shape;
    this.look = look;
    this.labelSrc = label;
    this.root = new Group();
    this.body = new Group();
    this.idleG = new Group();
    this.root.add(this.body);
    this.body.add(this.idleG);
    this.phase = ((id * 0.6180339) % 1) * Math.PI * 2;
    this.alive = true;
    this.point = null;
    this.inClip = 0;
    this.lift = 0;
    this.facing = 0;
    this.labelYaw = 0;
    this.build(factory);
  }

  build(factory) {
    this.factory = factory;
    this.dropCap(); // setLabel below makes it again for the new body
    this.idleG.clear();
    if (this.pick) this.pick.removeFromParent();
    if (this.blob) { this.blob.removeFromParent(); this.blob = null; }
    this.material?.dispose();
    this.material = createPieceMaterial(this.look);
    const g = factory.get(this.shape);
    this.height = g.height;
    this.radius = g.radius;
    this.mesh = new Mesh(g.render, this.material);
    this.mesh.castShadow = true;
    this.idleG.add(this.mesh);
    this.outline = null;
    if (factory.outlines) {
      this.outline = new Mesh(g.outline, factory.outlineMat);
      this.idleG.add(this.outline);
    }
    this.pick = new Mesh(factory.pickGeo, factory.pickMat);
    this.pick.scale.set(this.radius * 1.05, this.height + 0.04, this.radius * 1.05);
    this.pick.layers.set(PICK_LAYER);
    this.pick.userData.view = this;
    this.root.add(this.pick);
    if (factory.blobShadows) {
      this.blob = new Mesh(factory.blobGeo, factory.blobMat);
      this.blob.position.y = 0.006;
      this.blob.renderOrder = 1;
      this.blob.scale.setScalar(this.radius * 2.8);
      this.root.add(this.blob);
    }
    // A second disc stacked on top (a Checkers king): its own group, so the crowning clip can drop it in
    this.topG = new Group();
    this.topG.position.y = g.height * 0.98;
    this.topG.visible = !!this.stacked;
    this.topMesh = new Mesh(g.render, this.material);
    this.topMesh.castShadow = true;
    this.topG.add(this.topMesh);
    if (this.outline) this.topG.add(new Mesh(g.outline, factory.outlineMat));
    this.idleG.add(this.topG);
    this.pick.scale.y = (this.stacked ? g.height * 2 : g.height) + 0.04;
    this.cap = null;
    if (this.labelSrc) this.setLabel(this.labelSrc);
  }

  /** Stacks a second disc on top (or takes it off); the label moves to the top disc */
  setStacked(on) {
    this.stacked = on;
    this.topG.visible = on;
    this.topG.position.y = this.height * 0.98;
    this.pick.scale.y = (on ? this.height * 2 : this.height) + 0.04;
    if (this.cap) (on ? this.topG : this.idleG).add(this.cap);
  }

  /** The full height, with a stacked disc */
  get fullHeight() { return this.stacked ? this.height * 1.98 : this.height; }

  rebuild(factory) {
    const visible = this.root.visible;
    this.build(factory);
    this.root.visible = visible;
  }

  /** Changes the shape (a man crowned into a king) */
  setShape(shape) {
    this.shape = shape;
    this.rebuild(this.factory);
  }

  /**
   * The top face's label: a canvas (or texture) drawn flat on the disc's top, turned by labelYaw. A texture passed in stays the
   * caller's (it may be shared by many pieces: Xiangqi's labels): the view disposes only a texture it made from a canvas.
   */
  setLabel(src) {
    this.labelSrc = src;
    this.dropCap();
    if (!src) return;
    this.capOwnsMap = !src.isTexture;
    const tex = src.isTexture ? src : new CanvasTexture(src);
    tex.colorSpace = 'srgb';
    tex.anisotropy = 4;
    const mat = patchWarp(new MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false }), 'cap');
    // the same local height on the bottom disc (idleG) or the stacked one (topG, which sits a disc up)
    const topY = this.height - (this.shape.dish ?? 0.08) * this.shape.h * 0.5;
    this.cap = new Mesh(new CircleGeometry(this.radius * 0.82, 32), mat);
    this.cap.rotation.set(-Math.PI / 2, 0, this.labelYaw);
    this.cap.position.y = topY + 0.004;
    this.cap.renderOrder = 2;
    (this.stacked ? this.topG : this.idleG).add(this.cap);
  }

  /** Takes the label off and frees what the view made for it (not a texture passed in) */
  dropCap() {
    if (!this.cap) return;
    this.cap.removeFromParent();
    if (this.capOwnsMap) this.cap.material.map?.dispose();
    this.cap.material.dispose();
    this.cap.geometry.dispose();
    this.cap = null;
  }

  setLabelYaw(yaw) {
    this.labelYaw = yaw;
    if (this.cap) this.cap.rotation.z = yaw;
  }

  placeAt(x, z, y = 0) {
    this.root.position.set(x, y, z);
    this.root.rotation.set(0, this.facing, 0);
    this.body.position.set(0, 0, 0);
    this.body.rotation.set(0, 0, 0);
    this.body.scale.set(1, 1, 1);
    this.root.visible = this.alive;
    this.setFlash(0);
  }

  setFlash(v, color) {
    if (v <= 0) { this.material.emissive.setRGB(0, 0, 0); return; }
    this.material.emissive.copy(color || WHITE).multiplyScalar(v);
  }

  dispose() {
    this.root.removeFromParent();
    this.material.dispose();
    this.dropCap();
  }
}

/** Sets every transform a clip controls: the root's position and yaw; the body's hop, lean, spin and squash */
export function pose(view, pos, yaw, o = {}) {
  view.root.position.copy(pos);
  view.root.rotation.set(0, yaw, 0);
  view.body.position.set(0, o.hop || 0, 0);
  const lean = o.lean || 0;
  let rx = 0, rz = 0;
  if (lean && o.dir) {
    const c = Math.cos(-yaw), s = Math.sin(-yaw);
    const lx = o.dir.x * c + o.dir.z * s, lz = -o.dir.x * s + o.dir.z * c;
    rx = lz * lean; rz = -lx * lean;
  }
  view.body.rotation.set(rx + (o.tiltX || 0), o.spin || 0, rz + (o.tiltZ || 0));
  const sy = o.sy || 1;
  const sx = 1 / Math.sqrt(sy);
  view.body.scale.set(sx * (o.s || 1), sy * (o.s || 1), sx * (o.s || 1));
}

/** The idle motion for a set of discs (the stage's IDLE parameters): the side to move bobs and breathes; the selected one lifts */
export function idleDiscs(views, { params, time, dt, sideToMove, selected, frozen, danger = null }) {
  const k = 1 - Math.exp(-dt * 10);
  for (const v of views) {
    if (!v.root.visible) continue;
    const amp = frozen ? 0 : v.side === sideToMove ? params.move : params.wait;
    const t = time * (frozen ? 0 : 1) + v.phase;
    const breathe = 1 + Math.sin(t * 2.1) * params.breathe * amp;
    const lift = v === selected ? 0.18 + Math.sin(time * 4.2) * 0.03 : 0;
    v.lift += (lift - v.lift) * k;
    v.idleG.scale.set(1 / Math.sqrt(breathe), breathe, 1 / Math.sqrt(breathe));
    v.idleG.position.y = (Math.sin(t * params.rate) * 0.5 + 0.5) * params.bob * amp + v.lift;
    v.idleG.rotation.set(Math.sin(t * 0.7) * params.sway * amp * 0.4, 0, Math.sin(t * 0.5) * params.sway * amp * 0.4);
    if (!v.inClip) {
      if (danger && danger.has(v)) v.setFlash(0.35 + Math.sin(time * 6) * 0.25, DANGER);
      else if (v === selected) v.setFlash(0.12, SELECT);
      else v.setFlash(0);
    }
  }
}

const DANGER = new Color('#ff3b30');
const SELECT = new Color('#ffcf6b');
