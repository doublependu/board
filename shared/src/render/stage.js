// The stage, from Sky Arena Chess: the renderer, the scene and its island, the camera, the clip player, the quality governor, resizing
// and the frame loop. The board and pieces are the game's view (stage.view), a plug-in: the stage calls view.update(dt, time) each frame
// and view.rebuild() when the graphics level changes.
import { WebGLRenderer, Scene, Raycaster, Vector2, Vector3, Plane, PCFShadowMap, SRGBColorSpace, Color, Group, Mesh, BoxGeometry } from 'three';
import { CameraRig } from './camera.js';
import { Environment } from './environment/index.js';
import { globalUniforms, outlineUniforms, createPieceMaterial, createInnerMaterial } from './materials.js';
import { Governor, TIERS, idleMotion } from '../quality.js';
import { Animator } from '../anim/timeline.js';
import { pixelScale, Burst, Shockwave, Streaks } from './fx/particles.js';
import { PREVAILING } from '../destruction/wind.js';
import { DestructionManager } from '../destruction/manager.js';

// Idle motion: `move`/`wait` say how much the side to move and the other side do it (quality.js idleMotion picks the level)
export const IDLE = {
  full: { move: 1.25, wait: 0.85, breathe: 0.02, bob: 0.025, rate: 1.3, sway: 0.05 },
  calm: { move: 1, wait: 0, breathe: 0, bob: 0.0125, rate: 0.9, sway: 0 },
  off: { move: 0, wait: 0, breathe: 0, bob: 0, rate: 0, sway: 0 }
};

export class Stage {
  /** @param env the Environment's options (palette, banners, trees, dress) */
  constructor(canvas, { tierName, info, settings, env = {} }) {
    this.canvas = canvas;
    this.info = info;
    this.settings = settings;
    this.envOptions = env;
    this.tierName = tierName;
    this.tier = TIERS[tierName];
    this.renderer = new WebGLRenderer({
      canvas, antialias: this.tier.msaa && !(info.coarse && tierName !== 'high'), powerPreference: 'high-performance',
      stencil: false, alpha: false, preserveDrawingBuffer: false
    });
    this.renderer.outputColorSpace = SRGBColorSpace;
    this.scene = new Scene();
    this.rig = new CameraRig();
    this.rig.reducedMotion = settings.reducedMotion;
    this.animator = new Animator();
    this.raycaster = new Raycaster();
    this.time = 0;
    this.lastFrame = 0;
    this.lastRender = 0;
    this.running = false;
    this.frozen = false; // idle animation stopped (the rewind's "time stop")
    this.clock = null; // tests: every frame at this time
    this.frames = 0;
    this.listeners = new Set();
    this.onResize = new Set();
    this.view = null;
    this.destruction = new DestructionManager();
    this.physicsScene = { hx: 4.62, hz: 4.62, top: 0 };
    this.governor = new Governor({
      onScale: () => this.applyPixelRatio(),
      onTierDrop: (why) => this.onTierDrop?.(why)
    });
    globalUniforms.uWindDir.value = PREVAILING;
    this.buildWorld();
    this.setupResize();
    canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); this.contextLost = true; this.onContextLost?.(); });
    canvas.addEventListener('webglcontextrestored', () => { this.contextLost = false; this.onContextRestored?.(); });
  }

  buildWorld() {
    const t = this.tier;
    this.renderer.shadowMap.enabled = t.shadows !== 'blob';
    this.renderer.shadowMap.type = PCFShadowMap;
    this.env = new Environment(this.scene, t, this.envOptions);
    this.renderer.setClearColor(new Color(this.env.P.clear));
    this.governor.setLimits(t.pixelRatioMin / t.pixelRatioMax);
    this.setupPost();
  }

  /** The board's extent (half sizes, with its rim) and its tallest pieces: the camera fits it, and shards bounce off it */
  setBoard({ hx, hz, height = 0.6, top = 0, centerZ = 0 }) {
    this.rig.setFit({ hx, hz, height, centerZ });
    this.physicsScene = { hx, hz, top };
  }

  /** Puts the game's board and pieces on the stage */
  setView(view) {
    this.view = view;
    this.requestRender();
  }

  /** The idle-motion parameters for the current settings */
  idle() {
    return IDLE[idleMotion(this.settings.idleMotion, { coarse: this.info.coarse, tier: this.tierName, reducedMotion: this.settings.reducedMotion })];
  }

  /**
   * Compiles the shaders first used at a capture (shards, crack glow, particles) by drawing them once, hidden inside the board, so the
   * first impact doesn't stall.
   */
  warmup() {
    const g = new Group();
    const geo = new BoxGeometry(0.2, 0.2, 0.2);
    geo.clearGroups(); geo.addGroup(0, 18, 0); geo.addGroup(18, 18, 1);
    const mats = [createPieceMaterial(), createInnerMaterial()];
    const shard = new Mesh(geo, mats);
    shard.castShadow = true;
    const at = new Vector3(0, -0.3, 0);
    const fx = [new Burst({ origin: at, count: 4, additive: true }), new Burst({ origin: at, count: 4 }), new Shockwave(at), new Streaks({ count: 2 })];
    shard.position.copy(at);
    g.add(shard, ...fx.map((f) => f.object));
    fx.forEach((f) => f.setTime(0.05));
    this.scene.add(g);
    const done = () => {
      g.removeFromParent();
      geo.dispose(); mats.forEach((m) => m.dispose()); fx.forEach((f) => f.dispose());
    };
    let frames = 0;
    const tick = () => { if (++frames >= 2) { this.listeners.delete(tick); done(); } };
    this.listeners.add(tick);
    this.requestRender();
  }

  /** Bloom and a vignette on High, loaded on demand (not on the critical path) */
  setupPost() {
    const want = this.tier.post && !this.settings.noPost;
    if (!want) { this.post?.dispose(); this.post = null; return; }
    if (this.post || this.postLoading) return;
    this.postLoading = import('./post.js').then(({ createPost }) => {
      this.postLoading = null;
      if (!this.tier.post) return;
      this.post = createPost(this.renderer, this.scene, this.rig.camera);
      if (this.width) this.post.setSize(this.width, this.height, this.pixelRatio);
    }).catch((e) => { this.postLoading = null; console.warn('post-processing unavailable', e); });
  }

  /** Switches the graphics level at runtime: the island and the view are rebuilt */
  setTier(name) {
    if (name === this.tierName || !TIERS[name]) return;
    this.tierName = name;
    this.tier = TIERS[name];
    const hadTrees = this.env.bakedTrees;
    this.env.dispose(this.scene);
    this.buildWorld();
    if (hadTrees) this.env.loadTrees();
    this.view?.rebuild?.(this.tier);
    this.governor.reset();
    this.applyPixelRatio();
    this.renderer.compile(this.scene, this.rig.camera);
    this.onRebuilt?.();
  }

  setupResize() {
    const app = this.canvas.parentElement;
    const measure = () => {
      const w = app.clientWidth, h = app.clientHeight;
      if (w === this.width && h === this.height) return;
      this.width = w; this.height = h;
      this.applyPixelRatio();
      this.renderer.setSize(w, h, false);
      this.rig.setSize(w, h, this.computeInsets?.() || this.rig.insets);
      for (const fn of this.onResize) fn(w, h);
      this.requestRender();
    };
    this.measure = () => { this.width = 0; measure(); };
    const schedule = () => {
      measure();
      // iOS reports stale sizes for a frame or two after a rotation
      requestAnimationFrame(() => { measure(); requestAnimationFrame(measure); });
      setTimeout(measure, 350);
    };
    new ResizeObserver(schedule).observe(app);
    window.visualViewport?.addEventListener('resize', schedule);
    window.addEventListener('orientationchange', schedule);
    screen.orientation?.addEventListener?.('change', schedule);
    measure();
  }

  refreshInsets() {
    if (!this.width) return;
    this.rig.setSize(this.width, this.height, this.computeInsets?.() || this.rig.insets);
    for (const fn of this.onResize) fn(this.width, this.height);
  }

  applyPixelRatio() {
    const t = this.tier;
    const base = Math.min(window.devicePixelRatio || 1, t.pixelRatioMax);
    const pr = Math.max(Math.min(t.pixelRatioMin, base), base * this.governor.scale);
    this.pixelRatio = pr;
    this.renderer.setPixelRatio(pr);
    if (this.width) this.renderer.setSize(this.width, this.height, false);
    if (this.post && this.width) this.post.setSize(this.width, this.height, pr);
    pixelScale.value = (this.height || 800) * pr * 0.9;
    outlineUniforms.uMinPx.value = this.renderer.getContextAttributes()?.antialias ? 1 : 1.5;
    outlineUniforms.uWorldPerPx.value = (2 * Math.tan((this.rig.camera.fov * Math.PI) / 360)) / ((this.height || 800) * pr);
  }

  start() {
    if (this.running) return;
    this.running = true;
    this.lastFrame = performance.now();
    const loop = (now) => {
      if (!this.running) return;
      requestAnimationFrame(loop);
      this.frame(now);
    };
    requestAnimationFrame(loop);
  }

  stop() { this.running = false; }

  requestRender() { this.needsRender = true; }

  frame(now) {
    const dtMs = Math.min(100, now - this.lastFrame);
    this.lastFrame = now;
    const animating = this.animator.active || this.rig.intro > 0 || this.interacting || !this.rig.settled || this.view?.animating;
    const cap = animating ? 1000 / 60 : 1000 / this.tier.fpsIdle;
    if (now - this.lastRender < cap - 3 && !this.needsRender) return;
    const dt = Math.min(0.1, (now - (this.lastRender || now)) / 1000);
    this.lastRender = now;
    this.needsRender = false;
    if (this.contextLost) return;
    const c0 = performance.now();
    this.update(dt);
    const c1 = performance.now();
    if (this.post) this.post.render(); else this.renderer.render(this.scene, this.rig.camera);
    const c2 = performance.now();
    this.frames++;
    this.lastFrameMs = c2 - c0;
    this.cpuUpdate = (this.cpuUpdate || 0) * 0.9 + (c1 - c0) * 0.1;
    this.cpuRender = (this.cpuRender || 0) * 0.9 + (c2 - c1) * 0.1;
    this.governor.frame(now, dt * 1000 || dtMs, 1000 / 60);
    for (const fn of this.listeners) fn(dt);
  }

  update(dt) {
    this.time = this.clock ?? this.time + dt;
    globalUniforms.uTime.value = this.time;
    this.animator.update(dt);
    const target = this.animator.wind || 0;
    globalUniforms.uWind.value += (target - globalUniforms.uWind.value) * Math.min(1, dt * 8);
    this.rig.shake = this.animator.shake || 0;
    this.env.update(this.time);
    this.view?.update?.(dt, this.time);
    this.rig.update(dt, this.time);
  }

  /** The point on the plane y under a screen point, or null */
  boardPoint(clientX, clientY, y = 0) {
    const rect = this.canvas.getBoundingClientRect();
    const ndc = new Vector2(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
    this.raycaster.setFromCamera(ndc, this.rig.camera);
    const p = new Vector3();
    if (!this.raycaster.ray.intersectPlane(new Plane(new Vector3(0, 1, 0), -y), p)) return null;
    return p;
  }

  /** The objects under a screen point, front first */
  pickObjects(clientX, clientY, objects) {
    const rect = this.canvas.getBoundingClientRect();
    const ndc = new Vector2(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
    this.raycaster.setFromCamera(ndc, this.rig.camera);
    return this.raycaster.intersectObjects(objects, false);
  }

  /** Where a world point is on screen (CSS px) */
  toScreen(x, y, z) {
    const v = new Vector3(x, y, z).project(this.rig.camera);
    const rect = this.canvas.getBoundingClientRect();
    return { x: rect.left + ((v.x + 1) / 2) * rect.width, y: rect.top + ((1 - v.y) / 2) * rect.height };
  }

  /** CSS px per world unit at a point on the board (for the tap-target and loupe checks) */
  pxPerUnit(x = 0, z = 0) {
    const a = this.toScreen(x - 0.5, 0, z), b = this.toScreen(x + 0.5, 0, z);
    const c = this.toScreen(x, 0, z - 0.5), d = this.toScreen(x, 0, z + 0.5);
    return Math.min(Math.hypot(b.x - a.x, b.y - a.y), Math.hypot(d.x - c.x, d.y - c.y));
  }

  /** A small picture of the board, for a checkpoint's slot */
  thumbnail() {
    try {
      this.renderer.render(this.scene, this.rig.camera);
      const src = this.renderer.domElement;
      const c = document.createElement('canvas');
      c.width = 160; c.height = 120;
      const g = c.getContext('2d');
      const ar = src.width / src.height, tar = 160 / 120;
      let sw = src.width, sh = src.height, sx = 0, sy = 0;
      if (ar > tar) { sw = src.height * tar; sx = (src.width - sw) / 2; } else { sh = src.width / tar; sy = (src.height - sh) / 2; }
      g.drawImage(src, sx, sy, sw, sh, 0, 0, 160, 120);
      return c.toDataURL('image/jpeg', 0.72);
    } catch {
      return null;
    }
  }

  /** A frame of the canvas as a JPEG data URL (the recordings) */
  grab(quality = 0.7) {
    try {
      this.renderer.render(this.scene, this.rig.camera);
      return this.renderer.domElement.toDataURL('image/jpeg', quality);
    } catch {
      return null;
    }
  }
}
