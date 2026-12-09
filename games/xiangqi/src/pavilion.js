// Xiangqi's dressing of the island (env.dress): a small pavilion behind the board, red lacquered pillars under a two-tier tiled roof
// with upturned eaves and lanterns at its corners, and lantern posts at the board's four corners. One merged mesh per material, so
// the whole dressing is a handful of draw calls; the lanterns glow (emissive), with no extra lights.
import { Group, Mesh, MeshLambertMaterial, MeshBasicMaterial, CylinderGeometry, BoxGeometry, ConeGeometry, SphereGeometry } from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { patchWarp } from '@board/shared/render/materials.js';

const lambert = (o, key) => patchWarp(new MeshLambertMaterial(o), key);
const clean = (g) => { const n = g.index ? g.toNonIndexed() : g; n.deleteAttribute('uv'); return n; };

/** A hip roof with upturned corners: a four-sided cone, its rim pulled up at the corners */
function roof(w, d, h, lift) {
  const g = new ConeGeometry(Math.SQRT1_2, 1, 4, 3, false).rotateY(Math.PI / 4);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    let x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const rim = Math.max(0, -y) * 2; // 1 at the eaves, 0 at the top
    // the faces sag a little and the corners curl up
    const corner = Math.abs(x) * Math.abs(z) * 4;
    y = y * h - rim * 0.18 * h * (1 - corner) + corner * rim * lift;
    p.setXYZ(i, x * w, y, z * d);
  }
  g.computeVertexNormals();
  return g;
}

function lantern(x, y, z, s, red, gold, glow) {
  red.push(new CylinderGeometry(0.16 * s, 0.16 * s, 0.32 * s, 10).scale(1, 1, 1).translate(x, y, z));
  red.push(new SphereGeometry(0.2 * s, 10, 6).scale(1, 0.72, 1).translate(x, y, z));
  gold.push(new CylinderGeometry(0.1 * s, 0.12 * s, 0.06 * s, 8).translate(x, y + 0.17 * s, z));
  gold.push(new CylinderGeometry(0.12 * s, 0.1 * s, 0.06 * s, 8).translate(x, y - 0.17 * s, z));
  gold.push(new CylinderGeometry(0.012, 0.012, 0.25 * s, 4).translate(x, y - 0.3 * s, z)); // the tassel
  glow.push(new SphereGeometry(0.12 * s, 8, 5).scale(1, 0.75, 1).translate(x, y, z));
}

/**
 * @param board the LineBoard (its half extents place the corner posts)
 * @returns (group, tier) => void, for the Environment's `dress`
 */
export function pavilionDress({ hx = 4.3, hz = 4.7 } = {}) {
  return (group, tier) => {
    const red = [], dark = [], gold = [], stone = [], glow = [], wood = [];
    // ---- the pavilion behind the board (Black's end, seen past the board from Red's side)
    const px = 0, pz = -(hz + 3.3), W = 1.7, D = 1.25, H = 2.3;
    stone.push(new BoxGeometry(W * 2 + 0.8, 0.3, D * 2 + 0.8).translate(px, -0.2, pz));
    stone.push(new BoxGeometry(W * 2 + 1.2, 0.18, D * 2 + 1.2).translate(px, -0.38, pz));
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      red.push(new CylinderGeometry(0.12, 0.14, H, 10).translate(px + sx * W, H / 2 - 0.05, pz + sz * D));
      stone.push(new CylinderGeometry(0.2, 0.22, 0.14, 8).translate(px + sx * W, 0.0, pz + sz * D));
    }
    // beams and a railing
    for (const sz of [-1, 1]) red.push(new BoxGeometry(W * 2 + 0.3, 0.16, 0.14).translate(px, H - 0.1, pz + sz * D));
    for (const sx of [-1, 1]) red.push(new BoxGeometry(0.14, 0.16, D * 2 + 0.3).translate(px + sx * W, H - 0.1, pz));
    for (const sx of [-1, 1]) wood.push(new BoxGeometry(0.06, 0.06, D * 2).translate(px + sx * W, 0.55, pz));
    wood.push(new BoxGeometry(W * 2, 0.06, 0.06).translate(px, 0.55, pz - D));
    // the two roofs, and a gold finial
    dark.push(roof(W + 0.95, D + 0.95, 1.05, 0.32).translate(px, H + 0.42, pz));
    red.push(new BoxGeometry(W * 1.2, 0.42, D * 1.2).translate(px, H + 0.62, pz));
    dark.push(roof(W * 0.95, D * 0.95, 0.85, 0.22).translate(px, H + 1.25, pz));
    gold.push(new SphereGeometry(0.14, 8, 6).translate(px, H + 1.72, pz));
    gold.push(new ConeGeometry(0.06, 0.3, 6).translate(px, H + 1.92, pz));
    // lanterns under the eaves
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) lantern(px + sx * (W + 0.55), H - 0.25, pz + sz * (D + 0.55), 1, red, gold, glow);
    // ---- lantern posts at the board's corners (outside the board, so they never hide a point)
    const lx = hx + 0.75, lz = hz + 0.75;
    const postH = tier.name === 'low' ? 1.05 : 1.25;
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      const x = sx * lx, z = sz * lz;
      wood.push(new CylinderGeometry(0.05, 0.07, postH, 6).translate(x, postH / 2 - 0.1, z));
      stone.push(new BoxGeometry(0.3, 0.12, 0.3).translate(x, -0.06, z));
      gold.push(new BoxGeometry(0.3, 0.04, 0.04).translate(x, postH - 0.1, z));
      lantern(x, postH - 0.1 - 0.32, z, 0.8, red, gold, glow);
    }
    const mesh = (geos, mat, shadow = true) => {
      const m = new Mesh(mergeGeometries(geos.map(clean)), mat);
      m.castShadow = shadow && tier.shadows !== 'blob';
      m.receiveShadow = tier.shadows !== 'blob';
      group.add(m);
      return m;
    };
    mesh(red, lambert({ color: '#b3262b' }, 'pav-red'));
    mesh(dark, lambert({ color: '#3a4250', flatShading: true }, 'pav-roof'));
    mesh(gold, lambert({ color: '#e0b04e', emissive: '#5a3a08' }, 'pav-gold'));
    mesh(stone, lambert({ color: '#c9bfae', flatShading: true }, 'pav-stone'), false);
    mesh(wood, lambert({ color: '#5a3424' }, 'pav-wood'));
    mesh(glow, patchWarp(new MeshBasicMaterial({ color: '#ffb35c' }), 'pav-glow'), false);
  };
}

export { Group };
