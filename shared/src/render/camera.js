// The camera, from Sky Arena Chess: it always fits the board inside the free screen area (between the plates and buttons) for any
// aspect ratio, with a limited orbit and zoom for the player and a shake on impacts. Generalized for any board: the board's extent and
// its pieces' height are a parameter (setFit), and so is the pitch, steeper for grid games so intersections stay even and easy to tap.
// Tabletop view looks straight down, for a tablet lying flat between two people.
import { PerspectiveCamera, Vector3, MathUtils } from 'three';

const DEG = Math.PI / 180;

export class CameraRig {
  constructor() {
    this.camera = new PerspectiveCamera(38, 1, 0.1, 900);
    this.target = new Vector3(0, 0.15, 0);
    this.sideYaw = 0; // 0: side 0's view (camera on +z); PI: side 1's
    this.userYaw = 0;
    this.userPitch = 0;
    this.zoom = 1;
    this.pitches = { portrait: 63, landscape: 52 };
    this.tabletop = false;
    this.basePitch = 55 * DEG;
    this.fitDistance = 16;
    this.yaw = 0; this.pitch = this.basePitch; this.distance = 16;
    this.shake = 0;
    this.width = 1; this.height = 1;
    this.insets = { top: 0, right: 0, bottom: 0, left: 0 };
    this.intro = 0; // 1 → 0: the fly-in
    this.reducedMotion = false;
    this.setFit({ hx: 4.7, hz: 4.7, height: 1.25 });
  }

  get portrait() { return this.height > this.width * 1.05; }

  /** What must stay on screen: the board's half extents (with its rim) and the height of its tallest pieces */
  setFit({ hx, hz, height = 0.6, centerZ = 0 }) {
    this.fit = { hx, hz, height, centerZ };
    this.target.set(0, Math.min(0.25, height * 0.3), centerZ);
    this.fitPoints = [];
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      this.fitPoints.push(new Vector3(sx * hx, 0, centerZ + sz * hz));
      this.fitPoints.push(new Vector3(sx * hx * 0.85, height, centerZ + sz * hz * 0.85));
    }
    this.refit();
  }

  /** The pitch in degrees for each orientation (grid games look down more steeply) */
  setPitch(pitches) {
    this.pitches = { ...this.pitches, ...pitches };
    this.updateBase();
    this.refit();
  }

  setTabletop(on) {
    this.tabletop = on;
    this.userYaw = 0; this.userPitch = 0;
    this.updateBase();
    this.refit();
  }

  updateBase() {
    // a short landscape screen (a phone turned sideways) looks down more steeply, so the far rows aren't too small to tap
    const short = !this.portrait && this.height < 430 ? Math.min(10, (430 - this.height) / 7) : 0;
    this.basePitch = (this.tabletop ? 88.5 : this.portrait ? this.pitches.portrait : this.pitches.landscape + short) * DEG;
  }

  setSize(w, h, insets = this.insets) {
    this.width = Math.max(1, w); this.height = Math.max(1, h);
    this.insets = insets;
    this.camera.aspect = this.width / this.height;
    this.updateBase();
    this.refit();
  }

  /** Which side the camera sits behind: 0 or 1. In Tabletop view the board never turns. */
  setSide(side, instant = false) {
    this.sideYaw = side === 1 && !this.tabletop ? Math.PI : 0;
    if (instant) this.yaw = this.sideYaw + this.userYaw;
    this.refit();
  }

  orbitBy(dx, dy) {
    if (this.tabletop) return;
    this.userYaw = MathUtils.clamp(this.userYaw - dx * 0.006, -40 * DEG, 40 * DEG);
    this.userPitch = MathUtils.clamp(this.userPitch + dy * 0.005, 28 * DEG - this.basePitch, 86 * DEG - this.basePitch);
  }

  zoomBy(f) { this.zoom = MathUtils.clamp(this.zoom * f, 0.45, 1.5); }

  resetView() { this.userYaw = 0; this.userPitch = 0; this.zoom = 1; }

  /** Binary-searches the distance at which every fit point projects inside the free area */
  refit() {
    if (!this.fitPoints) return;
    const { width: W, height: H, insets } = this;
    const hx = Math.max(0.2, (W - insets.left - insets.right) / W) * 0.96;
    const hy = Math.max(0.2, (H - insets.top - insets.bottom) / H) * 0.96;
    const yaw = this.sideYaw + this.userYaw;
    const pitch = this.basePitch + this.userPitch;
    const cam = this.camera;
    cam.clearViewOffset();
    let lo = 2, hi = 160;
    const p = new Vector3();
    for (let i = 0; i < 24; i++) {
      const d = (lo + hi) / 2;
      this.place(cam, yaw, pitch, d);
      cam.updateMatrixWorld(true);
      cam.updateProjectionMatrix();
      let fits = true;
      for (const v of this.fitPoints) {
        p.copy(v).project(cam);
        if (Math.abs(p.x) > hx || Math.abs(p.y) > hy || p.z > 1) { fits = false; break; }
      }
      if (fits) hi = d; else lo = d;
    }
    this.fitDistance = hi;
    // Shift the image so the board is centred in the free area, not the whole screen
    const dx = (insets.left - insets.right) / 2;
    const dy = (insets.top - insets.bottom) / 2;
    if (Math.abs(dx) > 0.5 || Math.abs(dy) > 0.5) cam.setViewOffset(W, H, -dx, -dy, W, H);
    cam.updateProjectionMatrix();
  }

  place(cam, yaw, pitch, dist) {
    const t = this.target;
    cam.position.set(
      t.x + Math.sin(yaw) * Math.cos(pitch) * dist,
      t.y + Math.sin(pitch) * dist,
      t.z + Math.cos(yaw) * Math.cos(pitch) * dist
    );
    // Straight down, lookAt needs an up that isn't along the view
    cam.up.set(pitch > 80 * DEG ? -Math.sin(yaw) : 0, pitch > 80 * DEG ? 0 : 1, pitch > 80 * DEG ? -Math.cos(yaw) : 0);
    cam.lookAt(t);
  }

  update(dt, time) {
    const k = 1 - Math.exp(-dt * 6);
    const goalYaw = this.sideYaw + this.userYaw;
    let dyaw = goalYaw - this.yaw;
    dyaw = Math.atan2(Math.sin(dyaw), Math.cos(dyaw));
    this.yaw += dyaw * k;
    this.pitch += (this.basePitch + this.userPitch - this.pitch) * k;
    this.distance += (this.fitDistance * this.zoom - this.distance) * k;
    let yaw = this.yaw, pitch = this.pitch, dist = this.distance;
    if (!this.reducedMotion) dist *= 1 - Math.min(1, this.shake) * 0.045; // punch-in on impacts
    if (this.intro > 0) {
      const e = this.intro * this.intro * (3 - 2 * this.intro);
      yaw += e * 1.1; pitch = Math.min(pitch, 80 * DEG) + e * 0.18; dist *= 1 + e * 1.4;
    }
    this.place(this.camera, yaw, pitch, dist);
    if (this.shake > 0.001 && !this.reducedMotion) {
      const s = this.shake * 0.09;
      this.camera.position.x += Math.sin(time * 71.3) * s;
      this.camera.position.y += Math.sin(time * 53.1 + 1.3) * s;
      this.camera.position.z += Math.sin(time * 61.7 + 2.1) * s * 0.6;
    }
    this.camera.updateMatrixWorld();
  }

  /** Whether the camera has arrived (the tests wait for it) */
  get settled() {
    return this.intro === 0 && Math.abs(this.distance - this.fitDistance * this.zoom) < 0.05;
  }
}
