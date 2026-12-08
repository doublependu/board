// The shell: the HUD, menus and dialogs, in plain DOM (from Sky Arena Chess's ui.js, with card's menu structure). Everything a game
// says about itself comes from its definition (`def`): its title, side names and colours, its rules page, settings and lessons.
import './shell.css';

export const MAIZE_URL = 'https://maize.live';
export const P3P2_URL = 'https://p3p2.me/#start';

/** The p3p2 mark (three players, me in front), as p3p2's own button draws it. From @p3p2/client, MIT License, (c) 2026 Man & Bot. */
const P3P2_MARK = '<svg viewBox="0 0 16 16" width="18" height="18" aria-hidden="true" style="display:block">'
  + '<path fill="currentColor" opacity=".55" d="M.6 7.2a1.9 1.9 0 0 0 3.8 0a1.9 1.9 0 0 0-3.8 0M11.6 7.2a1.9 1.9 0 0 0 3.8 0a1.9 1.9 0 0 0-3.8 0M-.8 13.2A3.3 3.3 0 0 1 5.12 11.2A5.6 5.6 0 0 0 3.15 13.2zM16.8 13.2A3.3 3.3 0 0 0 10.88 11.2A5.6 5.6 0 0 1 12.85 13.2z"/>'
  + '<path fill="currentColor" d="M5.4 7.7a2.6 2.6 0 0 0 5.2 0a2.6 2.6 0 0 0-5.2 0M3.4 16a4.6 4.6 0 0 1 9.2 0z"/></svg>';

/** Tiny hyperscript */
export function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'html') el.innerHTML = v;
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat()) {
    if (c === null || c === undefined || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}

const link = (href, text) => h('a', { href, target: '_blank', rel: 'noopener' }, text);
const $ = (id) => document.getElementById(id);

export const LEVELS = [['auto', 'Adaptive'], [1, '1'], [2, '2'], [3, '3'], [4, '4'], [5, '5'], [6, '6'], [7, '7'], [8, '8'], [9, '9'], [10, '10']];

export class UI {
  constructor({ audio, def, game }) {
    this.audio = audio;
    this.def = def;
    this.game = game; // __GAME__: id, title, repo, singleName
    this.stack = [];
    this.handlers = {};
    this.cornerTemplate = document.querySelector('#loading .github-corner')?.cloneNode(true) || null;
    const ui = $('ui');
    this.root = h('div', { id: 'overlay-root' });
    this.toastEl = h('div', { id: 'toast', 'aria-live': 'polite' });
    this.bannerEl = h('div', { id: 'banner' });
    const plate = (id) => h('div', { class: 'player', id },
      h('span', { class: 'swatch' }),
      h('div', { class: 'col' }, h('span', { class: 'name' }, ''), h('span', { class: 'sub' }, '')),
      h('div', { class: 'caps' }));
    const btn = (id, label, title, action) => h('button', { id, class: 'icon-btn', 'aria-label': title, title, onclick: () => { this.audio?.click(); this.emit(action); } }, label);
    this.hud = h('div', { id: 'hud', hidden: true },
      btn('btn-menu', '☰', 'Pause (Esc)', 'pause'),
      h('div', { id: 'hud-actions-top' }, btn('btn-save', '💾', 'Save a checkpoint', 'save'), btn('btn-undo', '⏪', 'Take back (U)', 'undo')),
      plate('p-top'), plate('p-bottom'),
      h('div', { id: 'hud-actions' }, btn('btn-hint', '💡', 'Hint (H)', 'hint'), btn('btn-view', '⌖', 'Reset the view', 'resetView')),
      h('div', { id: 'game-actions' }),
      h('div', { id: 'room-note', hidden: true }),
      this.bannerEl);
    this.rewindEl = h('div', { id: 'rewind-fx' }, h('div', { class: 'label' }, 'REWINDING TIME'), h('div', { class: 'clock' }, '⟲'));
    ui.append(this.rewindEl, this.hud, this.root, this.toastEl);
  }

  on(action, fn) { this.handlers[action] = fn; }
  emit(action, ...args) { return this.handlers[action]?.(...args); }

  // ---------- loading ----------
  progress(pct, text) {
    const bar = $('load-bar');
    if (bar) bar.style.width = Math.max(4, Math.min(100, pct)) + '%';
    if (text && $('load-status')) $('load-status').textContent = text;
  }
  hideLoading() {
    const l = $('loading');
    if (!l) return;
    l.classList.add('fade');
    setTimeout(() => l.remove(), 600);
  }
  fatal(html) {
    const l = $('loading');
    if (l) l.querySelector('.load-box').innerHTML = `<div class="fail">${html}</div>`;
  }

  githubCorner() {
    const c = (this.cornerTemplate || document.querySelector('#loading .github-corner'))?.cloneNode(true);
    if (c) { c.classList.add('in-overlay'); return c; }
    return h('a', { href: this.game.repo, class: 'github-corner in-overlay', target: '_blank', rel: 'noopener' }, 'Fork me on GitHub');
  }

  links() {
    return h('p', { class: 'fineprint' },
      link(this.game.repo, 'Fork me on GitHub'), ' · ', link(MAIZE_URL, 'More games on Maize.Live'),
      location.protocol === 'file:' ? null : [' · ', h('a', { href: `./${this.game.singleName}`, download: '' }, 'Download to play offline')]);
  }

  // ---------- overlays ----------
  get open() { return this.stack.length > 0; }
  get top() { return this.stack[this.stack.length - 1]?.name; }

  show(name, panel, { corner = false, clear = false, dismiss = null } = {}) {
    const ov = h('div', { class: 'overlay' + (clear ? ' clear' : ''), 'data-name': name });
    if (corner) ov.append(this.githubCorner());
    ov.append(panel);
    if (dismiss) ov.addEventListener('pointerdown', (e) => { if (e.target === ov) dismiss(); });
    this.root.append(ov);
    this.stack.push({ name, el: ov });
    panel.querySelector('button:not([disabled])')?.focus({ preventScroll: true });
    return ov;
  }

  close(name) {
    for (let i = this.stack.length - 1; i >= 0; i--) {
      if (!name || this.stack[i].name === name) {
        this.stack[i].el.remove();
        this.stack.splice(i, 1);
        if (name) return;
      }
    }
  }
  closeAll() { while (this.stack.length) this.stack.pop().el.remove(); }

  btn(label, onClick, cls = '', attrs = {}) {
    return h('button', { class: 'btn ' + cls, onclick: () => { this.audio?.click(); onClick(); }, ...attrs }, label);
  }

  onlineButton() {
    return [
      this.btn([h('span', { html: P3P2_MARK }), 'Play online'], () => this.emit('online')),
      h('p', { class: 'hint' }, 'Need a room? Make one free at ', link(P3P2_URL, 'p3p2.me ↗'))
    ];
  }

  /** Which side to play: [label, value] for each side, and Random. `onSide` (optional) takes the side instead of emitting `action` */
  sideButtons(action, onSide = null) {
    const d = this.def;
    const pick = (side) => (onSide ? onSide(side) : this.emit(action, side));
    return [
      h('div', { class: 'row' },
        this.btn(`${d.sideIcons?.[0] ?? '●'} ${d.sideNames[0]}`, () => pick(0), 'primary'),
        this.btn(`${d.sideIcons?.[1] ?? '○'} ${d.sideNames[1]}`, () => pick(1))),
      this.btn('🎲 Random side', () => pick('random'))
    ];
  }

  showTitle({ hasAutosave, hasSlots, rating }) {
    this.closeAll();
    const d = this.def;
    const panel = h('div', { class: 'panel' },
      h('h2', {}, d.title, d.chinese ? h('span', { lang: 'zh', style: 'font-size:18px;color:var(--muted);margin-left:8px' }, d.chinese) : null),
      h('p', { class: 'lead' }, d.menuLead ?? 'A bot that adapts to how you play, a friend on the same screen, or a room online.'),
      h('div', { class: 'menu' },
        hasAutosave ? this.btn('▶ Continue', () => this.emit('continue'), 'primary') : null,
        this.btn('🤖 Play vs bot', () => this.showSidePicker(), hasAutosave ? '' : 'primary'),
        // a game's own entries (def.menuItems: [{ id, label }]; boot runs the item's run(ctrl, ui))
        ...(d.menuItems ?? []).map((it) => this.btn(it.label, () => this.emit('menuItem', it.id), '', { 'data-menu-item': it.id })),
        this.btn('👥 Play with a friend here', () => this.emit('local')),
        ...this.onlineButton(),
        this.btn('🎓 Learn', () => this.emit('learn')),
        h('div', { class: 'row' },
          this.btn('⏪ Load', () => this.emit('load'), '', { disabled: !hasSlots }),
          this.btn('📜 Rules', () => this.showRules())),
        h('div', { class: 'row' },
          this.btn('⚙ Settings', () => this.emit('settings')),
          this.btn('📊 Stats', () => this.emit('stats')))),
      rating ? h('p', { class: 'fineprint' }, `Your estimated level: ~${rating}`) : null,
      this.links());
    this.show('title', panel, { corner: true });
  }

  /** The side picker; a game's own entry may give its title, lead and what a side starts (onSide) */
  showSidePicker({ title = 'Play vs bot', lead = `${this.def.sideNames[0]} moves first.`, onSide = null } = {}) {
    const panel = h('div', { class: 'panel' },
      h('h2', {}, title),
      h('p', { class: 'lead' }, lead),
      h('div', { class: 'menu' }, ...this.sideButtons('newGame', onSide), this.btn('Cancel', () => this.close('side'))));
    this.show('side', panel, { dismiss: () => this.close('side') });
  }

  showPause({ note, canSave, canResign, canUndo, mode }) {
    this.close('pause');
    const panel = h('div', { class: 'panel' },
      h('h2', {}, 'Paused'),
      note ? h('p', { class: 'lead' }, note) : null,
      h('div', { class: 'menu' },
        this.btn('▶ Resume', () => this.emit('resume'), 'primary'),
        h('div', { class: 'row' },
          this.btn('⏪ Undo', () => this.emit('undo'), '', { disabled: !canUndo }),
          this.btn('💾 Save', () => this.emit('save'), '', { disabled: !canSave }),
          this.btn('📂 Load', () => this.emit('load'))),
        this.btn('♻ New game', () => this.showNewGame(mode)),
        this.btn('🏳 Resign', () => this.emit('resign'), 'danger', { disabled: !canResign }),
        h('div', { class: 'row' },
          this.btn('📜 Rules', () => this.showRules()),
          this.btn('⚙ Settings', () => this.emit('settings'))),
        this.btn('🏠 Main menu', () => this.emit('menu'))),
      this.links(),
      h('p', { class: 'fineprint' }, 'Keys: ', h('span', { class: 'kbd' }, 'Esc'), ' pause, ', h('span', { class: 'kbd' }, '←↑→↓'), ' + ',
        h('span', { class: 'kbd' }, 'Enter'), ' move, ', h('span', { class: 'kbd' }, 'U'), ' undo, ', h('span', { class: 'kbd' }, 'H'), ' hint'));
    this.show('pause', panel, { corner: true, dismiss: () => this.emit('resume') });
  }

  showNewGame(mode) {
    const panel = h('div', { class: 'panel' },
      h('h2', {}, 'New game'),
      h('p', { class: 'lead' }, 'The current game is left (your checkpoints stay).'),
      h('div', { class: 'menu' },
        ...(mode === 'local' ? [this.btn('👥 Again, with a friend', () => this.emit('local'), 'primary')] : this.sideButtons('newGame')),
        mode === 'local' ? this.btn('🤖 Play vs bot instead', () => this.showSidePicker()) : this.btn('👥 With a friend here', () => this.emit('local')),
        this.btn('Cancel', () => this.close('newgame'))));
    this.show('newgame', panel, { dismiss: () => this.close('newgame') });
  }

  showRules() {
    const panel = h('div', { class: 'panel' },
      h('h2', {}, `How to play ${this.def.title}`),
      h('div', { class: 'rules', html: this.def.rulesHtml ?? '' }),
      h('div', { class: 'menu', style: 'margin-top:12px' },
        this.btn('🎓 Learn step by step', () => { this.close('rules'); this.emit('learn'); }),
        this.btn('Done', () => this.close('rules'), 'primary')));
    this.show('rules', panel, { dismiss: () => this.close('rules') });
  }

  showStats(stats, rating) {
    const total = stats.games || 0;
    const panel = h('div', { class: 'panel', style: 'text-align:center' },
      h('h2', {}, 'Stats'),
      h('div', { class: 'stats' },
        ...[['games', total], ['wins', stats.wins || 0], ['losses', stats.losses || 0], ['draws', stats.draws || 0]]
          .map(([k, v]) => h('div', {}, h('b', {}, v), h('span', {}, k)))),
      h('p', { class: 'lead' }, rating ? `Your estimated level against the bot: ~${rating}` : 'Play the bot to get a level.'),
      h('div', { class: 'menu' }, this.btn('Done', () => this.close('stats'), 'primary')));
    this.show('stats', panel, { dismiss: () => this.close('stats') });
  }

  seg(options, value, onChange) {
    const wrap = h('div', { class: 'seg', role: 'radiogroup' });
    for (const [v, label] of options) {
      const b = h('button', { class: v === value ? 'on' : '', role: 'radio', 'aria-checked': String(v === value) }, label);
      b.addEventListener('click', () => {
        this.audio?.click();
        wrap.querySelectorAll('button').forEach((x) => { x.classList.remove('on'); x.setAttribute('aria-checked', 'false'); });
        b.classList.add('on'); b.setAttribute('aria-checked', 'true');
        onChange(v);
      });
      wrap.append(b);
    }
    return wrap;
  }

  showSettings(settings, info, onChange) {
    this.close('settings');
    const set = (k) => (v) => onChange(k, v);
    const row = (label, options, key, value = settings[key]) => h('div', { class: 'setting' }, h('label', { class: 'h' }, label), this.seg(options, value, set(key)));
    const own = (this.def.settings || []).map((s) => {
      const options = s.options ?? s.choices ?? [];
      return h('div', { class: 'setting' }, h('label', { class: 'h' }, s.label),
        this.seg(options, settings.rules?.[s.key] ?? s.default ?? options[0]?.[0], (v) => onChange('rules', { ...settings.rules, [s.key]: v })));
    });
    const panel = h('div', { class: 'panel' },
      h('h2', {}, 'Settings'),
      row(`Graphics (auto picked: ${info.autoTier}; now: ${info.tier})`, [['auto', 'Auto'], ['low', 'Low'], ['medium', 'Medium'], ['high', 'High']], 'graphics'),
      row('Bot difficulty', LEVELS, 'difficulty'),
      row('Animation speed', [[1, '1×'], [2, '2×'], [6, 'Instant']], 'animSpeed'),
      row(`Idle motion (auto picked: ${info.idleAuto})`, [['auto', 'Auto'], ['full', 'Full'], ['calm', 'Calm'], ['off', 'Off']], 'idleMotion'),
      row('Sound', [[true, 'On'], [false, 'Off']], 'sound'),
      row('Show legal moves', [[true, 'On'], [false, 'Off']], 'showMoves'),
      row('Coordinates', [[true, 'On'], [false, 'Off']], 'coords'),
      row('Hints', [[true, 'On'], [false, 'Off']], 'hints'),
      row('Local view (a friend on this screen)', [['auto', 'Auto'], ['facing', 'Facing'], ['tabletop', 'Tabletop']], 'view'),
      this.def.interaction === 'place' ? row('Placing stones', [['auto', 'Auto'], ['tap', 'One tap'], ['confirm', 'Tap twice']], 'placement') : null,
      row('Reduce motion (no camera shake)', [[false, 'Off'], [true, 'On']], 'reducedMotion'),
      own.length ? h('h3', {}, 'Rules (from the next game)') : null,
      ...own,
      h('p', { class: 'fineprint' }, `GPU: ${info.gpu} · ${info.fps} fps · resolution ×${info.pixelRatio}`),
      h('div', { class: 'menu' }, this.btn('Done', () => this.close('settings'), 'primary')));
    this.show('settings', panel, { dismiss: () => this.close('settings') });
  }

  showSlots(mode, slots, onPick, describe = (s) => s.label) {
    this.close('slots');
    const fmt = (t) => new Date(t).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
    const list = h('div', { class: 'slots' });
    slots.forEach((s, i) => {
      const b = h('button', { class: 'slot', disabled: mode === 'load' && !s },
        s?.thumb ? h('img', { src: s.thumb, alt: '' }) : h('div', { class: 'thumb' }),
        h('div', {},
          h('div', { class: 'label' }, `Slot ${i + 1}${s ? ' · ' + s.label : ' · empty'}`),
          h('div', { class: 'meta' }, s ? `${fmt(s.savedAt)} · ${describe(s)}` : mode === 'save' ? 'Save here' : '—')));
      b.addEventListener('click', () => { this.audio?.click(); onPick(i, s); });
      list.append(b);
    });
    const panel = h('div', { class: 'panel' },
      h('h2', {}, mode === 'save' ? 'Save a checkpoint' : 'Load a checkpoint'),
      h('p', { class: 'lead' }, mode === 'save' ? 'Pick a slot. You can rewind time back to it later.' : 'Time will rewind to the checkpoint.'),
      list,
      h('div', { class: 'menu', style: 'margin-top:12px' }, this.btn('Cancel', () => this.close('slots'))));
    this.show('slots', panel, { dismiss: () => this.close('slots') });
  }

  /** The Learn menu: tracks of lessons, finished ones ticked */
  showLearn(tracks, done, onPick) {
    this.close('learn');
    const panel = h('div', { class: 'panel' },
      h('h2', {}, 'Learn'),
      h('p', { class: 'lead' }, 'Short lessons with Pip. Each plays on the real board.'),
      ...tracks.map((t) => h('div', {},
        h('div', { class: 'track' }, `${t.title} · ${t.lessons.filter((l) => done[l.id]).length}/${t.lessons.length}`),
        h('div', { class: 'menu' }, ...t.lessons.map((l, i) => this.btn([`${i + 1}. ${l.title}`, done[l.id] ? h('span', { class: 'tick' }, '✓') : null],
          () => { this.close('learn'); onPick(t, l); }, '', { 'data-lesson': l.id }))),
        t.practice ? this.btn(`🤖 Practice game (level ${t.practice})`, () => { this.close('learn'); this.emit('practice', t.practice); }) : null)),
      h('div', { class: 'menu', style: 'margin-top:12px' }, this.btn('Back', () => this.close('learn'), 'primary')));
    this.show('learn', panel, { dismiss: () => this.close('learn') });
  }

  confirm(text, okLabel = 'OK') {
    return new Promise((resolve) => {
      const done = (v) => { this.close('confirm'); resolve(v); };
      const panel = h('div', { class: 'panel' },
        h('p', { class: 'lead', style: 'font-size:16px;color:var(--text)' }, text),
        h('div', { class: 'row' }, this.btn('Cancel', () => done(false)), this.btn(okLabel, () => done(true), 'primary')));
      this.show('confirm', panel, { dismiss: () => done(false) });
    });
  }

  /** Several choices (a promotion, which capture): resolves to the choice's value, or null */
  choose(title, choices) {
    return new Promise((resolve) => {
      const done = (v) => { this.close('choose'); resolve(v); };
      const panel = h('div', { class: 'panel' }, h('h2', {}, title),
        h('div', { class: 'menu' }, ...choices.map(([v, label]) => this.btn(label, () => done(v))), this.btn('Cancel', () => done(null))));
      this.show('choose', panel, { dismiss: () => done(null) });
    });
  }

  /** extra: the game's own line and buttons (def.resultExtra: { text, actions: [{ label, run }] }), e.g. Go's handicap offer */
  showGameOver({ title, reason, glyph = '', rating = null, why = null, mode, win, extra = null }) {
    this.close('over');
    const panel = h('div', { class: 'panel', style: 'text-align:center' },
      glyph ? h('div', { class: 'result-big' }, glyph) : null,
      h('h2', {}, title),
      h('p', { class: 'lead' }, reason),
      why ? h('p', { class: 'lead', style: 'color:var(--text)' }, '💡 ', why) : null,
      extra?.text ? h('p', { class: 'lead', style: 'color:var(--text)' }, extra.text) : null,
      ...(extra?.actions ?? []).map((a) => this.btn(a.label, () => { this.close('over'); a.run(); }, a.primary ? 'primary' : '', { 'data-extra': a.id ?? a.label })),
      rating ? h('p', { class: 'lead' }, `Your level: ${rating.before} → `,
        h('b', { style: `color:${rating.after >= rating.before ? 'var(--ok)' : 'var(--danger)'}` }, `${rating.after}`), ` · next bot ≈ ${rating.next}`) : null,
      h('div', { class: 'menu' },
        this.btn(win ? 'Play again' : 'Rematch', () => this.emit('rematch'), 'primary'),
        h('div', { class: 'row' },
          this.btn('⏪ Load', () => this.emit('load')),
          this.btn('👁 View board', () => this.close('over'))),
        mode === 'bot' ? this.btn('♻ Switch sides', () => this.emit('switchSides')) : null,
        this.btn('🏠 Main menu', () => this.emit('menu'))));
    this.show('over', panel, { corner: true });
  }

  /** The game is over in a room (chess's): no rating, no checkpoints; the next game, or who plays it and when */
  showRoomGameOver({ title, reason, glyph = '', win, onRematch, next }) {
    this.close('over');
    const count = next ? h('p', { class: 'fineprint' }) : null;
    const panel = h('div', { class: 'panel', style: 'text-align:center' },
      glyph ? h('div', { class: 'result-big' }, glyph) : null,
      h('h2', {}, title),
      h('p', { class: 'lead' }, reason),
      next ? h('p', { class: 'lead', style: 'color:var(--text)' }, next.text) : null,
      h('div', { class: 'menu' },
        onRematch ? this.btn(win ? 'Play again' : 'Rematch', () => { this.close('over'); onRematch(); }, 'primary') : null,
        next?.onStart ? this.btn('▶ Start now', () => { this.close('over'); next.onStart(); }, 'primary') : null,
        next?.onWatch ? this.btn('👁 Just watch instead', () => { this.close('over'); next.onWatch(); }) : null,
        this.btn('👁 View board', () => this.close('over'), onRematch || next?.onStart ? '' : 'primary')),
      count,
      onRematch ? h('p', { class: 'fineprint' }, 'The next game starts when one of you asks; you change sides.') : null);
    const ov = this.show('over', panel, { corner: true });
    if (count) {
      const tick = () => {
        if (!ov.isConnected) return;
        const s = Math.ceil((next.startsAt - Date.now()) / 1000);
        count.textContent = s > 0 ? `Starts in ${s} s` : 'Starting…';
        if (s > 0) setTimeout(tick, 250);
      };
      tick();
    }
  }

  askToPlay({ players, line }) {
    return new Promise((resolve) => {
      const done = (v) => { this.close('ask'); resolve(v); };
      const panel = h('div', { class: 'panel', style: 'text-align:center' },
        h('h2', {}, 'Both seats are taken'),
        h('p', { class: 'lead' }, players.length === 2 ? `${players[0]} and ${players[1]} are playing.` : 'A game is on.', line.length ? ` Waiting: ${line.join(', ')}.` : ''),
        h('p', { class: 'lead', style: 'font-size:17px;color:var(--text)' }, 'Do you want to play or just keep watching?'),
        h('div', { class: 'menu' },
          this.btn(`🙋 Play: get in line (#${line.length + 1})`, () => done(true), 'primary'),
          this.btn('👁 Just watch', () => done(false))),
        h('p', { class: 'fineprint' }, 'Winner stays on: after each game the loser goes to the back of the line, and the next one sits down.'));
      this.show('ask', panel, { dismiss: () => done(false) });
    });
  }

  showRoomMenu(o) {
    this.close('pause');
    const act = (fn) => () => { this.close('pause'); fn(); };
    const panel = h('div', { class: 'panel' },
      h('h2', {}, 'Playing online'),
      h('p', { class: 'lead' }, o.seated ? 'The room keeps the game: close the page, and pick it up when you like.' : 'You are watching. The players are on the name plates.'),
      o.line?.length ? h('p', { class: 'lead', 'data-line': '' }, 'In line: ', o.line.map((n, i) => `${i + 1}. ${n}`).join(' · ')) : null,
      h('div', { class: 'menu' },
        this.btn('▶ Back to the board', () => this.emit('resume'), 'primary'),
        o.canSit ? this.btn('🪑 Take the free seat', act(o.onSit)) : null,
        o.canLine ? this.btn('🙋 Get in line to play', act(o.onLine)) : null,
        o.inLine ? this.btn('✋ Leave the line', act(o.onUnline)) : null,
        ...(o.skips || []).map((s) => this.btn(s.label, act(s.run))),
        ...(o.extra || []).map((s) => this.btn(s.label, act(s.run))),
        o.canOffer ? this.btn('🤝 Offer a draw', act(o.onOffer)) : null,
        o.canAccept ? this.btn('🤝 Accept the draw', act(o.onAccept)) : null,
        o.canNew ? this.btn('♻ Next game', act(o.onNew)) : null,
        o.canResign ? this.btn('🏳 Resign', act(o.onResign), 'danger') : null,
        o.seated ? this.btn('🚪 Give up my seat', act(o.onStand)) : null,
        this.btn('⚙ Settings', () => this.emit('settings')),
        this.btn('🏠 Leave the room', act(o.onLeave))),
      h('p', { class: 'fineprint' }, 'The p3p2 button, bottom right, is the room: who is here, the invite, chat, and leaving.'),
      h('p', { class: 'fineprint' }, link(P3P2_URL, 'How rooms work: p3p2.me'), ' · ', link(MAIZE_URL, 'More games on Maize.Live')));
    this.show('pause', panel, { corner: true, dismiss: () => this.emit('resume') });
  }

  // ---------- HUD ----------
  showHud(v) { this.hud.hidden = !v; }

  /** The plates: `bottom` is the side nearest this screen */
  setPlates({ bottom, names, statuses = [], active = null, thinking = -1, caps = ['', ''] }) {
    const top = bottom ^ 1;
    for (const [id, side] of [['p-bottom', bottom], ['p-top', top]]) {
      const el = $(id);
      el.querySelector('.swatch').style.background = this.def.sideColors[side];
      el.querySelector('.name').textContent = names[side];
      const sub = el.querySelector('.sub');
      sub.textContent = statuses[side] ?? '';
      sub.classList.toggle('thinking', thinking === side);
      el.querySelector('.caps').textContent = caps[side] ?? '';
      el.classList.toggle('active', active === side);
    }
  }

  setTabletop(on) { document.getElementById('app')?.classList.toggle('tabletop', on); }

  setButtons({ save, undo, hint, room = false }) {
    $('btn-save').disabled = !save;
    $('btn-undo').disabled = !undo;
    $('btn-hint').hidden = !hint;
    $('hud-actions-top').hidden = room;
  }

  /** The game's own buttons above the bottom plate (Pass, Roll, Confirm…): [{ label, action, primary }] */
  setActions(list = []) {
    const el = $('game-actions');
    el.replaceChildren(...list.map((a) => this.btn(a.label, a.run, a.primary ? 'primary' : '', { 'data-action': a.id || a.label })));
  }

  setRoomNote(text) {
    const el = $('room-note');
    if (el.textContent !== (text || '')) el.textContent = text || '';
    el.hidden = !text;
  }

  toast(text, ms = 2600) {
    const el = h('div', {}, text);
    this.toastEl.append(el);
    setTimeout(() => el.remove(), ms);
  }

  banner(text, ms = 1200, color) {
    const b = this.bannerEl;
    b.textContent = text;
    b.style.background = color || '';
    b.classList.add('show');
    clearTimeout(this._bannerT);
    this._bannerT = setTimeout(() => b.classList.remove('show'), ms);
  }

  setRewinding(on) { this.rewindEl.classList.toggle('on', on); }
}
