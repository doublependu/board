// Dice throws, "simulate first, then play back" (Backgammon). The roll is decided before the throw (a local RNG, or the hash chains
// online); this only simulates how the dice tumble into the tray, with Rapier when it has loaded or an analytic tumble otherwise, and
// says which local face of each die ends up. The player then turns each die's pips (faceTurn) so the decided number is on that face:
// a cube is symmetric, so the motion stays the same. Played backwards, the dice fly back into the cup.
//
// payload: { count, size, from: [x, y, z], toward: [x, z], tray: { x, z, hx, hz, floor }, seed, duration }
// result:  { bake: Float32Array (frames × count × 7: position, quaternion), frames, fps, count, up: [axis per die], engine }
// axes: 0 +x, 1 -x, 2 +y, 3 -y, 4 +z, 5 -z
import { Quaternion, Vector3 } from 'three';

export const DICE_FPS = 30;
const STEP = 1 / 60;
const AXES = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];

function mulberry32(a) {
  a >>>= 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function start(p) {
  const rnd = mulberry32(p.seed ^ 0xd1ce);
  const dx = p.toward[0] - p.from[0], dz = p.toward[1] - p.from[2];
  const l = Math.hypot(dx, dz) || 1;
  return Array.from({ length: p.count }, (_, i) => {
    const side = (i - (p.count - 1) / 2) * p.size * 1.6;
    const q = new Quaternion().setFromAxisAngle(new Vector3(rnd() - 0.5, rnd() - 0.5, rnd() - 0.5).normalize(), rnd() * Math.PI * 2);
    const sp = 4.2 + rnd() * 1.6;
    return {
      pos: [p.from[0] - (dz / l) * side, p.from[1] + i * 0.05, p.from[2] + (dx / l) * side],
      vel: [(dx / l) * sp + (rnd() - 0.5), 1.2 + rnd() * 1.2, (dz / l) * sp + (rnd() - 0.5)],
      ang: [(rnd() - 0.5) * 30, (rnd() - 0.5) * 30, (rnd() - 0.5) * 30],
      quat: [q.x, q.y, q.z, q.w]
    };
  });
}

/** Which local axis of a die points up, for its quaternion */
export function upAxis(quat) {
  const q = new Quaternion(...quat).invert();
  const up = new Vector3(0, 1, 0).applyQuaternion(q);
  let best = 0, bd = -2;
  AXES.forEach((a, i) => { const d = a[0] * up.x + a[1] * up.y + a[2] * up.z; if (d > bd) { bd = d; best = i; } });
  return best;
}

/** The nearest resting orientation (its up axis exactly up), keeping the yaw */
function snapped(quat) {
  const q = new Quaternion(...quat);
  const a = AXES[upAxis(quat)];
  const worldAxis = new Vector3(...a).applyQuaternion(q);
  const fix = new Quaternion().setFromUnitVectors(worldAxis, new Vector3(0, 1, 0));
  return fix.multiply(q);
}

function record(out, frame, states) {
  let o = frame * states.length * 7;
  for (const s of states) { out.set(s.pos, o); out.set(s.quat, o + 3); o += 7; }
}

/** The analytic tumble: a bouncing ball for the position, spin with drag, walls; and a settle onto the nearest face at the end */
function tumble(p, states, out, frames) {
  const t = p.tray, r = p.size / 2;
  const steps = (frames - 1) * 2;
  for (let k = 1; k <= steps; k++) {
    for (const s of states) {
      s.vel[1] -= 15 * STEP;
      for (let i = 0; i < 3; i++) s.pos[i] += s.vel[i] * STEP;
      if (s.pos[1] < t.floor + r) {
        s.pos[1] = t.floor + r;
        if (s.vel[1] < 0) s.vel[1] = -s.vel[1] * 0.35;
        s.vel[0] *= 0.8; s.vel[2] *= 0.8;
        for (let i = 0; i < 3; i++) s.ang[i] *= 0.78;
      }
      for (const [axis, c, h] of [[0, t.x, t.hx], [2, t.z, t.hz]]) {
        if (s.pos[axis] > c + h - r) { s.pos[axis] = c + h - r; s.vel[axis] = -Math.abs(s.vel[axis]) * 0.5; }
        if (s.pos[axis] < c - h + r) { s.pos[axis] = c - h + r; s.vel[axis] = Math.abs(s.vel[axis]) * 0.5; }
      }
      const [qx, qy, qz, qw] = s.quat, [wx, wy, wz] = s.ang, h = 0.5 * STEP;
      const n = [qx + h * (wx * qw + wy * qz - wz * qy), qy + h * (wy * qw + wz * qx - wx * qz), qz + h * (wz * qw + wx * qy - wy * qx), qw + h * (-wx * qx - wy * qy - wz * qz)];
      const l = Math.hypot(...n) || 1;
      s.quat = n.map((v) => v / l);
    }
    // two dice don't pass through each other
    for (let i = 0; i < states.length; i++) for (let j = i + 1; j < states.length; j++) {
      const a = states[i].pos, b = states[j].pos;
      const dx = b[0] - a[0], dz = b[2] - a[2], d = Math.hypot(dx, dz), min = p.size * 1.15;
      if (d < min && d > 1e-6) { const push = (min - d) / 2; a[0] -= (dx / d) * push; a[2] -= (dz / d) * push; b[0] += (dx / d) * push; b[2] += (dz / d) * push; }
    }
    if (k % 2 === 0) record(out, k / 2, states);
  }
}

function simulateRapier(R, p, states, out, frames) {
  const world = new R.World({ x: 0, y: -15, z: 0 });
  try {
    const t = p.tray, r = p.size / 2;
    const fixed = (x, y, z, hx, hy, hz) => world.createCollider(R.ColliderDesc.cuboid(hx, hy, hz).setTranslation(x, y, z).setFriction(0.7).setRestitution(0.25));
    fixed(t.x, t.floor - 0.5, t.z, t.hx + 1, 0.5, t.hz + 1);
    fixed(t.x + t.hx + 0.1, t.floor + 1, t.z, 0.1, 1.5, t.hz + 0.2);
    fixed(t.x - t.hx - 0.1, t.floor + 1, t.z, 0.1, 1.5, t.hz + 0.2);
    fixed(t.x, t.floor + 1, t.z + t.hz + 0.1, t.hx + 0.2, 1.5, 0.1);
    fixed(t.x, t.floor + 1, t.z - t.hz - 0.1, t.hx + 0.2, 1.5, 0.1);
    const bodies = states.map((s) => {
      const b = world.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(...s.pos).setRotation({ x: s.quat[0], y: s.quat[1], z: s.quat[2], w: s.quat[3] })
        .setLinvel(...s.vel).setAngvel({ x: s.ang[0], y: s.ang[1], z: s.ang[2] }).setCcdEnabled(true).setAngularDamping(0.4));
      world.createCollider(R.ColliderDesc.roundCuboid(r * 0.85, r * 0.85, r * 0.85, r * 0.15).setFriction(0.6).setRestitution(0.3).setDensity(1.2), b);
      return b;
    });
    world.timestep = STEP;
    const steps = (frames - 1) * 2;
    for (let k = 1; k <= steps; k++) {
      world.step();
      if (k % 2) continue;
      bodies.forEach((b, i) => {
        const tr = b.translation(), q = b.rotation();
        states[i].pos = [tr.x, tr.y, tr.z];
        states[i].quat = [q.x, q.y, q.z, q.w];
      });
      record(out, k / 2, states);
    }
  } finally {
    world.free();
  }
}

export function bakeDice(p, R = null) {
  const frames = Math.ceil((p.duration ?? 2.2) * DICE_FPS) + 1;
  const states = start(p);
  const out = new Float32Array(frames * states.length * 7);
  record(out, 0, states);
  let engine = 'fallback';
  if (R) {
    try { simulateRapier(R, p, states, out, frames); engine = 'rapier'; } catch (e) { tumble(p, start(p), out, frames); }
  } else tumble(p, states, out, frames);
  // settle: blend the last third of a second onto the resting orientation, so a die never ends on an edge
  const n = states.length, settle = Math.min(frames - 1, 10);
  const up = [];
  for (let i = 0; i < n; i++) {
    const o = ((frames - 1) * n + i) * 7;
    const last = [out[o + 3], out[o + 4], out[o + 5], out[o + 6]];
    const rest = snapped(last);
    up.push(upAxis([rest.x, rest.y, rest.z, rest.w]));
    for (let f = frames - settle; f < frames; f++) {
      const of = (f * n + i) * 7;
      const k = (f - (frames - settle)) / (settle - 1 || 1);
      const q = new Quaternion(out[of + 3], out[of + 4], out[of + 5], out[of + 6]).slerp(rest, k * k * (3 - 2 * k));
      out[of + 3] = q.x; out[of + 4] = q.y; out[of + 5] = q.z; out[of + 6] = q.w;
      out[of + 1] = Math.max(out[of + 1], p.tray.floor + p.size / 2);
    }
  }
  return { bake: out, frames, fps: DICE_FPS, count: n, up, engine };
}

/** The local axis each pip count sits on (opposite faces add to 7) */
export const FACE_AXIS = { 1: 2, 6: 3, 2: 4, 5: 5, 3: 0, 4: 1 };

/**
 * The constant turn to give a die's pips so that `value` lands on the axis that ends up (`axis`): applied to the pip mesh inside the
 * die, it carries the face with `value` to `axis`.
 */
export function faceTurn(value, axis) {
  const from = new Vector3(...AXES[FACE_AXIS[value]]);
  const to = new Vector3(...AXES[axis]);
  if (from.dot(to) < -0.999) return new Quaternion().setFromAxisAngle(Math.abs(from.x) < 0.9 ? new Vector3(1, 0, 0) : new Vector3(0, 0, 1), Math.PI);
  return new Quaternion().setFromUnitVectors(from, to);
}
