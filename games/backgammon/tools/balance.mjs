// npm run balance: the test strategies (tests/strategies.mjs: novice, solid, learner) against the adaptive bot, headless, each as a
// new player would meet it: a fresh skill model, then a series of single games with the cube on (the default settings), sides
// alternating. The bot is the game's own (brain.js), and the adaptation is the shared director's, driven as the controller drives it:
// forced moves and the bot's lone rolls played without asking (def.auto), each of your plays graded by the brain's one-ply 'grade'
// before it, the bot's strength set per move from its evaluation, the bot resigning when the director says so, and the player's model
// updated after each game. A game's score is its winner (a gammon or a cube counts only in the points column).
// Targets (ai/plan_0.md): after the first five games, every strategy wins 35–60% of the rest; Novice wins at least one of its first
// five. Backgammon's own, over 200 games a strategy (the dice make short runs noisy): adaptive keeps Solid between 40% and 60%, and
// Novice wins at least 25% (the third, the top level beating Solid by 0.3 points a game, is sim's: --vs solid --levels 10 --cube).
// Each strategy is played by --players fresh players (4 by default), each in its own worker thread, the games shared out between them;
// "first 5" and "after 5" are each player's, pooled. Prints a PASS/FAIL table; exit code 1 on a failure.
//   npm run balance                   200 games each (4 players of 50)
//   npm run balance -- --games 30 --players 1 --strategies novice,solid --seed 9
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { fileURLToPath } from 'node:url';
import { Match } from '@board/shared/game/match.js';
import { Director, lopsided } from '@board/shared/bots/director.js';
import { newPlayerModel, updateAfterGame } from '@board/shared/bots/skill.js';
import rules, { pointsOf } from '../src/rules.js';
import { createBrain } from '../src/bot/brain.js';
import { STRATEGIES } from '../tests/strategies.mjs';
import { SKILL } from '../src/skill.js';

function mulberry32(a) {
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** One game: the strategy plays `side` against the adaptive bot, as controller.js runs a game against the bot on 'auto' */
function playGame({ strategy, brain, model, side, seed }) {
  const rng = mulberry32(seed);
  const match = new Match(rules, { options: { cube: true }, seed });
  const req = (extra = {}) => ({ options: match.options, seed: match.seed, moves: match.ids.slice(), ...extra });
  const director = Director.forPlayer(model, SKILL);
  let evalForBot = 0;
  const elos = [];
  let resigned = false;
  while (!match.over) {
    const legal = match.legal();
    // def.auto: the only legal play, and the bot's roll when it can't double
    if ((match.state.phase === 'move' && legal.length === 1) || (match.turn !== side && legal.length === 1)) { match.play(legal[0].id); continue; }
    if (match.turn === side) {
      const g = brain.grade(req({}));
      evalForBot = -g.best;
      const id = strategy(match, rng);
      if (!match.find(id)) throw new Error(`the strategy chose ${id}, not legal`);
      const ply = match.ply;
      match.play(id);
      if (match.over) break;
      const chosen = g.scores[id] ?? g.best;
      evalForBot = -chosen;
      if (ply > 6) director.observeLoss(Math.max(0, g.best - chosen), { before: g.best, forced: g.choices < 2, lopsided: lopsided(model.history) });
    } else {
      if (director.shouldResign(evalForBot) && match.ply > 30) { match.resign(match.turn); resigned = true; break; }
      const elo = director.moveElo(evalForBot);
      elos.push(elo);
      const res = brain.choose(req({ elo }));
      if (!res.id || !match.find(res.id)) throw new Error(`the bot chose ${res.id}, not legal`);
      if (typeof res.score === 'number') evalForBot = res.score;
      match.play(res.id);
    }
  }
  const w = match.result.winner;
  const pts = pointsOf(match.state, match.result);
  return {
    score: w === side ? 1 : 0, points: w === side ? pts : -pts, reason: resigned ? 'bot resigned' : match.result.reason, plies: match.ply,
    startElo: Math.round(director.base), meanElo: elos.length ? Math.round(elos.reduce((a, b) => a + b, 0) / elos.length) : null,
    aiElo: director.base, acpl: director.acpl(), samples: director.losses.length, accuracy: director.meanAccuracy()
  };
}

function runStrategy({ name, games, seed }) {
  const strategy = STRATEGIES[name];
  const brain = createBrain();
  let model = newPlayerModel(SKILL.start);
  const out = [];
  for (let g = 0; g < games; g++) {
    const side = g % 2;
    const r = playGame({ strategy, brain, model, side, seed: (seed + g * 7919) >>> 0 });
    const before = model.rating;
    model = updateAfterGame(model, { aiElo: r.aiElo, score: r.score, acpl: r.acpl, samples: r.samples, accuracy: r.accuracy, skill: SKILL });
    const row = { game: g + 1, side, ...r, acpl: r.acpl == null ? null : Math.round(r.acpl), accuracy: r.accuracy == null ? null : Math.round(r.accuracy), ratingBefore: before, ratingAfter: model.rating };
    out.push(row);
    parentPort?.postMessage({ progress: { name, ...row } });
  }
  return out;
}

if (isMainThread) {
  const args = process.argv.slice(2);
  const arg = (n, d) => { const i = args.indexOf(`--${n}`); return i >= 0 ? args[i + 1] : d; };
  const games = Number(arg('games', 200));
  const players = Math.max(1, Number(arg('players', 4)));
  const seed = Number(arg('seed', 4321));
  const names = String(arg('strategies', Object.keys(STRATEGIES).join(','))).split(',');
  for (const n of names) if (!STRATEGIES[n]) throw new Error(`No strategy "${n}": ${Object.keys(STRATEGIES).join(', ')}`);
  console.log(`balance: ${names.join(', ')} against the adaptive bot, ${games} games each (${players} fresh player${players > 1 ? 's' : ''} each), seed ${seed}`);
  const t0 = Date.now();
  const self = fileURLToPath(import.meta.url);
  const all = {}; // name → [one player's games]
  const jobs = names.flatMap((name) => Array.from({ length: players }, (_, k) => ({
    name, player: k, games: Math.floor(games / players) + (k < games % players ? 1 : 0), seed: seed + k * 7919
  })));
  await Promise.all(jobs.map((job) => new Promise((resolve, reject) => {
    const w = new Worker(self, { workerData: job });
    w.on('message', (m) => {
      if (m.progress) {
        const p = m.progress;
        console.log(`  [${p.name}${players > 1 ? ` ${job.player + 1}` : ''}] game ${String(p.game).padStart(2)} as ${p.side ? 'Black' : 'White'}: ${p.score === 1 ? 'won ' : 'lost'} ${Math.abs(p.points)} (${p.reason}, ${p.plies} plies) bot ${p.startElo}→avg ${p.meanElo}, loss ${p.acpl}, rating ${p.ratingBefore}→${p.ratingAfter}`);
      } else if (m.results) { ((all[job.name] ??= [])[job.player] = m.results); resolve(); }
    });
    w.on('error', reject);
  })));
  const mean = (xs, f = (r) => r.score) => (xs.length ? xs.reduce((a, r) => a + f(r), 0) / xs.length : NaN);
  const rows = names.map((name) => {
    const per = all[name];
    const rs = per.flat();
    const first5 = per.flatMap((p) => p.slice(0, 5)), after5 = per.flatMap((p) => p.slice(5));
    // wins in the first five: the fewest of any player's
    const winsFirst5 = Math.min(...per.map((p) => p.slice(0, 5).filter((r) => r.score === 1).length));
    const after = mean(after5);
    const checks = [];
    const off = per.map((p) => mean(p.slice(5))).filter((x) => x < 0.35 || x > 0.6);
    if (after5.length && (after < 0.35 || after > 0.6)) checks.push(`score after game 5 ${(after * 100).toFixed(0)}% (target 35–60%)`);
    if (!after5.length) checks.push('needs more than 5 games a player');
    if (name === 'novice' && winsFirst5 < 1) checks.push('a novice won none of its first five');
    // Backgammon's own targets, once there are 200 games (ai/plan_0.md, Backgammon's balance)
    if (rs.length >= 200 && name === 'solid' && (after < 0.4 || after > 0.6)) checks.push(`Solid ${(after * 100).toFixed(0)}% after game 5 (target 40–60% over 200 games)`);
    if (rs.length >= 200 && name === 'novice' && mean(rs) < 0.25) checks.push(`Novice won ${(mean(rs) * 100).toFixed(0)}% (target 25% or more over 200 games)`);
    const spread = per.length > 1 ? per.map((p) => `${(mean(p.slice(5)) * 100).toFixed(0)}%`).join(' ') : '';
    return { name, first5: mean(first5), after5: after, rolling: mean(per.flatMap((p) => p.slice(-5))), ppg: mean(rs, (r) => r.points), winsFirst5,
      rating: Math.round(mean(per.map((p) => p.at(-1)), (r) => r.ratingAfter)), plies: Math.round(mean(rs, (r) => r.plies)), ok: !checks.length, checks, spread, off: off.length };
  });
  console.log('\n strategy   games  first 5  after 5  last 5  wins/5  points/game  rating  plies  result');
  for (const r of rows) {
    console.log(` ${r.name.padEnd(9)}  ${String(all[r.name].flat().length).padStart(5)}  ${(r.first5 * 100).toFixed(0).padStart(6)}%  ${(r.after5 * 100).toFixed(0).padStart(6)}%  ${(r.rolling * 100).toFixed(0).padStart(5)}%  ${String(r.winsFirst5).padStart(6)}  ${r.ppg.toFixed(2).padStart(11)}  ${String(r.rating).padStart(6)}  ${String(r.plies).padStart(5)}  ${r.ok ? 'PASS' : `FAIL (${r.checks.join('; ')})`}`);
    if (r.spread) console.log(`            each player after game 5: ${r.spread}${r.off ? ` (${r.off} outside 35–60%)` : ''}`);
  }
  const failed = rows.filter((r) => !r.ok);
  console.log(`\nbalance: ${failed.length ? 'FAIL' : 'PASS'}: ${rows.length - failed.length}/${rows.length} strategies on target, in ${((Date.now() - t0) / 1000).toFixed(0)} s`);
  process.exitCode = failed.length ? 1 : 0;
} else {
  parentPort.postMessage({ results: runStrategy(workerData) });
}
