// node tools/tune.mjs '<json: [[A, B], ...]>' [games] [size]: A's score against B, for each pair, sides alternating, in worker threads
// (4 a pair). A and B are an elo (goParams) or the brain's own params: { playouts, temperature, oversight, c?, rave? } (c and rave:
// the search's exploration constant and RAVE weight, src/bot/brain.js's C and RAVE by default). For shaping
// src/skill.js's goParams before a sim: e.g. '[[{"playouts":80,"temperature":0.15,"oversight":0.03},{"playouts":40,"temperature":0.3,"oversight":0.1}]]'
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { fileURLToPath } from 'node:url';
import { Match } from '@board/shared/game/match.js';
import rules from '../src/rules.js';
import { createBrain } from '../src/bot/brain.js';
import { goParams } from '../src/skill.js';
const P = (x, n) => (typeof x === 'number' ? goParams(x, n) : { elo: 1200, timeMs: 1e9, ...x });
function game({ a, b, aSide, seed, size }) {
  const brains = [createBrain(), createBrain()];
  const m = new Match(rules, { options: { size }, seed });
  const ps = aSide === 0 ? [P(a, size), P(b, size)] : [P(b, size), P(a, size)];
  while (!m.over && m.ply < size * size * 3) {
    const r = brains[m.turn].choose({ options: m.options, seed: (seed + m.ply * 7919) >>> 0, moves: m.ids.slice(), params: ps[m.turn] });
    m.play(r.id);
  }
  const w = m.over ? m.result.winner : null;
  return w === null ? 0.5 : w === aSide ? 1 : 0;
}
if (!isMainThread) {
  const { a, b, games, size, seed } = workerData;
  let s = 0;
  for (let g = 0; g < games; g++) s += game({ a, b, aSide: g % 2, seed: seed + g * 7919, size });
  parentPort.postMessage(s);
} else {
  const pairs = JSON.parse(process.argv[2]);
  const games = Number(process.argv[3] ?? 16), size = Number(process.argv[4] ?? 9);
  const per = Math.max(2, Math.ceil(games / 4)); // each pair in 4 threads
  const t0 = Date.now();
  const res = await Promise.all(pairs.map(([a, b], i) => Promise.all(Array.from({ length: Math.ceil(games / per) }, (_, k) =>
    new Promise((ok, no) => { const w = new Worker(fileURLToPath(import.meta.url), { workerData: { a, b, games: per, size, seed: 777 + i * 100003 + k * 1009 } }); w.on('message', ok); w.on('error', no); })))
    .then((xs) => xs.reduce((x, y) => x + y, 0))));
  pairs.forEach(([a, b], i) => console.log(`${JSON.stringify(a)} vs ${JSON.stringify(b)}: ${res[i]}/${Math.ceil(games / per) * per} = ${(100 * res[i] / (Math.ceil(games / per) * per)).toFixed(0)}%`));
  console.log(`${((Date.now() - t0) / 1000).toFixed(0)} s`);
}
