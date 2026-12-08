// The clip library for board games, from Sky Arena Chess's clips. Every clip is a pure function of time (timeline.js): apply(t) fully
// sets what it owns, so the rewind plays it backwards exactly.
//
//   slideClip     a disc slides with anticipation and overshoot (Checkers, the Xiangqi chariot)
//   leapClip      a disc leaps along a path; each victim it passes over is stomped and shatters (Checkers' jumps, chains)
//   attackClip    chess's capture: approach, strike, hit-stop and slow motion, shatter, gust; with an attack style (Xiangqi)
//   crownClip     a second disc drops onto a disc with a flash (Checkers' crowning)
//   dropClip      a stone drops with a clack and a ripple (Go, Connect 5)
//   hopClip       a disc hops point to point (Backgammon)
//   knockClip     a disc is knocked spinning to a spot (Backgammon's hit, to the bar)
//   crumbleClip   stones crack and crumble into pebbles on analytic paths, blown by the gust (Go's captures)
//   finaleClip    the losing piece trembles, rises and bursts (mate)
//   shatter       the fracture-and-bake part of a capture, for clips of a game's own
//
// Positions are Vector3 (y = 0 on the board). `opts.audio` is the Synth; `opts.key` names the destruction for the cache.
import { Vector3, Color, InstancedMesh, IcosahedronGeometry, Object3D } from 'three';
import { Clip, parallel, smooth, easeInOut, easeOutBack, easeOut, easeIn, seg, bump, remap } from './timeline.js';
import { Burst, Shockwave, Streaks } from '../render/fx/particles.js';
import { ShardSet } from '../destruction/manager.js';
import { gust, gustDir } from '../destruction/wind.js';
import { createPieceMaterial, createInnerMaterial } from '../render/materials.js';
import { pose } from '../render/pieces/disc.js';

const TAU = Math.PI * 2;
const WHITE = new Color('#ffffff');
const _p = new Vector3();

export { pose };

/** Chess's attack styles, named; a game maps its pieces to them */
export const ATTACK = {
  headbutt: { arc: 0.35, lunge: 0.28, lean: 0.55, spin: 0, approach: 0.42, power: 0.9 },
  stomp: { arc: 1.7, lunge: 0, lean: 0, spin: 0, approach: 0.62, stomp: true, power: 1.1 },
  slash: { arc: 0.18, lunge: 0.38, lean: 0.25, slash: 0.65, spin: 1, approach: 0.5, power: 1 },
  slam: { arc: 1.0, lunge: 0.12, lean: 0.15, spin: 0, approach: 0.55, slam: true, power: 1.25 },
  ram: { arc: 0.08, lunge: 0.5, lean: 0.5, spin: 0, approach: 0.45, power: 1.3 },
  crush: { arc: 0.7, lunge: 0.15, lean: 0.2, spin: 0, approach: 0.6, slam: true, power: 1.2 },
  vault: { arc: 1.9, lunge: 0, lean: 0, spin: 1, approach: 0.75, stomp: true, power: 1.35 }
};

/** Whatever every capture clip needs from the stage, about the pieces that stay still */
export function staticsOf(views, except = [], r = 0.3) {
  const out = [];
  for (const v of views) {
    if (!v.alive || !v.root.visible || except.includes(v)) continue;
    out.push({ x: v.root.position.x, z: v.root.position.z, h: v.fullHeight ?? v.height, r: Math.min(r, v.radius ?? r) });
  }
  return out;
}

/**
 * The fracture and bake of a victim, requested at once (move commit) and shown from the impact on.
 * @returns { ready(), begin(), apply(te), dispose(), prepared }
 */
export function shatter(stage, { victim, parts, look, at, impactWorld, dir, stomp = false, power = 1, seed = 1, key, statics = [], lift = 0, fragments = null }) {
  const tier = stage.tier;
  const life = tier.debrisLife;
  const yaw = victim?.root.rotation.y ?? 0;
  const local = impactWorld.clone().sub(at);
  const cy = Math.cos(-yaw), sy = Math.sin(-yaw);
  const impactLocal = [local.x * cy + local.z * sy, local.y - lift, -local.x * sy + local.z * cy];
  const gdir = gustDir(at.x, at.z);
  let result = null, failed = false, shards = null, outer = null, inner = null;
  const payload = {
    parts, segments: Math.min(24, tier.segments), fragments: fragments ?? tier.fragments, seed,
    origin: [at.x, lift, at.z], yaw, impactLocal, impactDir: [dir.x, 0, dir.z], stomp, power, statics,
    duration: life + 0.1, gustDir: gdir, waitPhysicsMs: 400, scene: stage.physicsScene
  };
  const prepared = stage.destruction.destroy(`${key}:${tier.name}`, payload)
    .then((r) => { result = r; stage.lastDestruction = { engine: r.engine, ms: r.ms, count: r.count }; })
    .catch((e) => { console.warn('destruction failed', e); failed = true; });
  const make = () => {
    if (shards || !result) return;
    outer = createPieceMaterial(look);
    inner = createInnerMaterial({ color: new Color(look.color).lerp(new Color('#e2c79c'), 0.5).getStyle() });
    shards = new ShardSet(result, outer, inner, { life });
    stage.scene.add(shards.group);
  };
  return {
    prepared, life, gdir,
    get failed() { return failed; },
    ready: () => !!result || failed,
    begin: make,
    apply(te) { make(); shards?.apply(te); },
    dispose() { shards?.dispose(); outer?.dispose(); inner?.dispose(); shards = null; }
  };
}

/** Sparks, dust, a ring and gust streaks at an impact */
function impactFx(stage, at, impactWorld, seed, gdir, { big = false, color = '#ffd38a' } = {}) {
  const n = stage.tier.particles;
  return [
    new Burst({ origin: impactWorld, seed, count: 46 * n, speed: 5.5, up: 3, gravity: -9, life: 0.65, size: 0.09, color, additive: true, drag: 2.2 }),
    new Burst({ origin: at.clone().setY(0.1), seed: seed + 1, count: 34 * n, speed: 2.8, up: 0.9, gravity: -1.5, life: 1.3, size: 0.32, color: '#d9c4b0', drag: 2.6 }),
    new Shockwave(at, '#fff1c9', big ? 3.2 : 2.2, 0.55),
    new Streaks({ count: 46 * n, seed: seed + 2, dir: gdir, start: 0.45, span: 2.2 })
  ];
}

/** A plain slide, with anticipation, a little hop, a lean and a landing squash */
export function slideClip(stage, view, A, B, { audio, sound = true, arc = null } = {}) {
  const dist = A.distanceTo(B);
  const dur = Math.min(0.9, Math.max(0.4, 0.34 + dist * 0.07));
  const hopH = arc ?? 0.06 + dist * 0.015;
  const dir = new Vector3().subVectors(B, A).setY(0).normalize();
  const t0 = 0.1, t1 = dur - 0.12;
  const yaw = view.facing ?? 0;
  let dust = null;
  return new Clip({
    name: 'slide', duration: dur + 0.25, blocking: dur,
    events: sound ? [{ at: 0.02, fn: () => audio?.slide(dur * 0.8, 0.5) }, { at: t1 + 0.04, fn: () => audio?.thud(0.45) }] : [],
    begin: () => {
      view.inClip++;
      dust = new Burst({ origin: B.clone().setY(0.04), seed: view.id * 31 + 7, count: 10 * stage.tier.particles, speed: 1.2, up: 0.6, gravity: -3, life: 0.5, size: 0.14, color: '#e8d7c0' });
      stage.scene.add(dust.object);
    },
    dispose: () => { view.inClip--; dust?.dispose(); },
    apply: (t) => {
      dust?.setTime(t - t1);
      if (t > dur) { pose(view, B, yaw); return; } // at rest (a clip poses its piece at every t, so it plays backward exactly)
      const u = seg(t, t0, t1);
      _p.lerpVectors(A, B, easeInOut(u));
      // overshoot past B and settle back
      _p.addScaledVector(dir, 0.06 * bump(t, t1 - 0.02, dur));
      let sy = 1 - 0.12 * smooth(seg(t, 0, t0)) * (1 - seg(t, t0, t0 + 0.08));
      sy += 0.06 * bump(u, 0, 0.6);
      sy -= 0.12 * bump(t, t1 - 0.02, dur);
      pose(view, _p, yaw, { hop: hopH * 4 * u * (1 - u), sy, dir, lean: 0.22 * bump(u, 0, 1) - 0.12 * bump(t, t1, dur) });
    }
  });
}

/**
 * A disc leaps along points path[0] → path[1] → …; victims[i] (or null) stands under leg i's top and is stomped there: it flashes,
 * and shatters with a hit-stop. Checkers' jumps and multi-jumps.
 * @param victims [{ view, at: Vector3, parts, look }]
 */
export function leapClip(stage, view, path, victims, { audio, key = 'leap', seed = 1, statics = [] } = {}) {
  const LEG = 0.52, ANT = 0.14, HS = 0.07, SLOW = 0.24, SLOW_E = 0.1;
  const yaw = view.facing ?? 0;
  const legs = path.length - 1;
  // effect time: anticipation, then legs; each hit sits at its leg's 55%
  const hitsE = [];
  for (let i = 0; i < legs; i++) if (victims[i]) hitsE.push(ANT + i * LEG + LEG * 0.55);
  // the time map: a hit-stop and slow motion at each hit
  const knots = [[0, 0]];
  let lag = 0;
  for (const h of hitsE) {
    knots.push([h + lag, h], [h + lag + HS, h], [h + lag + HS + SLOW, h + SLOW_E]);
    lag += HS + SLOW - SLOW_E;
  }
  const endE = ANT + legs * LEG + 0.12;
  knots.push([endE + lag, endE]);
  const map = remap(knots);
  const toClip = (e) => { let l = 0; for (const h of hitsE) if (e > h) l += HS + SLOW - SLOW_E; return e + l; };
  const life = stage.tier.debrisLife;
  const blocking = endE + lag;
  const lastHit = hitsE.length ? hitsE.at(-1) : 0;
  const duration = hitsE.length ? Math.max(blocking, toClip(lastHit) + life) : blocking + 0.2;
  const parts = victims.filter(Boolean).map((v, k) => {
    const legI = victims.indexOf(v);
    const A = path[legI], B = path[legI + 1];
    const dir = new Vector3().subVectors(B, A).setY(0).normalize();
    const vh = v.view?.fullHeight ?? 0.3;
    const sh = shatter(stage, {
      victim: v.view, parts: v.parts, look: v.look, at: v.at, impactWorld: v.at.clone().setY(vh * 0.95), dir, stomp: true, power: 1.05,
      seed: seed + k * 101, key: `${key}:${k}`, statics: statics.concat(victims.filter((o) => o && o !== v).map((o) => ({ x: o.at.x, z: o.at.z, h: o.view?.fullHeight ?? 0.3, r: 0.3 })))
    });
    return { v, sh, hitE: hitsE[k], dir, fx: [] };
  });
  const clip = new Clip({
    name: 'leap', duration, blocking,
    gates: parts.map((p) => ({ at: toClip(p.hitE), ready: p.sh.ready, timeoutMs: 1100 })),
    events: [
      { at: 0.02, fn: () => audio?.whoosh(0.45) },
      ...parts.flatMap((p) => [
        { at: toClip(p.hitE), fn: () => audio?.impact(0.9) },
        { at: toClip(p.hitE) + HS + 0.04, fn: () => audio?.shatter(1) },
        { at: toClip(p.hitE) + 0.5, fn: () => audio?.wind(0.7) }
      ]),
      { at: blocking - 0.1, fn: () => audio?.thud(0.6) }
    ],
    begin: () => {
      view.inClip++;
      for (const p of parts) {
        if (p.v.view) p.v.view.inClip++;
        p.fx = impactFx(stage, p.v.at, p.v.at.clone().setY(0.35), seed + p.hitE * 977, p.sh.gdir);
        for (const f of p.fx) stage.scene.add(f.object);
        p.sh.begin();
      }
    },
    dispose: () => {
      view.inClip--;
      for (const p of parts) {
        if (p.v.view) { p.v.view.inClip--; p.v.view.setFlash(0); }
        p.fx.forEach((f) => f.dispose());
        p.sh.dispose();
      }
    },
    apply: (t) => {
      const e = map(t);
      // ---- the leaper ----
      if (t <= blocking) {
        const k = Math.min(legs - 1, Math.max(0, Math.floor((e - ANT) / LEG)));
        const u = seg(e, ANT + k * LEG, ANT + (k + 1) * LEG);
        const A = path[k], B = path[k + 1];
        const dir = new Vector3().subVectors(B, A).setY(0).normalize();
        _p.lerpVectors(A, B, smooth(u));
        const hopH = 0.85 + A.distanceTo(B) * 0.1;
        let sy = 1;
        if (k === 0) sy -= 0.16 * smooth(seg(e, 0, ANT)) * (1 - seg(e, ANT, ANT + 0.08));
        sy += 0.14 * bump(u, 0, 0.5);
        sy -= 0.28 * bump(u, 0.5, 0.62) * (victims[k] ? 1 : 0); // the stomp
        sy -= 0.16 * bump(u, 0.88, 1);
        pose(view, _p, yaw, { hop: hopH * 4 * u * (1 - u), sy, dir, tiltX: -0.25 * Math.sin(u * TAU) * 0.5 });
        if (e >= endE - 0.12) pose(view, path[legs], yaw, { sy: 1 - 0.1 * bump(e, endE - 0.12, endE) });
      } else {
        pose(view, path[legs], yaw);
      }
      // ---- the victims and their shards ----
      let wind = 0, shake = 0;
      for (const p of parts) {
        const te = e - p.hitE;
        const alive = te < 0 || (p.sh.failed && te < 0.25);
        const vv = p.v.view;
        if (vv) {
          vv.root.visible = alive;
          if (alive) {
            const fl = bump(e, p.hitE - 0.25, p.hitE + 0.02);
            const shrink = p.sh.failed && te > 0 ? Math.max(0.01, 1 - te / 0.25) : 1;
            pose(vv, p.v.at, vv.facing ?? 0, { sy: (1 - 0.16 * fl) * shrink, s: shrink });
            vv.setFlash(1.2 * smooth(seg(e, p.hitE - 0.08, p.hitE)), WHITE);
          }
        }
        for (const f of p.fx) f.setTime(te);
        p.sh.apply(te);
        wind = Math.max(wind, gust(te));
        shake = Math.max(shake, te >= 0 ? Math.max(0, 1 - te / 0.4) * 0.8 : 0);
      }
      clip.wind = wind;
      clip.shake = shake;
    }
  });
  clip.prepared = Promise.all(parts.map((p) => p.sh.prepared));
  clip.ready = () => parts.every((p) => p.sh.ready());
  return clip;
}

/**
 * Chess's capture: the attacker approaches A → S, strikes, the victim at C shatters with a hit-stop and slow motion, and the attacker
 * settles on B. `style` is one of ATTACK.
 */
export function attackClip(stage, attacker, A, B, victimInfo, style = ATTACK.headbutt, { audio, key = 'attack', seed = 1, statics = [], vaultOver = null } = {}) {
  const P = style;
  const victim = victimInfo.view, C = victimInfo.at;
  const dir = new Vector3().subVectors(C, A).setY(0).normalize();
  const dist = A.distanceTo(C);
  const reach = (victim?.radius ?? 0.4) + (attacker.radius ?? 0.4) * 0.7;
  const S = P.stomp ? C.clone() : C.clone().addScaledVector(dir, -reach);
  const L = S.clone().addScaledVector(dir, P.lunge || 0);
  const Tant = 0.14;
  const Tapp = Tant + P.approach + Math.min(0.25, dist * 0.035);
  const Thit = Tapp + (P.stomp ? 0 : 0.11);
  const HS = 0.09, SLOW = 0.42, SLOW_E = 0.15;
  const Tset = Thit + SLOW_E + 0.42;
  const map = remap([[0, 0], [Thit, Thit], [Thit + HS, Thit], [Thit + HS + SLOW, Thit + SLOW_E]]);
  const toClip = (e) => (e <= Thit ? e : Thit + HS + SLOW + (e - Thit - SLOW_E));
  const yaw = attacker.facing ?? 0;
  const vh = victim?.fullHeight ?? 0.4;
  const impactWorld = P.stomp ? C.clone().setY(vh * 0.95) : C.clone().addScaledVector(dir, -(victim?.radius ?? 0.4) * 0.8).setY(vh * 0.45);
  const sh = shatter(stage, {
    victim, parts: victimInfo.parts, look: victimInfo.look, at: C, impactWorld, dir, stomp: !!P.stomp, power: P.power, seed, key,
    statics: P.stomp ? statics : statics.concat([{ x: L.x, z: L.z, h: attacker.fullHeight ?? 0.4, r: 0.25 }])
  });
  const blocking = toClip(Tset);
  const duration = toClip(Thit + Math.max(sh.life, 3.6));
  let fx = [];
  const clip = new Clip({
    name: 'attack', duration, blocking,
    gates: [{ at: Thit, ready: sh.ready, timeoutMs: 1200 }],
    events: [
      { at: 0.02, fn: () => audio?.whoosh(0.6) },
      { at: Thit, fn: () => audio?.impact(P.power) },
      { at: Thit + HS + 0.05, fn: () => audio?.shatter(2) },
      { at: toClip(Thit + 0.5), fn: () => audio?.wind(1) },
      { at: blocking - 0.1, fn: () => audio?.thud(0.6) }
    ],
    begin: () => {
      attacker.inClip++;
      if (victim) victim.inClip++;
      fx = impactFx(stage, C, impactWorld, seed, sh.gdir, { big: P.slam || P.stomp });
      for (const f of fx) stage.scene.add(f.object);
      sh.begin();
    },
    dispose: () => {
      attacker.inClip--;
      if (victim) { victim.inClip--; victim.setFlash(0); }
      fx.forEach((f) => f.dispose());
      sh.dispose();
    },
    apply: (t) => {
      const e = map(t);
      const te = e - Thit;
      if (t <= blocking) {
        let pos, hop = 0, sy = 1, lean = 0, spin = 0, tiltZ = 0;
        if (e < Tapp) {
          const u = seg(e, Tant, Tapp);
          pos = _p.lerpVectors(A, S, P.stomp ? smooth(u) : easeInOut(u));
          hop = P.arc * 4 * u * (1 - u);
          if (P.slam && u > 0.5) hop = P.arc * (1 - Math.pow((u - 0.5) * 2, 2.2));
          if (vaultOver && u > 0.2 && u < 0.8) hop = Math.max(hop, 0.9);
          sy = 1 - 0.18 * smooth(seg(e, 0, Tant)) * (1 - seg(e, Tant, Tant + 0.08)) + 0.14 * bump(u, 0, 0.7);
          lean = P.lean * 0.6 * bump(u, 0, 1);
          spin = TAU * (P.spin || 0) * easeInOut(u);
        } else if (e < Thit) {
          const u = seg(e, Tapp, Thit);
          pos = _p.lerpVectors(S, L, easeOut(u));
          sy = 1 + 0.16 * u;
          lean = P.lean * (0.6 + 0.6 * u);
          tiltZ = (P.slash || 0) * u;
          spin = TAU * (P.spin || 0);
        } else {
          const r = seg(e, Thit, Thit + SLOW_E);
          const u = seg(e, Thit + SLOW_E, Tset);
          const recoil = L.clone().addScaledVector(dir, -0.12 * Math.sin(r * Math.PI));
          pos = _p.lerpVectors(recoil, B, easeInOut(u));
          hop = (P.stomp ? 0.45 : 0.18) * Math.sin(u * Math.PI);
          sy = 1 - (P.slam || P.stomp ? 0.3 : 0.18) * (1 - r) * (1 - u) - 0.1 * bump(u, 0.75, 1);
          lean = P.lean * (1 - r) * (1 - u);
          tiltZ = (P.slash || 0) * (1 - easeOut(u));
          spin = TAU * (P.spin || 0);
        }
        pose(attacker, pos, yaw, { hop, sy, dir, lean, spin, tiltZ });
      }
      if (victim) {
        const alive = e < Thit || (sh.failed && te < 0.25);
        victim.root.visible = alive;
        if (alive) {
          const fl = bump(e, Thit - 0.3, Thit + 0.02);
          const shrink = sh.failed && te > 0 ? Math.max(0.01, 1 - te / 0.25) : 1;
          pose(victim, C, victim.facing ?? 0, { dir, lean: 0.22 * fl, sy: 1 - 0.12 * fl, hop: 0.06 * fl, s: shrink });
          victim.setFlash(1.3 * smooth(seg(e, Thit - 0.08, Thit)), WHITE);
        }
      }
      for (const f of fx) f.setTime(te);
      sh.apply(te);
      clip.wind = gust(te);
      clip.shake = te >= 0 ? Math.max(0, 1 - te / 0.45) * (P.slam || P.stomp ? 1.2 : 0.85) : 0;
    }
  });
  clip.prepared = sh.prepared;
  clip.ready = sh.ready;
  return clip;
}

/** A second disc drops onto `view` from above, with a flash and sparkles (Checkers' crowning). The view ends stacked. */
export function crownClip(stage, view, at, { audio, glow = '#ffd76a' } = {}) {
  const dur = 0.7, land = 0.42;
  const color = new Color(glow);
  let sparkle = null;
  return new Clip({
    name: 'crown', duration: dur + 0.5, blocking: dur,
    events: [{ at: land, fn: () => { audio?.clack(0.9); audio?.chime(); } }],
    begin: () => {
      view.inClip++;
      sparkle = new Burst({ origin: at.clone().setY(view.height * 2), seed: view.id * 7, count: 36 * stage.tier.particles, speed: 2.2, up: 2, gravity: -2, life: 0.8, size: 0.12, color: '#ffe9a8', additive: true });
      stage.scene.add(sparkle.object);
    },
    dispose: () => { view.inClip--; view.setFlash(0); sparkle?.dispose(); },
    apply: (t) => {
      sparkle?.setTime(t - land);
      if (t > dur) {
        view.setStacked(true);
        view.topG.position.y = view.height * 0.98;
        view.topG.rotation.y = 0;
        pose(view, at, view.facing ?? 0);
        view.setFlash(0);
        return;
      }
      const on = t > 0.05;
      view.setStacked(on);
      const u = seg(t, 0.05, land);
      view.topG.position.y = view.height * 0.98 + 2.2 * (1 - easeIn(u));
      view.topG.rotation.y = (1 - u) * TAU * 0.75;
      const squash = bump(t, land - 0.02, land + 0.16);
      pose(view, at, view.facing ?? 0, { sy: 1 - 0.18 * squash });
      view.setFlash(1.2 * bump(t, land - 0.05, dur), color);
    }
  });
}

/** A stone drops onto its point with a clack, a squash and a ripple across the board */
export function dropClip(stage, mesh, at, { audio, height = 0.9, ripple = '#fff3d6', rest = 0.002 } = {}) {
  const fall = 0.2, dur = 0.42;
  let ring = null;
  return new Clip({
    name: 'drop', duration: dur + 0.35, blocking: fall + 0.05,
    events: [{ at: fall, fn: () => audio?.clack(1) }],
    begin: () => { ring = new Shockwave(at.clone().setY(rest + 0.01), ripple, 1.4, 0.4); stage.scene.add(ring.object); },
    dispose: () => ring?.dispose(),
    apply: (t) => {
      ring?.setTime(t - fall);
      const u = seg(t, 0, fall);
      mesh.position.set(at.x, rest + height * (1 - easeIn(u)), at.z);
      const sq = bump(t, fall - 0.01, fall + 0.12);
      mesh.scale.set(1 + 0.12 * sq, 1 - 0.22 * sq, 1 + 0.12 * sq);
    }
  });
}

/** A disc hops along points (Backgammon: one hop per point passed, or one long hop) */
export function hopClip(stage, view, path, { audio, per = 0.16, long = false, endY = null } = {}) {
  const hops = long ? 1 : path.length - 1;
  const pts = long ? [path[0], path.at(-1)] : path;
  const dur = long ? 0.55 : Math.max(0.3, hops * per + 0.12);
  const yaw = view.facing ?? 0;
  return new Clip({
    name: 'hop', duration: dur + 0.1, blocking: dur,
    events: [{ at: dur - 0.04, fn: () => audio?.clack(0.6) }],
    begin: () => { view.inClip++; },
    dispose: () => { view.inClip--; },
    apply: (t) => {
      const e = seg(t, 0.06, dur);
      const k = Math.min(hops - 1, Math.floor(e * hops));
      const u = e * hops - k;
      const A = pts[k], B = pts[k + 1];
      _p.lerpVectors(A, B, long ? smooth(u) : u);
      const h = long ? 0.9 : 0.35;
      const sy = 1 - 0.12 * bump(t, 0, 0.06) - 0.12 * bump(t, dur - 0.05, dur + 0.05);
      pose(view, _p, yaw, { hop: h * 4 * u * (1 - u), sy });
      if (endY !== null && t >= dur) view.root.position.y = endY;
    }
  });
}

/** A disc is knocked spinning in an arc to `to` (Backgammon: the hit blot flies to the bar). Reversible: it flies back. */
export function knockClip(stage, view, from, to, { audio, delay = 0, seed = 1 } = {}) {
  const dur = 0.75;
  const yaw = view.facing ?? 0;
  const dir = new Vector3().subVectors(to, from).setY(0).normalize();
  let fx = null;
  return new Clip({
    name: 'knock', duration: delay + dur + 0.4, blocking: delay + dur,
    events: [{ at: delay, fn: () => audio?.knock(1, 1.2) }, { at: delay + dur - 0.05, fn: () => audio?.clack(0.5) }],
    begin: () => {
      view.inClip++;
      fx = new Burst({ origin: from.clone().setY(0.2), seed, count: 24 * stage.tier.particles, speed: 3.2, up: 1.6, gravity: -6, life: 0.5, size: 0.09, color: '#ffd38a', additive: true });
      stage.scene.add(fx.object);
    },
    dispose: () => { view.inClip--; fx?.dispose(); },
    apply: (t) => {
      fx?.setTime(t - delay);
      const u = seg(t, delay, delay + dur);
      _p.lerpVectors(from, to, easeOut(u));
      pose(view, _p, yaw, { hop: 1.3 * Math.sin(u * Math.PI) + (to.y - from.y) * u, spin: TAU * 2 * easeOut(u), tiltX: dir.z * 1.2 * Math.sin(u * Math.PI), tiltZ: -dir.x * 1.2 * Math.sin(u * Math.PI) });
    }
  });
}

/**
 * Stones crack and crumble: each breaks into `pebbles` chips on analytic paths (a pop, gravity, a bounce on the board, then the gust
 * blows them off the island). All chips of a colour are one InstancedMesh. Cheap enough for 30 stones at once.
 * @param stones [{ mesh (hidden at the crack), at: Vector3, color: 0|1, delay }]
 */
export function crumbleClip(stage, stones, { audio, looks, radius = 0.2, seed = 1, pebbles = null } = {}) {
  const per = pebbles ?? Math.round(4 + stage.tier.particles * 6);
  const crack = 0.18;
  const life = Math.min(3.2, stage.tier.debrisLife);
  const total = stones.length * per;
  const lastDelay = Math.max(0, ...stones.map((s) => s.delay ?? 0));
  const duration = lastDelay + crack + life;
  const gdir = gustDir(stones[0]?.at.x ?? 0, stones[0]?.at.z ?? 0);
  let rand = seed >>> 0;
  const r = () => { rand = (rand + 0x6d2b79f5) | 0; let x = Math.imul(rand ^ (rand >>> 15), 1 | rand); x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x; return ((x ^ (x >>> 14)) >>> 0) / 4294967296; };
  const chips = [];
  for (const s of stones) {
    for (let k = 0; k < per; k++) {
      const a = r() * TAU, sp = 0.6 + r() * 1.4;
      chips.push({
        s, color: s.color, x0: s.at.x + Math.cos(a) * radius * 0.4, z0: s.at.z + Math.sin(a) * radius * 0.4, y0: 0.06 + r() * 0.08,
        vx: Math.cos(a) * sp, vz: Math.sin(a) * sp, vy: 1.6 + r() * 1.8, size: radius * (0.28 + r() * 0.26),
        spin: [r() * 9, r() * 9, r() * 9], drift: 0.6 + r() * 0.8
      });
    }
  }
  const dummy = new Object3D();
  let meshes = null, mats = null, rings = [];
  const clip = new Clip({
    name: 'crumble', duration, blocking: lastDelay + crack + 0.35,
    events: [{ at: crack * 0.5, fn: () => audio?.knock(0.6, 1.6) }, { at: crack, fn: () => audio?.shatter(1) }, { at: crack + 0.5, fn: () => audio?.wind(0.6 + Math.min(0.6, stones.length * 0.05)) }],
    begin: () => {
      const geo = new IcosahedronGeometry(1, 0);
      mats = [0, 1].map((c) => createPieceMaterial(looks[c]));
      meshes = [0, 1].map((c) => {
        const m = new InstancedMesh(geo, mats[c], Math.max(1, total));
        m.count = 0; m.castShadow = true; m.frustumCulled = false;
        stage.scene.add(m);
        return m;
      });
      rings = stones.slice(0, 6).map((s) => new Shockwave(s.at.clone().setY(0.02), '#fff0d0', 1.1, 0.35));
      rings.forEach((x) => stage.scene.add(x.object));
    },
    dispose: () => {
      meshes?.forEach((m) => { m.removeFromParent(); });
      meshes?.[0].geometry.dispose();
      mats?.forEach((m) => m.dispose());
      rings.forEach((x) => x.dispose());
      for (const s of stones) { s.mesh.scale.set(1, 1, 1); s.mesh.rotation.x = 0; s.mesh.rotation.z = 0; }
    },
    apply: (t) => {
      // the stones tremble and crack, then vanish
      for (const s of stones) {
        const lt = t - (s.delay ?? 0);
        const shown = lt < crack;
        s.mesh.visible = shown;
        if (shown) {
          const k = seg(lt, 0, crack);
          s.mesh.position.set(s.at.x + Math.sin(lt * 90 + s.at.x) * 0.012 * k, s.mesh.position.y, s.at.z);
          s.mesh.scale.setScalar(1 + 0.06 * k);
        }
      }
      rings.forEach((x, i) => x.setTime(t - (stones[i].delay ?? 0) - crack));
      if (!meshes) return;
      const counts = [0, 0];
      const g = gust(t - crack - lastDelay * 0.5);
      for (const c of chips) {
        const te = t - (c.s.delay ?? 0) - crack;
        if (te < 0 || te > life) continue;
        // a pop and a bounce, then the gust blows them away (an analytic path: a closed form in te)
        const tb = (2 * c.vy) / 9.8;
        let y, bt = te;
        if (te < tb) y = c.y0 + c.vy * te - 4.9 * te * te;
        else { bt = te - tb; const v2 = c.vy * 0.35, tb2 = (2 * v2) / 9.8; y = c.y0 + (bt < tb2 ? v2 * bt - 4.9 * bt * bt : 0); }
        const slow = te < tb ? te : tb + (te - tb) * 0.4;
        const blow = Math.max(0, te - 0.4);
        const push = blow * blow * 2.2 * c.drift * (0.4 + g);
        const fade = Math.min(1, (life - te) / 0.6);
        dummy.position.set(c.x0 + c.vx * slow * 0.5 + gdir[0] * push, Math.max(0.02, y) + blow * blow * 0.4 * c.drift, c.z0 + c.vz * slow * 0.5 + gdir[2] * push);
        dummy.rotation.set(c.spin[0] * te, c.spin[1] * te, c.spin[2] * te);
        dummy.scale.setScalar(c.size * Math.max(0.01, fade));
        dummy.updateMatrix();
        meshes[c.color].setMatrixAt(counts[c.color]++, dummy.matrix);
      }
      for (const k of [0, 1]) { meshes[k].count = counts[k]; meshes[k].instanceMatrix.needsUpdate = true; }
      clip.wind = g * Math.min(1, 0.4 + stones.length * 0.06);
      clip.shake = Math.max(0, 1 - (t - crack) / 0.3) * (t > crack ? 0.4 : 0);
    }
  });
  return clip;
}

/** The losing piece trembles, rises in a glow and bursts (chess's finale) */
export function finaleClip(stage, view, { audio, seed = 1, key = 'finale', parts, look, glow = '#ff6a3d', statics = [] }) {
  const C = view.root.position.clone().setY(0);
  const lift = 0.45, Thit = 1.05;
  const life = Math.max(3.5, stage.tier.debrisLife);
  const color = new Color(glow);
  const sh = shatter(stage, {
    victim: view, parts, look, at: C, impactWorld: C.clone().setY(lift + (view.fullHeight ?? 0.4) * 0.5), dir: new Vector3(0, 0, 0),
    stomp: true, power: 1.6, seed, key, statics, lift, fragments: Math.round(stage.tier.fragments * 1.4)
  });
  let fx = [];
  const clip = new Clip({
    name: 'finale', duration: Thit + life, blocking: Thit + 1.1,
    gates: [{ at: Thit, ready: sh.ready, timeoutMs: 1500 }],
    events: [{ at: Thit, fn: () => { audio?.impact(1.5); audio?.shatter(6); } }, { at: Thit + 0.6, fn: () => audio?.wind(1.2) }],
    begin: () => {
      view.inClip++;
      const n = stage.tier.particles;
      const at = C.clone().setY(lift + 0.4);
      fx = [
        new Burst({ origin: at, seed, count: 80 * n, speed: 6.5, up: 3.5, gravity: -7, life: 0.9, size: 0.1, color: '#ffcf7a', additive: true, drag: 2 }),
        new Burst({ origin: C.clone().setY(0.1), seed: seed + 1, count: 40 * n, speed: 3.2, up: 1, gravity: -1.5, life: 1.5, size: 0.35, color: '#d9c4b0', drag: 2.4 }),
        new Shockwave(C, '#ffe0a0', 4.2, 0.7),
        new Streaks({ count: 60 * n, seed: seed + 2, dir: sh.gdir, start: 0.45, span: 2.4 })
      ];
      for (const f of fx) stage.scene.add(f.object);
      sh.begin();
    },
    dispose: () => { view.inClip--; view.setFlash(0); fx.forEach((f) => f.dispose()); sh.dispose(); },
    apply: (t) => {
      const te = t - Thit;
      const alive = te < 0 || (sh.failed && te < 0.3);
      view.root.visible = alive;
      if (alive) {
        const r = smooth(seg(t, 0.35, Thit));
        view.root.position.copy(C);
        view.body.position.set(Math.sin(t * 47) * 0.03 * seg(t, 0, 0.4), lift * r, 0);
        view.body.rotation.set(Math.sin(t * 31) * 0.05, r * 2.5, Math.sin(t * 37) * 0.05);
        const s = 1 + 0.12 * easeIn(seg(t, 0.6, Thit));
        view.body.scale.set(s, s, s);
        view.setFlash(1.6 * smooth(seg(t, 0.2, Thit)), color);
      }
      for (const f of fx) f.setTime(te);
      sh.apply(te);
      clip.wind = gust(te);
      clip.shake = te >= 0 ? Math.max(0, 1 - te / 0.6) * 1.4 : 0.15 * seg(t, 0.3, Thit);
    }
  });
  clip.prepared = sh.prepared;
  clip.ready = sh.ready;
  return clip;
}

/**
 * Plays clips one after another, as one clip. Unlike parallel, every part is applied at every time (clamped to its own span), the
 * later ones first: so played backwards, a later part is set back to its start before an earlier one takes over (a crowned disc
 * loses its crown before it slides back).
 */
export function sequence(clips, { name = 'sequence' } = {}) {
  let at = 0;
  const parts = clips.map((clip) => { const p = { clip, start: at }; at += clip.blocking; return p; });
  const duration = Math.max(0, ...parts.map((p) => p.start + p.clip.duration));
  const c = new Clip({
    name, duration, blocking: at,
    gates: parts.flatMap((p) => p.clip.gates.map((g) => ({ ...g, at: g.at + p.start }))),
    events: parts.flatMap((p) => p.clip.events.map((ev) => ({ ...ev, at: ev.at + p.start }))),
    begin: (rev) => parts.forEach((p) => p.clip.begin(rev)),
    dispose: () => parts.forEach((p) => p.clip.dispose()),
    // Every part is applied at every t, so the sequence is a pure function of time too: the parts not started yet first, at their
    // start (the last of them first), then the started ones in order, so the latest started part has the last word on the pose
    apply: (t) => {
      let wind = 0, shake = 0;
      const started = [];
      for (let i = parts.length - 1; i >= 0; i--) {
        const p = parts[i];
        if (t < p.start) p.clip.apply(0);
        else started.unshift(p);
      }
      for (const p of started) {
        p.clip.apply(Math.min(p.clip.duration, t - p.start));
        wind = Math.max(wind, p.clip.wind);
        shake = Math.max(shake, p.clip.shake);
      }
      c.wind = wind; c.shake = shake;
    }
  });
  c.prepared = Promise.all(clips.map((x) => x.prepared).filter(Boolean));
  c.ready = () => clips.every((x) => !x.ready || x.ready());
  return c;
}

export { parallel, easeOutBack };
