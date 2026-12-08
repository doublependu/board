// Fracture (three-pinata, MIT) of a piece's solid parts, and the bake of its shards (Rapier when it has loaded, else the JS fallback).
// Pure: runs in the destruction worker, or on the main thread when there is no worker (local.js).
//
// payload: { parts: [shape (render/pieces/geometry.js buildShape)], segments, fragments, seed, origin, yaw, impactLocal, impactDir,
//            stomp, power, statics: [{ x, z, h, r }], duration, gustDir, scene: { hx, hz, top, plateau, plateauTop, island } }
import { Vector3, MeshBasicMaterial } from 'three';
import { DestructibleMesh, FractureOptions } from '@dgreenheck/three-pinata';
import { buildShape, toGeometry } from '../render/pieces/geometry.js';
import { bakeRapier, bakeFallback } from './bake.js';

const MAT = new MeshBasicMaterial();
const cache = new Map();

function solids(parts, segments) {
  const key = JSON.stringify(parts) + segments;
  if (!cache.has(key)) {
    cache.set(key, parts.map((p) => toGeometry(buildShape(p, segments))));
    if (cache.size > 24) cache.delete(cache.keys().next().value);
  }
  return cache.get(key);
}

function volumeOf(geo) {
  geo.computeBoundingBox();
  const b = geo.boundingBox;
  return (b.max.x - b.min.x) * (b.max.y - b.min.y) * (b.max.z - b.min.z);
}

/** A fragment's geometry as transferable arrays, centred on its bounding box */
function packFragment(geo, offset, groups) {
  const posAttr = geo.attributes.position;
  geo.computeBoundingBox();
  const b = geo.boundingBox;
  const cx = (b.min.x + b.max.x) / 2, cy = (b.min.y + b.max.y) / 2, cz = (b.min.z + b.max.z) / 2;
  const n = posAttr.count;
  const pos = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    pos[i * 3] = posAttr.getX(i) - cx; pos[i * 3 + 1] = posAttr.getY(i) - cy; pos[i * 3 + 2] = posAttr.getZ(i) - cz;
  }
  if (!geo.attributes.normal) geo.computeVertexNormals();
  const nrm = new Float32Array(geo.attributes.normal.array);
  const idx = geo.index ? new Uint32Array(geo.index.array) : null;
  const size = Math.cbrt(Math.max(1e-6, (b.max.x - b.min.x) * (b.max.y - b.min.y) * (b.max.z - b.min.z)));
  return {
    pos, nrm, idx,
    groups: groups || geo.groups.map((g) => ({ start: g.start, count: g.count, materialIndex: g.materialIndex })),
    center: [cx + offset.x, cy + offset.y, cz + offset.z],
    size
  };
}

export function fracture({ parts, segments = 20, fragments: count = 12, seed = 1, impactLocal = [0, 0.1, 0] }) {
  const geos = solids(parts, segments);
  const vols = geos.map(volumeOf);
  const total = vols.reduce((a, b) => a + b, 0);
  const height = Math.max(...geos.map((g) => g.boundingBox.max.y));
  const out = [];
  geos.forEach((geo, i) => {
    const share = vols[i] / total;
    const n = Math.round(count * share);
    if (n < 2 || share < 0.06) {
      const g = geo.clone();
      out.push(packFragment(g, new Vector3(), [{ start: 0, count: g.index.count, materialIndex: 0 }]));
      return;
    }
    const mesh = new DestructibleMesh(geo.clone(), MAT, MAT);
    const opts = new FractureOptions({
      fractureMethod: 'voronoi',
      fragmentCount: n,
      seed: (seed + i * 101) >>> 0,
      voronoiOptions: { mode: '3D', impactPoint: new Vector3(...impactLocal), impactRadius: Math.max(0.12, height * 0.8) }
    });
    for (const f of mesh.fracture(opts)) {
      const g = f.geometry;
      if (g.attributes.uv) g.deleteAttribute('uv');
      out.push(packFragment(g, f.position));
      g.dispose();
    }
    mesh.geometry.dispose();
  });
  return out;
}

/** Fracture and bake: the destruction result the ShardSet plays */
export function destroy(payload, rapier = null) {
  const t0 = performance.now();
  const frags = fracture(payload);
  const t1 = performance.now();
  const sim = { ...payload, fragments: frags.map((f) => ({ points: f.pos, center: f.center, size: f.size })) };
  let baked = null, engine = 'fallback';
  if (rapier && payload.physics !== 'fallback') {
    try { baked = bakeRapier(rapier, sim); engine = 'rapier'; } catch (err) { console.warn('Rapier bake failed', err); }
  }
  if (!baked) { baked = bakeFallback(sim); engine = 'fallback'; }
  const t2 = performance.now();
  return {
    fragments: frags.map(({ pos, nrm, idx, groups, center }) => ({ pos, nrm, idx, groups, center })),
    bake: baked.bake, frames: baked.frames, fps: baked.fps, count: baked.count,
    engine, ms: { fracture: t1 - t0, physics: t2 - t1 }
  };
}
