// Backgammon's own input (def.interaction, see shared/API.md's Input): a play is made a checker step at a time, on the board.
//   roll phase   tap the dice's place (the gap in your right-hand quarter) or press Roll; tap the cube or press Double to double
//   move phase   tap a checker (or the bar) to see where it can go: a ring on each point, with one die or more; tap a ring and it goes
//                there (a hit knocks the blot to the bar). Tap the picked-up checker again quickly (a double tap) and it goes by the
//                higher die. Steps are kept as they are made; after the last, ✓ Confirm (or a tap on the dice) makes the play, and
//                Undo step takes one back until then (the confirm setting; off, or in a lesson, the last step makes the play). Drag a
//                checker onto a point, the same. A tap that misses snaps to the nearest legal point within reach (view.nearest).
// The steps offered are the ones that can still end in a legal play (rules.nextSteps): the rule that both dice be used if they can,
// or the higher one, is kept as you go, so a step that would break it is never offered.
import { nextSteps, playId, boardId, BAR, OFF, DICE, CUBE } from './rules.js';

export function createInput(ctrl) { return new BackgammonInput(ctrl); }

class BackgammonInput {
  constructor(ctrl) {
    this.ctrl = ctrl;
    this.sel = null; // the board id of the selected checker's point
    this.made = []; // the steps made: { from, die, fromId, toId, hit }
    this.cursor = null;
    this.making = false;
    this.queue = []; // taps that came while a step was hopping: played after it, in order
    this.ready = null; // the play made on the board, waiting for ✓ Confirm
    this.lastTap = null; // { point, at }: for the double tap
  }

  /** Whether a play waits for ✓ Confirm: the setting (on by default), never in a lesson */
  confirming() {
    const c = this.ctrl;
    return !c.lesson && c.mode !== 'lesson' && c.settings?.rules?.confirm !== false;
  }

  /** A play waits for ✓ Confirm (the test driver's hook, __game.awaitsConfirm) */
  awaitsConfirm() { return !!this.ready && !this.making; }

  confirm() {
    if (!this.ready || this.making) return;
    this.play(this.ready);
  }

  play(id) {
    const c = this.ctrl;
    this.made = [];
    this.ready = null;
    this.queue = [];
    if (!c.submit(id)) { c.view.dropPending?.(); c.updateHighlights(); }
  }

  get match() { return this.ctrl.match; }
  moves() { return this.ctrl.yourTurn ? this.match.legal() : []; }

  /** The steps that can come next, with board ids: [{ from, to, hit, die, fromId, toId }] */
  options(made = this.made) {
    const st = this.match.state;
    if (st.phase !== 'move' || !this.ctrl.yourTurn) return [];
    const s = st.turn;
    // a lesson waiting for some plays: only the steps toward them
    const asked = this.ctrl.lesson?.moves;
    const only = asked?.length ? new Set(this.match.legal().filter((m) => asked.includes(m.id)).map((m) => m.key)) : null;
    const r = nextSteps(st, made.map((m) => ({ from: m.from, die: m.die })), only?.size ? only : null);
    return r.steps
      .map((x) => ({ ...x, fromId: x.from === 24 ? BAR[s] : boardId(s, x.from), toId: x.to < 0 ? OFF[s] : boardId(s, x.to) }))
      .sort((a, b) => a.die - b.die);
  }

  /** A tap on either bar or either tray means the mover's own */
  normal(point) {
    const s = this.match.state.turn;
    if (point === BAR[0] || point === BAR[1]) return BAR[s];
    if (point === OFF[0] || point === OFF[1]) return OFF[s];
    return point;
  }

  movable(point) { return this.options().some((o) => o.fromId === this.normal(point)); }

  /** Where the checker on `fromId` can go, with one die or several in a row: toId → the steps (the fewest, the lower die first) */
  chains(fromId) {
    const out = new Map();
    const s = this.match.state.turn;
    const walk = (made, at, chain) => {
      for (const o of this.options(made)) {
        if (o.fromId !== at) continue;
        const c = [...chain, o];
        if (!out.has(o.toId) || out.get(o.toId).length > c.length) out.set(o.toId, c);
        if (o.toId !== OFF[s] && c.length < 4) walk([...made, o], o.toId, c);
      }
    };
    walk(this.made, fromId, []);
    return out;
  }

  clear() {
    this.sel = null;
    this.queue = [];
    this.ready = null;
    if (this.made.length) {
      this.made = [];
      this.ctrl.view.dropPending?.();
      this.ctrl.refreshActions();
    }
    this.ctrl.updateHighlights();
  }

  /** After a position change: steps made on another position are dropped */
  refresh() {
    const key = this.match.state.key;
    if (this.key !== key) {
      this.key = key;
      this.sel = null;
      this.ready = null;
      if (this.made.length) { this.made = []; this.ctrl.view.dropPending?.(); }
    }
  }

  /** A tap on a board id (or null: off every point). `drop`: the end of a drag, which only ever puts the checker picked up down */
  tap(point, { drop = false } = {}) {
    const c = this.ctrl;
    if (point === undefined) return;
    // a quick second tap while the last step still hops: kept for when it lands
    if (this.making || (this.made.length && c.phase === 'you' && c.stage.animator.busy)) { if (this.queue.length < 8) this.queue.push([point, drop]); return; }
    if (!c.canInteract) return;
    const st = this.match.state;
    if (point === null && st.phase !== 'move') return;
    this.refresh();
    const moves = this.moves();
    if (st.phase === 'roll') {
      if (point === CUBE && moves.some((m) => m.id === 'double')) { c.submit('double'); return; }
      const roll = moves.find((m) => m.kind === 'roll');
      if (roll && point === DICE) { if (c.room) c.def.roomRoll?.(c); else c.submit(roll.id); return; }
      this.reject(roll ? 'Roll first: tap the dice’s place, or press Roll.' : null);
      return;
    }
    if (st.phase === 'doubled') { this.reject(moves.length ? 'Take or drop the double: the buttons below.' : null); return; }
    if (st.phase !== 'move' || !moves.length) return;
    if (this.ready) {
      if (point === DICE) this.confirm();
      else c.ui.toast('Press ✓ Confirm (or tap the dice) to play, or Undo step.');
      return;
    }
    if (point !== null) point = this.normal(point);
    const now = performance.now();
    const double = this.lastTap?.point === point && now - this.lastTap.at < 380;
    this.lastTap = { point, at: now };
    const select = (p) => { this.sel = p; c.audio.click(); c.updateHighlights(); };
    const targets = this.sel !== null ? this.chains(this.sel) : null;
    if (targets) {
      if (point === this.sel) {
        // a double tap: the higher die (the lower if the higher can't go)
        const step = double ? this.options().filter((o) => o.fromId === point).sort((a, b) => b.die - a.die)[0] : null;
        if (step) { this.lastTap = null; this.make([step]); return; }
        this.sel = null; c.updateHighlights(); return;
      }
      if (targets.has(point)) { this.make(targets.get(point)); return; }
    }
    if (!drop && point !== null && this.movable(point)) { select(point); return; }
    if (point === DICE && !drop) return;
    // a tap that missed: the magnet (the view's nearest), to a target of the checker picked up, else to a checker that can move
    const near = (ids) => (ids.length ? c.view.nearest?.(ids) ?? null : null);
    const to = targets ? near([...targets.keys()].map((k) => this.normal(k))) : null;
    if (to !== null && targets.has(to)) { this.make(targets.get(to)); return; }
    if (drop) { this.reject(point !== null && point !== DICE ? c.def.whyNot?.(this.match, point, moves, this.made) ?? null : null); return; }
    const from = near(Array.from({ length: 28 }, (_, i) => i).filter((i) => this.normal(i) === i && this.movable(i)));
    if (from !== null) { select(from); return; }
    if (point === null) return;
    this.reject(c.def.whyNot?.(this.match, point, moves, this.made) ?? null);
  }

  /** Makes the steps on the board, one hop each; the last one makes the play */
  async make(chain) {
    const c = this.ctrl;
    this.sel = null;
    this.making = true;
    const token = c.token;
    try {
      for (const o of chain) {
        this.made.push(o);
        const h = c.view.previewStep(o, { audio: c.audio });
        c.updateHighlights();
        await h.blocking;
        if (token !== c.token) return;
      }
    } finally {
      this.making = false;
    }
    const st = this.match.state;
    const r = nextSteps(st, this.made.map((m) => ({ from: m.from, die: m.die })));
    if (r.done) {
      const id = playId(r.play.steps);
      if (!this.confirming()) { this.play(id); return; }
      this.ready = id;
      this.queue = [];
      c.refreshActions();
      c.updateHighlights();
      return;
    }
    c.refreshActions();
    c.updateHighlights();
    // the taps that came meanwhile: once the hop has landed (the animator free), in order
    const waitIdle = () => (c.stage.animator.busy ? setTimeout(waitIdle, 30) : this.drain(token));
    waitIdle();
  }

  drain(token) {
    if (token !== this.ctrl.token) { this.queue = []; return; }
    while (this.queue.length && !this.making) { const [point, drop] = this.queue.shift(); this.tap(point, { drop }); }
  }

  /** Takes the last step back (the Undo step button) */
  undoStep() {
    if (!this.made.length || this.making) return;
    this.ready = null;
    this.made.pop();
    this.sel = null;
    this.ctrl.view.unpreview?.({ audio: this.ctrl.audio });
    this.ctrl.refreshActions();
    this.ctrl.updateHighlights();
  }

  reject(message = null) {
    const c = this.ctrl;
    if (this.sel !== null) c.view.shake?.(this.sel);
    this.sel = null;
    if (message) c.ui.toast(message);
    c.updateHighlights();
  }

  highlights() {
    const out = { selected: this.sel !== null ? [this.sel] : null, cursor: this.cursor };
    if (this.sel !== null) {
      const quiet = [], captures = [];
      for (const [to, chain] of this.chains(this.sel)) (chain.some((o) => o.hit) ? captures : quiet).push(to);
      out.targets = { quiet, captures };
    }
    return out;
  }

  /** Mid-play, a press on the board is taken while the last step still hops (the shared gesture code asks: a drag, not an orbit) */
  takesWhileBusy() { return this.made.length > 0 && !this.ready && this.ctrl.phase === 'you' && this.ctrl.yourTurn; }

  // drag and drop: a checker onto a point (mid-play, while the last step hops, too: the drop then waits in the queue)
  dragStart(point) {
    if (!(this.ctrl.canInteract || this.takesWhileBusy()) || this.ready || !this.movable(point)) return false;
    this.sel = this.normal(point);
    this.ctrl.updateHighlights();
    return true;
  }

  drop(point) {
    if (point !== null && this.normal(point) === this.sel) { this.ctrl.updateHighlights(); return; }
    this.tap(point, { drop: true });
  }
}
