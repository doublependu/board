// Procedural piece geometry. Every solid is a closed, welded, consistently oriented mesh (manifold), which the fracture library needs.
// Pure three.js: safe in workers. The builders and the manifold check are chess's; the shapes are the board games'.
import { BufferGeometry, Float32BufferAttribute, ShapeUtils, Vector2 } from 'three';

/** The bevel at the bottom of every piece is below this height (the outline treats it apart: materials.js) */
export const FOOT_BEVEL = 0.03;

export function arc(out, cx, cy, r, a0, a1, steps) {
  for (let i = 0; i <= steps; i++) {
    const a = ((a0 + (a1 - a0) * (i / steps)) * Math.PI) / 180;
    out.push([Math.max(0, cx + r * Math.cos(a)), cy + r * Math.sin(a)]);
  }
  return out;
}

/** Closed solid of revolution. profile: [[r, y], ...] from the bottom pole (r = 0) to the top pole (r = 0) */
export function lathe(profile, segments, yaw = 0) {
  const pos = [], idx = [];
  const n = profile.length;
  pos.push(0, profile[0][1], 0);
  const ring = (i) => 1 + (i - 1) * segments;
  for (let i = 1; i < n - 1; i++) {
    const [r, y] = profile[i];
    for (let s = 0; s < segments; s++) {
      const t = yaw + (s / segments) * Math.PI * 2;
      pos.push(r * Math.sin(t), y, r * Math.cos(t));
    }
  }
  const top = pos.length / 3;
  pos.push(0, profile[n - 1][1], 0);
  for (let s = 0; s < segments; s++) {
    const s1 = (s + 1) % segments;
    idx.push(0, ring(1) + s1, ring(1) + s);
  }
  for (let i = 1; i < n - 2; i++) {
    for (let s = 0; s < segments; s++) {
      const s1 = (s + 1) % segments;
      const a = ring(i) + s, b = ring(i) + s1, c = ring(i + 1) + s1, d = ring(i + 1) + s;
      idx.push(a, b, c, a, c, d);
    }
  }
  for (let s = 0; s < segments; s++) {
    const s1 = (s + 1) % segments;
    idx.push(ring(n - 2) + s, ring(n - 2) + s1, top);
  }
  return { positions: pos, indices: idx };
}

export function sphere(cx, cy, cz, r, segments = 10) {
  const prof = arc([], 0, 0, r, -90, 90, Math.max(4, segments >> 1));
  prof[0][0] = 0; prof[prof.length - 1][0] = 0;
  const m = lathe(prof, segments);
  for (let i = 0; i < m.positions.length; i += 3) {
    m.positions[i] += cx; m.positions[i + 1] += cy; m.positions[i + 2] += cz;
  }
  return m;
}

/** Axis-aligned box (8 shared vertices), optionally turned about Y by `yaw` about the origin */
export function box(cx, cy, cz, sx, sy, sz, yaw = 0) {
  const hx = sx / 2, hy = sy / 2, hz = sz / 2;
  const c = Math.cos(yaw), s = Math.sin(yaw);
  const pos = [];
  for (const [x, y, z] of [[-hx, -hy, -hz], [hx, -hy, -hz], [hx, hy, -hz], [-hx, hy, -hz], [-hx, -hy, hz], [hx, -hy, hz], [hx, hy, hz], [-hx, hy, hz]]) {
    const X = cx + x, Z = cz + z;
    pos.push(X * c + Z * s, cy + y, -X * s + Z * c);
  }
  const idx = [0, 2, 1, 0, 3, 2, 4, 5, 6, 4, 6, 7, 0, 1, 5, 0, 5, 4, 3, 7, 6, 3, 6, 2, 0, 4, 7, 0, 7, 3, 1, 2, 6, 1, 6, 5];
  return { positions: pos, indices: idx };
}

/** Extrudes a CCW 2D contour (x, y) along z with one chamfer ring on each side */
export function prism(contour, depth, bevel) {
  const n = contour.length;
  const P = contour.map(([x, y]) => new Vector2(x, y));
  const Q = P.map((p, i) => {
    const a = P[(i - 1 + n) % n], b = P[(i + 1) % n];
    const e1 = new Vector2().subVectors(p, a).normalize();
    const e2 = new Vector2().subVectors(b, p).normalize();
    const n1 = new Vector2(e1.y, -e1.x), n2 = new Vector2(e2.y, -e2.x);
    const nrm = n1.add(n2).normalize();
    return new Vector2(p.x - nrm.x * bevel, p.y - nrm.y * bevel);
  });
  const h = depth / 2;
  const rings = [[Q, -h], [P, -h + bevel], [P, h - bevel], [Q, h]];
  const pos = [];
  for (const [pts, z] of rings) for (const p of pts) pos.push(p.x, p.y, z);
  const idx = [];
  for (let k = 0; k < 3; k++) {
    for (let i = 0; i < n; i++) {
      const i1 = (i + 1) % n;
      const A = k * n + i, B = k * n + i1, C = (k + 1) * n + i1, D = (k + 1) * n + i;
      idx.push(A, B, C, A, C, D);
    }
  }
  const tris = ShapeUtils.triangulateShape(Q, []);
  for (const [a, b, c] of tris) {
    const ax = Q[a].x, ay = Q[a].y, bx = Q[b].x, by = Q[b].y, cx = Q[c].x, cy = Q[c].y;
    const ccw = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax) > 0;
    const f = 3 * n;
    if (ccw) { idx.push(f + a, f + b, f + c); idx.push(c, b, a); } else { idx.push(f + c, f + b, f + a); idx.push(a, b, c); }
  }
  return { positions: pos, indices: idx };
}

export function toGeometry(m) {
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(m.positions, 3));
  g.setIndex(m.indices);
  g.computeVertexNormals();
  return g;
}

export function translate(m, x, y, z) {
  for (let i = 0; i < m.positions.length; i += 3) { m.positions[i] += x; m.positions[i + 1] += y; m.positions[i + 2] += z; }
  return m;
}

// ---------- the board games' shapes ----------

/**
 * A playing disc (a checkers man, a Xiangqi piece, a backgammon checker): a short cylinder with a rounded edge, a slight dish on top
 * and a foot bevel. `r` radius, `h` height. Its top face is at y = h.
 */
export function discProfile(r, h, { edge = 0.22, dish = 0.08, rings = true } = {}) {
  const e = Math.min(h * 0.45, r * edge);
  const prof = [[0, 0], [r - FOOT_BEVEL * 0.8, 0], [r - FOOT_BEVEL * 0.15, FOOT_BEVEL * 0.6], [r, FOOT_BEVEL + 0.004], [r, h - e]];
  // the rounded top edge, around (r - e, h - e)
  for (const a of [22.5, 45, 67.5]) {
    const t = (a * Math.PI) / 180;
    prof.push([r - e + e * Math.cos(t), h - e + e * Math.sin(t)]);
  }
  prof.push([r - e, h]);
  let top = h;
  if (rings) {
    // a raised rim and a dished middle, as turned wooden and moulded discs have
    top = h - h * dish;
    prof.push([r - e - 0.012, h + 0.006], [r * 0.6, top], [r * 0.3, top]);
  }
  prof.push([0, top]);
  return prof;
}

/** A Go stone: a biconvex lens, `r` radius, `h` thickness, the lower cap shallower so the stone sits low */
export function stoneProfile(r, h, steps = 6) {
  const hb = h * 0.38, ht = h - hb;
  const prof = [[0, 0]];
  for (let i = 1; i <= steps; i++) {
    const a = ((i / steps) * Math.PI) / 2;
    prof.push([r * Math.sin(a), hb - hb * Math.cos(a)]);
  }
  for (let i = steps - 1; i >= 1; i--) {
    const a = ((i / steps) * Math.PI) / 2;
    prof.push([r * Math.sin(a), hb + ht * Math.cos(a)]);
  }
  prof.push([0, h]);
  return prof;
}

/**
 * The solid parts of a shape, by name, for the fracture worker and the views alike:
 *   { kind: 'disc', r, h, y = 0 }    a disc standing at height y
 *   { kind: 'stone', r, h }          a Go stone
 *   { kind: 'box', w, h, d, y = 0 }  a die or the doubling cube (sharp: the worker rounds nothing)
 */
export function buildShape(part, segments = 24) {
  if (part.kind === 'disc') return translate(lathe(discProfile(part.r, part.h, part), segments), 0, part.y ?? 0, 0);
  if (part.kind === 'stone') return lathe(stoneProfile(part.r, part.h), segments);
  if (part.kind === 'box') return box(0, (part.y ?? 0) + part.h / 2, 0, part.w, part.h, part.d);
  throw new Error(`unknown shape ${part.kind}`);
}

// ---------- validation (tests) ----------

/** Every edge must be shared by exactly two triangles with opposite directions */
export function isManifold(geometry) {
  const idx = geometry.index.array;
  const pos = geometry.attributes.position.array;
  const edges = new Map();
  for (let t = 0; t < idx.length; t += 3) {
    const tri = [idx[t], idx[t + 1], idx[t + 2]];
    if (tri[0] === tri[1] || tri[1] === tri[2] || tri[0] === tri[2]) return false;
    const [a, b, c] = tri.map((i) => [pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]]);
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
    const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    const cx = uy * vz - uz * vy, cy = uz * vx - ux * vz, cz = ux * vy - uy * vx;
    if (cx * cx + cy * cy + cz * cz < 1e-14) return false;
    for (let e = 0; e < 3; e++) {
      const key = tri[e] + ',' + tri[(e + 1) % 3];
      edges.set(key, (edges.get(key) || 0) + 1);
    }
  }
  for (const [key, count] of edges) {
    if (count !== 1) return false;
    const [u, v] = key.split(',');
    if (edges.get(v + ',' + u) !== 1) return false;
  }
  return true;
}

export function signedVolume(geometry) {
  const idx = geometry.index.array;
  const p = geometry.attributes.position.array;
  let vol = 0;
  for (let t = 0; t < idx.length; t += 3) {
    const a = idx[t] * 3, b = idx[t + 1] * 3, c = idx[t + 2] * 3;
    vol += (p[a] * (p[b + 1] * p[c + 2] - p[b + 2] * p[c + 1])
      - p[a + 1] * (p[b] * p[c + 2] - p[b + 2] * p[c])
      + p[a + 2] * (p[b] * p[c + 1] - p[b + 1] * p[c])) / 6;
  }
  return vol;
}
