// The table in a room (Sky Arena Chess's net/table.js, for any game's rules): who sits where, who waits to play next, and the game
// being played on it.
//
// Built from the room's log alone, one op at a time, in the log's order, so every page that reads the same log has the same table.
// An op that is not valid here (a move out of turn, a seat that is taken, a second move for the same ply) is ignored, and is ignored
// by every page alike. Nothing in here touches the screen or the network: who is in the room right now is the page's to know
// (company.js), and only decides which buttons it shows.
//
// Taking turns: whoever wants to play and finds both seats taken gets in line. When a game is over and somebody is waiting, the next
// game sends the loser to the back of the line and the first in line sits down in that seat; the winner stays. After a draw, the one
// who has sat longer goes. With nobody waiting, the same two play on, changing sides.
//
// The game is a Match (game/match.js) over the game's rules, started from `options` and the seed of game `n`. The ops:
//   { t: 'sit', c, name, o? }   take seat c (0 or 1). The first to sit at an empty table, before its game has begun, sets the rules
//                               it plays by: `o`, their `def.options(settings)`
//   { t: 'stand' }              give up your seat (a game begun is lost)
//   { t: 'line', name }         get in line; { t: 'unline' } get out of it
//   { t: 'skip', n, c }         the player in seat c is not there: the other player, or somebody in line, sends them away
//   { t: 'move', n, ply, m }    play move id m, the side on move's, at ply `ply` of game n (an illegal id is ignored)
//   { t: 'resign', n }          { t: 'offer', n, ply }  { t: 'accept', n, ply }   (no offers when `def.draws === false`)
//   { t: 'new', n, o? }         the next game, once this one is over or not begun; `o`, if valid, changes the rules from then on
// and the game's own ops, `def.ops` (Go's pass and marking, Backgammon's dice, Connect 5's swap). `def.opOnly(id)` true: the move op
// refuses that id, so only a game op plays it (Backgammon's 'roll:a-b'):
//   def.ops = { [t]: (table, op, pid) => what | true | null }
// A handler sees an op of its type that names the game on the table (op.n === table.n), validates it and applies it, and returns
// what happened (an object, reported with `t` as for the built-in ops), `true`, or null/false to ignore it. It must be a pure
// function of the table and the op, and ignore a resent op (tie it to op.n and a ply, or a counter of its own). It changes the
// table only through `table.play(id)` (a move of the rules', a pass or a roll), `table.decide(result)` (a game ended outside the
// rules: an agreed score), and `table.data`, plain JSON of the game's own that the snapshot keeps (across games: a handler that
// keeps something per game keys it by table.n; under DATA_MAX characters). A handler that throws is ignored, on every page alike.
//
// Options travel as plain JSON (validated: `plain()`, then `def.checkOptions?.(o)`, then `rules.create` must take them) in the sit
// that fixes them, in `new`, and in the snapshot; a page's own settings never change a table by themselves.
import { Match } from '../game/match.js';
import { seedOf } from '../rng.js';

/** At most this many finished games are remembered, to keep the snapshot small. */
export const HISTORY = 50;
/** At most this many in line: more than a room holds (16 by default). */
export const LINE_MAX = 32;
/** A move id is a short string. */
export const ID_MAX = 64;
/** How big the options (and a game's result) may be as JSON, and the game's own `data`. */
export const OPTIONS_MAX = 2048;
export const DATA_MAX = 32768;

const isSeat = (c) => c === 0 || c === 1;
const isCount = (n) => Number.isInteger(n) && n >= 0;
const isPid = (p) => typeof p === 'string' && p.length > 0 && p.length <= 128;
const isObject = (o) => !!o && typeof o === 'object' && !Array.isArray(o);
const cleanName = (s) => (typeof s === 'string' ? s.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 40) : '') || 'Player';

function isPlain(v, depth) {
  if (v === null || typeof v === 'string' || typeof v === 'boolean') return true;
  if (typeof v === 'number') return Number.isFinite(v);
  if (typeof v !== 'object' || depth > 8) return false;
  if (Array.isArray(v)) return v.every((x) => isPlain(x, depth + 1));
  const proto = Object.getPrototypeOf(v);
  if (proto !== Object.prototype && proto !== null) return false;
  return Object.keys(v).every((k) => k !== '__proto__' && isPlain(v[k], depth + 1));
}

/** A copy of `v` if it is plain JSON (null, booleans, finite numbers, strings, arrays, plain objects) of at most `max` characters */
export function plain(v, max = OPTIONS_MAX) {
  if (!isPlain(v, 0)) return undefined;
  const s = JSON.stringify(v);
  return s.length <= max ? JSON.parse(s) : undefined;
}

/** A game's end as the table keeps it: { winner: 0 | 1 | null, reason, …plain JSON }, or null */
export function resultOf(r) {
  const x = plain(r);
  if (!isObject(x) || !(x.winner === 0 || x.winner === 1 || x.winner === null)) return null;
  return typeof x.reason === 'string' && x.reason.length > 0 && x.reason.length <= 40 ? x : null;
}

export class Table {
  /**
   * @param def   the game definition: `rules`, and optionally `ops`, `checkOptions(o) → options | null`, `draws: false`
   * @param state a snapshot (`save()`'s output), or nothing for an empty table
   */
  constructor(def, state) {
    this.def = def;
    this.rules = def.rules;
    this.ops = def.ops || {};
    this.load(state);
  }

  /** Starts over from a snapshot, or from an empty table. Anything malformed: an empty table. */
  load(state) {
    this.n = 1;
    this.seats = [null, null];
    this.names = ['', ''];
    /** The rules of the game on the table: plain JSON, for `rules.create` */
    this.options = {};
    this.moves = [];
    /** How the game ended outside the rules (a resignation, a draw agreed, a game op's decision), or null */
    this.ended = null;
    this.offer = null;
    this.history = [];
    /** Who waits to play, first first: `{ pid, name }`. */
    this.line = [];
    /** The game in which each seat's player sat down: the lower, the longer they have sat. */
    this.since = [1, 1];
    /** Who sat where when the game ended (null while it goes on): the next game sends one of them to the line. */
    this.finished = null;
    /** The game's own state, for its `def.ops`: plain JSON */
    this.data = {};
    const s = isObject(state) ? state : null;
    if (s && isCount(s.n) && s.n >= 1 && Array.isArray(s.seats) && Array.isArray(s.moves) && s.moves.every((u) => typeof u === 'string')) {
      this.n = s.n;
      this.seats = [0, 1].map((c) => (isPid(s.seats[c]) ? s.seats[c] : null));
      this.names = [0, 1].map((c) => (this.seats[c] ? cleanName(s.names?.[c]) : ''));
      this.options = this.optionsOf(s.options) ?? {};
      this.moves = s.moves.slice();
      this.ended = resultOf(s.ended);
      this.offer = isObject(s.offer) && isSeat(s.offer.by) && isCount(s.offer.ply) ? { by: s.offer.by, ply: s.offer.ply } : null;
      this.history = (plain(s.history, DATA_MAX) ?? []).filter(isObject).slice(-HISTORY);
      const seen = new Set(this.seats);
      this.line = (Array.isArray(s.line) ? s.line : [])
        .filter((e) => e && isPid(e.pid) && !seen.has(e.pid) && (seen.add(e.pid), true))
        .slice(0, LINE_MAX)
        .map((e) => ({ pid: e.pid, name: cleanName(e.name) }));
      this.since = [0, 1].map((c) => (isCount(s.since?.[c]) && s.since[c] >= 1 && s.since[c] <= this.n ? s.since[c] : this.n));
      this.finished = Array.isArray(s.finished) ? [0, 1].map((c) => (isPid(s.finished[c]) ? s.finished[c] : null)) : null;
      const data = plain(s.data, DATA_MAX);
      this.data = isObject(data) ? data : {};
    }
    this.match = this.replay();
    if (this.match.over && !this.finished) this.finished = this.seats.slice();
    if (!this.match.over) this.finished = null;
  }

  /** The table as JSON, for a snapshot. */
  save() {
    return {
      n: this.n, seats: this.seats.slice(), names: this.names.slice(), options: plain(this.options, Infinity), moves: this.moves.slice(),
      ended: plain(this.ended, Infinity), offer: this.offer && { ...this.offer }, history: plain(this.history, Infinity),
      line: this.line.map((e) => ({ ...e })), since: this.since.slice(), finished: this.finished && this.finished.slice(),
      data: JSON.parse(JSON.stringify(this.data))
    };
  }

  /** The game on the table, from its moves. A move that will not play (a snapshot from elsewhere) ends the list there. */
  replay() {
    const match = new Match(this.rules, { options: this.options, seed: seedOf(this.n) });
    const played = [];
    for (const id of this.moves) {
      try { match.play(id); played.push(id); } catch { break; }
    }
    this.moves = played;
    if (this.ended) match.decide(this.ended);
    return match;
  }

  /** A match of its own with the table's moves and end: to show, and to animate further, without touching the table's. */
  copy() { return this.match.copy(); }

  /** Options as the table takes them, or null: plain JSON, that the game's check and its rules accept */
  optionsOf(o) {
    let x = plain(o);
    if (!isObject(x)) return null;
    try {
      if (this.def.checkOptions) {
        x = plain(this.def.checkOptions(x));
        if (!isObject(x)) return null;
      }
      this.rules.create(x, seedOf(this.n));
    } catch {
      return null;
    }
    return x;
  }

  /** The seat of a player: 0, 1, or -1 for somebody who watches. */
  seatOf(pid) {
    return pid ? this.seats.indexOf(pid) : -1;
  }

  /** A player's place in line: 0 for the first, or -1 for somebody not in it. */
  placeOf(pid) {
    return pid ? this.line.findIndex((e) => e.pid === pid) : -1;
  }

  get over() { return this.match.over; }
  get turn() { return this.match.turn; }
  get result() { return this.match.result; }

  /**
   * The seat whose player goes to the line when the next game starts, if somebody is waiting: the loser; after a draw, the one who
   * has sat longer (and if they sat down together, seat 0's). -1 when nobody goes: nobody waits, the game is not over or had no
   * moves, or that player got up already.
   */
  leaving() {
    if (!this.line.length || !this.over || !this.moves.length || !this.finished) return -1;
    const w = this.match.result.winner;
    const c = isSeat(w) ? w ^ 1 : this.since[1] < this.since[0] ? 1 : 0;
    return this.finished[c] && this.seats[c] === this.finished[c] ? c : -1;
  }

  /**
   * One op from the log, sent by player `pid`. Returns what happened, for the page to show, or null when the op changed nothing.
   * `filled`, when there, lists the seats that the first in line took because of it.
   */
  apply(op, pid) {
    if (!isObject(op) || typeof op.t !== 'string' || !isPid(pid)) return null;
    const what = this.change(op, pid);
    if (!what) return null;
    // A free seat never waits while somebody does.
    const filled = this.fill();
    if (filled.length) what.filled = filled;
    return what;
  }

  change(op, pid) {
    const mine = this.seatOf(pid);
    switch (op.t) {
      case 'sit': {
        if (!isSeat(op.c) || this.seats[op.c] || mine !== -1) return null;
        // With people waiting, a seat is the first one's.
        if (this.line.length && this.line[0].pid !== pid) return null;
        // The first to sit at an empty table, before its game has begun, sets its rules.
        const empty = !this.seats[0] && !this.seats[1] && !this.moves.length;
        const rules = empty && op.o !== undefined ? this.optionsOf(op.o) : null;
        if (this.line.length) this.line.shift();
        this.seat(op.c, pid, op.name);
        if (rules && JSON.stringify(rules) !== JSON.stringify(this.options)) {
          this.options = rules;
          this.match = this.replay();
          return { t: 'sit', c: op.c, rules: true };
        }
        return { t: 'sit', c: op.c };
      }
      case 'stand': {
        if (mine === -1) return null;
        // Leaving a game that has begun gives it up.
        const lost = !this.over && this.moves.length > 0;
        if (lost) this.resignFor(mine);
        this.seats[mine] = null;
        this.names[mine] = '';
        return { t: 'stand', c: mine, lost };
      }
      case 'line': {
        if (mine !== -1 || this.placeOf(pid) !== -1 || this.line.length >= LINE_MAX) return null;
        this.line.push({ pid, name: cleanName(op.name) });
        return { t: 'line', pid, place: this.line.length - 1 };
      }
      case 'unline': {
        const at = this.placeOf(pid);
        if (at === -1) return null;
        this.line.splice(at, 1);
        return { t: 'unline', pid };
      }
      case 'skip': {
        // A player who is not there, while somebody waits: up to the other player, or to somebody in line, to say.
        const c = op.c;
        if (op.n !== this.n || !isSeat(c) || !this.seats[c] || !this.line.length) return null;
        if (mine !== (c ^ 1) && this.placeOf(pid) === -1) return null;
        const gone = { pid: this.seats[c], name: this.names[c] };
        const lost = !this.over && this.moves.length > 0;
        if (lost) this.resignFor(c);
        // The game that just ended has no leaver now: that seat is somebody else's already.
        this.seats[c] = null;
        this.names[c] = '';
        return { t: 'skip', c, ...gone, lost };
      }
      case 'move': {
        if (op.n !== this.n || this.over || op.ply !== this.moves.length || mine === -1 || mine !== this.turn) return null;
        // a move only a game op may play (Backgammon's rolls online: the dice op's)
        if (this.def.opOnly?.(op.m)) return null;
        const rec = this.play(op.m);
        return rec ? { t: 'move', rec } : null;
      }
      case 'resign': {
        if (op.n !== this.n || this.over || mine === -1) return null;
        this.resignFor(mine);
        return { t: 'resign', c: mine };
      }
      case 'offer': {
        if (this.def.draws === false) return null;
        if (op.n !== this.n || this.over || mine === -1 || op.ply !== this.moves.length) return null;
        if (this.offer && this.offer.ply === op.ply) return null;
        this.offer = { by: mine, ply: op.ply };
        return { t: 'offer', c: mine };
      }
      case 'accept': {
        if (op.n !== this.n || this.over || mine === -1 || !this.offer) return null;
        if (this.offer.ply !== op.ply || this.offer.ply !== this.moves.length || this.offer.by === mine) return null;
        this.end({ winner: null, reason: 'agreed' });
        return { t: 'accept', c: mine };
      }
      case 'new': {
        // The players start it, or the first in line, who is next to play.
        if (op.n !== this.n || !(this.over || this.moves.length === 0)) return null;
        if (mine === -1 && this.placeOf(pid) !== 0) return null;
        let out = null;
        if (this.moves.length) {
          const r = this.match.result;
          this.history.push({ names: this.names.slice(), winner: r.winner, reason: r.reason, plies: this.moves.length });
          if (this.history.length > HISTORY) this.history.shift();
          const c = this.leaving();
          if (c !== -1) {
            // The first in line takes the seat; the one who leaves it goes to the back.
            const next = this.line.shift();
            out = { c, pid: this.seats[c], name: this.names[c] };
            this.line.push({ pid: out.pid, name: out.name });
            this.seat(c, next.pid, next.name, this.n + 1);
          }
        }
        // The players change sides: the one who stays plays the other side, and somebody new takes what is left.
        this.seats.reverse();
        this.names.reverse();
        this.since.reverse();
        this.n += 1;
        const rules = op.o !== undefined ? this.optionsOf(op.o) : null;
        if (rules) this.options = rules;
        this.moves = [];
        this.ended = null;
        this.offer = null;
        this.finished = null;
        this.match = this.replay();
        return out ? { t: 'new', n: this.n, out } : { t: 'new', n: this.n };
      }
      default: {
        // The game's own op
        if (!Object.prototype.hasOwnProperty.call(this.ops, op.t) || typeof this.ops[op.t] !== 'function' || op.n !== this.n) return null;
        let r;
        try { r = this.ops[op.t](this, op, pid); } catch { return null; }
        if (!r) return null;
        return isObject(r) ? { t: op.t, ...r } : { t: op.t };
      }
    }
  }

  // ---- for the game's ops (and the built-in ones)

  /** Plays move `id` of the rules' for the side on move: the move op's, or a game op's (a pass, a roll). Its record, or null */
  play(id) {
    if (this.over || typeof id !== 'string' || !id || id.length > ID_MAX) return null;
    let rec;
    try { rec = this.match.play(id); } catch { return null; }
    this.moves.push(id);
    this.offer = null;
    if (this.over) this.finished = this.seats.slice();
    return rec;
  }

  /** Ends the game outside the rules (Go's agreed score): `result` is { winner: 0 | 1 | null, reason, …plain JSON }. Whether it did */
  decide(result) {
    const r = resultOf(result);
    if (!r || this.over) return false;
    this.end(r);
    return true;
  }

  seat(c, pid, name, since = this.n) {
    this.seats[c] = pid;
    this.names[c] = cleanName(name);
    this.since[c] = since;
  }

  /** Free seats go to the first in line. Returns who sat where. */
  fill() {
    const filled = [];
    for (const c of [0, 1]) {
      if (this.seats[c] || !this.line.length) continue;
      const next = this.line.shift();
      this.seat(c, next.pid, next.name);
      filled.push({ c, pid: next.pid });
    }
    return filled;
  }

  /** As Match.resign has it, so that the controller's match, decided with `ended`, matches */
  resignFor(c) { this.end({ winner: c ^ 1, reason: 'resign', by: c }); }

  end(result) {
    this.ended = result;
    this.offer = null;
    this.finished = this.seats.slice();
    this.match.decide(result);
  }

  /** What every page should agree on, for the tests: the game, the seats, the line, the rules, the moves, the end, the game's data. */
  fingerprint() {
    const r = this.match.result;
    const key = this.match.state?.key;
    return [
      this.n, this.seats.join(','), this.line.map((e) => e.pid).join(','), JSON.stringify(this.options), this.moves.join(' '),
      typeof key === 'string' ? key : '', r ? `${r.winner}:${r.reason}` : '-', JSON.stringify(this.data)
    ].join('|');
  }
}
