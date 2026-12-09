// The controller (from Sky Arena Chess's): it drives turns from the rules and asks each seat for a move. A seat is
//   'you'     pointer and keyboard input (input.js)
//   'bot'     the game's bot worker
//   'room'    the move arrives as an op from the room's table (net/)
//   'script'  a lesson plays the move (tutorial/engine.js)
// so the three play modes (vs bot, a friend on this screen, online) and the lessons are one code path. The rules, the view and the
// bot are the game's (`def`, see API.md); everything else here is shared: undo, checkpoints and the rewind, hints, the adaptive
// bot's director, the plates, game over, and following a room.
import { Match, rewindPath } from './match.js';
import { Director, gameBaseElo, lopsided } from '../bots/director.js';
import { newPlayerModel, normalizeModel, updateAfterGame } from '../bots/skill.js';
import { clamp, MAX_ELO } from '../bots/strength.js';
import { globalUniforms } from '../render/materials.js';
import { randomSeed } from '../rng.js';
import { hintText } from '../bots/hint.js';
import { Clip } from '../anim/timeline.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const levelElo = (L) => clamp(350 + (L - 1) * 230, 300, MAX_ELO);

export class Controller {
  constructor({ def, stage, view, ui, bot, audio, settings, saves }) {
    this.def = def;
    this.stage = stage;
    this.view = view;
    this.ui = ui;
    this.bot = bot;
    this.audio = audio;
    this.settings = settings;
    this.saves = saves;
    this.player = normalizeModel(saves.loadPlayer() || newPlayerModel(def.skill?.start), def.skill?.start);
    this.match = new Match(def.rules, { options: def.options(settings), seed: randomSeed() });
    this.mode = 'bot';
    this.seats = ['you', 'bot'];
    this.humanSide = 0;
    this.director = Director.forPlayer(this.player, this.def.skill);
    this.lastBotElo = this.director.base;
    this.token = 0;
    this.phase = 'title'; // title | you | bot | script | animating | rewinding | over | remote | sent | between
    this.paused = false;
    this.preGrade = null;
    this.evalForBot = 0;
    this.swings = []; // [{ ply, loss }] for the result card's turning point
    this.rated = false;
    this.finale = null;
    this.events = [];
    this.room = null;
    this.sent = null;
    this.roomN = 0;
    this.nextN = 0;
    this.nextAt = 0;
    this.skipNoted = new Set();
    this.lesson = null; // the running lesson's hooks: { gate(move) → true | message, onMove(rec) }
    this.input = null; // set by attachInput
    this.hintMove = null;
    view.reset(this.match.state);
  }

  log(type, data = {}) {
    this.events.push({ t: Math.round(performance.now()), type, ...data });
    if (this.events.length > 500) this.events.shift();
  }

  // ------------------------------------------------------------------ who is where

  /** The side this screen plays: against the bot, yours; in local play, the side to move; in a room, your seat (-1 watching) */
  get mySeat() {
    if (this.room) return this.room.table.seatOf(this.room.me);
    if (this.mode === 'local') return this.match.turn;
    return this.humanSide;
  }
  /** The side nearest the screen: where the camera sits */
  get viewSide() {
    if (this.room) return Math.max(0, this.mySeat);
    if (this.mode === 'local') return this.tabletop || this.def.turnCamera === false ? 0 : this.match.turn;
    return this.humanSide;
  }
  get tabletop() {
    if (this.mode !== 'local') return false;
    const v = this.settings.view;
    return v === 'tabletop' || (v === 'auto' && this.stage.info.tablet);
  }
  get yourTurn() { return !this.match.over && this.seats[this.match.turn] === 'you' && (!this.room || this.match.turn === this.mySeat); }
  get canInteract() { return this.phase === 'you' && !this.paused && !this.ui.open && !this.stage.animator.busy; }
  get animSpeed() { return this.settings.animSpeed || 1; }
  get canUndo() {
    if (this.room || this.lesson || this.phase === 'rewinding' || this.phase === 'title') return false;
    return this.mode === 'local' ? this.match.ply > 0 : this.match.ids.some((_, i) => this.sideAt(i) === this.humanSide);
  }
  sideAt(ply) { return this.match.records[ply]?.side; }

  botElo() {
    if (this.settings.difficulty !== 'auto') return levelElo(+this.settings.difficulty);
    return this.director.moveElo(this.evalForBot);
  }

  request(extra = {}) {
    const m = this.match;
    return { options: m.options, seed: m.seed, moves: m.ids.slice(), ...extra };
  }

  // ------------------------------------------------------------------ game lifecycle

  /**
   * A new game. mode: 'bot' | 'local' | 'lesson'; side: your side against the bot (0, 1 or 'random').
   * options: the match options (the settings' rules, or a lesson's setup).
   */
  newGame({ mode = 'bot', side = 0, options = null, seed = randomSeed(), level = null, seats = null, variant = null } = {}) {
    if (this.room) return;
    // a variant (a game's own menu entry, e.g. Go's Capture Go): its options, kept for the rematch
    this.variant = variant;
    options ??= variant?.options ?? null;
    this.token++;
    this.bot.cancel();
    this.stage.animator.finishAll();
    this.finale = null;
    this.ui.closeAll();
    this.mode = mode;
    this.humanSide = side === 'random' ? (Math.random() < 0.5 ? 0 : 1) : side;
    this.seats = seats ?? (mode === 'local' ? ['you', 'you'] : this.humanSide === 0 ? ['you', 'bot'] : ['bot', 'you']);
    this.practiceLevel = level;
    // def.options may read who plays which side (Backgammon's score across games is kept by player)
    this.match = new Match(this.def.rules, { options: options ?? this.def.options(this.settings, { mode, side: this.humanSide }), seed });
    this.director = Director.forPlayer(this.player, this.def.skill);
    this.lastBotElo = this.director.base;
    this.rated = false;
    this.preGrade = null;
    this.evalForBot = 0;
    this.swings = [];
    this.hintMove = null;
    this.view.reset(this.match.state);
    this.placeCamera(true);
    this.ui.showHud(true);
    this.stage.refreshInsets();
    this.log('newGame', { mode, side: this.humanSide, seed });
    this.afterPositionChange();
    this.nextTurn();
  }

  /** Restores a checkpoint at once (no rewind): "Continue" */
  restore(snap) {
    if (this.room) return false;
    const match = this.saves.restore(snap);
    if (!match) { this.ui.toast('That save could not be read.'); return false; }
    this.token++;
    this.bot.cancel();
    this.stage.animator.finishAll();
    this.finale = null;
    this.ui.closeAll();
    this.match = match;
    this.mode = snap.mode === 'local' ? 'local' : 'bot';
    this.humanSide = snap.side === 1 ? 1 : 0;
    // the save's own kind of game (def.menuItems, def.resultExtra), so Play again and Switch sides start another of it
    this.variant = snap.variant && typeof snap.variant === 'object' ? snap.variant : null;
    this.seats = this.mode === 'local' ? ['you', 'you'] : this.humanSide === 0 ? ['you', 'bot'] : ['bot', 'you'];
    this.director = snap.director ? Director.fromJSON(snap.director, gameBaseElo(this.player), this.def.skill) : Director.forPlayer(this.player, this.def.skill);
    this.rated = match.over;
    this.preGrade = null;
    this.replayView();
    this.placeCamera(true);
    this.ui.showHud(true);
    this.stage.refreshInsets();
    this.afterPositionChange();
    if (match.over) this.showGameOver(false);
    else this.nextTurn();
    return true;
  }

  /** The view's bookkeeping afresh, by replaying the match from its start (captured pieces included, for the rewind) */
  replayView() {
    const m = this.match;
    const start = new Match(this.def.rules, { options: m.options, seed: m.seed });
    this.view.reset(start.state);
    for (const id of m.ids) {
      const rec = start.play(id);
      this.view.forward(rec, { silent: true })?.dispose?.();
    }
    this.view.settle(m.state);
  }

  placeCamera(instant = false) {
    const tt = this.tabletop;
    this.stage.rig.setTabletop(tt);
    this.ui.setTabletop(tt);
    this.view.setOrientation?.(this.viewSide, { tabletop: tt });
    this.stage.rig.setSide(this.viewSide, instant);
    if (instant) this.stage.rig.resetView();
  }

  /** The game's own buttons (def.actions), for the position and whose turn it is */
  refreshActions() {
    this.ui.setActions(this.def.actions?.(this.match, this) ?? []);
  }

  nextTurn() {
    this.refreshActions();
    if (this.match.over) { this.onGameOver(); return; }
    const seat = this.room ? (this.match.turn === this.mySeat ? 'you' : 'room') : this.seats[this.match.turn];
    if (this.room) {
      if (seat === 'you' && !this.sent) this.startYourTurn();
      else if (this.sent) { this.phase = 'sent'; this.roomHud(); }
      else this.waitForMove();
      return;
    }
    const auto = this.def.auto?.(this.match, this);
    if (auto) { this.play(auto, { by: 'auto' }); return; }
    if (seat === 'you') this.startYourTurn();
    else if (seat === 'bot') this.botTurn();
    else { this.phase = 'script'; this.plates(); this.lesson?.onTurn?.(); }
  }

  startYourTurn() {
    this.phase = 'you';
    if (this.mode === 'local') this.placeCamera(false);
    this.plates();
    this.input?.refresh();
    this.updateHighlights();
    this.lesson?.onTurn?.();
    if (this.room || this.mode !== 'bot') return;
    // analyse the position while you think, to grade your move
    const token = this.token;
    // score every move while you think (one search: brains' 'grade'), so your move's loss is known the moment you make it
    this.preGrade = null;
    this.prePromise = this.bot.grade(this.request({ maxNodes: 20000 }))
      .then((r) => { if (token === this.token) { this.preGrade = r; this.evalForBot = -r.best; } })
      .catch(() => {});
  }

  // ------------------------------------------------------------------ moves

  /** A move from this screen's player (input.js); in a lesson, the lesson may refuse it with a message */
  submit(id) {
    if (!this.canInteract && this.phase !== 'you') return false;
    const move = this.match.find(id);
    if (!move) return false;
    if (this.lesson?.gate) {
      const ok = this.lesson.gate(move, this.match);
      if (ok !== true) { this.input?.reject(typeof ok === 'string' ? ok : null); return false; }
    }
    this.hintMove = null;
    if (this.room) { this.sendMove(id); return true; }
    this.play(id, { by: 'you' });
    return true;
  }

  /** A lesson's scripted move */
  scripted(id) { return this.play(id, { by: 'script' }); }

  async play(id, { by = 'you' } = {}) {
    const token = this.token;
    const side = this.match.turn;
    const rec = this.match.play(id);
    this.log('move', { by, id, side });
    const anim = this.animate(rec);
    this.afterPositionChange(rec);
    this.lesson?.onMove?.(rec, by);
    if (by === 'you' && this.mode === 'bot' && !this.match.over) {
      // grade the move from the scores found while you thought (waiting for them if you were quick), for the director and the result card
      const prePromise = this.prePromise;
      this.gradePromise = Promise.resolve(prePromise).then(() => {
        const g = this.preGrade;
        if (token !== this.token || !g || g.ply !== rec.ply || g.scores[id] === undefined) return;
        const chosen = g.scores[id], loss = Math.max(0, g.best - chosen);
        this.evalForBot = -chosen;
        if (rec.ply > 6) this.director.observeLoss(loss, { before: g.best, forced: g.choices < 2, lopsided: lopsided(this.player.history) });
        this.swings.push({ ply: rec.ply, loss, side });
      }).catch(() => {});
    }
    this.phase = 'animating';
    this.plates();
    await anim.blocking;
    if (token !== this.token) return rec;
    this.nextTurn();
    return rec;
  }

  async botTurn() {
    const token = this.token;
    this.phase = 'bot';
    this.plates();
    const started = performance.now();
    try {
      await Promise.race([this.gradePromise, sleep(1500)]);
      if (token !== this.token) return;
      if (this.settings.difficulty === 'auto' && !this.practiceLevel && this.director.shouldResign(this.evalForBot) && this.match.ply > 30) {
        await this.whenUnpaused(token);
        if (token !== this.token) return;
        this.match.resign(this.match.turn);
        this.log('botResign');
        this.afterPositionChange();
        this.onGameOver();
        return;
      }
      const elo = this.practiceLevel ? levelElo(this.practiceLevel) : this.botElo();
      this.lastBotElo = elo;
      const res = await this.bot.choose(this.request({ elo }));
      if (token !== this.token) return;
      const minThink = (res.book ? 400 : 600) + Math.random() * 900;
      const elapsed = performance.now() - started;
      if (elapsed < minThink) await sleep((minThink - elapsed) / Math.min(3, this.animSpeed));
      await this.whenUnpaused(token);
      if (token !== this.token || !res.id) return;
      this.log('bot', { id: res.id, elo, score: res.score, book: res.book, oversight: !!res.oversight });
      if (typeof res.score === 'number') this.evalForBot = res.score;
      await this.play(res.id, { by: 'bot' });
    } catch (e) {
      if (e?.cancelled || token !== this.token) return;
      console.error('bot failed', e);
      this.ui.toast('The bot stumbled: trying again…');
      await sleep(500);
      if (token === this.token) this.botTurn();
    }
  }

  whenUnpaused(token) {
    if (!this.paused) return Promise.resolve();
    return new Promise((resolve) => {
      const check = () => { if (!this.paused || token !== this.token) resolve(); else setTimeout(check, 100); };
      check();
    });
  }

  // ------------------------------------------------------------------ animation, plates, highlights

  animate(rec, { speed = this.animSpeed, quick = false } = {}) {
    // a move with nothing to show (a pass, a toggle in Go's count) may have no clip: an empty one keeps the flow the same
    const clip = this.view.forward(rec, { audio: this.audio, key: `${this.match.seed}:${rec.ply}` }) ?? new Clip({ name: 'still', duration: 0, apply: () => {} });
    const handle = this.stage.animator.play(clip, { speed: quick ? speed * 2.5 : speed });
    handle.done.then(() => { if (!this.stage.animator.active) this.view.settle(this.match.state); });
    handle.blocking.then(() => this.updateHighlights());
    return handle;
  }

  afterPositionChange(rec) {
    this.view.sideToMove = this.match.turn;
    this.input?.refresh();
    this.plates();
    this.ui.setButtons({
      save: !this.room && !this.lesson && this.match.ply > 0 && this.phase !== 'rewinding',
      undo: this.canUndo,
      hint: !this.room && this.settings.hints && !this.lesson,
      room: !!this.room
    });
    const alert = rec && this.def.alert?.(this.match, rec);
    if (alert) setTimeout(() => { this.audio.check?.(); this.ui.banner(alert, 1100); }, 350 / this.animSpeed);
    this.updateHighlights();
    this.refreshActions();
    if (this.room) this.roomHud();
    else if (this.match.ply > 0 && !this.lesson && this.mode !== 'lesson') this.saves.saveAutosave(this.snap('Autosave'));
  }

  names() {
    const d = this.def;
    if (this.room) return null;
    if (this.mode === 'local' || this.mode === 'lesson') return d.sideNames.slice();
    const level = this.practiceLevel ? `level ${this.practiceLevel}` : this.settings.difficulty === 'auto' ? 'adaptive' : `level ${this.settings.difficulty}`;
    return this.humanSide === 0 ? ['You', `Bot · ${level}`] : [`Bot · ${level}`, 'You'];
  }

  plates() {
    if (this.room) { this.roomHud(); return; }
    const m = this.match;
    const over = m.over;
    const statuses = [0, 1].map((s) => {
      if (over) return m.result.winner === s ? 'Winner' : m.result.winner === null ? 'Draw' : '';
      if (m.turn !== s) return 'Waiting';
      if (this.seats[s] === 'bot') return 'Thinking';
      return this.mode === 'bot' ? 'Your move' : 'To move';
    });
    this.ui.setPlates({
      bottom: this.viewSide, names: this.names(), statuses, active: over ? null : m.turn,
      thinking: this.phase === 'bot' ? m.turn : -1, caps: this.def.caps?.(m) ?? ['', '']
    });
  }

  updateHighlights() {
    const sel = this.input?.highlights?.() ?? {};
    this.view.highlight({
      last: this.match.last, selected: sel.selected ?? null, targets: this.settings.showMoves ? sel.targets ?? null : null,
      must: sel.must ?? null, cursor: sel.cursor ?? null, ghost: sel.ghost ?? null, hint: this.hintMove,
      glow: this.lesson?.glow ?? null, arrows: this.lesson?.arrows ?? null, busy: this.stage.animator.busy, match: this.match,
      settings: this.settings // a view may follow a game setting (Xiangqi's piece labels); every settings change ends here
    });
  }

  // ------------------------------------------------------------------ hints and why

  async hint() {
    if (!this.canInteract || this.room) return;
    this.ui.toast('Thinking about a hint…', 1200);
    try {
      const r = await this.bot.hint(this.request());
      const move = r.best && this.match.find(r.best);
      if (!move) return;
      this.hintMove = move;
      this.updateHighlights();
      this.ui.toast(`💡 ${hintText(this.def, this.match, move)}`, 4000);
      this.log('hint', { id: move.id });
    } catch { /* cancelled */ }
  }

  /** The game's turning point, for the result card: your costliest move, explained */
  turningPoint() {
    const mine = this.swings.filter((s) => s.side === this.humanSide && s.loss > 120).sort((a, b) => b.loss - a.loss)[0];
    if (!mine || !this.def.explain) return null;
    const m = new Match(this.def.rules, { options: this.match.options, seed: this.match.seed, moves: this.match.ids.slice(0, mine.ply) });
    const rec = m.play(this.match.ids[mine.ply]);
    const reply = this.match.ids[mine.ply + 1] ? m.play(this.match.ids[mine.ply + 1]) : null;
    return this.def.explain(m, rec, reply);
  }

  // ------------------------------------------------------------------ game over

  onGameOver() {
    if (this.phase === 'over') return;
    this.phase = 'over';
    this.plates();
    this.lesson?.onOver?.(this.match.result);
    if (this.lesson) return;
    const clip = this.view.finale?.(this.match, { audio: this.audio });
    if (clip) {
      this.finale = clip;
      const h = this.stage.animator.play(clip, { speed: Math.min(2, this.animSpeed) });
      h.blocking.then(() => this.showGameOver(true));
      return;
    }
    setTimeout(() => this.showGameOver(true), 500);
  }

  showGameOver(rate) {
    if (this.room) { this.showRoomGameOver(); return; }
    const r = this.match.result;
    const d = this.def;
    const reason = d.resultText?.[r.reason] ?? r.reason;
    const stats = this.saves.loadStats();
    let title, score = null, rating = null;
    if (this.mode === 'bot') {
      score = r.winner === null ? 0.5 : r.winner === this.humanSide ? 1 : 0;
      title = score === 1 ? 'You win!' : score === 0 ? 'The bot wins' : 'Draw';
      if (rate && !this.rated) {
        this.rated = true;
        const before = this.player.rating;
        if (this.settings.difficulty === 'auto' && !this.practiceLevel) {
          this.player = updateAfterGame(this.player, {
            aiElo: this.director.base, score, acpl: this.director.acpl(), samples: this.director.losses.length, accuracy: this.director.meanAccuracy(),
            skill: this.def.skill
          });
          this.saves.savePlayer(this.player);
          rating = { before, after: this.player.rating, next: Math.round(gameBaseElo(this.player)) };
        }
        stats.games++;
        if (score === 1) stats.wins++; else if (score === 0) stats.losses++; else stats.draws++;
        this.saves.saveStats(stats);
      }
      this.audio.jingle(score >= 0.5);
    } else {
      title = r.winner === null ? 'Draw' : `${d.sideNames[r.winner]} wins`;
      this.audio.jingle(true);
    }
    this.log('gameOver', { reason: r.reason, winner: r.winner });
    this.saves.clearAutosave();
    const who = r.winner === null ? '' : this.mode === 'bot' ? (r.winner === this.humanSide ? 'You won, ' : 'The bot won, ') : `${d.sideNames[r.winner]} won, `;
    this.ui.showGameOver({
      title, reason: `${who}${reason}`.replace(/^./, (c) => c.toUpperCase()), win: score === 1 || this.mode !== 'bot', mode: this.mode,
      glyph: r.winner === null ? '½' : d.sideIcons?.[r.winner] ?? '', rating, why: this.mode === 'bot' && score !== 1 ? this.turningPoint() : null,
      extra: d.resultExtra?.(this, { score }) ?? null
    });
  }

  resign() {
    if (this.room) {
      if (!this.match.over && this.mySeat !== -1) this.room.submit({ t: 'resign', n: this.room.table.n });
      this.ui.closeAll();
      return;
    }
    if (this.match.over || this.phase === 'rewinding') return;
    this.token++;
    this.bot.cancel();
    this.match.resign(this.mode === 'local' ? this.match.turn : this.humanSide);
    this.ui.closeAll();
    this.paused = false;
    this.stage.animator.timeScale = 1;
    this.afterPositionChange();
    this.onGameOver();
  }

  // ------------------------------------------------------------------ pause

  pause() {
    if (this.phase === 'title' || this.paused) return;
    if (this.room) { this.roomMenu(); return; }
    if (this.lesson) { this.lesson.onPause?.(); return; }
    this.paused = true;
    this.stage.animator.timeScale = 0;
    this.input?.clear();
    const elo = Math.round(this.practiceLevel ? levelElo(this.practiceLevel) : this.settings.difficulty === 'auto' ? this.lastBotElo : levelElo(+this.settings.difficulty));
    this.ui.showPause({
      note: this.mode === 'bot' ? `Bot level ≈ ${elo} · your level ≈ ${this.player.rating}` : 'A friend on this screen',
      canSave: this.match.ply > 0 && this.phase !== 'rewinding', canResign: !this.match.over && this.phase !== 'rewinding',
      canUndo: this.canUndo, mode: this.mode
    });
  }

  resume() {
    this.paused = false;
    this.stage.animator.timeScale = 1;
    this.ui.close('pause');
  }

  // ------------------------------------------------------------------ checkpoints, undo and the rewind

  snap(label) {
    return this.saves.snapshot(this.match, { label, mode: this.mode, side: this.humanSide, director: this.director.toJSON(), variant: this.variant });
  }

  openSave() {
    if (this.room || this.lesson) return;
    if (this.match.ply === 0 || this.phase === 'rewinding') { this.ui.toast('Make a move first.'); return; }
    this.ui.showSlots('save', this.saves.loadSlots(), async (i, existing) => {
      if (existing && !(await this.ui.confirm(`Overwrite slot ${i + 1}?`, 'Overwrite'))) return;
      const snap = this.snap(this.def.label?.(this.match) ?? `Move ${this.match.ply}`);
      this.ui.close('slots');
      snap.thumb = this.stage.thumbnail();
      if (this.saves.saveSlot(i, snap)) { this.ui.toast(`Saved to slot ${i + 1}`); this.log('save', { slot: i }); }
      else this.ui.toast('Could not save (storage full or blocked).');
    }, (s) => this.describeSnap(s));
  }

  describeSnap(s) {
    if (s.mode === 'local') return 'a friend on this screen';
    return `you play ${this.def.sideNames[s.side === 1 ? 1 : 0]}`;
  }

  openLoad() {
    if (this.room) return;
    const slots = this.saves.loadSlots();
    if (!slots.some(Boolean)) { this.ui.toast('No checkpoints saved yet.'); return; }
    this.ui.showSlots('load', slots, (i, snap) => {
      if (!snap) return;
      this.ui.closeAll();
      if (this.phase === 'title' || this.lesson) { this.lesson?.stop?.(); this.restore(snap); return; }
      this.resume();
      this.rewindTo(this.saves.restore(snap), snap);
    }, (s) => this.describeSnap(s));
  }

  /** Takes back your last move (and the bot's reply), with the reverse clips at speed */
  async undo() {
    if (!this.canUndo) return;
    let back = 1;
    if (this.mode === 'bot') {
      // back to the last position where it was your move
      const ids = this.match.ids;
      let k = ids.length - 1;
      while (k >= 0 && this.sideAt(k) !== this.humanSide) k--;
      if (k < 0) return;
      back = ids.length - k;
    }
    const target = new Match(this.def.rules, { options: this.match.options, seed: this.match.seed, moves: this.match.ids.slice(0, this.match.ids.length - back) });
    this.resume();
    this.ui.closeAll();
    this.log('undo', { back });
    await this.rewindTo(target, null, { quick: true });
  }

  /**
   * Rewinds time to a match state: plays moves backwards (shards fly back and fuse), then fast-forwards along the target's own line
   * if it went another way. `snap` (a checkpoint) brings its seats and director with it.
   */
  async rewindTo(target, snap = null, { quick = false } = {}) {
    if (!target) { this.ui.toast('That checkpoint could not be read.'); return; }
    const token = ++this.token;
    this.bot.cancel();
    this.input?.clear();
    this.ui.closeAll();
    this.stage.animator.finishAll();
    this.phase = 'rewinding';
    this.ui.setButtons({ save: false, undo: false, hint: false });
    // a save from another game (other options: a board size, a variant; or another seed: the dice) can't be replayed on this match:
    // the rewind goes all the way back, then starts the save's own game and plays its moves
    const same = target.seed === this.match.seed && JSON.stringify(target.options) === JSON.stringify(this.match.options);
    const path = same ? rewindPath(this.match.ids, target.ids) : { common: 0, back: this.match.ids.length, forward: target.ids.slice() };
    const stage = this.stage;
    const steps = path.back + path.forward.length + (this.finale ? 1 : 0);
    const budget = quick ? 1.6 : 6.5;
    const speed = Math.max(quick ? 2.5 : 1.25, Math.min(10, (steps * 1.1) / budget)) * Math.max(1, this.animSpeed * 0.8);
    stage.frozen = true;
    if (!quick) {
      this.ui.setRewinding(true);
      this.audio.rewind(Math.min(budget, (steps * 1.1) / speed + 0.6));
      for (let i = 0; i <= 10; i++) { globalUniforms.uTimeWarp.value = i / 10; await sleep(25); }
    }
    if (token !== this.token) return;
    if (this.finale) {
      const h = stage.animator.play(this.finale.again?.() ?? this.finale, { reverse: true, speed: speed * 1.4, speedFn: (t, c) => (t > c.blocking ? 3 : 1) });
      await h.done;
      this.finale = null;
    }
    for (let i = 0; i < path.back; i++) {
      if (token !== this.token) return;
      const clip = this.view.again({ audio: null, key: `${this.match.seed}:${this.match.ply - 1}` });
      if (clip) {
        if (clip.prepared && !clip.ready?.()) await Promise.race([clip.prepared, sleep(1500)]);
        const h = stage.animator.play(clip, { reverse: true, speed, speedFn: (t, c) => (t > c.blocking ? 3.2 : 1) });
        await h.done;
      }
      this.view.backward();
      this.match.undo();
      this.view.settle(this.match.state);
      this.view.sideToMove = this.match.turn;
      this.plates();
    }
    if (token !== this.token) return;
    if (!same) {
      this.match = new Match(this.def.rules, { options: target.options, seed: target.seed });
      this.view.reset(this.match.state);
      this.view.sideToMove = this.match.turn;
      this.stage.refreshInsets();
      this.plates();
    }
    for (const id of path.forward) {
      if (token !== this.token) return;
      const rec = this.match.play(id);
      const h = this.animate(rec, { speed: speed * 1.2 });
      this.plates();
      await h.blocking;
    }
    stage.animator.finishAll();
    if (target.ended) this.match.ended = target.ended;
    this.view.settle(this.match.state);
    if (snap) {
      this.mode = snap.mode === 'local' ? 'local' : 'bot';
      this.humanSide = snap.side === 1 ? 1 : 0;
      this.variant = snap.variant && typeof snap.variant === 'object' ? snap.variant : null;
      this.seats = this.mode === 'local' ? ['you', 'you'] : this.humanSide === 0 ? ['you', 'bot'] : ['bot', 'you'];
      this.director = snap.director ? Director.fromJSON(snap.director, gameBaseElo(this.player), this.def.skill) : this.director;
      this.rated = false;
    }
    this.preGrade = null;
    this.placeCamera(false);
    if (!quick) for (let i = 10; i >= 0; i--) { globalUniforms.uTimeWarp.value = i / 10; await sleep(30); }
    globalUniforms.uTimeWarp.value = 0;
    stage.frozen = false;
    this.ui.setRewinding(false);
    if (!quick) this.ui.toast('Time rewound to the checkpoint');
    this.phase = 'animating';
    this.afterPositionChange();
    if (token !== this.token) return;
    this.nextTurn();
  }

  // ------------------------------------------------------------------ a room (chess's, for any game's table)

  /** Into a room: `room` is net/company.js's handle (table, me, submit, presence, timers, absentFor…) */
  enterRoom(room) {
    this.lesson?.stop?.();
    this.room = room;
    this.mode = 'room';
    // either seat is this screen's when its player sits there: yourTurn also checks mySeat in a room
    this.seats = ['you', 'you'];
    this.paused = false;
    this.stage.animator.timeScale = 1;
    this.adoptTable();
  }

  leaveRoom() {
    if (!this.room) return;
    this.room = null;
    this.sent = null;
    clearTimeout(this.sentTimer);
    clearTimeout(this.nextTimer);
    this.nextN = 0;
    this.ui.setRoomNote(null);
    this.token++;
    this.stage.animator.finishAll();
    this.finale = null;
    this.ui.closeAll();
    this.mode = 'bot';
    this.humanSide = 0;
    this.seats = ['you', 'bot'];
    this.match = new Match(this.def.rules, { options: this.def.options(this.settings), seed: randomSeed() });
    this.view.reset(this.match.state);
    this.placeCamera(true);
    this.input?.clear();
    this.phase = 'title';
    this.onLeftRoom?.();
  }

  adoptTable() {
    const t = this.room.table;
    this.token++;
    this.bot.cancel();
    this.stage.animator.finishAll();
    this.finale = null;
    this.ui.closeAll();
    this.input?.clear();
    this.sent = null;
    clearTimeout(this.sentTimer);
    this.skipNoted = new Set();
    this.roomN = t.n;
    this.match = t.copy();
    this.humanSide = Math.max(0, this.mySeat);
    this.replayView();
    this.placeCamera(true);
    this.ui.showHud(true);
    this.stage.refreshInsets();
    this.phase = 'between';
    this.afterPositionChange();
    this.log('table', { n: t.n, ply: t.moves.length });
    if (this.match.over) { this.phase = 'over'; this.roomHud(); } else this.nextTurn();
  }

  askToPlay() {
    const t = this.room.table;
    return this.ui.askToPlay({ players: t.names.filter(Boolean), line: t.line.map((e) => e.name) });
  }

  scheduleNext() {
    const t = this.room?.table;
    if (!t || !t.over || !t.moves.length || !t.line.length) return;
    if (this.nextN === t.n) return;
    const n = t.n;
    this.nextN = n;
    this.nextAt = Date.now() + this.room.timers.next;
    clearTimeout(this.nextTimer);
    this.nextTimer = setTimeout(() => {
      const t2 = this.room?.table;
      if (!t2 || t2.n !== n || !t2.line.length) return;
      if (this.mySeat !== -1 || t2.placeOf(this.room.me) === 0) this.room.submit({ t: 'new', n });
    }, this.room.timers.next);
  }

  skippable(c) {
    const t = this.room?.table;
    const pid = t?.seats[c];
    if (!pid || !t.line.length || pid === this.room.me) return false;
    if (this.mySeat !== (c ^ 1) && t.placeOf(this.room.me) !== 0) return false;
    const begun = t.moves.length > 0 && !t.over;
    return this.room.absentFor(pid) >= (begun ? this.room.timers.replace : this.room.timers.skip);
  }

  roomTick() {
    if (!this.room) return;
    // the game's own page work in a room (Backgammon's dice: its head logged, its answer to a roll)
    this.def.roomTick?.(this);
    const t = this.room.table;
    for (const c of [0, 1]) {
      const key = `${t.n}:${t.seats[c]}`;
      if (!this.skippable(c) || this.skipNoted.has(key)) continue;
      this.skipNoted.add(key);
      this.ui.toast(`${t.names[c]} is not here. You can skip them from ☰`, 5000);
    }
    this.roomHud();
  }

  /** The table changed: catch up with it a move at a time, animated, or all at once when it isn't a move or two further along */
  follow() {
    if (!this.room) return;
    const t = this.room.table;
    if (this.phase === 'animating') return;
    const mine = this.match.ids;
    const same = this.roomN === t.n && mine.length <= t.moves.length && mine.every((u, i) => u === t.moves[i]);
    const seat = this.mySeat;
    // somebody sat down or got up: which side this screen plays may have changed
    if (!same || (seat !== -1 && seat !== this.humanSide)) { this.adoptTable(); return; }
    if (mine.length < t.moves.length) {
      const rec = this.match.play(t.moves[mine.length]);
      if (this.sent && this.sent.ply <= rec.ply) { this.sent = null; clearTimeout(this.sentTimer); }
      this.input?.clear();
      const token = this.token;
      const anim = this.animate(rec);
      this.afterPositionChange(rec);
      this.phase = 'animating';
      anim.blocking.then(() => {
        if (token !== this.token) return;
        this.phase = 'between';
        this.follow();
      });
      return;
    }
    if (t.ended && !this.match.over) {
      this.match.decide(t.ended);
      this.input?.clear();
      this.afterPositionChange();
    }
    if (this.match.over) {
      if (this.phase !== 'over') this.onGameOver();
      this.roomHud();
      return;
    }
    if (this.phase !== 'you') this.nextTurn();
    else this.roomHud();
  }

  waitForMove() {
    this.phase = 'remote';
    this.roomHud();
  }

  sendMove(id) {
    const t = this.room.table;
    const sent = { n: t.n, ply: this.match.ply, m: id };
    if (!this.room.submit({ t: 'move', ...sent })) {
      this.ui.toast('Not connected: the move was not sent. Try again in a moment.');
      return;
    }
    this.sent = sent;
    this.phase = 'sent';
    this.input?.clear();
    this.log('sent', sent);
    this.roomHud();
    clearTimeout(this.sentTimer);
    let tries = 1;
    const again = () => {
      if (this.sent !== sent || !this.room) return;
      if (tries < 4 && this.room.submit({ t: 'move', ...sent })) {
        tries++;
        this.log('resent', sent);
        this.sentTimer = setTimeout(again, 4000);
        return;
      }
      this.sent = null;
      if (this.phase === 'sent') {
        this.ui.toast('The move did not reach the room: play it again.');
        this.nextTurn();
      }
    };
    this.sentTimer = setTimeout(again, 4000);
  }

  roomHud() {
    if (!this.room) return;
    const t = this.room.table;
    const seat = this.mySeat;
    const bottom = seat === -1 ? 0 : seat;
    const d = this.def;
    const names = [0, 1].map((c) => (t.seats[c] ? `${t.names[c]}${c === seat ? ' (you)' : ''}` : `${d.sideNames[c]}: empty seat`));
    const status = (c) => {
      if (this.match.over) return this.match.result.winner === c ? 'Winner' : 'Game over';
      if (!t.seats[c]) return 'Waiting for a player';
      const here = this.room.presence(t.seats[c]);
      const away = here === 'away' ? ' · away' : here === 'lost' ? ' · connection lost' : here === null ? ' · not here' : '';
      if (c === seat && this.phase === 'sent') return 'Sending…';
      if (t.offer && t.offer.ply === t.moves.length && t.offer.by === c) return (c === seat ? 'Draw offered' : 'Offers a draw') + away;
      return (this.match.turn === c ? (c === seat ? 'Your move' : 'To move') : 'Waiting') + away;
    };
    this.ui.setPlates({ bottom, names, statuses: [status(0), status(1)], active: this.match.over ? null : this.match.turn, caps: d.caps?.(this.match) ?? ['', ''] });
    const place = t.placeOf(this.room.me);
    const next = t.line.length ? `Next: ${t.line[0].name}${t.line.length > 1 ? ` +${t.line.length - 1}` : ''}` : '';
    this.ui.setRoomNote(seat !== -1 ? next || null : place === 0 ? 'Watching · you play next' : place > 0 ? `Watching · #${place + 1} in line` : `Watching${next ? ' · ' + next : ''}`);
    this.scheduleNext();
  }

  showRoomGameOver() {
    const t = this.room.table;
    const r = this.match.result;
    const seat = this.mySeat;
    const d = this.def;
    const who = (c) => t.names[c] || d.sideNames[c];
    const reason = d.resultText?.[r.reason] ?? r.reason;
    const title = r.winner === null ? 'Draw' : r.winner === seat ? 'You win!' : `${who(r.winner)} wins`;
    const said = r.winner === null ? reason : `${r.winner === seat ? 'You won' : `${who(r.winner)} won`}, ${reason}`;
    this.log('gameOver', { reason: r.reason, winner: r.winner });
    if (seat !== -1) this.audio.jingle(r.winner === null || r.winner === seat);
    const canStart = seat !== -1 || t.placeOf(this.room.me) === 0;
    let next = null;
    if (t.line.length && t.moves.length) {
      this.scheduleNext();
      const out = t.leaving();
      const comer = t.line[0];
      const vs = out === -1 ? `${who(0)} vs ${who(1)}` : `${who(out ^ 1)} vs ${comer.name}`;
      const goes = out === -1 ? '' : out === seat ? ' You go to the back of the line.' : ` ${who(out)} goes to the back of the line.`;
      next = {
        text: `Next game: ${vs}.${goes}`, startsAt: this.nextAt,
        onStart: canStart ? () => this.room?.submit({ t: 'new', n: t.n }) : null,
        onWatch: out !== -1 && out === seat ? () => this.room?.submit({ t: 'stand' }) : null
      };
    }
    this.ui.showRoomGameOver({
      title, reason: said, win: r.winner === seat, glyph: r.winner === null ? '½' : d.sideIcons?.[r.winner] ?? '',
      onRematch: next || seat === -1 ? null : () => this.room?.submit({ t: 'new', n: t.n }), next
    });
  }

  roomMenu() {
    const t = this.room.table;
    const seat = this.mySeat;
    const playing = seat !== -1 && !this.match.over;
    const free = t.seats.indexOf(null);
    const standing = t.offer && t.offer.ply === t.moves.length;
    const place = t.placeOf(this.room.me);
    const begun = t.moves.length > 0 && !t.over;
    this.ui.showRoomMenu({
      seated: seat !== -1,
      line: t.line.map((e) => (e.pid === this.room.me ? 'you' : e.name)),
      canLine: seat === -1 && place === -1 && !(free !== -1 && !t.line.length),
      inLine: place !== -1,
      onLine: () => this.room?.line(),
      onUnline: () => this.room?.unline(),
      skips: [0, 1].filter((c) => this.skippable(c)).map((c) => ({
        label: begun ? `⏭ Replace ${t.names[c]} (not here; counts as their loss)` : `⏭ Skip ${t.names[c]} (not here)`,
        run: () => this.room?.skip(c)
      })),
      extra: this.def.roomActions?.(this) ?? [],
      canOffer: playing && !standing && this.def.draws !== false,
      canAccept: playing && standing && t.offer.by !== seat,
      onAccept: () => this.room?.submit({ t: 'accept', n: t.n, ply: t.moves.length }),
      canResign: playing,
      canNew: (seat !== -1 || place === 0) && (this.match.over || t.moves.length === 0),
      canSit: seat === -1 && free !== -1 && !t.line.length,
      onOffer: () => this.room?.submit({ t: 'offer', n: t.n, ply: t.moves.length }),
      onResign: async () => { if (await this.ui.confirm('Resign this game?', 'Resign')) this.resign(); },
      onNew: () => this.room?.submit({ t: 'new', n: t.n }),
      onStand: async () => {
        const lose = playing && t.moves.length > 0;
        if (!lose || (await this.ui.confirm('Give up your seat? The game in progress counts as lost.', 'Give up the seat'))) this.room?.submit({ t: 'stand' });
      },
      onSit: () => this.room?.sit(free),
      onLeave: () => this.room?.leave?.()
    });
  }

  async offered(by) {
    const t = this.room.table;
    if (this.mySeat === -1 || this.mySeat === by) return;
    const ply = t.moves.length;
    const yes = await this.ui.confirm(`${t.names[by] || 'Your opponent'} offers a draw.`, 'Accept the draw');
    if (yes && this.room && this.room.table.offer?.ply === ply) this.room.submit({ t: 'accept', n: t.n, ply });
  }

  // ------------------------------------------------------------------ test hooks

  state() {
    const m = this.match;
    return {
      ply: m.ply, turn: m.turn, moves: m.ids.slice(), options: m.options, seed: m.seed, mode: this.mode, seats: this.seats.slice(),
      humanSide: this.humanSide, phase: this.phase, over: m.over, result: m.result, busy: this.stage.animator.busy,
      animating: this.stage.animator.active, paused: this.paused, overlay: this.ui.top || null, botElo: Math.round(this.lastBotElo),
      rating: this.player.rating, tier: this.stage.tierName, legal: m.legal().map((x) => x.id), lesson: this.lesson?.id ?? null,
      room: this.room ? {
        seat: this.mySeat, n: this.room.table.n, seats: this.room.table.seats.slice(), names: this.room.table.names.slice(),
        moves: this.room.table.moves.slice(), offer: this.room.table.offer, fingerprint: this.room.table.fingerprint(), sent: this.sent,
        line: this.room.table.line.map((e) => e.name), place: this.room.table.placeOf(this.room.me), nextAt: this.nextN === this.room.table.n ? this.nextAt : 0
      } : null
    };
  }

  checkScene() { return this.view.checkScene?.(this.match.state, { animating: this.stage.animator.active, over: this.phase === 'over' }) ?? []; }
}
