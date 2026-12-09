// Backgammon, as pure functions over plain state (the rules interface in shared/API.md).
//
// The board as the shared PointsBoard numbers it (render/boards/points.js): ids 0–23 are the points as White (side 0) counts them,
// id = point − 1, so id 0 is White's 1-point and id 23 its 24-point. Black (side 1) counts the other way: its point n is id 24 − n.
// BAR[side] = 24 + side, OFF[side] = 26 + side. White moves from id 23 down to 0 and bears off below it; Black moves up.
// Two more ids name things to tap: DICE (the dice's place, to roll) and CUBE (the doubling cube, to double). A play's path is its
// steps' from and to ids in order (the input makes it a step at a time; the last step makes it). Double, take and drop have no point:
// they are buttons too (def.actions, whose id is the move's).
//
// The rules (Decision 4 in ai/plan_0.md): standard backgammon. The opening roll (one die each, again on a tie) decides who starts,
// with those two dice. A play must use both dice if it can, all four of a double if it can, and the higher die if only one can be
// used. The doubling cube: before rolling, a side that owns the cube (or with the cube in the middle) may double; the other takes
// (and owns the cube at twice the value) or drops (and loses the cube's value). A gammon (the loser bore off none) counts double, a
// backgammon (and still has a checker on the bar or in the winner's home board) triple. No Jacoby rule, beavers or automatic
// doubles. Matches to N points with the Crawford rule (no doubling in the game after a side reaches N − 1) are an option.
//
// A turn is three kinds of move in the match's list: 'roll' (or 'double', then 'take' or 'drop'), then the play: the whole turn,
// both dice (or four), as one move whose id lists its single-die steps, from the mover's own point numbers ('13/8 13/10',
// 'bar/22* 6/off'). The dice of every roll come from the game's seed and the roll's number (so a takeback keeps that turn's dice,
// and a saved game replays the same), except online: there, `chain` is set, and a roll is 'roll:a-b' with dice from both players'
// hash chains (src/roomdice.js); only that op may play it.
//
// State: { p: [24 counts by board id, + White, − Black], bar: [w, b], off: [w, b], turn, phase: 'roll' | 'move' | 'doubled' | 'over',
//          dice: [a, b] | null, shown: { side, dice } | null (the last roll, still lying on the board), cube, owner (-1 centre),
//          rolls, seed, opt: { cube, chain, match, diceSeed }, result, key }
export const SIDE_NAMES = ['White', 'Black'];
export const BAR = [24, 25];
export const OFF = [26, 27];
export const DICE = 28;
export const CUBE = 29;
export const CHECKERS = 15;

// ---------------------------------------------------------------- the compact position (the move generator, and the bot)

/** The width of a side in a position: its own points 0–23 (point 1–24), then its bar (24) and borne-off checkers (25) */
export const W = 26;

/** A side's own point index (0 = its 1-point) → board id */
export const boardId = (s, i) => (s === 0 ? i : 23 - i);
/** Board id → a side's own point index */
export const ownIndex = (s, id) => (s === 0 ? id : 23 - id);

/** Int8Array(52) from a state: pos[s * 26 + i] side s's checkers on its own point i + 1; [s * 26 + 24] its bar; [s * 26 + 25] off */
export function posOf(state) {
  const pos = new Int8Array(2 * W);
  for (let id = 0; id < 24; id++) {
    const v = state.p[id];
    if (v > 0) pos[id] = v;
    else if (v < 0) pos[W + 23 - id] = -v;
  }
  pos[24] = state.bar[0]; pos[W + 24] = state.bar[1];
  pos[25] = state.off[0]; pos[W + 25] = state.off[1];
  return pos;
}

/** The board of a position, as a state keeps it: { p, bar, off } */
export function boardOf(pos) {
  const p = new Array(24).fill(0);
  for (let i = 0; i < 24; i++) {
    if (pos[i]) p[i] = pos[i];
    if (pos[W + i]) p[23 - i] = -pos[W + i];
  }
  return { p, bar: [pos[24], pos[W + 24]], off: [pos[25], pos[W + 25]] };
}

/** A short string naming a position (52 small numbers as characters) */
export const keyOfPos = (pos) => String.fromCharCode.apply(null, pos);

function allHome(pos, o) {
  for (let k = 6; k <= 24; k++) if (pos[o + k]) return false;
  return true;
}

/** Whether side s may move a checker from its own point index i (24: the bar) by d pips */
export function canStep(pos, s, i, d) {
  const o = s * W, q = W - o;
  if (!pos[o + i]) return false;
  if (i !== 24 && pos[o + 24]) return false; // a checker on the bar enters first
  const to = i - d;
  if (to >= 0) return pos[q + 23 - to] < 2;
  if (!allHome(pos, o)) return false;
  if (to === -1) return true;
  for (let k = i + 1; k < 6; k++) if (pos[o + k]) return false; // a higher die bears off only from the highest point
  return true;
}

/** Moves the checker (no checks); returns whether it hit a blot */
export function doStep(pos, s, i, d) {
  const o = s * W, q = W - o;
  pos[o + i]--;
  const to = i - d;
  if (to < 0) { pos[o + 25]++; return false; }
  let hit = false;
  if (pos[q + 23 - to] === 1) { pos[q + 23 - to] = 0; pos[q + 24]++; hit = true; }
  pos[o + to]++;
  return hit;
}

export function undoStep(pos, s, i, d, hit) {
  const o = s * W, q = W - o;
  pos[o + i]++;
  const to = i - d;
  if (to < 0) { pos[o + 25]--; return; }
  pos[o + to]--;
  if (hit) { pos[q + 24]--; pos[q + 23 - to] = 1; }
}

/**
 * Every distinct play for side s with dice d1, d2 (a double: four steps): [{ steps: [[from, to, hit, die]], pos, used, key }], one per
 * resulting position. `from`/`to` are the side's own point indices (from 24: the bar; to < 0: off). As many dice as can be played,
 * and the higher die when only one can. An empty list: no legal play.
 */
export function genPlays(pos, s, d1, d2) {
  const out = new Map();
  let max = 0;
  const steps = [];
  const record = (used) => {
    if (used < max) return;
    if (used > max) { max = used; out.clear(); }
    const key = keyOfPos(pos);
    if (!out.has(key)) out.set(key, { steps: steps.slice(), pos: pos.slice(), used, key });
  };
  if (d1 === d2) {
    // all four steps with the same die: checkers taken from the highest point down, which reaches every position once
    const dfs = (n, top) => {
      if (n === 4) { record(4); return; }
      let any = false;
      for (let i = top; i >= 0; i--) {
        if (!canStep(pos, s, i, d1)) continue;
        any = true;
        const hit = doStep(pos, s, i, d1);
        steps.push([i, i - d1, hit, d1]);
        dfs(n + 1, i);
        steps.pop();
        undoStep(pos, s, i, d1, hit);
      }
      if (!any) record(n);
    };
    dfs(0, 24);
  } else {
    const dfs = (a, b, n) => {
      if (n === 2) { record(2); return; }
      const d = n === 0 ? a : b;
      let any = false;
      for (let i = 24; i >= 0; i--) {
        if (!canStep(pos, s, i, d)) continue;
        any = true;
        const hit = doStep(pos, s, i, d);
        steps.push([i, i - d, hit, d]);
        dfs(a, b, n + 1);
        steps.pop();
        undoStep(pos, s, i, d, hit);
      }
      if (!any) record(n);
    };
    dfs(d1, d2, 0);
    dfs(d2, d1, 0);
    if (max === 1) {
      // only one die can be played: the higher one, if it can
      const high = Math.max(d1, d2);
      const withHigh = [...out.values()].filter((p) => p.steps[0][3] === high);
      if (withHigh.length) return withHigh;
    }
  }
  if (max === 0) return [];
  return [...out.values()];
}

/** Pips side s still has to travel */
export function pips(pos, s) {
  const o = s * W;
  let n = pos[o + 24] * 25;
  for (let i = 0; i < 24; i++) n += pos[o + i] * (i + 1);
  return n;
}

/** The highest own point index side s has a checker on (24: the bar), or -1 */
export function rearmost(pos, s) {
  const o = s * W;
  for (let i = 24; i >= 0; i--) if (pos[o + i]) return i;
  return -1;
}

/** Whether the two sides can still hit each other (no contact: a race) */
export function contact(pos) {
  const a = rearmost(pos, 0), b = rearmost(pos, 1);
  if (a < 0 || b < 0) return false;
  return a + b > 23;
}

/**
 * The play automatic bearing off makes (the autoBear setting): once there's no contact and all the mover's checkers are home, the play
 * that bears off the most, then leaves the fewest pips, then covers the most home points (fewer gaps for the next roll). Else null.
 */
export function bearOffPlay(state) {
  if (state.phase !== 'move' || !state.dice) return null;
  const s = state.turn, pos = posOf(state), o = s * W;
  if (contact(pos)) return null;
  for (let i = 6; i <= 24; i++) if (pos[o + i]) return null;
  let best = null;
  for (const pl of genPlays(pos, s, state.dice[0], state.dice[1])) {
    const q = pl.pos;
    let covered = 0;
    for (let i = 0; i < 6; i++) if (q[o + i]) covered++;
    const score = q[o + 25] * 10000 - pips(q, s) * 10 + covered;
    if (!best || score > best.score) best = { score, id: playId(pl.steps) };
  }
  return best?.id ?? null;
}

// ---------------------------------------------------------------- notation

const pointName = (i) => (i >= 24 ? 'bar' : String(i + 1));
const toName = (to) => (to < 0 ? 'off' : String(to + 1));
const fromRank = (i) => i + 1; // bar = 25
const toRank = (to) => (to < 0 ? 0 : to + 1);

/** A play's id: its single-die steps in the mover's point numbers, highest first: '24/18* 13/11', 'bar/22 6/off' */
export function playId(steps) {
  return steps
    .slice()
    .sort((a, b) => fromRank(b[0]) - fromRank(a[0]) || toRank(b[1]) - toRank(a[1]))
    .map(([from, to, hit]) => `${pointName(from)}/${toName(to)}${hit ? '*' : ''}`)
    .join(' ');
}

/**
 * The usual short way to write a play: a checker's steps joined ('24/13' for 24/18 18/13; a hit on the way stays: '24/18*\/13'),
 * the same move twice as '8/5(2)'
 */
export function describePlay(steps) {
  const chains = [];
  for (const [from, to, hit] of steps) {
    const c = chains.find((x) => x.to === from && x.to >= 0 && !x.closed);
    if (c) { c.parts.push({ to, hit }); c.to = to; }
    else chains.push({ from, to, parts: [{ to, hit }] });
  }
  const names = chains.map((c) => {
    let s = pointName(c.from);
    c.parts.forEach((p, k) => {
      const last = k === c.parts.length - 1;
      if (p.hit || last) s += `/${toName(p.to)}${p.hit ? '*' : ''}`;
    });
    return s;
  });
  names.sort((a, b) => parseRank(b) - parseRank(a));
  const counted = [];
  for (const n of names) {
    const c = counted.find((x) => x.n === n);
    if (c) c.k++; else counted.push({ n, k: 1 });
  }
  return counted.map((c) => (c.k > 1 ? `${c.n}(${c.k})` : c.n)).join(' ');
}
const parseRank = (n) => (n.startsWith('bar') ? 25 : parseInt(n, 10));

// ---------------------------------------------------------------- dice

function mulberry32(a) {
  a >>>= 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const mixSeed = (seed, k) => (Math.imul((seed >>> 0) ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(k + 1, 0xc2b2ae35)) >>> 0;
const die = (rng) => 1 + Math.floor(rng() * 6);

/** The dice of roll number k (1, 2, …) of a game: from its seed, so a takeback or a replay rolls the same */
export function diceFor(seed, k) {
  const rng = mulberry32(mixSeed(seed, k));
  return [die(rng), die(rng)];
}

/** The opening roll: one die each (White's first), again while they tie */
export function openingRoll(seed) {
  const rng = mulberry32(mixSeed(seed, 0));
  for (;;) {
    const a = die(rng), b = die(rng);
    if (a !== b) return [a, b];
  }
}

// ---------------------------------------------------------------- the game

const START = { 24: 2, 13: 5, 8: 3, 6: 5 };

/**
 * The options a game is played by: { cube: true, match: null | { to, score: [w, b], crawford }, chain: false, diceSeed, setup }.
 * A lesson's `setup`: { w: { point: count }, b: { point: count } (each in its own point numbers, 25 for the bar), turn,
 * dice: [a, b] (to move now) or none (to roll), cube, owner, rolls: [[a, b], …] (the dice of the rolls after it, in order: a lesson's
 * script; past the list, the seed's) }; whatever isn't on the board is borne off.
 */
export function normalizeOptions(options = {}) {
  const o = options || {};
  const match = o.match && Number.isInteger(o.match.to) && o.match.to > 1 ? {
    to: o.match.to,
    score: Array.isArray(o.match.score) ? [o.match.score[0] | 0, o.match.score[1] | 0] : [0, 0],
    crawford: !!o.match.crawford
  } : null;
  return { cube: o.cube !== false, chain: !!o.chain, match, diceSeed: Number.isInteger(o.diceSeed) ? o.diceSeed >>> 0 : null };
}

function placeSide(p, bar, s, spec) {
  let n = 0;
  for (const [k, v] of Object.entries(spec || {})) {
    const point = Number(k), count = Number(v);
    if (!Number.isInteger(point) || point < 1 || point > 25 || !Number.isInteger(count) || count < 0) throw new Error(`setup: ${k}: ${v}`);
    if (!count) continue;
    if (point === 25) { bar[s] += count; n += count; continue; }
    const id = boardId(s, point - 1);
    if (p[id] !== 0) throw new Error(`setup: both sides on point id ${id}`);
    p[id] = s === 0 ? count : -count;
    n += count;
  }
  if (n > CHECKERS) throw new Error(`setup: ${n} checkers for side ${s}`);
  return n;
}

export function create(options = {}, seed = 1) {
  const opt = normalizeOptions(options);
  const setup = options?.setup;
  const p = new Array(24).fill(0);
  const bar = [0, 0];
  let turn, dice, cube = 1, owner = -1, shown, off;
  const diceSeed = opt.diceSeed ?? (seed >>> 0);
  if (setup) {
    const n0 = placeSide(p, bar, 0, setup.w ?? START);
    const n1 = placeSide(p, bar, 1, setup.b ?? START);
    off = [CHECKERS - n0, CHECKERS - n1];
    turn = setup.turn === 1 ? 1 : 0;
    dice = Array.isArray(setup.dice) && setup.dice.length === 2 && setup.dice.every((d) => Number.isInteger(d) && d >= 1 && d <= 6) ? setup.dice.slice() : null;
    if (Number.isInteger(setup.cube) && setup.cube >= 1) cube = setup.cube;
    if (setup.owner === 0 || setup.owner === 1) owner = setup.owner;
    shown = dice ? { side: turn, dice: dice.slice() } : null;
    const okDie = (d) => Number.isInteger(d) && d >= 1 && d <= 6;
    if (Array.isArray(setup.rolls)) opt.rolls = setup.rolls.filter((r) => Array.isArray(r) && r.length === 2 && r.every(okDie)).map((r) => r.slice());
  } else {
    placeSide(p, bar, 0, START);
    placeSide(p, bar, 1, START);
    off = [0, 0];
    const [a, b] = openingRoll(diceSeed);
    turn = a > b ? 0 : 1;
    dice = [a, b];
    shown = { side: turn, dice: [a, b], opening: true };
  }
  const state = { p, bar, off, turn, phase: dice ? 'move' : 'roll', dice, shown, cube, owner, rolls: 1, seed: diceSeed, opt, result: null };
  if (state.phase === 'move' && !genPlays(posOf(state), turn, dice[0], dice[1]).length) {
    // a set-up roll with nothing to play: the turn passes
    state.phase = 'roll'; state.turn = turn ^ 1; state.dice = null;
  }
  const done = finished(state);
  if (done) { state.result = done; state.phase = 'over'; }
  state.key = keyOf(state);
  return state;
}

export function keyOf(s) {
  return `${s.p.join(',')}|${s.bar.join(',')}|${s.off.join(',')}|${s.turn}${s.phase[0]}${s.dice ? s.dice.join('') : '-'}|${s.cube}${s.owner}`;
}

export const turn = (state) => state.turn;

/** Whether the side to roll may double now */
export function canDouble(state) {
  if (state.phase !== 'roll' || !state.opt.cube) return false;
  if (state.owner !== -1 && state.owner !== state.turn) return false;
  if (state.cube >= 64) return false;
  const m = state.opt.match;
  if (m) {
    if (m.crawford) return false;
    // a cube that can't matter: the doubler's opponent would win the match with what's already on it
    if (m.score[state.turn] + state.cube >= m.to) return false;
  }
  return true;
}

/** The game's end if a side has borne off all 15: { winner, reason: 'single' | 'gammon' | 'backgammon', kind, points } */
function finished(state) {
  for (const w of [0, 1]) {
    if (state.off[w] < CHECKERS) continue;
    const l = w ^ 1;
    let kind = 1;
    if (state.off[l] === 0) {
      kind = 2;
      // the loser still on the bar, or in the winner's home board (the winner's points 1–6)
      let back = state.bar[l] > 0;
      for (let i = 0; i < 6 && !back; i++) {
        const v = state.p[boardId(w, i)];
        if ((l === 0 && v > 0) || (l === 1 && v < 0)) back = true;
      }
      if (back) kind = 3;
    }
    return { winner: w, reason: ['single', 'gammon', 'backgammon'][kind - 1], kind, points: kind * state.cube };
  }
  return null;
}

/** The plays for the state's dice, as legal() offers them (with ids, board-id paths and the steps) */
function playMoves(state) {
  const s = state.turn;
  const plays = genPlays(posOf(state), s, state.dice[0], state.dice[1]);
  return plays.map((pl) => {
    const steps = pl.steps.map(([from, to, hit, d]) => ({
      from, to: to < 0 ? -1 : to, hit, die: d,
      fromId: from === 24 ? BAR[s] : boardId(s, from),
      toId: to < 0 ? OFF[s] : boardId(s, to)
    }));
    const path = [];
    for (const st of steps) path.push(st.fromId, st.toId);
    // drags: one per step, for the test driver (a play moves up to four checkers: its path's ends aren't one checker's)
    // capturePoints: where the play hits (a hit is Backgammon's capture, for the tools that look for one: perf, look)
    return { id: playId(pl.steps), kind: 'play', steps, path, drags: steps.map((st) => [st.fromId, st.toId]),
      capturePoints: steps.filter((st) => st.hit).map((st) => st.toId), key: pl.key, used: pl.used };
  });
}

export function legal(state) {
  if (state.result || state.phase === 'over') return [];
  if (state.phase === 'roll') {
    const out = state.opt.chain ? chainRolls() : [{ id: 'roll', kind: 'roll', path: [DICE] }];
    if (canDouble(state)) out.push({ id: 'double', kind: 'double' });
    return out;
  }
  if (state.phase === 'doubled') return [{ id: 'take', kind: 'take' }, { id: 'drop', kind: 'drop' }];
  return playMoves(state);
}

/** Online, a roll's dice are in its id ('roll:5-3'), and only the room's dice op plays one (src/roomdice.js) */
function chainRolls() {
  const out = [];
  for (let a = 1; a <= 6; a++) for (let b = 1; b <= 6; b++) out.push({ id: `roll:${a}-${b}`, kind: 'roll', path: [DICE], dice: [a, b] });
  return out;
}

const copyState = (s) => ({ ...s, p: s.p.slice(), bar: s.bar.slice(), off: s.off.slice() });

export function play(state, move) {
  const side = state.turn;
  const next = copyState(state);
  let rec;
  switch (move.kind) {
    case 'roll': {
      const dice = move.dice ? move.dice.slice() : state.opt.rolls?.[state.rolls - 1]?.slice() ?? diceFor(state.seed, state.rolls);
      next.dice = dice;
      next.rolls = state.rolls + 1;
      next.shown = { side, dice: dice.slice() };
      next.phase = 'move';
      const any = genPlays(posOf(next), side, dice[0], dice[1]).length > 0;
      if (!any) { next.phase = 'roll'; next.turn = side ^ 1; next.dice = null; }
      rec = { kind: 'roll', side, dice, blocked: !any, before: state.shown, roll: state.rolls };
      break;
    }
    case 'double':
      next.phase = 'doubled';
      next.turn = side ^ 1;
      rec = { kind: 'double', side, value: state.cube * 2, cubeBefore: { cube: state.cube, owner: state.owner } };
      break;
    case 'take':
      next.cube = state.cube * 2;
      next.owner = side;
      next.phase = 'roll';
      next.turn = side ^ 1;
      rec = { kind: 'take', side, value: next.cube, cubeBefore: { cube: state.cube, owner: state.owner } };
      break;
    case 'drop':
      next.phase = 'over';
      next.result = { winner: side ^ 1, reason: 'drop', kind: 1, points: state.cube };
      rec = { kind: 'drop', side, value: state.cube };
      break;
    default: {
      const pos = posOf(state);
      for (const st of move.steps) doStep(pos, side, st.from, st.die);
      Object.assign(next, boardOf(pos));
      next.dice = null;
      next.phase = 'roll';
      next.turn = side ^ 1;
      const done = finished(next);
      if (done) { next.result = done; next.phase = 'over'; next.turn = side; }
      rec = { kind: 'play', side, steps: move.steps.map((s) => ({ ...s })), dice: state.dice.slice() };
    }
  }
  next.key = keyOf(next);
  return { state: next, rec };
}

export function result(state) {
  return state.result ?? null;
}

/** Every checker, for tests and the generic tools: [{ point, piece: { side, k } }] (k: its place in the stack) */
export function pieces(state) {
  const out = [];
  for (let id = 0; id < 24; id++) {
    const v = state.p[id];
    for (let k = 0; k < Math.abs(v); k++) out.push({ point: id, piece: { side: v > 0 ? 0 : 1, k } });
  }
  for (const s of [0, 1]) {
    for (let k = 0; k < state.bar[s]; k++) out.push({ point: BAR[s], piece: { side: s, k } });
    for (let k = 0; k < state.off[s]; k++) out.push({ point: OFF[s], piece: { side: s, k } });
  }
  return out;
}

/** How many checkers of each side stand on a board id (0–27) */
export function countAt(state, id) {
  if (id < 24) { const v = state.p[id]; return v > 0 ? [v, 0] : [0, -v]; }
  if (id === BAR[0] || id === BAR[1]) return id === BAR[0] ? [state.bar[0], 0] : [0, state.bar[1]];
  if (id === OFF[0] || id === OFF[1]) return id === OFF[0] ? [state.off[0], 0] : [0, state.off[1]];
  return [0, 0];
}

/**
 * What a game ended now would count for `winner` (a resignation concedes it): 'backgammon' if the loser has borne off none and still
 * has a checker on the bar or in the winner's home board, 'gammon' if it has borne off none, else 'single'
 */
export function kindNow(state, winner) {
  const l = winner ^ 1;
  if (state.off[l] > 0) return 'single';
  if (state.bar[l] > 0) return 'backgammon';
  for (let i = 0; i < 6; i++) {
    const v = state.p[boardId(winner, i)];
    if ((l === 0 && v > 0) || (l === 1 && v < 0)) return 'backgammon';
  }
  return 'gammon';
}

/** The points a finished game is worth to its winner: the rules' own, or for a resignation what the position counts (kindNow) */
export function pointsOf(state, result) {
  if (!result || result.winner === null || result.winner === undefined) return 0;
  if (Number.isInteger(result.points)) return result.points;
  const kind = { single: 1, gammon: 2, backgammon: 3 }[kindNow(state, result.winner)];
  return kind * state.cube;
}

/**
 * The single-die steps a half-made play can go on with: the steps already made (each { from, die }, the mover's own point indices)
 * are a start of some legal play, and each step returned keeps it one. [{ from, to, hit, die }], `to` < 0 for off.
 * `done` is true when the steps already make a whole legal play (its `play` is the legal move). `only`: the position keys of the plays
 * allowed (a lesson waiting for some), or null for every legal play.
 */
export function nextSteps(state, made, only = null) {
  const s = state.turn;
  if (state.phase !== 'move' || !state.dice) return { steps: [], done: false, play: null };
  const plays = genPlays(posOf(state), s, state.dice[0], state.dice[1]);
  if (!plays.length) return { steps: [], done: false, play: null };
  const need = plays[0].used;
  const goal = new Set(plays.map((p) => p.key).filter((k) => !only || only.has(k)));
  const pos = posOf(state);
  const left = state.dice[0] === state.dice[1] ? [state.dice[0], state.dice[0], state.dice[0], state.dice[0]] : state.dice.slice();
  for (const st of made) {
    const k = left.indexOf(st.die);
    if (k < 0 || !canStep(pos, s, st.from, st.die)) return { steps: [], done: false, play: null };
    left.splice(k, 1);
    doStep(pos, s, st.from, st.die);
  }
  if (made.length === need) {
    const key = keyOfPos(pos);
    const play = goal.has(key) ? plays.find((p) => p.key === key) : null;
    return { steps: [], done: !!play, play };
  }
  // can the steps go on from `p` with dice `rest` to reach one of the legal plays' positions, using `n` more steps?
  const memo = new Map();
  const reach = (p, rest, n) => {
    if (n === 0) return goal.has(keyOfPos(p));
    const mk = keyOfPos(p) + rest.join('');
    if (memo.has(mk)) return memo.get(mk);
    let ok = false;
    const tried = new Set();
    for (let k = 0; k < rest.length && !ok; k++) {
      const d = rest[k];
      if (tried.has(d)) continue;
      tried.add(d);
      const others = rest.filter((_, j) => j !== k);
      for (let i = 24; i >= 0 && !ok; i--) {
        if (!canStep(p, s, i, d)) continue;
        const hit = doStep(p, s, i, d);
        ok = reach(p, others, n - 1);
        undoStep(p, s, i, d, hit);
      }
    }
    memo.set(mk, ok);
    return ok;
  };
  const out = [];
  const tried = new Set();
  for (let k = 0; k < left.length; k++) {
    const d = left[k];
    if (tried.has(d)) continue;
    tried.add(d);
    const others = left.filter((_, j) => j !== k);
    for (let i = 24; i >= 0; i--) {
      if (!canStep(pos, s, i, d)) continue;
      const hit = doStep(pos, s, i, d);
      if (reach(pos, others, need - made.length - 1)) out.push({ from: i, to: i - d < 0 ? -1 : i - d, hit, die: d });
      undoStep(pos, s, i, d, hit);
    }
  }
  return { steps: out, done: false, play: null };
}

/** Pip counts of both sides, for the plates */
export function pipCounts(state) {
  const pos = posOf(state);
  return [pips(pos, 0), pips(pos, 1)];
}

/** The points a game's end is worth, resignations included (a resignation counts what the position would: see def.js) */
export const RESULT_TEXT = {
  single: 'a single game', gammon: 'a gammon', backgammon: 'a backgammon', drop: 'the double was dropped', resign: 'by resignation',
  agreed: 'agreed'
};

export const rules = { create, turn, legal, play, result, pieces };
export default rules;
