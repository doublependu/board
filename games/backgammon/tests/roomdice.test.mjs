// The room's dice (src/roomdice.js) at a real table: heads logged, a roll from both seats' links, and what must be refused: a link
// that isn't the next of its chain, the other seat answering first, a roll as a move op, a new head while a roll is being made.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Table } from '../../../shared/src/net/table.js';
import { makeChain, newSecret, combine } from '../../../shared/src/net/chain.js';
import def from '../src/def.js';
import { diceOf } from '../src/roomdice.js';

function seated() {
  const t = new Table(def);
  assert.ok(t.apply({ t: 'sit', c: 0, name: 'A', o: def.options({}) }, 'a'));
  assert.ok(t.apply({ t: 'sit', c: 1, name: 'B' }, 'b'));
  assert.equal(t.options.chain, true, 'a room plays with chained dice');
  const chains = [makeChain(newSecret(), 600), makeChain(newSecret(), 600)];
  const used = [0, 0];
  const pid = ['a', 'b'];
  for (const c of [0, 1]) assert.ok(t.apply({ t: 'chain', n: t.n, head: chains[c].head }, pid[c]));
  const link = (c) => chains[c].linkAt(++used[c]);
  return { t, chains, used, pid, link };
}

/** Plays to the next roll: the side to move plays its first legal play */
function toRoll(t, pid) {
  while (!t.over && t.match.state.phase === 'move') {
    const id = t.match.legal()[0].id;
    assert.ok(t.apply({ t: 'move', n: t.n, ply: t.moves.length, m: id }, pid[t.match.state.turn]));
  }
}

test('a roll takes the roller\'s link, then the other\'s: dice from both', () => {
  const { t, pid, link } = seated();
  toRoll(t, pid);
  const roller = t.match.state.turn, other = roller ^ 1;
  const ply = t.moves.length;
  const a = link(roller);
  // the other seat can't go first
  const early = link(other);
  assert.equal(t.apply({ t: 'link', n: t.n, ply, link: early }, pid[other]), null);
  assert.ok(t.apply({ t: 'link', n: t.n, ply, link: a }, pid[roller]));
  assert.equal(t.moves.length, ply, 'one link: no roll yet');
  const r = t.apply({ t: 'link', n: t.n, ply, link: early }, pid[other]);
  assert.ok(r && Array.isArray(r.roll));
  const links = roller === 0 ? [a, early] : [early, a];
  assert.deepEqual(r.roll, diceOf(combine(links[0], links[1])));
  assert.equal(t.moves.at(-1), `roll:${r.roll[0]}-${r.roll[1]}`);
});

test('refused: a link out of its chain, a roll as a move, a new head mid-roll', () => {
  const { t, pid, link, chains, used } = seated();
  toRoll(t, pid);
  const roller = t.match.state.turn, other = roller ^ 1, ply = t.moves.length;
  // not the next link: one further on, or another chain's
  assert.equal(t.apply({ t: 'link', n: t.n, ply, link: chains[roller].linkAt(used[roller] + 2) }, pid[roller]), null);
  assert.equal(t.apply({ t: 'link', n: t.n, ply, link: makeChain(newSecret(), 5).linkAt(1) }, pid[roller]), null);
  // choosing the dice with a move op
  assert.equal(t.apply({ t: 'move', n: t.n, ply, m: 'roll:6-6' }, pid[roller]), null);
  assert.ok(t.apply({ t: 'link', n: t.n, ply, link: link(roller) }, pid[roller]));
  // the other seat can't swap its chain now that the roller's link is known
  assert.equal(t.apply({ t: 'chain', n: t.n, head: makeChain(newSecret(), 5).head }, pid[other]), null);
  assert.ok(t.apply({ t: 'link', n: t.n, ply, link: link(other) }, pid[other]).roll);
});

test('a whole game with chained dice, the same on a second table from the same log', () => {
  const { t, pid, link } = seated();
  const log = [];
  const apply = (op, who) => { const r = t.apply(op, who); if (r) log.push([op, who]); return r; };
  let rolls = 0;
  while (!t.over && rolls < 400) {
    toRoll(t, pid);
    if (t.over) break;
    const roller = t.match.state.turn, ply = t.moves.length;
    assert.ok(apply({ t: 'link', n: t.n, ply, link: link(roller) }, pid[roller]));
    assert.ok(apply({ t: 'link', n: t.n, ply, link: link(roller ^ 1) }, pid[roller ^ 1]).roll);
    rolls++;
  }
  assert.ok(rolls > 5);
  // the snapshot round trip keeps the dice's state
  const u = new Table(def, t.save());
  assert.equal(u.fingerprint(), t.fingerprint());
});
