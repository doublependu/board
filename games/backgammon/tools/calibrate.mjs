// node tools/calibrate.mjs: the average loss per play (millipoints of equity) of players of known strength, graded as the controller
// grades a human play (every play scored by the brain's one-ply 'grade', the loss best − chosen; forced plays, rolls and the cube left
// out, and positions already decided). Each plays a bot of its own strength, as the adaptive bot would be. The result is SKILL.table in
// src/skill.js. The players: the bot's levels, and the test strategies at the elo they score about 50% against (--vs measures that).
//   node tools/calibrate.mjs [--games 12] [--threads 6]
//   node tools/calibrate.mjs --vs '[["solid",810],["solid",1040]]' [--games 40]
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { availableParallelism } from 'node:os';
import { fileURLToPath } from 'node:url';
import { Match } from '@board/shared/game/match.js';
import rules from '../src/rules.js';
import { createBrain } from '../src/bot/brain.js';
import { STRATEGIES } from '../tests/strategies.mjs';
import { SKILL } from '../src/skill.js';

const levelElo = (L) => Math.min(2400, 350 + (L - 1) * 230);
// the strategies' strength on the bot's scale (the elo each scores about 50% against: --vs). Measured against the network's levels,
// 60 games a pair: novice 75% vs 300, 40% vs 350; solid 60% vs 810, 43% vs 1040; learner (the one-ply hint, 80 games) 59% vs 2190, 44% vs 2400
const STRATEGY_ELO = { novice: 330, solid: 930, learner: 2280 };

function mulberry32(a) {
  return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

function play({ who, opp, games, grade }) {
  const grader = createBrain(), bot = createBrain();
  let lossSum = 0, n = 0, wins = 0;
  for (let g = 0; g < games; g++) {
    const side = g % 2, seed = 1000 + g * 77, rng = mulberry32(seed);
    const m = new Match(rules, { options: { cube: false }, seed });
    const req = (extra) => ({ options: m.options, seed: m.seed, moves: m.ids.slice(), ...extra });
    while (!m.over) {
      const legal = m.legal();
      if (legal.length === 1) { m.play(legal[0].id); continue; }
      if (m.turn === side) {
        const gr = grade && m.state.phase === 'move' ? grader.grade(req({})) : null;
        const id = typeof who === 'number' ? bot.choose(req({ elo: who })).id : STRATEGIES[who](m, rng);
        m.play(id);
        if (gr && gr.choices > 1 && Math.abs(gr.best) < (SKILL.informative ?? 600)) { lossSum += Math.min(600, Math.max(0, gr.best - (gr.scores[id] ?? gr.best))); n++; }
      } else m.play(bot.choose(req({ elo: opp })).id);
    }
    if (m.result.winner === side) wins++;
  }
  return { who, opp, acpl: n ? lossSum / n : null, n, score: wins / games };
}

if (!isMainThread) parentPort.postMessage(play(workerData));
else {
  const args = process.argv.slice(2);
  const arg = (k, d) => { const i = args.indexOf(`--${k}`); return i >= 0 ? args[i + 1] : d; };
  const vs = arg('vs', null);
  const games = Number(arg('games', vs ? 40 : 12));
  const jobs = vs
    ? JSON.parse(vs).map(([who, opp]) => ({ who, opp, games, grade: false }))
    : [...Array.from({ length: 10 }, (_, i) => levelElo(i + 1)).map((e) => ({ who: e, opp: e, games, grade: true })),
       ...Object.entries(STRATEGY_ELO).map(([s, e]) => ({ who: s, opp: e, games, grade: true }))];
  const self = fileURLToPath(import.meta.url);
  const queue = jobs.slice(), out = [];
  await Promise.all(Array.from({ length: Number(arg('threads', Math.max(1, availableParallelism() - 4))) }, async () => {
    while (queue.length) {
      const job = queue.shift();
      const r = await new Promise((res, rej) => { const w = new Worker(self, { workerData: job }); w.on('message', res); w.on('error', rej); });
      out.push(r);
      console.log(`${String(r.who).padEnd(8)} vs ${String(r.opp).padEnd(5)} score ${(r.score * 100).toFixed(0).padStart(3)}%` + (job.grade ? `  loss ${r.acpl.toFixed(1)} mp over ${r.n} plays` : ''));
    }
  }));
  if (!vs) {
    const rows = out.map((r) => [r.acpl, typeof r.who === 'number' ? r.who : STRATEGY_ELO[r.who]]).sort((a, b) => a[1] - b[1]);
    // the table must fall as the rating rises: pool neighbours that don't (pool-adjacent violators)
    const blocks = [];
    for (const [a, e] of rows) {
      blocks.push({ a, e, k: 1 });
      while (blocks.length > 1 && blocks.at(-1).a >= blocks.at(-2).a) {
        const y = blocks.pop(), x = blocks.pop();
        blocks.push({ a: (x.a * x.k + y.a * y.k) / (x.k + y.k), e: (x.e * x.k + y.e * y.k) / (x.k + y.k), k: x.k + y.k });
      }
    }
    console.log('\ntable: ' + JSON.stringify(blocks.map((b) => [+b.a.toFixed(1), Math.round(b.e)])));
  }
}
