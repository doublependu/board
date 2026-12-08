// npm run sim: the bot against itself, headless, by level (ai/plan_0.md, "Checks"). Each level L (elo 350 + (L − 1) × 230, as the
// controller's levelElo) plays the level below it, sides alternating, from the opening book's variety (the game's seed changes per
// game). Checks:
//   - no stuck game: every bot move is legal, no bot returns nothing while there are moves, and every game ends by the rules (five, or
//     the board full) within MAX_PLIES;
//   - every level beats the one below: at least 55% of the points (a draw is half). Where both levels play at full strength (elo
//     ≥ STRONG_ELO: the engine's best move, only the search budget differs), freestyle's first-move advantage decides most games
//     whoever plays, and sides alternate, so there the upper level must not lose more than it wins (≥ 50%).
// The levels play without their seat edge (src/skill.js seatEdge: weaker in the seat that has the edge, stronger in the other): the
// sim measures the levels themselves. A person meets a level in one seat, where each level is stronger than the one below as long as
// the elo plus or minus the edge rises with the elo (it does: the edge grows slower than the levels). With the edges on, the upper
// level in the favoured seat met the lower one in the other seat, closer than any two levels a person can choose between.
// --swap plays the Swap opening (each bot's book places the three stones and decides), --size 19 another board, --exact exactly five.
// Each pairing runs in its own worker thread. Prints a PASS/FAIL table; exit code 1 on a failure.
//   npm run sim                       12 games a pairing, levels 1–10
//   npm run sim -- --games 20 --levels 1-6 --seed 9 --swap
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { availableParallelism } from 'node:os';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { Match } from '@board/shared/game/match.js';
import rules from '../src/rules.js';
import { createBrain } from '../src/bot/brain.js';
import { STRONG_ELO } from '@board/shared/bots/strength.js';

const MAX_PLIES = 400; // a 19×19 board fills at 361
export const levelElo = (L) => Math.min(2400, Math.max(300, 350 + (L - 1) * 230));

/** One game between two levels: the upper plays `upperSide`. Returns the upper level's score, or a stuck game's story */
function playGame({ upper, lower, upperSide, seed, options }) {
  const brains = [createBrain(), createBrain()]; // one each: a transposition table mustn't carry the stronger side's search over
  const match = new Match(rules, { options, seed });
  const level = upperSide === 0 ? [upper, lower] : [lower, upper];
  const started = Date.now();
  while (!match.over) {
    if (match.ply >= MAX_PLIES) return { stuck: `no result after ${MAX_PLIES} plies`, plies: match.ply, moves: match.ids };
    const side = match.turn;
    const r = brains[side].choose({ options: match.options, seed: (seed + match.ply * 7919) >>> 0, moves: match.ids.slice(), elo: levelElo(level[side]), edge: false });
    if (!r.id) return { stuck: `level ${level[side]} returned no move with ${match.legal().length} legal`, plies: match.ply, moves: match.ids };
    if (!match.find(r.id)) return { stuck: `level ${level[side]} played an illegal move ${r.id}`, plies: match.ply, moves: match.ids };
    match.play(r.id);
  }
  const w = match.result.winner;
  return { score: w === null ? 0.5 : w === upperSide ? 1 : 0, reason: match.result.reason, plies: match.ply, ms: Date.now() - started };
}

function runPair({ upper, lower, games, seed, options }) {
  const out = [];
  for (let g = 0; g < games; g++) {
    const r = playGame({ upper, lower, upperSide: g % 2, seed: (seed + upper * 1000 + g * 7919) >>> 0, options });
    out.push({ game: g + 1, upperSide: g % 2, ...r });
    parentPort?.postMessage({ progress: { upper, lower, game: g + 1, ...r, moves: undefined } });
  }
  return out;
}

if (isMainThread) {
  const args = process.argv.slice(2);
  const arg = (name, def) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : def; };
  const games = Number(arg('games', 12)); // fewer games make a fair pairing fail by chance
  const seed = Number(arg('seed', 1234));
  const [lo, hi] = String(arg('levels', '1-10')).split('-').map(Number);
  const options = { size: Number(arg('size', 15)), swap: args.includes('--swap'), exact: args.includes('--exact') };
  const pairs = [];
  for (let L = Math.max(2, lo + 1); L <= hi; L++) pairs.push([L, L - 1]);
  const threads = Math.min(pairs.length, Number(arg('threads', Math.max(1, availableParallelism() - 2))));
  console.log(`sim: ${options.size}×${options.size}${options.swap ? ', Swap opening' : ''}${options.exact ? ', exactly five' : ''}, levels ${lo}–${hi}, ${games} games a pairing, ${threads} threads (elo ${pairs.map(([u]) => levelElo(u)).reverse().concat(levelElo(lo)).reverse().join(', ')})`);
  const t0 = Date.now();
  const results = {};
  const queue = pairs.slice();
  const self = fileURLToPath(import.meta.url);
  await Promise.all(Array.from({ length: threads }, async () => {
    while (queue.length) {
      const [upper, lower] = queue.shift();
      results[upper] = await new Promise((resolve, reject) => {
        const w = new Worker(self, { workerData: { upper, lower, games, seed, options } });
        w.on('message', (m) => {
          if (m.progress) {
            const p = m.progress;
            if (process.env.VERBOSE || p.stuck) console.log(`  L${p.upper} vs L${p.lower} game ${p.game}: ${p.stuck ? `STUCK: ${p.stuck}` : `${p.score === 1 ? 'upper won' : p.score === 0 ? 'lower won' : 'draw'} (${p.reason}, ${p.plies} plies, ${(p.ms / 1000).toFixed(1)} s)`}`);
          } else if (m.results) resolve(m.results);
        });
        w.on('error', reject);
      });
    }
  }));
  // The table
  const rows = pairs.map(([upper, lower]) => {
    const rs = results[upper];
    const stuck = rs.filter((r) => r.stuck);
    const played = rs.filter((r) => !r.stuck);
    const points = played.reduce((a, r) => a + r.score, 0);
    const pct = played.length ? points / played.length : 0;
    const wins = played.filter((r) => r.score === 1).length, losses = played.filter((r) => r.score === 0).length;
    const need = levelElo(lower) >= STRONG_ELO ? 0.5 : 0.55;
    const ok = !stuck.length && pct >= need;
    const asFirst = played.filter((r) => r.upperSide === 0), asSecond = played.filter((r) => r.upperSide === 1);
    const pts = (xs) => xs.reduce((a, r) => a + r.score, 0);
    return { upper, lower, wins, draws: played.length - wins - losses, losses, pct, first: `${pts(asFirst)}/${asFirst.length}`, second: `${pts(asSecond)}/${asSecond.length}`, stuck: stuck.length, plies: played.length ? Math.round(played.reduce((a, r) => a + r.plies, 0) / played.length) : 0, ok, stuckWhy: stuck.map((r) => r.stuck) };
  });
  console.log('\n pairing        elo          W   D   L   score  as 1st  as 2nd   plies  stuck  result');
  for (const r of rows) {
    console.log(` L${String(r.upper).padEnd(2)} vs L${String(r.lower).padEnd(2)}   ${String(levelElo(r.upper)).padStart(4)}/${String(levelElo(r.lower)).padEnd(4)}  ${String(r.wins).padStart(3)} ${String(r.draws).padStart(3)} ${String(r.losses).padStart(3)}  ${(r.pct * 100).toFixed(0).padStart(4)}%  ${r.first.padStart(6)}  ${r.second.padStart(6)}  ${String(r.plies).padStart(6)}  ${String(r.stuck).padStart(5)}  ${r.ok ? 'PASS' : 'FAIL'}${r.stuck ? `  (${r.stuckWhy[0]})` : !r.ok ? `  (< ${levelElo(r.lower) >= STRONG_ELO ? 50 : 55}%)` : ''}`);
  }
  const failed = rows.filter((r) => !r.ok);
  const total = rows.reduce((a, r) => a + r.wins + r.draws + r.losses + r.stuck, 0);
  console.log(`\nsim: ${failed.length ? 'FAIL' : 'PASS'}: ${rows.length - failed.length}/${rows.length} pairings pass (each level ≥ 55% against the one below, ≥ 50% between full-strength levels; no stuck games), ${total} games in ${((Date.now() - t0) / 1000).toFixed(0)} s`);
  if (process.env.OUT) {
    const { writeFileSync } = await import('node:fs');
    writeFileSync(join(process.env.OUT), JSON.stringify({ games, seed, options, rows, results }, null, 2));
  }
  process.exitCode = failed.length ? 1 : 0;
} else {
  parentPort.postMessage({ results: runPair(workerData) });
}
