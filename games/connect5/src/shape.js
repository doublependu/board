// The shapes a stone makes, in plain words, for Why?, hints and the lessons (the bot has its own fast tables in bot/engine.js; this is
// small and slow, and loads with the game). Works on the rules' state: b is the board string, n its size.
//   five    five in a row (exactly five with that rule)
//   open4   a four with two ways to five: it can't be stopped
//   four    a four with one way to five: it must be answered
//   open3   a three that can become an open four
//   three   a three that can become a four
import { DIRS, CH, at, nameOf } from './rules.js';

const put = (b, p, ch) => b.slice(0, p) + ch + b.slice(p + 1);

function step(n, p, [dx, dy], k) {
  const x = (p % n) + dx * k, y = Math.floor(p / n) + dy * k;
  return x >= 0 && y >= 0 && x < n && y < n ? y * n + x : -1;
}

function runLen(b, n, p, c, d) {
  let len = 1;
  for (const s of [1, -1]) for (let k = 1; ; k++) { const q = step(n, p, d, k * s); if (q < 0 || b[q] !== CH[c]) break; len++; }
  return len;
}

const isFive = (b, n, p, c, d, exact) => { const l = runLen(b, n, p, c, d); return exact ? l === 5 : l >= 5; };

/** The empty points on the line through p (within four) that would make five through p */
function fiveWays(b, n, p, c, d, exact) {
  const out = [];
  for (let k = -4; k <= 4; k++) {
    if (!k) continue;
    const q = step(n, p, d, k);
    if (q < 0 || b[q] !== '.') continue;
    if (isFive(put(b, q, CH[c]), n, p, c, d, exact)) out.push(q);
  }
  return out;
}

/** The shape along direction d through p, which holds a stone of colour c */
export function shapeDir(b, n, p, c, d, exact = false) {
  if (isFive(b, n, p, c, d, exact)) return 'five';
  const ways = fiveWays(b, n, p, c, d, exact);
  if (ways.length >= 2) return 'open4';
  if (ways.length === 1) return 'four';
  let best = null;
  for (let k = -4; k <= 4; k++) {
    if (!k) continue;
    const q = step(n, p, d, k);
    if (q < 0 || b[q] !== '.') continue;
    const w = fiveWays(put(b, q, CH[c]), n, p, c, d, exact).length;
    if (w >= 2) return 'open3';
    if (w === 1) best = 'three';
  }
  return best;
}

/** The shapes a stone of colour c makes at p (empty: as if placed; or the stone already there), one per direction */
export function shapesAt(state, p, c = at(state, p)) {
  const b = state.b[p] === '.' ? put(state.b, p, CH[c]) : state.b;
  return DIRS.map((d) => shapeDir(b, state.n, p, c, d, state.exact)).filter(Boolean);
}

const RANK = { five: 6, open4: 5, four: 3, open3: 2, three: 1 };

/** The strongest thing a stone at p makes for colour c, named: 'five', 'open4', 'double4', 'four3', 'four', 'double3', 'open3', 'three' */
export function threatAt(state, p, c) {
  const s = shapesAt(state, p, c);
  const n = (k) => s.filter((x) => x === k).length;
  if (n('five')) return 'five';
  if (n('open4')) return 'open4';
  if (n('four') >= 2) return 'double4';
  if (n('four') && n('open3')) return 'four3';
  if (n('four')) return 'four';
  if (n('open3') >= 2) return 'double3';
  if (n('open3')) return 'open3';
  if (n('three')) return 'three';
  return null;
}

/** Every empty point where colour c would make at least `min` (a threatAt name), as [{ p, threat }] */
export function threatPoints(state, c, min = 'four') {
  const out = [];
  const floor = { five: 6, open4: 5, double4: 5, four3: 4, four: 3, double3: 2.5, open3: 2, three: 1 }[min];
  const near = nearPoints(state);
  for (const p of near) {
    const t = threatAt(state, p, c);
    const r = t && { five: 6, open4: 5, double4: 5, four3: 4, four: 3, double3: 2.5, open3: 2, three: 1 }[t];
    if (r >= floor) out.push({ p, threat: t });
  }
  return out;
}

/** The empty points within two of a stone */
export function nearPoints(state, reach = 2) {
  const { n, b } = state;
  const out = [];
  for (let p = 0; p < n * n; p++) {
    if (b[p] !== '.') continue;
    const x = p % n, y = Math.floor(p / n);
    let close = false;
    for (let dy = -reach; dy <= reach && !close; dy++) for (let dx = -reach; dx <= reach && !close; dx++) {
      const xx = x + dx, yy = y + dy;
      if (xx >= 0 && yy >= 0 && xx < n && yy < n && b[yy * n + xx] !== '.') close = true;
    }
    if (close) out.push(p);
  }
  return out;
}

export const THREAT_WORDS = {
  five: 'five in a row', open4: 'an open four', double4: 'two fours at once', four3: 'a four and an open three at once (a four-three)',
  four: 'a four', double3: 'two open threes at once (a three-three)', open3: 'an open three', three: 'a three'
};

export { RANK, nameOf };
