// The lesson engine (card's, moved from cards to positions). A lesson is a short async script run against the game's own controller:
//
//   export const TRACKS = [{ id: 'basics', title: 'Basic moves', practice: 2, lessons: [
//     { id: 'moving', title: 'Moving men', run: async (L) => {
//         await L.setup({ dark: [11], light: [22], turn: 0 });   // the match options' `setup`: a position (each game reads its own)
//         await L.say('Men move one square diagonally forward.');
//         L.glow([L.point(11)]);                                 // board points glow (Pip keeps clear of them)
//         L.arrow(L.point(11), L.point(15));
//         await L.ask({ moves: ['11-15'], wrong: 'Move the glowing man.' });   // waits for one of these moves through the board
//         await L.bot('22-18');                                  // a scripted reply
//         await L.ask({ any: true, say: 'Your move: anything goes.' });
//         L.check((match) => match.ply === 3);
//     } }] }]
//
// The game's rules play every move, as anywhere else. Pip never covers a glowing point: the coach keeps clear of them (and of the
// targets of a selected piece), or shrinks to its button.
import { Coach } from './coach.js';

export class Stopped extends Error {}

export class Lesson {
  constructor(t, def, track) {
    this.t = t;
    this.def = def;
    this.track = track;
    this.id = def.id;
    this.step = 0;
    this.glowPoints = null;
    this.arrows = null;
    this.done = false;
    this.waiting = null;
  }

  get ctrl() { return this.t.ctrl; }
  get match() { return this.t.ctrl.match; }

  /** A board point from the game's own name for it (a square number, a coordinate): the game's `lessonPoint` */
  point(name) { return this.t.def.lessonPoint ? this.t.def.lessonPoint(name, this.match) : name; }

  /** A new position: match options `{ setup }` (or full options). The camera sits behind `side`: by default the side to move */
  async setup(setup, { options = null, side = setup?.turn ?? 0 } = {}) {
    this.check();
    this.unmark();
    const ctrl = this.ctrl;
    ctrl.lesson = this.hooks();
    ctrl.newGame({ mode: 'lesson', side, options: options ?? { ...ctrl.def.options(ctrl.settings), setup }, seats: ['script', 'script'], seed: 1 });
    await this.settle();
  }

  hooks() {
    const L = this;
    return {
      id: L.id,
      get step() { return L.step; },
      get glow() { return L.glowPoints; },
      /** the moves an ask is waiting for (null: any move, or not waiting) */
      get moves() { return L.waiting ? L.allowed : null; },
      get arrows() { return L.arrows; },
      get done() { return L.done; },
      gate: (move) => L.gate(move),
      onMove: (rec, by) => L.onMove(rec, by),
      onPause: () => L.t.pause(),
      stop: () => L.t.stop()
    };
  }

  async settle() {
    const stage = this.t.stage;
    await new Promise((r) => {
      const tick = () => (stage.animator.busy ? setTimeout(tick, 50) : r());
      tick();
    });
    this.check();
  }

  async say(text, opts) {
    this.check();
    this.step++;
    const r = await this.t.coach.say(text, opts);
    this.check();
    return r;
  }

  async quiz(text, options, right, explain = []) {
    for (;;) {
      this.check();
      const i = await this.t.coach.ask(text, options);
      this.check();
      if (i === right) return;
      await this.say(explain[i] ?? 'Not quite. Try again.', { buttons: [['Try again', true]] });
    }
  }

  /** Points glow (and Pip keeps clear of them) */
  glow(points) { this.glowPoints = points; this.ctrl.updateHighlights(); this.t.coach.place(); }
  arrow(from, to) { this.arrows = [...(this.arrows ?? []), [from, to]]; this.ctrl.updateHighlights(); this.t.coach.place(); }
  unmark() { this.glowPoints = null; this.arrows = null; this.ctrl.updateHighlights(); }

  /**
   * Waits for your move. moves: the ids allowed (a wrong one is refused with `wrong`, and the piece shakes); any: any legal move.
   * say: what Pip says meanwhile (no button). Resolves with the move's record.
   */
  async ask({ moves = null, any = false, say = null, wrong = 'Not that one: try the move Pip asked for.', side = null } = {}) {
    this.check();
    this.step++;
    if (say) this.t.coach.note(say);
    const ctrl = this.ctrl;
    const turn = ctrl.match.turn;
    this.allowed = any ? null : moves;
    this.wrong = wrong;
    ctrl.humanSide = side ?? turn;
    ctrl.seats[turn] = 'you';
    const rec = await new Promise((resolve, reject) => {
      this.waiting = { resolve, reject };
      ctrl.nextTurn();
    });
    ctrl.seats[turn] = 'script';
    ctrl.refreshActions?.();
    this.waiting = null;
    this.allowed = null;
    await this.settle();
    return rec;
  }

  gate(move) {
    if (!this.allowed) return true;
    if (this.allowed.includes(move.id)) return true;
    return this.wrong;
  }

  onMove(rec, by) {
    if (by === 'you' && this.waiting) this.waiting.resolve(rec);
  }

  /** A scripted move for the side to move */
  async bot(id, { pause = 450 } = {}) {
    this.check();
    await new Promise((r) => setTimeout(r, pause));
    this.check();
    await this.ctrl.scripted(id);
    await this.settle();
  }

  /** Plays several scripted moves in a row */
  async play(ids) { for (const id of ids) await this.bot(id, { pause: 200 }); }

  /** Stops here if the lesson was left; with fn, also checks the match (a lesson's own assertion) */
  check(fn) {
    if (this.t.current !== this) throw new Stopped();
    if (typeof fn === 'function' && !fn(this.match)) throw new Error(`lesson ${this.id}: check failed at step ${this.step}`);
  }
}

export function createTutorial({ def, ctrl, ui, stage, saves }) {
  let tracks = null;
  const load = async () => (tracks ??= (await def.lessons()).TRACKS);
  const t = {
    def, ctrl, ui, stage, saves, current: null,
    coach: new Coach({ stage, avoid: () => avoidRects(ctrl, stage) }),
    async list() {
      const all = await load();
      return all.map((tr) => ({ id: tr.id, title: tr.title, lessons: tr.lessons.map((l) => ({ id: l.id, title: l.title })) }));
    },
    async openMenu() {
      const all = await load();
      ui.showLearn(all, saves.loadLessons(), (track, lesson) => t.run(track, lesson));
    },
    async run(track, def0) {
      const all = await load();
      t.stop();
      const lesson = new Lesson(t, def0, track);
      t.current = lesson;
      ui.closeAll();
      ui.showHud(true);
      try {
        await def0.run(lesson);
        lesson.check();
        lesson.done = true;
        lesson.unmark();
        const done = saves.loadLessons();
        done[def0.id] = Date.now();
        saves.saveLessons(done);
        ctrl.audio.jingle(true);
        const flat = all.flatMap((tr) => tr.lessons.map((l) => [tr, l]));
        const k = flat.findIndex(([, l]) => l === def0);
        const next = flat[k + 1];
        const lastOfTrack = !next || next[0] !== track;
        const buttons = [['Lessons', false]];
        if (lastOfTrack && track.practice) buttons.push(['Practice game', !next]);
        if (next) buttons.push([`Next: ${next[1].title}`, true]);
        const i = await t.coach.say(lastOfTrack ? `Lesson done, and that’s the end of “${track.title}”!` : `Lesson done! Next: ${next[1].title}.`, { buttons });
        if (t.current !== lesson) return;
        t.stop();
        const pick = buttons[i]?.[0] ?? 'Lessons';
        if (pick.startsWith('Next')) return t.run(next[0], next[1]);
        if (pick === 'Practice game') { ui.emit('practice', track.practice); return; }
        ctrl.showTitle?.();
        t.openMenu();
      } catch (e) {
        if (!(e instanceof Stopped)) {
          console.error(e);
          ui.toast('That lesson hit a snag. Sorry!');
        }
        if (t.current === lesson) { t.stop(); ctrl.showTitle?.(); t.openMenu(); }
      }
    },
    async pause() {
      const lesson = t.current;
      if (!lesson) return;
      const yes = await ui.confirm('Leave this lesson?', 'Leave');
      if (yes && t.current === lesson) { t.stop(); ctrl.showTitle?.(); t.openMenu(); }
    },
    stop() {
      const lesson = t.current;
      t.current = null;
      if (!lesson) return;
      lesson.waiting?.reject(new Stopped());
      t.coach.hide();
      ctrl.lesson = null;
      ctrl.token++;
      ctrl.input?.clear();
      lesson.glowPoints = null; lesson.arrows = null;
      ctrl.updateHighlights();
    }
  };
  return t;
}

/** What Pip keeps clear of: glowing points and the selected piece's targets (key, weight 4), the plates and buttons */
export function avoidRects(ctrl, stage) {
  const out = [];
  const px = Math.max(24, stage.pxPerUnit() * (ctrl.view.board?.cell ?? 1) * 0.6);
  const sel = ctrl.input?.highlights?.() ?? {};
  const key = [...(ctrl.lesson?.glow ?? []), ...(sel.targets?.quiet ?? []), ...(sel.targets?.captures ?? []), ...(sel.selected ?? []), ...(ctrl.lesson?.arrows?.flat() ?? [])];
  for (const p of key) {
    const s = ctrl.view.screenOf(p, 0.1);
    out.push({ left: s.x - px, top: s.y - px, right: s.x + px, bottom: s.y + px, weight: 4 });
  }
  // the whole board, lightly: Pip takes empty space over the board when there is some
  const ext = ctrl.view.board?.extent;
  if (ext && stage.toScreen) {
    const corners = [[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([sx, sz]) => stage.toScreen(sx * ext.hx, 0, sz * ext.hz));
    const xs = corners.map((c) => c.x), ys = corners.map((c) => c.y);
    out.push({ left: Math.min(...xs), top: Math.min(...ys), right: Math.max(...xs), bottom: Math.max(...ys), weight: 1 });
  }
  for (const id of ['p-top', 'p-bottom', 'btn-menu', 'hud-actions-top', 'hud-actions', 'game-actions']) {
    const el = document.getElementById(id);
    if (!el || el.hidden) continue;
    const r = el.getBoundingClientRect();
    if (r.width) out.push({ left: r.left, top: r.top, right: r.right, bottom: r.bottom, weight: 3 });
  }
  return out;
}
