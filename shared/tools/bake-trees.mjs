// npm run bake:trees: grows the island's trees with tree.js (github.com/casmo/tree.js, MIT) in Node and packs them into
// shared/assets/trees/<name>.bin, one file per tree, which are committed. A game imports only its own trees (`…/pine.bin?url`). tree.js draws only through WebGPURenderer and TSL node materials, but its generator is pure
// and bakeTree() freezes a tree into plain static geometry, so the games draw the bake with their own toon material and wind patch in
// WebGLRenderer (src/render/environment/trees.js).
//
// The format, little-endian:
//   'TREE' magic, uint32 version, uint32 JSON length, the JSON (padded to 4 bytes), then the parts' data in the order the JSON lists them.
//   JSON: { trees: [{ name, height, parts: [{ kind: 'wood'|'leaves'|'fruit', color: [r,g,b], verts, tris, min: [x,y,z], max: [x,y,z],
//            pos: byte offset of int16 positions (quantized to min..max), col: offset of uint8 rgb or -1, idx: offset of uint16 indices }] }] }
// Vertices are welded by position and colour (the low-poly style is flat-shaded: the normals are computed again at load), which makes
// the data about a third of what bakeTree returns.
import { createTree, bakeTree } from '@casmo/tree.js';
import lowPoly from '@casmo/tree.js/styles/low-poly';
import { pine, plum, apple, cherry, oak, olive, juniper } from '@casmo/tree.js/species';
import { mkdirSync, writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';

// name, definition, seed, season (0.4 is late spring: in leaf, with blossom on the fruit trees)
const TREES = [
  ['broadleaf-a', lowPoly.broadleaf, 42, 0.4],
  ['broadleaf-b', lowPoly.broadleaf, 7, 0.45],
  ['conifer-a', lowPoly.conifer, 3, 0.4],
  ['conifer-b', lowPoly.conifer, 11, 0.4],
  ['pine', lowPoly.apply(pine), 5, 0.4],
  ['plum', lowPoly.apply(plum), 2, 0.2],
  ['cherry', lowPoly.apply(cherry), 4, 0.2],
  ['apple', lowPoly.apply(apple), 6, 0.55],
  ['oak', lowPoly.apply(oak), 8, 0.5],
  ['olive', lowPoly.apply(olive), 9, 0.5],
  ['juniper', lowPoly.apply(juniper), 12, 0.4]
];
// Species trees are far more detailed than the style's own two forms; their leaf clumps are thinned to keep each under this many triangles
const MAX_LEAF_TRIS = 1300;

function weld(geo, keepColor, every = 1) {
  const p = geo.attributes.position.array;
  const c = keepColor && geo.attributes.color ? geo.attributes.color.array : null;
  const map = new Map();
  const pos = [], col = [], idx = [];
  const tris = geo.index ? geo.index.count / 3 : geo.attributes.position.count / 3;
  for (let t = 0; t < tris; t++) {
    // Leaf clumps come in runs of triangles; dropping whole clumps (by the triangle's run) thins a crown without holes in a clump
    if (every > 1 && Math.floor(t / 24) % every !== 0) continue;
    const tri = [];
    for (let k = 0; k < 3; k++) {
      const v = geo.index ? geo.index.array[t * 3 + k] : t * 3 + k;
      const key = `${p[v * 3].toFixed(4)},${p[v * 3 + 1].toFixed(4)},${p[v * 3 + 2].toFixed(4)}${c ? `|${(c[v * 3] * 255) | 0},${(c[v * 3 + 1] * 255) | 0},${(c[v * 3 + 2] * 255) | 0}` : ''}`;
      let i = map.get(key);
      if (i === undefined) {
        i = pos.length / 3;
        map.set(key, i);
        pos.push(p[v * 3], p[v * 3 + 1], p[v * 3 + 2]);
        if (c) col.push(c[v * 3], c[v * 3 + 1], c[v * 3 + 2]);
      }
      tri.push(i);
    }
    if (tri[0] !== tri[1] && tri[1] !== tri[2] && tri[0] !== tri[2]) idx.push(...tri);
  }
  return { pos, col: c ? col : null, idx };
}

let chunks = [];
let offset = 0;
const push = (typed) => {
  const at = offset;
  const bytes = new Uint8Array(typed.buffer, typed.byteOffset, typed.byteLength);
  const pad = (4 - (bytes.length % 4)) % 4;
  chunks.push(bytes, new Uint8Array(pad));
  offset += bytes.length + pad;
  return at;
};

mkdirSync(new URL('../assets/trees/', import.meta.url), { recursive: true });
let total = 0, totalGz = 0;
for (const [name, def, seed, season] of TREES) {
  chunks = [];
  offset = 0;
  const out = { trees: [] };
  const tree = createTree(def, { seed, growth: 1, season });
  const group = bakeTree(tree);
  const parts = [];
  let height = 0;
  group.traverse((o) => {
    if (!o.isMesh) return;
    const geo = o.geometry;
    const kind = o.name;
    const triCount = (geo.index ? geo.index.count : geo.attributes.position.count) / 3;
    const every = kind === 'leaves' ? Math.max(1, Math.ceil(triCount / MAX_LEAF_TRIS)) : 1;
    const w = weld(geo, kind !== 'wood', every);
    const n = w.pos.length / 3;
    const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) { min[k] = Math.min(min[k], w.pos[i * 3 + k]); max[k] = Math.max(max[k], w.pos[i * 3 + k]); }
    height = Math.max(height, max[1]);
    const q = new Int16Array(n * 3);
    for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) q[i * 3 + k] = Math.round(((w.pos[i * 3 + k] - min[k]) / Math.max(1e-6, max[k] - min[k])) * 65535 - 32768);
    const pos = push(q);
    const col = w.col ? push(Uint8Array.from(w.col, (v) => Math.round(Math.min(1, Math.max(0, v)) * 255))) : -1;
    if (n > 65535) throw new Error(`${name} ${kind}: too many vertices`);
    const idx = push(Uint16Array.from(w.idx));
    const color = o.material.color ? [o.material.color.r, o.material.color.g, o.material.color.b].map((v) => +v.toFixed(4)) : [1, 1, 1];
    parts.push({ kind, color, verts: n, tris: w.idx.length / 3, min: min.map((v) => +v.toFixed(5)), max: max.map((v) => +v.toFixed(5)), pos, col, idx });
  });
  out.trees.push({ name, height: +height.toFixed(3), parts });
  const all = pack(out);
  writeFileSync(new URL(`../assets/trees/${name}.bin`, import.meta.url), all);
  const gz = gzipSync(all).length;
  total += all.length; totalGz += gz;
  console.log(`${name.padEnd(12)} ${String(parts.reduce((a, p) => a + p.tris, 0)).padStart(5)} triangles, ${height.toFixed(1)} tall, ${(gz / 1024).toFixed(1)} KB gzip`);
}
console.log(`all trees: ${(total / 1024).toFixed(1)} KB, ${(totalGz / 1024).toFixed(1)} KB gzip`);

function pack(out) {
const json = new TextEncoder().encode(JSON.stringify(out));
const jsonPad = (4 - (json.length % 4)) % 4;
const header = new Uint8Array(12);
const dv = new DataView(header.buffer);
header.set([84, 82, 69, 69]); // TREE
dv.setUint32(4, 1, true);
dv.setUint32(8, json.length + jsonPad, true);
return Buffer.concat([header, json, new Uint8Array(jsonPad), ...chunks]);
}
