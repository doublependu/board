// node tools/calibrate.mjs: the average loss per move (in the engine's units, a soldier = 100) of players of known strength, graded as the
// controller grades a human move (every move scored by one 20000-node search, the loss best − chosen; forced moves and decided
// positions left out). Each plays a bot of its own strength, as the adaptive bot would be: a player's loss depends on how hard the
// positions are, and those depend on the opponent. The result is SKILL.table in src/skill.js, which turns a player's average loss into
// a rating on this bot's own scale. The players: the bot's levels, and the test strategies at the elo they score about 50% against
// (measure with --vs: each strategy against fixed elos).
//   node tools/calibrate.mjs [--games 8] [--threads 4]
//   node tools/calibrate.mjs --vs '[["solid",810],["solid",1040]]' [--games 12]
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { availableParallelism } from 'node:os';
import { fileURLToPath } from 'node:url';
import { Match } from '@board/shared/game/match.js';
import { isInformative } from '@board/shared/bots/skill.js';
import rules from '../src/rules.js';
import { createBrain } from '../src/bot/brain.js';
import { STRATEGIES } from '../tests/strategies.mjs';

const GRADE = 20000;
const levelElo = (L) => Math.min(2400, 350 + (L - 1) * 230);
// the strategies' strength on the bot's scale, measured with --vs (16–24 games each): novice 81% against 350, 66% against 580, 0%
// against 810; solid 98% against 580, 47% against 810, 28% against 1040; learner 72% against 1730, 75% against 1960, 38% against 2190
const STRATEGY_ELO = { novice: 620, solid: 800, learner: 2100 };

function mulberry32(a) {
  return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

/** `who` (an elo, or a strategy's name) plays a bot of elo `opp`; its moves graded (`grade`), its score kept */
function play({ who, opp, games, grade }) {
  const grader = createBrain(), bot = createBrain(), mover = createBrain();
  let lossSum = 0, n = 0, points = 0;
  for (let g = 0; g < games; g++) {
    const side = g % 2, seed = 1000 + g * 77, rng = mulberry32(seed);
    const m = new Match(rules, { seed });
    const req = (extra) => ({ options: m.options, seed: (seed + m.ply * 7919) >>> 0, moves: m.ids.slice(), ...extra });
    while (!m.over && m.ply < 300) {
      if (m.turn === side) {
        const g = grade && m.ply > 6 ? grader.grade(req({ maxNodes: GRADE })) : null;
        const id = typeof who === 'number' ? mover.choose(req({ elo: who })).id : STRATEGIES[who](m, rng);
        m.play(id);
        if (g && g.choices > 1 && isInformative(g.best)) { lossSum += Math.min(600, Math.max(0, g.best - (g.scores[id] ?? g.best))); n++; }
      } else m.play(bot.choose(req({ elo: opp })).id);
    }
    const w = m.over ? m.result.winner : null;
    points += w === side ? 1 : w === null ? 0.5 : 0;
  }
  return { who, opp, acpl: n ? lossSum / n : null, n, score: points / games };
}

if (!isMainThread) parentPort.postMessage(play(workerData));
else {
  const args = process.argv.slice(2);
  const arg = (k, d) => { const i = args.indexOf(`--${k}`); return i >= 0 ? args[i + 1] : d; };
  const vs = arg('vs', null);
  const games = Number(arg('games', vs ? 12 : 8));
  const jobs = vs
    ? JSON.parse(vs).map(([who, opp]) => ({ who, opp, games, grade: false }))
    : [...Array.from({ length: 10 }, (_, i) => levelElo(i + 1)).map((e) => ({ who: e, opp: e, games, grade: true })),
       ...Object.entries(STRATEGY_ELO).map(([s, e]) => ({ who: s, opp: e, games, grade: true }))];
  const self = fileURLToPath(import.meta.url);
  const queue = jobs.slice(), out = [];
  await Promise.all(Array.from({ length: Number(arg('threads', Math.max(1, availableParallelism() - 2))) }, async () => {
    while (queue.length) {
      const job = queue.shift();
      const r = await new Promise((res, rej) => { const w = new Worker(self, { workerData: job }); w.on('message', res); w.on('error', rej); });
      out.push(r);
      console.log(`${String(r.who).padEnd(8)} vs ${String(r.opp).padEnd(5)} score ${(r.score * 100).toFixed(0).padStart(3)}%` + (job.grade ? `  acpl ${r.acpl.toFixed(1)} over ${r.n} moves` : ''));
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
