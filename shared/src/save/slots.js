// Saves, per game (from Sky Arena Chess): settings, the player model, three checkpoint slots and an autosave, in localStorage under
// `sky<id>.…` keys. A checkpoint is the match's options, seed and move ids, replayed through the rules to restore it.
import { Match } from '../game/match.js';

export const SLOT_COUNT = 3;
export const SCHEMA = 1;

export const store = {
  get(key, fallback = null) {
    try { const s = localStorage.getItem(key); return s ? JSON.parse(s) : fallback; } catch { return fallback; }
  },
  set(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); return true; } catch { return false; }
  },
  remove(key) { try { localStorage.removeItem(key); } catch { /* ignore */ } }
};

export const DEFAULT_SETTINGS = {
  graphics: 'auto', difficulty: 'auto', animSpeed: 1, sound: true, volume: 0.7, reducedMotion: null, idleMotion: 'auto',
  showMoves: true, coords: true, hints: true, view: 'auto', placement: 'auto', loupe: 'auto', rules: {}
};

export class Saves {
  /** @param id the game's id; @param rules its rules (to check saves by replaying them); @param defaults the game's own settings */
  constructor(id, rules, defaults = {}) {
    this.id = id;
    this.rules = rules;
    this.keys = {
      settings: `sky${id}.settings.v1`, player: `sky${id}.player.v1`, slots: `sky${id}.slots.v1`, autosave: `sky${id}.autosave.v1`,
      lessons: `sky${id}.lessons.v1`, stats: `sky${id}.stats.v1`
    };
    this.defaults = { ...DEFAULT_SETTINGS, ...defaults, rules: { ...(defaults.rules || {}) } };
  }

  loadSettings() {
    const saved = store.get(this.keys.settings, {}) || {};
    const s = { ...this.defaults, ...saved, rules: { ...this.defaults.rules, ...(saved.rules || {}) } };
    if (s.reducedMotion === null) s.reducedMotion = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;
    return s;
  }
  saveSettings(s) { return store.set(this.keys.settings, s); }
  loadPlayer() { return store.get(this.keys.player, null); }
  savePlayer(p) { return store.set(this.keys.player, p); }
  loadLessons() { return store.get(this.keys.lessons, {}) || {}; }
  saveLessons(done) { return store.set(this.keys.lessons, done); }
  loadStats() { return store.get(this.keys.stats, { games: 0, wins: 0, losses: 0, draws: 0, byMode: {} }); }
  saveStats(s) { return store.set(this.keys.stats, s); }

  /** A checkpoint of a match in progress; `extra` carries the controller's own (seats, director) */
  snapshot(match, { label = '', thumb = null, ...extra } = {}) {
    return {
      schema: SCHEMA, savedAt: Date.now(), label, thumb, options: match.options, seed: match.seed, moves: match.ids.slice(),
      ended: match.ended, turn: match.turn, over: match.over, ...extra
    };
  }

  /** Replays a checkpoint through the rules: a Match, or null if it can't be read */
  restore(snap) {
    if (!snap || snap.schema !== SCHEMA || !Array.isArray(snap.moves)) return null;
    if (snap.moves.length > 5000 || !snap.moves.every((m) => typeof m === 'string')) return null;
    try {
      const m = new Match(this.rules, { options: snap.options || {}, seed: snap.seed >>> 0, moves: snap.moves });
      if (snap.ended) m.ended = snap.ended;
      return m;
    } catch {
      return null;
    }
  }

  loadSlots() {
    const raw = store.get(this.keys.slots, []);
    const out = [];
    for (let i = 0; i < SLOT_COUNT; i++) {
      const s = Array.isArray(raw) ? raw[i] : null;
      out.push(s && this.restore(s) ? s : null);
    }
    return out;
  }

  saveSlot(index, snap) {
    const slots = this.loadSlots();
    slots[index] = snap;
    if (store.set(this.keys.slots, slots)) return true;
    for (const s of slots) if (s) s.thumb = null; // out of space: drop the thumbnails and try again
    return store.set(this.keys.slots, slots);
  }

  loadAutosave() {
    const s = store.get(this.keys.autosave, null);
    return s && this.restore(s) ? s : null;
  }
  saveAutosave(snap) { return store.set(this.keys.autosave, { ...snap, thumb: null }); }
  clearAutosave() { store.remove(this.keys.autosave); }
}
