// The island's trees, from the tree.js bake (shared/tools/bake-trees.mjs): read a packed file, place a few trees round the island, and
// draw them all as one mesh with vertex colours and chess's wind patch, in WebGLRenderer. Each vertex carries how far up its tree it is
// (aSway), so the crowns sway and the trunks stand.
import { BufferGeometry, Float32BufferAttribute, Mesh, MeshLambertMaterial, Group, Color, Matrix4, Vector3, Quaternion } from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { windPatch } from './index.js';

/** Reads one packed tree file (ArrayBuffer) into variants: [{ name, height, geometry }] with position, color and aSway */
export function parseTrees(buf) {
  const dv = new DataView(buf);
  const magic = String.fromCharCode(...new Uint8Array(buf, 0, 4));
  if (magic !== 'TREE') throw new Error('not a tree file');
  const jsonLen = dv.getUint32(8, true);
  const meta = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 12, jsonLen)).replace(/\0+$/, ''));
  const base = 12 + jsonLen;
  return meta.trees.map((t) => {
    const geos = t.parts.map((p) => {
      const q = new Int16Array(buf, base + p.pos, p.verts * 3);
      const idx = new Uint16Array(buf, base + p.idx, p.tris * 3);
      const pos = new Float32Array(p.verts * 3);
      for (let i = 0; i < p.verts; i++) {
        for (let k = 0; k < 3; k++) pos[i * 3 + k] = p.min[k] + ((q[i * 3 + k] + 32768) / 65535) * (p.max[k] - p.min[k]);
      }
      const col = new Float32Array(p.verts * 3);
      const tint = new Color().setRGB(p.color[0], p.color[1], p.color[2]);
      if (p.col >= 0) {
        const c = new Uint8Array(buf, base + p.col, p.verts * 3);
        for (let i = 0; i < p.verts * 3; i++) col[i] = (c[i] / 255) * [tint.r, tint.g, tint.b][i % 3];
      } else {
        for (let i = 0; i < p.verts; i++) { col[i * 3] = tint.r; col[i * 3 + 1] = tint.g; col[i * 3 + 2] = tint.b; }
      }
      // Flat shading needs one vertex per face corner: un-index
      const g = new BufferGeometry();
      g.setAttribute('position', new Float32BufferAttribute(pos, 3));
      g.setAttribute('color', new Float32BufferAttribute(col, 3));
      g.setIndex(Array.from(idx));
      const flat = g.toNonIndexed();
      const sway = new Float32Array(flat.attributes.position.count);
      const leafy = p.kind !== 'wood' ? 1 : 0.35;
      for (let i = 0; i < sway.length; i++) sway[i] = Math.max(0, flat.attributes.position.getY(i) / t.height) ** 1.5 * leafy;
      flat.setAttribute('aSway', new Float32BufferAttribute(sway, 1));
      return flat;
    });
    return { name: t.name, height: t.height, geometry: mergeGeometries(geos) };
  });
}

/** Fetches packed tree files (URLs from `…/trees/<name>.bin?url` imports) */
export async function loadTrees(urls) {
  const lists = await Promise.all(urls.map(async (u) => parseTrees(await (await fetch(u)).arrayBuffer())));
  return lists.flat();
}

/**
 * Places `count` trees round the island: on its grass, clear of the plateau and of the banners, scaled to between 2.2 and 3.4 tall.
 * `spots` (optional): [[angle, radius]] where the game wants them.
 */
export function placeTrees(variants, count, seed, castShadow, spots = null) {
  let s = seed >>> 0;
  const r = () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const placed = [];
  const m = new Matrix4();
  for (let i = 0; i < count; i++) {
    const v = variants[i % variants.length];
    let a, rad;
    if (spots?.[i]) [a, rad] = spots[i];
    else {
      a = Math.PI * (0.62 + r() * 0.95) + (i % 2 ? Math.PI * 0.9 : 0);
      rad = 9.3 + r() * 0.9;
    }
    const height = 2.2 + r() * 1.2;
    const k = height / v.height;
    const g = v.geometry.clone();
    m.compose(new Vector3(Math.cos(a) * rad, -0.58, Math.sin(a) * rad), new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), r() * Math.PI * 2), new Vector3(k, k, k));
    g.applyMatrix4(m);
    placed.push(g);
  }
  const group = new Group();
  if (!placed.length) return group;
  const geo = mergeGeometries(placed);
  geo.computeVertexNormals();
  const mat = windPatch(new MeshLambertMaterial({ vertexColors: true, flatShading: true }), 'tree', 'aSway',
    '(modelMatrix * vec4(position, 1.0)).xyz', 0.16, 'attribute float aSway;\n');
  const mesh = new Mesh(geo, mat);
  mesh.castShadow = castShadow;
  mesh.receiveShadow = false;
  group.add(mesh);
  return group;
}
