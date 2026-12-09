// Playing like a person (chess's playtest/human.mjs, moved from squares to board points): the pointer travels to where it is going on
// a curved path at a human pace and lands a little past its mark, pieces get looked at before one is picked, now and then a piece is
// picked up and put back, a move takes longer to find when there is more to think about, and a phone is tapped (or dragged on, or
// pinched) by real touch events (CDP), so the game sees pointerType "touch".
//
// Board points come from window.__game.screenOf(point) (?test). A move is its `path`: Checkers' and Xiangqi's squares in order, Go's
// and Connect 5's one point (`at`). Time passes through `wait(ms)`.
const STYLES = {
  // Pointer speed (px per ms at full stride), pauses, and how often a person hesitates
  fast: { speed: 2.6, minMove: 60, settle: 40, press: 50, look: 0.1, changeMind: 0.03, overshoot: 0.04, thinkScale: 0.15 },
  normal: { speed: 1.8, minMove: 120, settle: 90, press: 70, look: 0.3, changeMind: 0.06, overshoot: 0.06, thinkScale: 0.5 },
  cinematic: { speed: 1.25, minMove: 220, settle: 140, press: 80, look: 0.45, changeMind: 0.1, overshoot: 0.07, thinkScale: 1 }
};

export class Human {
  /**
   * @param page a Playwright page
   * @param o.wait (ms) => Promise: lets time pass
   * @param o.touch a finger instead of a mouse
   * @param o.rng () => [0, 1)
   * @param o.style 'fast' | 'normal' | 'cinematic'
   */
  constructor(page, { wait, touch = false, rng = Math.random, style = 'fast' } = {}) {
    this.page = page;
    this.wait = wait || ((ms) => page.waitForTimeout(ms));
    this.touch = touch;
    this.rng = rng;
    this.s = STYLES[style] || STYLES.fast;
    this.at = null;
    this.cdp = null;
    this.log = [];
  }

  async touchEvent(type, points) {
    this.cdp ||= await this.page.context().newCDPSession(this.page);
    await this.cdp.send('Input.dispatchTouchEvent', {
      type, touchPoints: type === 'touchEnd' || type === 'touchCancel' ? [] : points.map((p, id) => ({ x: p.x, y: p.y, id, radiusX: 8, radiusY: 8, force: 1 }))
    });
  }

  /** Where a board point is on screen (CSS px), a little above the board so a piece standing there is hit */
  point(p, y = null) { return this.page.evaluate(([q, h]) => window.__game.screenOf(q, h ?? undefined), [p, y]); }

  /**
   * The pointer to (x, y): a minimum-jerk stride along a slight arc, past the mark and back, in steps of one frame. A finger doesn't
   * travel unless it's down: it lifts and comes down where it's going.
   */
  async moveTo(x, y, { down = false } = {}) {
    if (this.touch && !down) { this.at = { x, y }; return; }
    const from = this.at || { x: x + 180 * (this.rng() - 0.5), y: y + 140 };
    const dx = x - from.x, dy = y - from.y;
    const dist = Math.hypot(dx, dy);
    if (dist < 1) { this.at = { x, y }; return; }
    // Fitts-ish: longer strides are faster, but not proportionally longer
    const ms = Math.max(this.s.minMove, 120 + Math.sqrt(dist) * 22 / this.s.speed);
    const n = Math.max(2, Math.round(ms / 16));
    const bend = (this.rng() - 0.5) * 0.35 * dist;
    const nx = -dy / dist, ny = dx / dist;
    const over = 1 + this.s.overshoot * (0.5 + this.rng());
    for (let i = 1; i <= n; i++) {
      const u = i / n;
      // Minimum jerk (10u³ − 15u⁴ + 6u⁵), aimed a little long, then a short correction in the last fifth
      const mj = u * u * u * (10 - 15 * u + 6 * u * u);
      const k = u < 0.8 ? mj * over : over + (1 - over) * ((u - 0.8) / 0.2);
      const arc = Math.sin(Math.PI * Math.min(1, u * 1.1)) * bend;
      const px = from.x + dx * k + nx * arc, py = from.y + dy * k + ny * arc;
      if (this.touch) await this.touchEvent('touchMove', [{ x: px, y: py }]);
      else await this.page.mouse.move(px, py);
      await this.wait(16);
    }
    this.at = { x, y };
  }

  async press() {
    const { x, y } = this.at;
    if (this.touch) {
      await this.touchEvent('touchStart', [{ x, y }]);
      await this.wait(this.s.press);
      await this.touchEvent('touchEnd', []);
    } else {
      await this.page.mouse.down();
      await this.wait(this.s.press);
      await this.page.mouse.up();
    }
  }

  /** Clicks (or taps) a point */
  async clickAt(x, y) {
    await this.moveTo(x, y);
    await this.wait(this.s.settle);
    await this.press();
  }

  /** Clicks (or taps) the middle of an element, scrolled into view first (a tall panel scrolls) */
  async click(locator) {
    await locator.scrollIntoViewIfNeeded().catch(() => {});
    const b = await locator.boundingBox();
    if (!b) throw new Error('nothing to click');
    await this.clickAt(b.x + b.width * (0.4 + this.rng() * 0.2), b.y + b.height * (0.4 + this.rng() * 0.2));
  }

  /** Taps a board point */
  async tapPoint(p) {
    const s = await this.point(p);
    if (!s) throw new Error(`point ${p} isn't on screen`);
    await this.clickAt(s.x, s.y);
  }

  /** Drags from screen point a to b (a mouse with the left button, or one finger) */
  async dragXY(a, b, { button = 'left' } = {}) {
    await this.moveTo(a.x, a.y);
    await this.wait(this.s.settle);
    if (this.touch) {
      await this.touchEvent('touchStart', [a]);
      await this.wait(this.s.press);
      await this.moveTo(b.x, b.y, { down: true });
      await this.wait(this.s.settle / 2);
      await this.touchEvent('touchEnd', []);
    } else {
      await this.page.mouse.down({ button });
      await this.wait(this.s.press);
      await this.moveTo(b.x, b.y);
      await this.wait(this.s.settle / 2);
      await this.page.mouse.up({ button });
    }
  }

  /** Drags a piece from one board point to another (the drop lands on the floor of the target) */
  async drag(from, to) {
    const a = await this.point(from);
    const b = await this.point(to, 0.02);
    await this.dragXY(a, b);
  }

  /** Zooms the camera: two fingers apart (scale > 1 zooms in) or together, or the mouse wheel */
  async pinch(scale = 1.3) {
    const vp = this.page.viewportSize();
    const c = { x: vp.width / 2 + (this.rng() - 0.5) * 60, y: vp.height / 2 + (this.rng() - 0.5) * 60 };
    if (!this.touch) {
      await this.page.mouse.move(c.x, c.y);
      const steps = 4;
      for (let i = 0; i < steps; i++) { await this.page.mouse.wheel(0, (scale > 1 ? -1 : 1) * 120 * Math.abs(Math.log(scale)) * 2); await this.wait(30); }
      this.at = c;
      return;
    }
    const r0 = 60, r1 = r0 * scale, n = 10;
    await this.touchEvent('touchStart', [{ x: c.x - r0, y: c.y }, { x: c.x + r0, y: c.y }]);
    for (let i = 1; i <= n; i++) {
      const r = r0 + ((r1 - r0) * i) / n;
      await this.touchEvent('touchMove', [{ x: c.x - r, y: c.y }, { x: c.x + r, y: c.y }]);
      await this.wait(16);
    }
    await this.touchEvent('touchEnd', []);
    this.at = c;
  }

  /** Turns the camera: a right-button drag with the mouse, a finger drag from the sky with touch */
  async orbit(dx, dy) {
    const vp = this.page.viewportSize();
    const a = { x: vp.width * (0.3 + this.rng() * 0.4), y: vp.height * (0.12 + this.rng() * 0.08) };
    const b = { x: Math.max(4, Math.min(vp.width - 4, a.x + dx)), y: Math.max(4, Math.min(vp.height - 4, a.y + dy)) };
    await this.dragXY(a, b, { button: this.touch ? 'left' : 'right' });
  }

  /** How long a person would look at a position before moving: longer with more choice, or a capture to weigh */
  thinkMs(state) {
    const legal = state.legal?.length ?? 10;
    let base = 900 + legal * 60;
    if (state.capture) base *= 1.4;
    const g = Math.sqrt(-2 * Math.log(1 - this.rng())) * Math.cos(2 * Math.PI * this.rng());
    return Math.min(8000, Math.max(400, base * Math.exp(0.45 * g))) * this.s.thinkScale;
  }

  /**
   * Plays one move through the board, as a person: maybe a look at another piece first, maybe a piece picked up and put back; then
   * the move: its path tapped point by point, or dragged (to its last point when that's unambiguous, else its first step, and the rest
   * tapped). `others`: the start points of the other movable pieces, for the look.
   */
  async play(move, { drag = false, others = [], legal = [], confirm = false } = {}) {
    const path = move.path ?? (move.at !== undefined ? [move.at] : null);
    if (!path?.length) throw new Error(`move ${move.id} has no path to tap`);
    const elsewhere = others.filter((p) => p !== path[0]);
    if (elsewhere.length && this.rng() < this.s.look) {
      const other = elsewhere[Math.floor(this.rng() * elsewhere.length)];
      const p = await this.point(other);
      if (p) {
        await this.moveTo(p.x, p.y);
        await this.wait(200 + this.rng() * 300);
        if (this.rng() < this.s.changeMind) {
          // picked up, and put back down: tapping it again lets it go
          await this.press();
          await this.wait(450 + this.rng() * 350);
          await this.press();
          await this.wait(200);
        }
      }
    }
    if (path.length === 1 && confirm) {
      // the ghost, a look, then the same point again to place
      await this.tapPoint(path[0]);
      await this.wait(250 + this.rng() * 350);
      await this.tapPoint(path[0]);
      return 'tap + confirm';
    }
    if (path.length === 1) { await this.tapPoint(path[0]); return 'tap'; }
    if (drag && move.drags?.length) {
      // a move that moves several pieces (Backgammon's play: a checker per step) names its drags: each in turn
      for (const [i, [a, b]] of move.drags.entries()) { if (i) await this.wait(120 + this.rng() * 160); await this.drag(a, b); }
      return 'drags';
    }
    if (drag) {
      const last = path[path.length - 1];
      const sameEnds = legal.filter((m) => m.path?.[0] === path[0] && m.path[m.path.length - 1] === last);
      if (sameEnds.length <= 1) { await this.drag(path[0], last); return 'drag'; }
      await this.drag(path[0], path[1]);
      for (const p of path.slice(2)) { await this.wait(120 + this.rng() * 160); await this.tapPoint(p); }
      return 'drag + taps';
    }
    await this.tapPoint(path[0]);
    for (const p of path.slice(1)) { await this.wait(120 + this.rng() * 180); await this.tapPoint(p); }
    return 'taps';
  }
}
