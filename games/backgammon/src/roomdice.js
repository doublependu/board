// Dice in a room that neither player can rig (Decision 9 in ai/plan_0.md), over the shared hash chains (shared/src/net/chain.js).
//
// Each player keeps a secret in localStorage and shows its chain backwards, one link a roll. A table's game has, in `table.data.d`,
// each seat's last link shown (`prev`, first its head) and the roll being made (`pend`). A roll takes two ops:
//   { t: 'link', n, ply, link }   the roller's link, sent by pressing Roll (it commits: the roller can't see the dice yet), then the
//                                 other seat's page answers with its own link at once. The second link makes the roll: its seed is
//                                 SHA-256 of both links (seat 0's first), its dice two numbers from that, played as 'roll:a-b'.
//   { t: 'chain', n, head }       a seat's head for game n: its last link shown in an earlier game, or a fresh chain's head. Sent by
//                                 each seated page when the game has none for it; refused while a roll is being made, so a player
//                                 can't swap in a chain chosen once the other's link is known.
// Every link is checked as the op is applied (it must hash to the seat's `prev`), so a player can't choose a link, only show the next
// one. A roll's dice can't be known before both links are in, and the roller's is in first. A move op may not play 'roll:…' itself
// (def.opOnly). The opening roll comes from the game's seed, as offline: public, and nobody's to choose.
import { makeChain, newSecret, isLink, verifyNext, combine } from '@board/shared/net/chain.js';

const KEY = 'skybackgammon.chain.v1';
const LENGTH = 800; // links a chain: about 15 games of rolls; then a fresh one

/** The dice of a roll's seed (64 hex characters) */
export function diceOf(seed) {
  return [1 + (parseInt(seed.slice(0, 8), 16) % 6), 1 + (parseInt(seed.slice(8, 16), 16) % 6)];
}

const seatOf = (table, pid) => table.seats.indexOf(pid);
const gameData = (table) => (table.data.d && table.data.d.n === table.n ? table.data.d : null);

/** The table's ops (def.ops): pure functions of the table and the op */
export const OPS = {
  chain(table, op, pid) {
    const c = seatOf(table, pid);
    if (c < 0 || !table.options?.chain || table.over || !isLink(op.head)) return null;
    let d = gameData(table);
    if (!d) d = table.data.d = { n: table.n, prev: [null, null], pend: null };
    if (d.pend && d.pend.ply === table.moves.length) return null;
    d.prev[c] = op.head;
    return { c };
  },
  link(table, op, pid) {
    const c = seatOf(table, pid);
    const d = gameData(table);
    if (c < 0 || !d || table.over || op.ply !== table.moves.length || !isLink(op.link)) return null;
    const st = table.match.state;
    if (st.phase !== 'roll' || !d.prev[0] || !d.prev[1] || !verifyNext(d.prev[c], op.link)) return null;
    if (c === st.turn) {
      if (d.pend && d.pend.ply === op.ply) return null;
      d.pend = { ply: op.ply, links: [null, null] };
      d.pend.links[c] = op.link;
      d.prev[c] = op.link;
      return { c, roll: null };
    }
    if (!d.pend || d.pend.ply !== op.ply || d.pend.links[c]) return null;
    d.pend.links[c] = op.link;
    d.prev[c] = op.link;
    const dice = diceOf(combine(d.pend.links[0], d.pend.links[1]));
    d.pend = null;
    return table.play(`roll:${dice[0]}-${dice[1]}`) ? { c, roll: dice } : null;
  }
};

/** Only the link op may play a roll in a room: never a move op */
export const opOnly = (id) => typeof id === 'string' && id.startsWith('roll:');

// ---------------------------------------------------------------- this page's chain

let mine = null; // { secret, n, used, chain, index: Map(link → i) }

function store(s) {
  try { localStorage.setItem(KEY, JSON.stringify({ secret: s.secret, n: s.n, used: s.used })); } catch { /* private mode: this tab only */ }
}

function fresh() {
  const s = { secret: newSecret(), n: LENGTH, used: 0 };
  store(s);
  return s;
}

function chainNow() {
  if (!mine) {
    let s = null;
    try { s = JSON.parse(localStorage.getItem(KEY)); } catch { /* none */ }
    if (!s || !isLink(s.secret) || !Number.isInteger(s.n) || !Number.isInteger(s.used) || s.used >= s.n - 2) s = fresh();
    mine = s;
  }
  if (!mine.chain) {
    mine.chain = makeChain(mine.secret, mine.n);
    mine.index = new Map();
    for (let i = 0; i <= mine.n; i++) mine.index.set(mine.chain.linkAt(i), i);
  }
  if (mine.used >= mine.n - 2) { mine = fresh(); return chainNow(); }
  return mine;
}

/** The link after `prev` in this page's chain (noting it as used), or null if `prev` isn't this chain's */
function nextLink(prev) {
  const m = chainNow();
  const i = m.index.get(prev);
  if (i === undefined || i >= m.n) return null;
  m.used = Math.max(m.used, i + 1);
  store(m);
  return m.chain.linkAt(i + 1);
}

/** The head to log for a new game: the last link this page has shown (never one before it: a link is shown once) */
function headNow() {
  const m = chainNow();
  return m.chain.linkAt(m.used);
}

// ---------------------------------------------------------------- the page's part (def.roomTick, def.onRoomOp, the Roll button)

const sent = new Map(); // what this page sent last, per kind: not twice in a second

function send(ctrl, op) {
  const k = `${op.t}:${op.n}:${op.ply ?? ''}:${op.head ?? op.link}`;
  const now = Date.now();
  if (sent.get(op.t)?.k === k && now - sent.get(op.t).at < 1500) return false;
  sent.set(op.t, { k, at: now });
  return ctrl.room.submit(op);
}

/** Keeps this page's seat ready to roll: a head logged for the game, and its answer to the other seat's roll */
export function roomTick(ctrl) {
  const t = ctrl.room?.table;
  if (!t || !t.options?.chain || t.over) return;
  const c = seatOf(t, ctrl.room.me);
  if (c < 0) return;
  const d = gameData(t);
  const pending = d?.pend && d.pend.ply === t.moves.length;
  if (!pending && (!d?.prev[c] || chainNow().index.get(d.prev[c]) === undefined)) {
    // no head yet for this game, or one this page can't go on from (another device's): log this chain's
    send(ctrl, { t: 'chain', n: t.n, head: headNow() });
    return;
  }
  if (pending && !d.pend.links[c] && c !== t.match.state.turn) {
    const link = nextLink(d.prev[c]);
    if (link) send(ctrl, { t: 'link', n: t.n, ply: t.moves.length, link });
    return;
  }
  // the auto-roll setting, online: your roll when rolling is all you can do (the cube can't be turned), once both heads are in
  const st = t.match.state;
  if (!pending && c === st.turn && st.phase === 'roll' && ctrl.settings?.rules?.autoRoll && d?.prev[0] && d?.prev[1]
    && !t.match.legal().some((m) => m.id === 'double')) roomRoll(ctrl);
}

/** The roller presses Roll (or taps the dice): its link goes in */
export function roomRoll(ctrl) {
  const t = ctrl.room?.table;
  if (!t || t.over) return false;
  const c = seatOf(t, ctrl.room.me);
  const d = gameData(t);
  if (c < 0 || c !== t.match.state.turn || t.match.state.phase !== 'roll') return false;
  if (!d?.prev[0] || !d?.prev[1]) { ctrl.ui.toast('Waiting for the other player’s dice…'); roomTick(ctrl); return false; }
  if (d.pend && d.pend.ply === t.moves.length) return true; // in already: waiting for the answer
  const link = nextLink(d.prev[c]);
  if (!link) { roomTick(ctrl); return false; }
  return send(ctrl, { t: 'link', n: t.n, ply: t.moves.length, link });
}

/** After a game op: the other seat committed a roll, so answer now (not at the next tick) */
export function onRoomOp(what, { ctrl }) {
  if (what.t === 'link' && !what.roll) roomTick(ctrl);
}
