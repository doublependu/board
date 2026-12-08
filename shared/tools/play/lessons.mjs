// npm run lessons: every lesson finished through the interface, as a player would (card's, for boards): 🎓 Learn, a lesson's button,
// Pip's buttons pressed, quizzes answered (each answer in turn until the right one), Pip's small button opened when it hides, and the
// moves the lesson asks for made on the board. Which move: the game's own walker (tests/strategies.mjs: lessonMove(game, s, lib,
// human) → id) if it has one, else the moves the lesson's ask names (__game.lesson().moves: a pass or Done too), then the legal moves
// touching the glowing points, each tried until the lesson takes one.
// Fails on a page error, a lesson that hits a snag, or one that doesn't finish in 3 minutes. LESSONS=id,id to pick; LESSONS_FILE=path
// walks a lessons module served in place of the built one.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import * as lib from './lib.mjs';

const profile = process.env.PROFILE ?? 'laptop';
const mod = await lib.gameStrategies().catch(() => ({}));
const server = await lib.serveDist();
const browser = await lib.launchBrowser();
// LESSONS_FILE=path: serve that file as the build's lessons chunk (a lessons module, self-contained), to walk lessons before building
const routes = process.env.LESSONS_FILE ? { '**/assets/lessons-*.js': readFileSync(process.env.LESSONS_FILE, 'utf8') } : null;
const game = await lib.openGame(browser, server.url, { profile, routes, settings: { animSpeed: 6, ...(mod.SETTINGS ?? {}) } });
lib.requireGame(game);
const human = lib.humanOf(game, { rng: lib.scriptRng(3) });
const dir = join(lib.RECORDINGS, `lessons-${profile}-${lib.stamp()}`);
const tracks = await game.page.evaluate(() => window.__game.lessons());
const only = process.env.LESSONS?.split(',');
const ids = tracks.flatMap((t) => t.lessons.map((l) => l.id)).filter((id) => !only || only.includes(id));
console.log(`${lib.GAME.id}: ${tracks.length} tracks, ${ids.length} lessons${ids.length ? `: ${ids.join(', ')}` : ''}`);
const results = [];
const snagged = () => game.page.evaluate(() => [...document.querySelectorAll('#toast > div')].some((e) => /hit a snag/.test(e.textContent)));

async function openLearn() {
  const s = await lib.state(game);
  if (await game.page.locator('.overlay[data-name="learn"]').isVisible().catch(() => false)) return;
  if (s.overlay !== 'title') {
    await game.page.keyboard.press('Escape');
    await game.page.waitForTimeout(200);
  }
  if (await game.page.locator('.overlay[data-name="learn"]').isVisible().catch(() => false)) return;
  await lib.pressButton(game, 'Learn', human);
  await game.page.locator('.overlay[data-name="learn"]').waitFor({ timeout: 10000 });
}

/**
 * The candidates for the move a lesson waits for: the game's walker's; else the moves the lesson asks for (a pass or Done too), then
 * the legal moves through the glowing points first
 */
async function candidates(s) {
  if (mod.lessonMove) return [await mod.lessonMove(game, s, lib, human)];
  const legal = await game.page.evaluate(() => window.__game.legal());
  const lesson = await game.page.evaluate(() => window.__game.lesson());
  const asked = new Set(lesson?.moves ?? []);
  const glow = new Set(lesson?.glow ?? []);
  const touch = (m) => (asked.has(m.id) ? 100 : 0) + (m.path ?? [m.at]).filter((p) => glow.has(p)).length;
  return legal.sort((a, b) => touch(b) - touch(a)).map((m) => m.id);
}

for (const id of ids) {
  const started = Date.now();
  let ok = false, why = '', moves = 0;
  const tried = new Map(), wrong = new Map();
  try {
    await openLearn();
    await lib.press(game, `[data-lesson="${id}"]`, human);
    await lib.until(game, (s) => s.lesson === id, { timeout: 10000 });
    for (;;) {
      if (Date.now() - started > 180000) throw new Error('took over 3 minutes');
      if (await snagged()) throw new Error('"That lesson hit a snag" (see the page errors)');
      const s = await lib.state(game);
      const coach = await game.page.evaluate(() => {
        const el = document.getElementById('coach');
        if (!el || el.hidden) return null;
        return { text: el.innerText, buttons: el.querySelectorAll('[data-coach-btn]').length, answers: el.querySelectorAll('[data-answer]').length };
      });
      if (coach && /Lesson done/.test(coach.text)) {
        ok = true;
        // "Lessons" (the first button) goes back to the list; this script picks the next itself
        await lib.press(game, '#coach [data-coach-btn="0"]', human);
        break;
      }
      if (!s.lesson && Date.now() - started > 3000) throw new Error('left the lesson without finishing it');
      if (s.overlay === 'confirm') { await lib.pressButton(game, 'Cancel', human); continue; }
      // The board first: when the lesson waits for a move (the phase is 'you' only then), Pip's last bubble may still show its
      // buttons, already answered
      if (s.phase === 'you' && !s.busy && !s.overlay && s.legal.length) {
        // try the candidates in turn (a wrong one is refused with a toast, and the piece shakes)
        const key = `${s.ply}:${s.moves.join(' ')}`;
        const list = await candidates(s);
        const k = wrong.get(key) ?? 0;
        if (k >= list.length) throw new Error(`no move was taken at ply ${s.ply} (tried ${list.join(' ')})`);
        await lib.playMove(game, list[k], { human, timeout: 2500 }).then(() => { moves++; }, () => wrong.set(key, k + 1));
        await game.page.waitForTimeout(200);
        continue;
      }
      if (await game.page.locator('#coach-mini').isVisible().catch(() => false)) { await lib.press(game, '#coach-mini', human); await game.page.waitForTimeout(150); continue; }
      if (coach?.answers) {
        const k = tried.get(coach.text) ?? 0;
        tried.set(coach.text, k + 1);
        await lib.press(game, `#coach [data-answer="${k % coach.answers}"]`, human);
        await game.page.waitForTimeout(250);
        continue;
      }
      if (coach?.buttons) {
        // the primary button (the last); pressing an already answered one does nothing
        await lib.press(game, '#coach [data-coach-btn]:last-of-type', human).catch(() => lib.press(game, '#coach [data-coach-btn]', human));
        await game.page.waitForTimeout(250);
        continue;
      }
      await game.page.waitForTimeout(150);
    }
  } catch (error) {
    why = error.message.split('\n')[0].slice(0, 300);
    await lib.screenshot(game, join(dir, `${id}-failed.png`));
    await game.page.keyboard.press('Escape').catch(() => {});
    await game.page.waitForTimeout(200);
    await lib.pressButton(game, 'Leave', human).catch(() => {});
  }
  const seconds = ((Date.now() - started) / 1000).toFixed(1);
  results.push({ id, ok, seconds, moves, why });
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${id} (${seconds} s, ${moves} moves)${why ? `: ${why}` : ''}`);
}
await game.context.close();
await browser.close();
await server.close();
lib.writeJson(join(dir, 'lessons.json'), { tracks, results, errors: game.errors });
if (game.errors.length) console.log('page errors:', game.errors.slice(0, 5).join('\n'));
const failed = results.filter((r) => !r.ok).length;
console.log(ids.length ? `lessons: ${results.length - failed}/${results.length} finished` : 'lessons: none written yet (window.__game.lessons() is empty): nothing to check');
if (failed || game.errors.length) process.exitCode = 1;
