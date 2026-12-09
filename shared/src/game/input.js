// Input, with Pointer Events for mouse, touch and pen (from Sky Arena Chess's input.js), and the two ways of choosing a move:
//
//   'path'   Checkers, Xiangqi: tap a piece to see its targets, then tap one (a multi-jump step by step, or its last square at once);
//            or drag and drop. Captures show as rings; when a capture is forced, the pieces that must capture glow.
//   'place'  Go, Connect 5: on a touch screen the first tap shows a ghost stone and a second tap places it (a tap elsewhere moves the
//            ghost); with a mouse a click places at once (both a setting). On big boards on a phone, a loupe above the finger
//            magnifies the point.
//
// A drag on empty space orbits, a pinch or the wheel zooms the game camera (never the page), and the keyboard moves a cursor:
// arrows, Enter to select or place, U to undo, H for a hint, Esc to pause. A game with its own way (Backgammon's dice) passes an
// object with the same methods as these (tap, highlights, refresh, clear, reject) as def.interaction.
const TAP_SLOP = 9;

class PathInput {
  constructor(ctrl) { this.ctrl = ctrl; this.sel = []; this.cursor = null; }
  moves() { return this.ctrl.yourTurn ? this.ctrl.match.legal() : []; }
  candidates() { const s = this.sel; return this.moves().filter((m) => m.path.length > s.length && s.every((p, i) => m.path[i] === p)); }
  movable(point) { return this.moves().some((m) => m.path[0] === point); }
  clear() { this.sel = []; this.ctrl.updateHighlights(); }
  refresh() { if (this.sel.length && !this.candidates().length) this.sel = []; }

  tap(point) {
    const c = this.ctrl;
    if (!c.canInteract || point === null || point === undefined) return;
    if (!this.sel.length) {
      if (this.movable(point)) { this.sel = [point]; c.audio.click(); c.updateHighlights(); return; }
      this.reject(this.whyNot(point));
      return;
    }
    if (point === this.sel[this.sel.length - 1] && this.sel.length === 1) { this.clear(); return; }
    const cands = this.candidates();
    const next = cands.filter((m) => m.path[this.sel.length] === point);
    if (next.length) {
      this.sel.push(point);
      const done = next.filter((m) => m.path.length === this.sel.length);
      if (done.length === 1 && next.length === 1) { this.commit(done[0]); return; }
      // otherwise the sequence goes on from here (or may stop here: tapping this square again stops)
      c.audio.click();
      c.updateHighlights();
      return;
    }
    // the last square of a sequence, tapped at once
    const ends = cands.filter((m) => m.path[m.path.length - 1] === point);
    if (ends.length === 1) { this.commit(ends[0]); return; }
    if (ends.length > 1) { this.chooseAmong(ends); return; }
    if (this.movable(point)) { this.sel = [point]; c.audio.click(); c.updateHighlights(); return; }
    // a stop that ends a sequence here
    const stop = cands.find((m) => m.path.length === this.sel.length);
    if (stop && point === this.sel[this.sel.length - 1]) { this.commit(stop); return; }
    // why the piece picked up can't go there, if the game says (Xiangqi: "The horse's leg is blocked")
    this.reject(this.sel.length === 1 ? c.def.whyNotMove?.(c.match, this.sel[0], point) ?? null : null);
  }

  async chooseAmong(moves) {
    const c = this.ctrl;
    const id = await c.ui.choose('Which way?', moves.map((m) => [m.id, c.def.describe?.(m, c.match) ?? m.id]));
    if (id) this.commit(moves.find((m) => m.id === id));
    else this.clear();
  }

  commit(move) {
    this.sel = [];
    this.ctrl.submit(move.id);
    this.ctrl.updateHighlights();
  }

  whyNot(point) {
    const c = this.ctrl;
    const moves = this.moves();
    if (!moves.length) return null;
    return c.def.whyNot?.(c.match, point, moves) ?? null;
  }

  reject(message = null) {
    const c = this.ctrl;
    const from = this.sel[0];
    if (from !== undefined) c.view.shake?.(from);
    this.sel = [];
    this.flashMust = performance.now();
    if (message) c.ui.toast(message);
    c.updateHighlights();
  }

  highlights() {
    const s = this.sel;
    const out = { selected: s.length ? s.slice() : null, cursor: this.cursor };
    if (s.length) {
      const quiet = new Set(), captures = new Set();
      for (const m of this.candidates()) {
        const p = m.path[s.length];
        const capture = m.captureAt ? m.captureAt(s.length) : m.capturePoints?.length > 0;
        (capture ? captures : quiet).add(p);
      }
      out.targets = { quiet: [...quiet], captures: [...captures] };
    }
    const moves = this.moves();
    const forced = moves.length && moves.every((m) => m.capturePoints?.length);
    if (forced && !s.length) out.must = [...new Set(moves.map((m) => m.path[0]))];
    return out;
  }

  // drag and drop
  dragStart(point) { if (this.ctrl.canInteract && this.movable(point)) { this.sel = [point]; this.ctrl.updateHighlights(); return true; } return false; }
  drop(point) {
    if (point === this.sel[0] || point === null) { this.ctrl.updateHighlights(); return; }
    this.tap(point);
  }
}

class PlaceInput {
  constructor(ctrl) { this.ctrl = ctrl; this.ghost = null; this.cursor = null; }
  moves() { return this.ctrl.yourTurn ? this.ctrl.match.legal() : []; }
  at(point) { return this.moves().find((m) => m.at === point) ?? null; }
  clear() { this.ghost = null; this.ctrl.view.ghost?.(null); this.ctrl.updateHighlights(); }
  refresh() { if (this.ghost !== null && !this.at(this.ghost)) this.clear(); }
  confirmMode(pointerType) {
    const p = this.ctrl.settings.placement;
    return p === 'confirm' || (p === 'auto' && pointerType !== 'mouse');
  }

  tap(point, { pointerType = 'mouse' } = {}) {
    const c = this.ctrl;
    if (!c.canInteract || point === null || point === undefined) return;
    const move = this.at(point);
    if (!move) { this.reject(c.def.whyNot?.(c.match, point, this.moves()) ?? null); return; }
    // an `instant` move (Go's marking of dead stones: a tap toggles a group) needs no ghost first
    if (!this.confirmMode(pointerType) || this.ghost === point || move.instant) { this.commit(move); return; }
    this.ghost = point;
    c.view.ghost?.(point, c.match.turn);
    c.audio.click();
    c.updateHighlights();
  }

  commit(move) {
    this.ghost = null;
    this.ctrl.view.ghost?.(null);
    this.ctrl.submit(move.id);
  }

  reject(message = null) {
    if (message) this.ctrl.ui.toast(message);
    this.ctrl.view.shake?.(this.ghost);
  }

  highlights() { return { ghost: this.ghost, cursor: this.cursor }; }
  dragStart() { return false; }
}

export function createInput(ctrl) {
  const kind = ctrl.def.interaction;
  if (kind === 'path') return new PathInput(ctrl);
  if (kind === 'place') return new PlaceInput(ctrl);
  return typeof kind === 'function' ? kind(ctrl) : kind;
}

/** The loupe: a magnified copy of the canvas above the finger, drawn right after each frame */
class Loupe {
  constructor(stage) {
    this.stage = stage;
    this.el = document.createElement('div');
    this.el.id = 'loupe';
    this.el.hidden = true;
    this.canvas = document.createElement('canvas');
    this.canvas.width = this.canvas.height = 240;
    this.el.append(this.canvas);
    document.getElementById('ui').append(this.el);
    this.g = this.canvas.getContext('2d');
    this.at = null;
    stage.listeners.add(() => this.draw());
  }
  show(x, y) {
    this.at = { x, y };
    this.el.hidden = false;
    this.el.style.left = `${Math.max(4, Math.min(innerWidth - 124, x - 60))}px`;
    this.el.style.top = `${Math.max(4, y - 170)}px`;
    this.stage.requestRender();
  }
  hide() { this.at = null; this.el.hidden = true; }
  draw() {
    if (!this.at) return;
    const src = this.stage.renderer.domElement;
    const rect = src.getBoundingClientRect();
    const k = src.width / rect.width;
    const r = 24 * k; // 48 CSS px across, magnified 2.5×
    const sx = (this.at.x - rect.left) * k - r, sy = (this.at.y - rect.top) * k - r;
    this.g.drawImage(src, sx, sy, r * 2, r * 2, 0, 0, 240, 240);
    this.g.strokeStyle = 'rgba(255, 210, 120, .9)';
    this.g.lineWidth = 3;
    this.g.beginPath(); this.g.moveTo(110, 120); this.g.lineTo(130, 120); this.g.moveTo(120, 110); this.g.lineTo(120, 130); this.g.stroke();
  }
}

export function attachInput(canvas, stage, ctrl, ui) {
  const input = createInput(ctrl);
  ctrl.input = input;
  const view = ctrl.view;
  const pointers = new Map();
  let gesture = null;
  let loupe = null;
  const wantLoupe = (e) => {
    if (ctrl.def.interaction !== 'place' || e.pointerType === 'mouse' || !ctrl.canInteract) return false;
    const cell = view.board?.cell ?? 1;
    return stage.pxPerUnit() * cell < 28;
  };

  canvas.addEventListener('pointerdown', (e) => {
    canvas.focus({ preventScroll: true });
    ctrl.audio.ensure?.();
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    canvas.setPointerCapture?.(e.pointerId);
    if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      cancelDrag();
      loupe?.hide();
      gesture = { kind: 'pinch', dist: Math.hypot(a.x - b.x, a.y - b.y) };
      stage.interacting = true;
      return;
    }
    if (pointers.size > 2) return;
    const point = view.pick(e.clientX, e.clientY);
    gesture = {
      kind: 'pending', id: e.pointerId, x0: e.clientX, y0: e.clientY, t0: performance.now(), point, type: e.pointerType,
      // a game's input may take a press while its own animation runs (Backgammon's next step while the last one hops: takesWhileBusy)
      floor: view.floor ? view.floor(e.clientX, e.clientY) : point, movable: input.movable?.(point) && (ctrl.canInteract || !!input.takesWhileBusy?.())
    };
    if (e.button === 2 || e.button === 1) gesture.kind = 'orbit';
    else if (wantLoupe(e)) {
      gesture.kind = 'loupe';
      loupe ??= new Loupe(stage);
      loupe.show(e.clientX, e.clientY);
      gesture.point = view.floor?.(e.clientX, e.clientY) ?? point;
      view.ghost?.(gesture.point, ctrl.match.turn);
    }
    stage.interacting = true;
  });

  canvas.addEventListener('pointermove', (e) => {
    const p = pointers.get(e.pointerId);
    if (!p) return;
    const dx = e.clientX - p.x, dy = e.clientY - p.y;
    p.x = e.clientX; p.y = e.clientY;
    if (!gesture) return;
    if (gesture.kind === 'pinch' && pointers.size >= 2) {
      const [a, b] = [...pointers.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      if (gesture.dist > 0) stage.rig.zoomBy(gesture.dist / d);
      gesture.dist = d;
      return;
    }
    if (e.pointerId !== gesture.id) return;
    if (gesture.kind === 'loupe') {
      loupe.show(e.clientX, e.clientY);
      const pt = view.floor?.(e.clientX, e.clientY) ?? view.pick(e.clientX, e.clientY);
      if (pt !== null && pt !== undefined) { gesture.point = pt; view.ghost?.(pt, ctrl.match.turn); }
      return;
    }
    const moved = Math.hypot(e.clientX - gesture.x0, e.clientY - gesture.y0);
    if (gesture.kind === 'pending' && moved > TAP_SLOP) {
      if (gesture.movable && input.dragStart(gesture.point)) {
        gesture.kind = 'drag';
        gesture.drag = view.dragStart?.(gesture.point) ?? null;
      } else gesture.kind = 'orbit';
    }
    if (gesture.kind === 'orbit') { stage.rig.orbitBy(dx, dy); stage.rig.refit(); }
    else if (gesture.kind === 'drag') view.dragMove?.(gesture.drag, e.clientX, e.clientY);
  });

  function cancelDrag() {
    if (gesture?.kind === 'drag') view.dragEnd?.(gesture.drag);
  }

  const end = (e) => {
    const had = pointers.delete(e.pointerId);
    if (!had) return;
    if (!gesture) { if (!pointers.size) stage.interacting = false; return; }
    if (gesture.kind === 'pinch') {
      if (pointers.size === 0) { gesture = null; stage.interacting = false; }
      return;
    }
    if (e.pointerId !== gesture.id) return;
    const g = gesture;
    gesture = null;
    stage.interacting = pointers.size > 0;
    if (e.type === 'pointercancel') { cancelDrag(); loupe?.hide(); return; }
    if (g.kind === 'loupe') {
      loupe.hide();
      // the loupe chose the point; a second tap (or the same press again) places it
      if (input.ghost === g.point || input.at?.(g.point)?.instant) input.tap(g.point, { pointerType: 'touch' });
      else if (input.at?.(g.point)) { input.ghost = g.point; view.ghost?.(g.point, ctrl.match.turn); ctrl.updateHighlights(); }
      else { input.clear(); input.reject(ctrl.def.whyNot?.(ctrl.match, g.point, input.moves()) ?? null); }
      return;
    }
    if (g.kind === 'pending') {
      // the floor under the finger wins when it's a target: from a low camera the selected piece's body covers the square behind it
      const targets = input.highlights?.().targets;
      const isTarget = (pt) => targets && (targets.quiet.includes(pt) || targets.captures.includes(pt));
      const pt = g.floor !== null && g.floor !== undefined && g.floor !== g.point && isTarget(g.floor) && !isTarget(g.point) ? g.floor : g.point;
      input.tap(pt, { pointerType: g.type });
    } else if (g.kind === 'drag') {
      view.dragEnd?.(g.drag);
      input.drop(view.floor ? view.floor(e.clientX, e.clientY) : view.pick(e.clientX, e.clientY));
    }
  };
  canvas.addEventListener('pointerup', end);
  canvas.addEventListener('pointercancel', end);
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    stage.rig.zoomBy(Math.exp(e.deltaY * 0.0012));
    stage.requestRender();
  }, { passive: false });

  window.addEventListener('keydown', (e) => {
    if (e.target instanceof HTMLInputElement) return;
    if (e.key === 'Escape') {
      if (ui.top === 'pause') ctrl.resume();
      else if (ui.open && ui.top !== 'title' && ui.top !== 'over') ui.close(ui.top);
      else if (!ui.open) ctrl.pause();
      return;
    }
    if (ui.open || ctrl.phase === 'title') return;
    const dirs = { ArrowUp: [0, 1], ArrowDown: [0, -1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] };
    if (dirs[e.key]) {
      e.preventDefault();
      const [dx, dy] = dirs[e.key];
      input.cursor = view.step?.(input.cursor, dx, dy, ctrl.viewSide) ?? input.cursor;
      ctrl.updateHighlights();
    } else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      if (input.cursor !== null) input.tap(input.cursor, { pointerType: 'mouse' });
    } else if (e.key === 'u' || e.key === 'U') ctrl.undo();
    else if (e.key === 'h' || e.key === 'H') ctrl.hint();
  });
  return input;
}
