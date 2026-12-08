import test from 'node:test';
import assert from 'node:assert/strict';
import rules from '../../games/checkers/src/rules.js';

// a localStorage for Node
const mem = new Map();
globalThis.localStorage = {
  getItem: (k) => (mem.has(k) ? mem.get(k) : null),
  setItem: (k, v) => mem.set(k, String(v)),
  removeItem: (k) => mem.delete(k)
};
const { Saves, DEFAULT_SETTINGS } = await import('../src/save/slots.js');
const { Match } = await import('../src/game/match.js');

test('settings fill in defaults and keep what was saved', () => {
  const s = new Saves('test', rules);
  const a = s.loadSettings();
  assert.equal(a.graphics, DEFAULT_SETTINGS.graphics);
  s.saveSettings({ ...a, volume: 0.25 });
  assert.equal(new Saves('test', rules).loadSettings().volume, 0.25);
});

test('a checkpoint restores the same position', () => {
  const s = new Saves('test', rules);
  const m = new Match(rules, { seed: 3, moves: ['11-15', '23-19', '8-11', '22-17'] });
  s.saveSlot(1, s.snapshot(m, { label: 'mid' }));
  const slots = s.loadSlots();
  assert.equal(slots[0], null);
  assert.equal(slots[1].label, 'mid');
  const back = s.restore(slots[1]);
  assert.equal(back.state.key, m.state.key);
  assert.equal(back.ply, 4);
});

test('a broken or tampered checkpoint is refused', () => {
  const s = new Saves('test', rules);
  assert.equal(s.restore({ schema: 1, moves: ['11-15', '11-15'] }), null);
  assert.equal(s.restore({ schema: 99, moves: [] }), null);
  assert.equal(s.restore({ schema: 1, moves: [3] }), null);
  s.saveAutosave(s.snapshot(new Match(rules, { moves: ['9-13'] })));
  assert.equal(s.loadAutosave().moves[0], '9-13');
  s.clearAutosave();
  assert.equal(s.loadAutosave(), null);
});
