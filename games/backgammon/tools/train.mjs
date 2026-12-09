// npm run train: the neural evaluation (src/bot/net.js) learned by self-play, TD(λ) as in Tesauro's TD-Gammon. Each game the network
// plays both sides, each choosing the play its own evaluation likes best (one ply); after every play, the side that played moves its
// last estimate toward the new one (TD over its own positions, two plies apart: its own eligibility trace), and at the end toward the
// result. Checkpoints (float weights, JSON) go to --out every 10 000 games, and every --check games the network plays 200 games
// against the hand-written evaluation (eval.js) at one ply, to watch it learn.
//   node tools/train.mjs --games 200000 --hidden 48 --alpha 0.1 --lambda 0.7 --out /tmp/net.json [--from /tmp/net.json]
//   node tools/train.mjs --emit /tmp/net.json        writes src/bot/weights.js from a checkpoint (int8)
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { create, genPlays, posOf, openingRoll, W } from '../src/rules.js';
import { Net, INPUTS, OUTPUTS } from '../src/bot/net.js';
import { gameFor } from '../src/bot/brain.js';
import { over } from '../src/bot/eval.js';

const args = process.argv.slice(2);
const arg = (n, d) => { const i = args.indexOf(`--${n}`); return i >= 0 ? args[i + 1] : d; };

function mulberry32(a) {
  return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const die = (rng) => 1 + Math.floor(rng() * 6);

function load(path) {
  const j = JSON.parse(readFileSync(path, 'utf8'));
  return { net: new Net(j.hidden, Float32Array.from(j.w1), Float32Array.from(j.w2)), games: j.games ?? 0 };
}
function save(path, net, games) {
  writeFileSync(path, JSON.stringify({ hidden: net.hidden, games, w1: Array.from(net.w1), w2: Array.from(net.w2) }));
}

if (arg('emit')) {
  const { net, games } = load(arg('emit'));
  const p = net.pack();
  const out = fileURLToPath(new URL('../src/bot/weights.js', import.meta.url));
  writeFileSync(out, `// The neural evaluation's weights (src/bot/net.js): ${p.hidden} hidden units, trained by tools/train.mjs over ${games} self-play games,\n// int8 with one scale per layer. Generated: don't edit.\nexport const WEIGHTS = ${JSON.stringify(p)};\n`);
  console.log(`wrote ${out}: ${p.data.length} characters of base64`);
  process.exit(0);
}

const hidden = Number(arg('hidden', 48));
const alpha0 = Number(arg('alpha', 0.1));
const lambda = Number(arg('lambda', 0.7));
const total = Number(arg('games', 100000));
const out = arg('out', '/tmp/net.json');
const check = Number(arg('check', 20000));
const rng = mulberry32(Number(arg('seed', 1)));
let net, done = 0;
if (arg('from')) ({ net, games: done } = load(arg('from')));
else net = Net.random(hidden, rng);
const H = net.hidden;
const N1 = H * INPUTS, N2 = OUTPUTS * (H + 1);

// per side: the eligibility traces (one set per output), the last outputs, and whether there is a last position
const side = [0, 1].map(() => ({ e1: new Float32Array(OUTPUTS * N1), e2: new Float32Array(N2), y: new Float32Array(OUTPUTS), has: false }));

/** Decays a side's traces and adds the gradients of the outputs at the position just evaluated (net.x, net.h, net.y) */
function accumulate(sd) {
  const { x, h, y, w2 } = net;
  const { e1, e2 } = sd;
  for (let i = 0; i < e1.length; i++) e1[i] *= lambda;
  for (let i = 0; i < e2.length; i++) e2[i] *= lambda;
  for (let k = 0; k < OUTPUTS; k++) {
    const dy = y[k] * (1 - y[k]);
    const o2 = k * (H + 1);
    for (let j = 0; j < H; j++) e2[o2 + j] += dy * h[j];
    e2[o2 + H] += dy;
    const ok = k * N1;
    for (let j = 0; j < H; j++) {
      const g = dy * w2[o2 + j] * h[j] * (1 - h[j]);
      if (g === 0) continue;
      const oj = ok + j * INPUTS;
      for (let i = 0; i < INPUTS; i++) if (x[i] !== 0) e1[oj + i] += g * x[i];
    }
  }
}

/** Moves the weights by alpha × (target − last) along a side's traces */
function learn(sd, target, alpha) {
  const { w1, w2 } = net;
  for (let k = 0; k < OUTPUTS; k++) {
    const d = alpha * (target[k] - sd.y[k]);
    if (d === 0) continue;
    const o2 = k * (H + 1);
    for (let j = 0; j <= H; j++) w2[o2 + j] += d * sd.e2[o2 + j];
    const ok = k * N1;
    for (let i = 0; i < N1; i++) w1[i] += d * sd.e1[ok + i];
  }
}

/** One self-play game; returns its length in plays */
function trainGame(alpha) {
  for (const sd of side) { sd.e1.fill(0); sd.e2.fill(0); sd.has = false; }
  const pos = new Int8Array(W * 2 + 1);
  pos.set(posOf(create({ setup: { turn: 0 } })));
  let [a, b] = openingRoll(Math.floor(rng() * 2 ** 32));
  let s = a > b ? 0 : 1;
  let plays = 0;
  for (;;) {
    const list = genPlays(pos, s, a, b);
    if (list.length) {
      let best = null, bestE = -Infinity;
      for (const pl of list) {
        const end = over(pl.pos);
        const e = end !== null ? (s === 0 ? end : -end) * 10 : net.equity(pl.pos, s);
        if (e > bestE) { bestE = e; best = pl; }
      }
      pos.set(best.pos.subarray(0, W * 2));
      plays++;
      const end = over(pos);
      if (end !== null) {
        // the result, for both sides
        const winner = end > 0 ? 0 : 1, gammon = Math.abs(end) >= 2 ? 1 : 0;
        for (const t of [0, 1]) {
          const sd = side[t];
          if (!sd.has) continue;
          learn(sd, t === winner ? [1, gammon, 0] : [0, 0, gammon], alpha);
        }
        return plays;
      }
      // the new estimate for the side that played: learn toward it, then extend the trace
      const sd = side[s];
      net.probs(pos, s); // fills net.x, net.h, net.y
      const y = Float32Array.from(net.y);
      if (sd.has) learn(sd, y, alpha);
      net.probs(pos, s); // again, with the weights just moved, for the gradients
      sd.y.set(net.y);
      accumulate(sd);
      sd.has = true;
    }
    if (plays > 3000) return plays; // a runaway game (the first random nets): dropped
    s ^= 1;
    a = die(rng); b = die(rng);
  }
}

/** 200 games against the hand-written evaluation at one ply: the network's share of wins */
function versusHand(n = 200) {
  const hand = gameFor('full');
  let wins = 0;
  const r2 = mulberry32(12345);
  for (let g = 0; g < n; g++) {
    const pos = new Int8Array(W * 2 + 1);
    pos.set(posOf(create({ setup: { turn: 0 } })));
    let [a, b] = openingRoll(Math.floor(r2() * 2 ** 32));
    let s = a > b ? 0 : 1;
    const netSide = g % 2;
    for (let k = 0; k < 4000; k++) {
      const list = genPlays(pos, s, a, b);
      if (list.length) {
        let best = null, bestE = -Infinity;
        for (const pl of list) {
          const end = over(pl.pos);
          let e;
          if (end !== null) e = (s === 0 ? end : -end) * 10;
          else if (s === netSide) e = net.equity(pl.pos, s);
          else { const q = pl.pos; q[W * 2] = s ^ 1; e = hand.evaluate(q, s); }
          if (e > bestE) { bestE = e; best = pl; }
        }
        pos.set(best.pos.subarray(0, W * 2));
        const end = over(pos);
        if (end !== null) { if ((end > 0 ? 0 : 1) === netSide) wins++; break; }
      }
      s ^= 1;
      a = die(r2); b = die(r2);
    }
  }
  return wins / n;
}

console.log(`train: ${H} hidden, alpha ${alpha0}, lambda ${lambda}, ${total} games from ${done}, out ${out}`);
const t0 = Date.now();
let len = 0;
for (let g = 1; g <= total; g++) {
  const alpha = alpha0 * (done + g < 50000 ? 1 : 0.5);
  len += trainGame(alpha);
  if (g % 1000 === 0) { console.log(`  ${done + g} games, ${(len / 1000).toFixed(0)} plays a game, ${Math.round((Date.now() - t0) / 1000)} s`); len = 0; }
  if (g % 10000 === 0) save(out, net, done + g);
  if (g % check === 0) console.log(`  ${done + g} games: against the hand-written evaluation (one ply, 200 games) ${(100 * versusHand()).toFixed(1)}%`);
}
save(out, net, done + total);
console.log(`train: done in ${Math.round((Date.now() - t0) / 1000)} s`);
