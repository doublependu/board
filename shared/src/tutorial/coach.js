// Pip the coach (card's, moved from cards to boards): a speech bubble for the lessons. Pip never covers the board's key points: the
// bubble picks its spot from the free places on screen, away from the glowing points, the selected piece and its targets, the plates
// and the buttons. When no spot is clear enough it collapses to a small Pip button, and a tap opens it.
import { h } from '../shell/ui.js';

const overlap = (a, b) => Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)) * Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));

export class Coach {
  /** @param avoid () => [{ left, top, right, bottom, weight }] what must stay visible */
  constructor({ stage, avoid }) {
    this.stage = stage;
    this.avoid = avoid;
    this.el = h('aside', { id: 'coach', hidden: true, 'aria-live': 'polite' });
    this.mini = h('button', { id: 'coach-mini', hidden: true, 'aria-label': 'Open Pip’s note', onclick: () => this.expand() }, h('i'), 'Pip');
    document.getElementById('ui').append(this.el, this.mini);
    this.pending = null;
    stage.onResize.add(() => { this.place(); if (!this.mini.hidden) this.placeMini(); });
  }

  /** Pip says something. buttons: [[label, primary]]; resolves with the index pressed (-1 if replaced) */
  say(text, { buttons = [['Next', true]] } = {}) {
    this.pending?.(-1);
    return new Promise((resolve) => {
      this.pending = resolve;
      const done = (i) => { if (this.pending === resolve) this.pending = null; resolve(i); };
      this.fill(text, buttons.length ? h('div', { class: 'row' }, buttons.map(([label, primary], i) => h('button', {
        class: 'btn ' + (primary ? 'primary' : 'plain'), 'data-coach-btn': i, onclick: () => done(i)
      }, label))) : null);
      if (!buttons.length) done(0);
    });
  }

  /** Says something and doesn't wait (while the player moves) */
  note(text) {
    this.pending?.(-1);
    this.pending = null;
    this.fill(text, null);
  }

  /** A question with several answers: resolves with the index chosen */
  ask(text, options) {
    this.pending?.(-1);
    return new Promise((resolve) => {
      this.pending = resolve;
      this.fill(text, h('div', { class: 'quiz' }, options.map((o, i) => h('button', { class: 'btn', 'data-answer': i, onclick: () => { this.pending = null; resolve(i); } }, o))));
    });
  }

  fill(text, extra) {
    this.el.replaceChildren(...[
      h('div', { class: 'who' }, h('i'), 'Pip', h('button', { 'aria-label': 'Make Pip small', onclick: () => this.collapse() }, '–')),
      ...(Array.isArray(text) ? text : [text]).map((t) => h('p', { html: t })),
      extra
    ].filter(Boolean));
    this.collapsed = false;
    this.el.hidden = false;
    this.mini.hidden = true;
    this.place();
  }

  hide() {
    this.el.hidden = true;
    this.mini.hidden = true;
    this.pending?.(-1);
    this.pending = null;
  }

  collapse() {
    this.collapsed = true;
    this.el.hidden = true;
    this.mini.hidden = false;
    this.placeMini();
  }

  expand() {
    this.collapsed = false;
    this.el.hidden = false;
    this.mini.hidden = true;
    this.place(true);
  }

  placeMini() {
    const W = this.stage.width, H = this.stage.height;
    const avoid = this.avoid();
    const w = this.mini.offsetWidth || 80, hh = this.mini.offsetHeight || 36;
    const spots = [[66, 12], [W - w - 12, 66], [12, H - hh - 70], [W - w - 12, H * 0.45], [12, H * 0.45]];
    let best = null;
    for (const [x, y] of spots) {
      const r = { left: x, top: y, right: x + w, bottom: y + hh };
      let cost = 0;
      for (const a of avoid) cost += overlap(r, a) * a.weight;
      if (!best || cost < best.cost - 1) best = { x, y, cost };
    }
    this.mini.style.left = `${Math.round(best.x)}px`;
    this.mini.style.top = `${Math.round(best.y)}px`;
  }

  /**
   * Finds the spot covering the least of what matters: the top and bottom bands on an upright phone, the sides and corners on a wide
   * screen. If even the best covers a glowing point, Pip becomes the small button.
   */
  place(force = false) {
    if (this.el.hidden && !force) return;
    const W = this.stage.width, H = this.stage.height;
    const el = this.el;
    const portrait = H > W * 1.05;
    const avoid = this.avoid();
    const m = 8;
    // upright: the full width, or narrower and to the left, clear of the button column on the right
    const widths = portrait ? [W - 16, W - 16 - 64] : [Math.min(340, W - 16)];
    let best = null;
    for (const width of widths) {
      el.style.width = `${width}px`;
      el.style.transform = 'translate(-9999px, 0)';
      const height = el.offsetHeight || 140;
      const ys = portrait ? [64, H - height - 84, H * 0.5 - height / 2, 120, H - height - 150, H - height - 12] : [64, (H - height) / 2, H - height - m - 60];
      const xs = portrait ? [width === W - 16 ? (W - width) / 2 : m] : [W - width - m - 56, m + 4, (W - width) / 2];
      for (const y0 of ys) for (const x of xs) {
        const y = Math.max(m, Math.min(H - height - m, y0));
        const r = { left: x, top: y, right: x + width, bottom: y + height };
        let cost = 0;
        for (const a of avoid) cost += overlap(r, a) * a.weight;
        if (!best || cost < best.cost) best = { x, y, width, height, cost };
      }
    }
    const { width, height } = best;
    el.style.width = `${width}px`;
    el.style.transform = `translate(${Math.round(best.x)}px, ${Math.round(best.y)}px)`;
    this.rect = { left: best.x, top: best.y, right: best.x + width, bottom: best.y + height };
    // covering a key point (weight ≥ 4) at all is too much, and so is covering much of the HUD (the board itself, weight 1, is fine)
    const key = avoid.filter((a) => a.weight >= 4).some((a) => overlap(this.rect, a) > 0);
    const hud = avoid.filter((a) => a.weight >= 2 && a.weight < 4).reduce((sum, a) => sum + overlap(this.rect, a) * a.weight, 0);
    if (!force && (key || hud > width * height * 0.25)) this.collapse();
  }
}
