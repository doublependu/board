// npm run sim: the bot's levels against each other, headless: each level against the one below, sides alternating, the dice from
// each game's seed. Checks that no game gets stuck and that every level is stronger than the one below (ai/plan_0.md: each beats
// the level below in at least 55% of games). Dice make single games noisy, so the default is 400 games a pair; the cube is off for
// the win count (--cube to play with it: the points then count too). One worker thread per pair.
//   npm run sim                       every pair, 400 games
//   npm run sim -- --games 200 --pairs 2,5,10 --cube --seed 9
//   npm run sim -- --vs strategy      each strategy (tests/strategies.mjs) against the levels named by --levels
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { fileURLToPath } from 'node:url';
import { Match } from '@board/shared/game/match.js';
const levelElo = (L) => Math.min(2400, 350 + (L - 1) * 230); // as the controller's
import rules, { pointsOf } from '../src/rules.js';
import { createBrain } from '../src/bot/brain.js';
import { STRATEGIES } from '../tests/strategies.mjs';

const MAX_PLIES = 8000;

function mulberry32(a) {
  return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

/** One game: `players[side]` is (match) → id. The points won by side 0 (negative: side 1 won), and the plies */
export function playGame(players, { seed, cube = false }) {
  const match = new Match(rules, { options: { cube }, seed });
  while (!match.over && match.ply < MAX_PLIES) {
    const id = players[match.turn](match);
    if (!id || !match.find(id)) throw new Error(`side ${match.turn} chose ${id}, not legal (${match.legal().map((m) => m.id).slice(0, 5).join(' ')}…)`);
    match.play(id);
  }
  if (!match.over) throw new Error(`game ${seed} stuck at ply ${match.ply}`);
  const r = match.result;
  const pts = pointsOf(match.state, r);
  return { winner: r.winner, points: r.winner === 0 ? pts : -pts, reason: r.reason, plies: match.ply };
}

function botPlayer(brain, elo, seed) {
  return (match) => brain.choose({ options: match.options, seed: match.seed, moves: match.ids.slice(), elo }).id;
}

function runPair({ a, b, games, seed, cube }) {
  const brain = createBrain();
  let wins = 0, points = 0, plies = 0;
  const name = (x) => (typeof x === 'number' ? `L${x}` : x);
  const player = (x, k) => (typeof x === 'number' ? botPlayer(brain, levelElo(x), k) : ((rng) => (m) => STRATEGIES[x](m, rng))(mulberry32(seed + k)));
  for (let g = 0; g < games; g++) {
    const aSide = g % 2;
    const pa = player(a, g * 31 + 1), pb = player(b, g * 31 + 2);
    const players = aSide === 0 ? [pa, pb] : [pb, pa];
    const r = playGame(players, { seed: (seed + g * 7919) >>> 0, cube });
    if (r.winner === aSide) wins++;
    points += aSide === 0 ? r.points : -r.points;
    plies += r.plies;
    if ((g + 1) % 50 === 0) parentPort?.postMessage({ progress: `${name(a)} vs ${name(b)}: ${g + 1} games, ${(100 * wins / (g + 1)).toFixed(1)}%` });
  }
  return { a: name(a), b: name(b), games, wins, rate: wins / games, ppg: points / games, plies: Math.round(plies / games) };
}

if (isMainThread) {
  const args = process.argv.slice(2);
  const arg = (n, d) => { const i = args.indexOf(`--${n}`); return i >= 0 ? args[i + 1] : d; };
  const games = Number(arg('games', 400));
  const seed = Number(arg('seed', 4321));
  const cube = args.includes('--cube');
  let pairs;
  if (arg('vs')) {
    const levels = String(arg('levels', '1,3,5,7,10')).split(',').map(Number);
    pairs = String(arg('vs')).split(',').flatMap((s) => levels.map((L) => ({ a: s, b: L })));
  } else {
    const which = String(arg('pairs', '2,3,4,5,6,7,8,9,10')).split(',').map(Number);
    pairs = which.map((L) => ({ a: L, b: L - 1 }));
  }
  console.log(`sim: ${pairs.length} pairs, ${games} games each, cube ${cube ? 'on' : 'off'}, seed ${seed}`);
  const t0 = Date.now();
  const self = fileURLToPath(import.meta.url);
  const rows = await Promise.all(pairs.map((p) => new Promise((resolve, reject) => {
    const w = new Worker(self, { workerData: { ...p, games, seed, cube } });
    w.on('message', (m) => { if (m.progress) console.log(`  ${m.progress}`); else resolve(m.result); });
    w.on('error', reject);
  })));
  console.log('\n pair            games   wins   rate   points/game  plies  result');
  let ok = true;
  for (const r of rows) {
    const levelPair = /^L\d+$/.test(r.a) && /^L\d+$/.test(r.b);
    const pass = !levelPair || r.rate >= 0.55;
    if (!pass) ok = false;
    console.log(` ${`${r.a} vs ${r.b}`.padEnd(14)}  ${String(r.games).padStart(5)}  ${String(r.wins).padStart(5)}  ${(r.rate * 100).toFixed(1).padStart(5)}%  ${r.ppg.toFixed(2).padStart(11)}  ${String(r.plies).padStart(5)}  ${levelPair ? (pass ? 'PASS' : 'FAIL (< 55%)') : ''}`);
  }
  console.log(`\nsim: ${ok ? 'PASS' : 'FAIL'} in ${Math.round((Date.now() - t0) / 1000)} s`);
  process.exitCode = ok ? 0 : 1;
} else {
  parentPort.postMessage({ result: runPair(workerData) });
}
