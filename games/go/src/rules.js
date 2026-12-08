// Go, as pure functions over plain state (the rules interface in shared/API.md).
//
// Rules (ai/plan_0.md, Decision 4): Chinese area scoring, positional superko, no suicide. Komi 7.5 on 9×9, 13×13 and 19×19; 7×7 uses
// komi 9 (its solved fair value, so a draw is possible). Handicap stones go on the star points, White moves first, and komi is 0.5.
// Capture Go (the default on 5×5, a setting on any board): the first to capture `target` stones (1, 3 or 5) wins.
//
// The end of a game is part of the rules, so it plays the same against the bot, with a friend, online and in a replay:
//   1. two passes in a row end play; the stones that look dead are marked (a quick, deterministic estimate: board.js estimateDead);
//   2. marking: the side on turn may toggle a chain dead or alive ('mark:D4', the turn stays), then says 'done' (the turn passes), or
//      'resume' to play on (the same side moves). When both have said 'done' in a row with no toggle between, the marking stands;
//   3. the board is counted by area with the marking (stones plus surrounded points; komi to White).
// In Capture Go two passes count the board as it stands (no marking).
//
// State: { n, b: [cells] (0 empty, 1 black, 2 white), turn (0 Black, 1 White), passes, caps: [taken by Black, by White], ko, hash,
//          past: [hashes of the earlier positions], phase: 'play' | 'mark' | 'done', dead: [points], agreed: -1 | side,
//          mode: 'go' | 'capture', target, komi, handicap, key }
// Moves: { id: 'D4', at: point, captures: [points] } | { id: 'pass' } | { id: 'done' } | { id: 'resume' } |
//        { id: 'mark:D4', at: point, mark: true, instant: true } (instant: a tap toggles at once, with no ghost stone first)
import {
  EMPTY, BLACK, WHITE, colorOf, other, nameOf, parsePoint, neighbours, chainAt, chains, hashOf, hashToggle, areaScore, areaMap,
  handicapPoints, estimateDead
} from './board.js';

export const SIDE_NAMES = ['Black', 'White'];
export const SIZES = [5, 7, 9, 13, 19];

/** The komi a board size plays with by default */
export function defaultKomi(n, handicap = 0) {
  if (handicap >= 2) return 0.5;
  return n === 7 ? 9 : 7.5;
}

/** The match options, filled in: { size, mode, target, komi, handicap } (a lesson's `setup` passes through) */
export function normalize(options = {}) {
  const setup = options.setup ?? null;
  const size = Number(setup?.size ?? options.size ?? 9);
  const n = Number.isInteger(size) && size >= 3 && size <= 19 ? size : 9;
  const mode = (setup?.mode ?? options.mode ?? (n === 5 ? 'capture' : 'go')) === 'capture' ? 'capture' : 'go';
  const target = [1, 2, 3, 5, 10].includes(Number(setup?.target ?? options.target)) ? Number(setup?.target ?? options.target) : 1;
  const handicap = mode === 'go' && !setup ? Math.max(0, Math.min(9, Number(options.handicap) | 0)) : 0;
  const k = Number(setup?.komi ?? options.komi);
  const komi = Number.isFinite(k) && Math.abs(k) <= 50 ? k : mode === 'capture' ? 0 : defaultKomi(n, handicap >= 2 ? handicap : 0);
  return { n, mode, target, komi, handicap: handicap >= 2 ? handicap : 0 };
}

function keyOf(s) {
  return `${s.hash}:${s.turn}:${s.passes}:${s.phase}:${s.agreed}:${s.dead.join('.')}`;
}

/** A point from a name or a number */
function pointOf(v, n) {
  if (typeof v === 'number') return v >= 0 && v < n * n ? v : null;
  return parsePoint(v, n);
}

/**
 * The starting position, or a position set up for a lesson: setup = { size, black: ['D4', …], white: […], turn, mode, target, komi,
 * caps: [b, w] }
 */
export function create(options = {}, seed = 1) {
  const o = normalize(options);
  const n = o.n;
  const b = new Array(n * n).fill(EMPTY);
  let turn = 0;
  const setup = options.setup;
  if (setup) {
    for (const [list, color] of [[setup.black, BLACK], [setup.white, WHITE]]) {
      for (const v of list ?? []) {
        const p = pointOf(v, n);
        if (p === null) throw new Error(`setup: ${v} is not on a ${n}×${n} board`);
        if (b[p]) throw new Error(`setup: two stones on ${nameOf(p, n)}`);
        b[p] = color;
      }
    }
    for (const c of chains(b, n)) if (!c.libs.length) throw new Error(`setup: the chain at ${nameOf(c.stones[0], n)} has no liberty`);
    turn = setup.turn === 1 ? 1 : 0;
  } else if (o.handicap) {
    for (const p of handicapPoints(n, o.handicap)) b[p] = BLACK;
    turn = 1;
  }
  const state = {
    n, b, turn, passes: 0, caps: setup?.caps ? [setup.caps[0] | 0, setup.caps[1] | 0] : [0, 0], ko: -1, hash: hashOf(b), past: [],
    phase: 'play', dead: [], agreed: -1, mode: o.mode, target: o.target, komi: o.komi, handicap: o.handicap, seed
  };
  state.key = keyOf(state);
  return state;
}

export const turn = (state) => state.turn;

/** What a stone of the side to move at p would do: { captures, suicide, hash } (p empty) */
export function probe(state, p, table = null) {
  const { n, b } = state;
  const color = colorOf(state.turn), opp = other(color);
  const info = table ?? chainTable(state);
  const nb = neighbours(n);
  const captures = [];
  let breathes = false;
  const taken = new Set();
  for (const q of nb[p]) {
    if (b[q] === EMPTY) { breathes = true; continue; }
    const c = info.chains[info.at[q]];
    if (b[q] === color) { if (c.libs.length >= 2) breathes = true; }
    else if (b[q] === opp && c.libs.length === 1 && !taken.has(info.at[q])) {
      taken.add(info.at[q]);
      captures.push(...c.stones);
    }
  }
  const suicide = !breathes && !captures.length;
  const hash = hashToggle(state.hash, [[p, color], ...captures.map((s) => [s, opp])]);
  return { captures, suicide, hash };
}

/** Every chain and which chain each stone belongs to */
export function chainTable(state) {
  const { n, b } = state;
  const list = chains(b, n);
  const at = new Int32Array(n * n).fill(-1);
  list.forEach((c, i) => { for (const s of c.stones) at[s] = i; });
  return { chains: list, at };
}

/** Why a stone can't go on p: null if it can, else 'occupied' | 'suicide' | 'ko' | 'superko' | 'phase' */
export function illegalReason(state, p, table = null) {
  if (state.phase !== 'play') return 'phase';
  if (state.b[p] !== EMPTY) return 'occupied';
  const r = probe(state, p, table);
  if (r.suicide) return 'suicide';
  if (r.hash === state.past[state.past.length - 1]) return 'ko';
  if (state.past.includes(r.hash)) return 'superko';
  return null;
}

export function legal(state) {
  const { n, b } = state;
  if (state.phase === 'done') return [];
  if (state.phase === 'mark') {
    const out = [];
    for (let p = 0; p < n * n; p++) if (b[p]) out.push({ id: `mark:${nameOf(p, n)}`, at: p, mark: true, instant: true });
    out.push({ id: 'done' }, { id: 'resume' });
    return out;
  }
  const table = chainTable(state);
  const past = new Set(state.past);
  const out = [];
  for (let p = 0; p < n * n; p++) {
    if (b[p] !== EMPTY) continue;
    const r = probe(state, p, table);
    if (r.suicide || past.has(r.hash)) continue;
    out.push({ id: nameOf(p, n), at: p, captures: r.captures });
  }
  out.push({ id: 'pass' });
  return out;
}

const sorted = (xs) => xs.slice().sort((a, b) => a - b);

/** The stones of the chain through p */
function chainStones(state, p) { return chainAt(state.b, state.n, p)?.stones ?? []; }

export function play(state, move) {
  const s = state;
  const side = s.turn;
  const base = {
    n: s.n, b: s.b, turn: s.turn, passes: s.passes, caps: s.caps, ko: -1, hash: s.hash, past: s.past, phase: s.phase, dead: s.dead,
    agreed: s.agreed, mode: s.mode, target: s.target, komi: s.komi, handicap: s.handicap, seed: s.seed
  };
  let next, rec;
  if (move.id === 'pass') {
    next = { ...base, turn: side ^ 1, passes: s.passes + 1 };
    if (next.passes >= 2) {
      if (s.mode === 'capture') next.phase = 'done';
      else {
        next.phase = 'mark';
        next.dead = estimateDead(s.b, s.n, colorOf(next.turn));
        next.agreed = -1;
      }
    }
    rec = { change: {}, pass: true, ends: next.phase !== 'play' };
  } else if (move.mark) {
    const stones = chainStones(s, move.at);
    const set = new Set(s.dead);
    const wasDead = set.has(move.at);
    for (const p of stones) { if (wasDead) set.delete(p); else set.add(p); }
    next = { ...base, dead: sorted([...set]), agreed: -1 };
    rec = { change: {}, mark: { points: stones, dead: !wasDead } };
  } else if (move.id === 'done') {
    if (s.agreed === (side ^ 1)) next = { ...base, phase: 'done' };
    else next = { ...base, agreed: side, turn: side ^ 1 };
    rec = { change: {}, done: true, ends: next.phase === 'done' };
  } else if (move.id === 'resume') {
    next = { ...base, phase: 'play', passes: 0, dead: [], agreed: -1 };
    rec = { change: {}, resume: true };
  } else {
    const p = move.at;
    const color = colorOf(side);
    const r = probe(s, p);
    const b = s.b.slice();
    b[p] = color;
    for (const q of r.captures) b[q] = EMPTY;
    const caps = s.caps.slice();
    caps[side] += r.captures.length;
    next = { ...base, b, turn: side ^ 1, passes: 0, caps, hash: r.hash, past: [...s.past, s.hash] };
    if (r.captures.length === 1) {
      const own = chainAt(b, s.n, p);
      if (own.stones.length === 1 && own.libs.length === 1) next.ko = r.captures[0];
    }
    if (s.mode === 'capture' && caps[side] >= s.target) next.phase = 'done';
    rec = {
      change: { adds: [{ point: p, piece: { side } }], removes: r.captures.slice() },
      at: p, captured: r.captures.slice(), color, atari: ataris(next, p)
    };
  }
  next.key = keyOf(next);
  return { state: next, rec };
}

/** The opposing chains next to p that a stone there has put in atari (one liberty left): [{ stones, lib }] */
function ataris(state, p) {
  const { n, b } = state;
  const out = [];
  const seen = new Set();
  const color = b[p];
  for (const q of neighbours(n)[p]) {
    if (b[q] !== other(color) || seen.has(q)) continue;
    const c = chainAt(b, n, q);
    c.stones.forEach((x) => seen.add(x));
    if (c.libs.length === 1) out.push({ stones: c.stones, lib: c.libs[0] });
  }
  return out;
}

/** The count: { black, white, komi, margin (Black − White, komi in), winner, stones, territory, owner } with the marking */
export function scoreOf(state, dead = state.dead) {
  const sc = areaScore(state.b, state.n, dead);
  const komi = state.mode === 'capture' ? 0 : state.komi;
  const margin = sc.black - sc.white - komi;
  return { ...sc, komi, margin, winner: margin > 0 ? 0 : margin < 0 ? 1 : null };
}

const pts = (x) => `${x} point${x === 1 ? '' : 's'}`;

export function result(state) {
  if (state.phase !== 'done') return null;
  if (state.mode === 'capture') {
    for (const side of [0, 1]) {
      if (state.caps[side] >= state.target) {
        return { winner: side, reason: state.target === 1 ? 'capture' : `took ${state.target} stones first`, caps: state.caps.slice() };
      }
    }
  }
  const sc = scoreOf(state);
  const w = Math.abs(sc.margin);
  const tally = `Black ${sc.black}, White ${sc.white}${sc.komi ? ` + ${sc.komi}` : ''}`;
  return {
    winner: sc.winner,
    reason: sc.winner === null ? `a tie: ${tally}` : `by ${pts(w)} (${tally})`,
    score: { black: sc.black, white: sc.white, komi: sc.komi }
  };
}

/** Every stone, for the view: [{ point, piece: { side, dead } }] */
export function pieces(state) {
  const out = [];
  const dead = state.phase === 'play' ? null : new Set(state.dead);
  for (let p = 0; p < state.b.length; p++) {
    if (state.b[p]) out.push({ point: p, piece: { side: state.b[p] - 1, dead: !!dead?.has(p) } });
  }
  return out;
}

/** Who holds each point at the count (the marking applied): Int8Array 1 Black, 2 White, 0 neither */
export const territory = (state) => areaMap(state.b, state.n, state.phase === 'play' ? [] : state.dead);

export const RESULT_TEXT = {
  capture: 'by the first capture', resign: 'by resignation', agreed: 'agreed'
};

export const rules = { create, turn, legal, play, result, pieces };
export default rules;
