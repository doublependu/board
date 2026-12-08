// npm run balance: the test strategies (tests/strategies.mjs: novice, solid, learner) against the adaptive bot, headless, each as a
// new player would meet it: a fresh skill model, then a series of games with sides alternating. The bot is the game's own (brain.js),
// and the adaptation is the shared director's (shared/src/bots/director.js and skill.js), driven exactly as the controller drives it:
// each human move graded by a quick analysis before and after it, the bot's strength set per move from its evaluation, the bot
// resigning when the director says so, and the player's model updated after each game.
// Targets (ai/plan_0.md, "The balance targets"):
//   - after the first five games, every strategy's score is between 35% and 60% (games 6 to N). Over 25 games: a perfectly matched
//     player scores within that band only about 60% of the time over 5 games (one game is a tenth of the score), so 10 games can't
//     tell a fair bot from an unfair one;
//   - Novice wins at least one of its first five games;
//   - per colour (Black's first move is a big advantage in freestyle): each colour's score after game 5 is reported, and must be within
//     25–70% (half the games each, so a wider band than the total's); --swap plays the Swap opening instead.
// Each strategy runs in its own worker thread. Prints a PASS/FAIL table; exit code 1 on a failure.
//   npm run balance                   30 games each
//   npm run balance -- --games 20 --strategies novice,solid --seed 9 --swap
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { fileURLToPath } from 'node:url';
import { Match } from '@board/shared/game/match.js';
import { Director, gameBaseElo, lopsided } from '@board/shared/bots/director.js';
import { newPlayerModel, updateAfterGame } from '@board/shared/bots/skill.js';
import rules from '../src/rules.js';
import { createBrain } from '../src/bot/brain.js';
import { STRATEGIES } from '../tests/strategies.mjs';
import { SKILL } from '../src/skill.js';

const MAX_PLIES = 400; // a game ends by the rules by then: 19×19 fills at 361
const GRADE_NODES = 20000; // the controller's analysis of a human move

function mulberry32(a) {
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** One game: the strategy plays `side` against the adaptive bot, as controller.js runs a game against the bot on 'auto' */
function playGame({ strategy, brain, model, side, seed, options }) {
  const rng = mulberry32(seed);
  const match = new Match(rules, { options, seed });
  const req = (extra = {}) => ({ options: match.options, seed: match.seed, moves: match.ids.slice(), ...extra });
  const director = Director.forPlayer(model, SKILL);
  let evalForBot = 0;
  const elos = [];
  let resigned = false;
  while (!match.over && match.ply < MAX_PLIES) {
    if (match.turn === side) {
      // startYourTurn: every move scored by one search; play(): the chosen move's loss is best − chosen
      const g = brain.grade(req({ maxNodes: GRADE_NODES }));
      evalForBot = -g.best;
      const id = strategy(match, rng);
      if (!match.find(id)) throw new Error(`the strategy chose ${id}, not legal`);
      const ply = match.ply;
      match.play(id);
      if (match.over) break;
      // as the controller: a move the grade didn't score (far from every stone) is left out
      if (g.ply !== ply || g.scores[id] === undefined) continue;
      const chosen = g.scores[id];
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
  let score, reason;
  if (match.over) {
    const w = match.result.winner;
    score = w === null ? 0.5 : w === side ? 1 : 0;
    reason = resigned ? 'bot resigned' : match.result.reason;
  } else {
    score = 0.5;
    reason = 'unfinished';
  }
  return {
    score, reason, plies: match.ply, startElo: Math.round(director.base), meanElo: elos.length ? Math.round(elos.reduce((a, b) => a + b, 0) / elos.length) : null,
    aiElo: director.base, acpl: director.acpl(), samples: director.losses.length, accuracy: director.meanAccuracy()
  };
}

function runStrategy({ name, games, seed, options }) {
  const strategy = STRATEGIES[name];
  const brain = createBrain();
  let model = newPlayerModel(SKILL.start);
  const out = [];
  for (let g = 0; g < games; g++) {
    const side = g % 2;
    const r = playGame({ strategy, brain, model, side, seed: (seed + g * 7919) >>> 0, options });
    const before = model.rating;
    model = updateAfterGame(model, { aiElo: r.aiElo, score: r.score, acpl: r.acpl, samples: r.samples, accuracy: r.accuracy, table: SKILL.table, streakCap: SKILL.streakCap });
    const row = { game: g + 1, side, ...r, acpl: r.acpl == null ? null : Math.round(r.acpl), accuracy: r.accuracy == null ? null : Math.round(r.accuracy), ratingBefore: before, ratingAfter: model.rating };
    out.push(row);
    parentPort?.postMessage({ progress: { name, ...row } });
  }
  return out;
}

if (isMainThread) {
  const args = process.argv.slice(2);
  const arg = (n, d) => { const i = args.indexOf(`--${n}`); return i >= 0 ? args[i + 1] : d; };
  const games = Number(arg('games', 30));
  const seed = Number(arg('seed', 4321));
  const names = String(arg('strategies', Object.keys(STRATEGIES).join(','))).split(',');
  for (const n of names) if (!STRATEGIES[n]) throw new Error(`No strategy "${n}": ${Object.keys(STRATEGIES).join(', ')}`);
  const options = { size: Number(arg('size', 15)), swap: args.includes('--swap'), exact: args.includes('--exact') };
  console.log(`balance: ${names.join(', ')} against the adaptive bot, ${games} games each (a fresh player each), seed ${seed}, ${options.size}×${options.size}${options.swap ? ', Swap opening' : ''}${options.exact ? ', exactly five' : ''}`);
  const t0 = Date.now();
  const self = fileURLToPath(import.meta.url);
  const all = {};
  await Promise.all(names.map((name) => new Promise((resolve, reject) => {
    const w = new Worker(self, { workerData: { name, games, seed, options } });
    w.on('message', (m) => {
      if (m.progress) {
        const p = m.progress;
        console.log(`  [${p.name}] game ${String(p.game).padStart(2)} as ${p.side ? 'White' : 'Black'}: ${p.score === 1 ? 'won ' : p.score === 0 ? 'lost' : 'drew'} (${p.reason}, ${p.plies} plies) bot ${p.startElo}→avg ${p.meanElo}, acpl ${p.acpl}, rating ${p.ratingBefore}→${p.ratingAfter}`);
      } else if (m.results) { all[name] = m.results; resolve(); }
    });
    w.on('error', reject);
  })));
  const mean = (xs) => (xs.length ? xs.reduce((a, r) => a + r.score, 0) / xs.length : NaN);
  const rows = names.map((name) => {
    const rs = all[name];
    const first5 = rs.slice(0, 5), after5 = rs.slice(5);
    const rolling = rs.slice(-5);
    const winsFirst5 = first5.filter((r) => r.score === 1).length;
    const after = mean(after5);
    const checks = [];
    if (after5.length && (after < 0.35 || after > 0.6)) checks.push(`score after game 5 ${(after * 100).toFixed(0)}% (target 35–60%)`);
    if (!after5.length) checks.push('needs more than 5 games');
    if (name === 'novice' && first5.length === 5 && winsFirst5 < 1) checks.push('novice won none of its first five');
    const black = mean(after5.filter((r) => r.side === 0)), white = mean(after5.filter((r) => r.side === 1));
    for (const [c, v] of [['Black', black], ['White', white]]) if (v < 0.25 || v > 0.7) checks.push(`as ${c} ${(v * 100).toFixed(0)}% after game 5 (25–70%)`);
    return { name, first5: mean(first5), after5: after, black, white, rolling: mean(rolling), winsFirst5, rating: rs.at(-1).ratingAfter, plies: Math.round(rs.reduce((a, r) => a + r.plies, 0) / rs.length), ok: !checks.length, checks };
  });
  console.log('\n strategy   games  first 5  after 5  Black  White  last 5  wins/5  rating  plies  result');
  for (const r of rows) {
    console.log(` ${r.name.padEnd(9)}  ${String(all[r.name].length).padStart(5)}  ${(r.first5 * 100).toFixed(0).padStart(6)}%  ${(r.after5 * 100).toFixed(0).padStart(6)}%  ${(r.black * 100).toFixed(0).padStart(4)}%  ${(r.white * 100).toFixed(0).padStart(4)}%  ${(r.rolling * 100).toFixed(0).padStart(5)}%  ${String(r.winsFirst5).padStart(6)}  ${String(r.rating).padStart(6)}  ${String(r.plies).padStart(5)}  ${r.ok ? 'PASS' : `FAIL (${r.checks.join('; ')})`}`);
  }
  const failed = rows.filter((r) => !r.ok);
  if (process.env.OUT) {
    const { writeFileSync } = await import('node:fs');
    writeFileSync(process.env.OUT, JSON.stringify({ games, seed, options, rows, all }, null, 2));
  }
  console.log(`\nbalance: ${failed.length ? 'FAIL' : 'PASS'}: ${rows.length - failed.length}/${rows.length} strategies on target, in ${((Date.now() - t0) / 1000).toFixed(0)} s`);
  process.exitCode = failed.length ? 1 : 0;
} else {
  parentPort.postMessage({ results: runStrategy(workerData) });
}
