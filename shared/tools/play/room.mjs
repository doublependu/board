// npm run room: the game with friends, played for real (Sky Arena Chess's playtest/play-room.mjs, for any game). The production
// build, a p3p2 server, and four people in one room: a host on a laptop (seat 0), a guest on a phone (seat 1, by touch), and two
// more who find both seats taken: one gets in line, one only watches. They all come in by the room's invite from the server's
// portal, and take turns: the loser goes to the back of the line, somebody who is not there is skipped. Every page must agree on
// the table (its fingerprint) and the board after every change; the phone is turned mid-game. Writes a report (and videos) to
// recordings/<game>/room-…/.
//
// Runs in a game's folder, on its build (npm run build first). Needs a p3p2 server: by default one is started, in memory, from a
// p3p2 checkout (../p3p2 next to this repo, or P3P2_DIR, or --p3p2 <dir>); or give one that is running:
//   npm run room
//   npm run room -- --p3p2 ~/src/p3p2 --plies 20
//   P3P2_OWNER_PASSWORD=… npm run room -- --server http://localhost:8080
//   npm run room -- --lag            # through p3p2's lag proxy: 150 ms ± 50 each way, and the connection cut every 45 s
//   SIZE=7 npm run room -- --plies 200   # the game's own SETTINGS (tests/strategies.mjs) seed every page's; long enough to end it
//   NOVIDEO=1 HEADED=1 npm run room
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import * as lib from './lib.mjs';
import { ROOT } from '../games.mjs';

const args = { p3p2: process.env.P3P2_DIR ?? null, server: null, port: 18210, plies: 12, lag: false, seed: 11 };
for (let i = 2; i < process.argv.length; i++) {
  const key = process.argv[i].replace(/^--/, ''), next = process.argv[i + 1];
  if (next === undefined || next.startsWith('--')) args[key] = true;
  else { args[key] = Number.isNaN(+next) ? next : +next; i++; }
}
const DIR = join(lib.RECORDINGS, `room-${lib.stamp()}`);
const video = !process.env.NOVIDEO;
const checks = [], issues = [];
const check = (name, ok, extra = {}) => {
  checks.push({ check: name, ok: !!ok, ...extra });
  console.log(`${ok ? '✓' : '✗'} ${name}${Object.keys(extra).length ? ' ' + JSON.stringify(extra).slice(0, 240) : ''}`);
  return !!ok;
};

// ---------------------------------------------------------------- the p3p2 server and a room on it

const children = [];
const stopAll = () => { for (const c of children) c.kill('SIGTERM'); };
process.once('exit', stopAll);

async function waitFor(url, ms = 30000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    try { if ((await fetch(url)).ok) return; } catch { /* not yet */ }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`${url} did not answer in ${ms / 1000} s`);
}

/** A p3p2 server: `--server` (with P3P2_OWNER_PASSWORD), or one started in memory from a checkout. { url, password, dir } */
async function p3p2Server() {
  if (args.server) {
    const password = process.env.P3P2_OWNER_PASSWORD;
    if (!password) throw new Error('--server needs the owner password in P3P2_OWNER_PASSWORD');
    return { url: String(args.server).replace(/\/$/, ''), password, dir: args.p3p2 ? resolve(String(args.p3p2)) : null };
  }
  const tried = (args.p3p2 ? [resolve(String(args.p3p2))] : [join(ROOT, '..', 'p3p2'), join(ROOT, '..', '..', 'pairs', 'p3p2')]);
  const dir = tried.find((d) => existsSync(join(d, 'server', 'src', 'main.ts')));
  if (!dir) throw new Error(`No p3p2 checkout at ${tried.join(' or ')} (give one with --p3p2 or P3P2_DIR, or a running server with --server)`);
  const password = 'room-playtest-' + Math.random().toString(36).slice(2, 10);
  const port = args.port;
  const child = spawn(process.execPath, [join(dir, 'server', 'src', 'main.ts')], {
    cwd: dir,
    env: {
      ...process.env, P3P2_PORT: String(port), P3P2_HOST: '127.0.0.1', P3P2_PUBLIC_URL: `http://127.0.0.1:${port}`,
      P3P2_DATA_DIR: ':memory:', P3P2_OWNER_PASSWORD: password, P3P2_LOG_LEVEL: 'warn'
    },
    stdio: ['ignore', 'ignore', 'inherit']
  });
  children.push(child);
  await waitFor(`http://127.0.0.1:${port}/healthz`);
  return { url: `http://127.0.0.1:${port}`, password, dir };
}

/** p3p2's lag proxy in front of the server, on `listen` */
async function lagProxy(server, listen) {
  if (!server.dir) throw new Error('--lag needs a p3p2 checkout (--p3p2) for its lag proxy');
  const to = new URL(server.url);
  children.push(spawn(process.execPath, [
    join(server.dir, 'e2e', 'tools', 'lag-proxy.ts'), '--listen', String(listen), '--to', `${to.hostname}:${to.port}`,
    '--latency', '150', '--jitter', '50', '--drop-every', '45'
  ], { cwd: server.dir, stdio: ['ignore', 'ignore', 'inherit'] }));
  await waitFor(`http://127.0.0.1:${listen}/healthz`);
  return listen;
}

/** The owner's side: logs in to the portal and makes a room for the game's address. Its invite link */
async function createRoom(browser, server, gameUrl, name = 'Sky Arena playtest') {
  const ctx = await browser.newContext();
  const portal = await ctx.newPage();
  await portal.goto(`${server.url}/login`);
  await portal.getByLabel('Password').fill(server.password);
  await portal.getByRole('button', { name: 'Log in' }).click();
  await portal.getByLabel('Game URL').fill(gameUrl);
  await portal.getByLabel('Room name').fill(name);
  await portal.getByRole('button', { name: 'Create room' }).click();
  await portal.getByRole('heading', { name }).waitFor();
  const link = portal.getByLabel('Invite link', { exact: true });
  if (!(await link.isVisible())) await portal.getByRole('button', { name: 'Create invite' }).click();
  const invite = await link.inputValue();
  await ctx.close();
  return invite;
}

/** What an invite carries: `?room=<server>/<code>` */
const roomOf = (invite) => new URL(invite).searchParams.get('room');
/** The same invite through another port of its server: the lag proxy's */
const through = (room, port) => room.replace(/^(https?:\/\/[^/:]+:)\d+\//, `$1${port}/`);

// ---------------------------------------------------------------- the people

const room = (p) => p.page.evaluate(() => window.__game.state().room);
const st = (p) => lib.state(p);
const settle = (p) => lib.idle(p, 20000).catch(() => null);
const TIMERS = { next: 3000, skip: 3000, replace: 30000 };
const shortTimers = (p, t = TIMERS) => p.page.evaluate((x) => window.__test.room?.timers(x), t);

async function until(fn, ms = 10000, step = 100) {
  const t0 = Date.now();
  let last;
  while (Date.now() - t0 < ms) {
    try { last = await fn(); } catch { last = null; }
    if (last) return last;
    await new Promise((r) => setTimeout(r, step));
  }
  return last;
}
const untilRoom = (p, ok, ms = 15000) => until(async () => { const r = await room(p); return r && ok(r) ? r : null; }, ms);

/** What every page should agree on: the table, and the board it shows; and, if given, what else they should agree on */
async function agree(people, ms = 15000, expected = () => true) {
  return (await until(async () => {
    const all = await Promise.all(people.map(async (p) => { await settle(p); return st(p); }));
    if (all.some((s) => !s.room)) return false;
    const fp = all[0].room.fingerprint;
    const ok = all.every((s) => s.room.fingerprint === fp && s.moves.join() === all[0].moves.join()) && expected(all);
    return ok ? all : false;
  }, ms, 150)) || null;
}

async function closePanel(p) {
  const close = p.page.locator('p3p2-panel').getByRole('button', { name: 'Close', exact: true });
  if (await close.isVisible().catch(() => false)) await close.click();
}

/** p3p2's own button, bottom right */
const p3p2Button = (p) => p.page.locator('p3p2-panel button[aria-label^="Multiplayer"]').filter({ visible: true }).first();

/** Opens the game from the invite, and joins under `name` in p3p2's panel */
async function person(browser, name, profile, invite) {
  const p = await lib.openGame(browser, game.url, {
    profile, query: `room=${encodeURIComponent(invite)}`, video: video ? join(DIR, name) : null, settings: { animSpeed: 2, ...(strategies?.SETTINGS ?? {}) }
  });
  p.name = name;
  lib.humanOf(p, { rng: lib.scriptRng(args.seed + name.length) });
  const joinButton = p.page.getByRole('button', { name: 'Join', exact: true });
  await joinButton.waitFor({ timeout: 20000 });
  await p.page.getByLabel('Your name').fill(name);
  await joinButton.click();
  await untilRoom(p, () => true);
  await closePanel(p);
  return p;
}

/** "Do you want to play or just keep watching?": answers it */
async function answer(p, play) {
  const b = p.page.getByRole('button', { name: play ? /Play: get in line/ : /Just watch$/ });
  await b.waitFor({ timeout: 10000 });
  await b.click();
}

const menu = async (p, label) => {
  await p.page.click('#btn-menu');
  await lib.pressButton(p, label);
};

let strategies = null;
/** The side on move plays a move through its board, by taps (or a drag): a strategy's of the game's, or any legal one */
async function playOne(people, rng) {
  const all = await agree(people);
  if (!all) { issues.push({ type: 'pages-disagree' }); return false; }
  const s = all[0];
  if (s.over) return false;
  const i = people.findIndex((p, k) => all[k].room.seat === s.turn);
  if (i < 0) { issues.push({ type: 'nobody-on-move', turn: s.turn }); return false; }
  const mover = people[i];
  const mine = all[i];
  // a game's own room player (Go's plays the count's marking out), else its solid one
  const pick = strategies?.roomMove ?? strategies?.STRATEGIES?.solid ?? strategies?.STRATEGIES?.novice;
  let id = pick ? pick(lib.matchOf(mine, strategies.rules), rng) : null;
  if (!mine.legal.includes(id)) id = mine.legal[Math.floor(rng() * mine.legal.length)];
  const t0 = Date.now();
  try {
    // A move lost on the way goes again after 4 s, and again, for 12 s (Controller.sendMove)
    await lib.playMove(mover, id, { human: lib.humanOf(mover), drag: !mover.touch && rng() < 0.3, timeout: 14000 });
  } catch (e) {
    issues.push({ type: 'move-not-registered', by: mover.name, id, ply: s.ply, error: String(e.message).slice(0, 300) });
    return false;
  }
  if (Date.now() - t0 > 5000) issues.push({ type: 'note', text: `a move took ${((Date.now() - t0) / 1000).toFixed(1)} s to arrive`, id });
  // the move the table took: the one meant, except where the room decides it (Backgammon's roll online: the dice from both chains)
  const took = (await st(mover)).moves[s.ply] ?? id;
  return { id: took, by: mover.name, ply: s.ply + 1 };
}

// ---------------------------------------------------------------- the run

const game = await lib.serveDist();
const browser = await lib.launchBrowser();
const report = { game: lib.GAME.id, started: new Date().toISOString(), args, renderer: browser.renderer, checks, issues, moves: [] };
let people = [];
const everybody = [];
try {
  strategies = await lib.gameStrategies().catch(() => null);
  const server = await p3p2Server();
  let invite = roomOf(await createRoom(browser, server, game.url));
  if (args.lag) invite = through(invite, await lagProxy(server, args.port + 1));
  check('the portal made a room for the game, and its invite', !!invite, { invite });

  // Ada comes in first: the first one in takes seat 0, and the room's rules are hers.
  const ada = await person(browser, 'Ada', 'laptop', invite);
  everybody.push(ada);
  const adaRoom = await untilRoom(ada, (r) => r.seat === 0);
  check('the first one in takes seat 0', adaRoom?.seat === 0);
  check('in a room, the checkpoint buttons go', await ada.page.locator('#hud-actions-top').isHidden());
  await p3p2Button(ada).click();
  const passOn = await ada.page.getByLabel('Invite link', { exact: true }).inputValue().catch(() => '');
  check("p3p2's own button opens the panel, which passes on the room's invite", passOn.includes(invite.split('/').pop()), { passOn });
  await closePanel(ada);
  await shortTimers(ada);

  const grace = await person(browser, 'Grace', 'phone', invite);
  everybody.push(grace);
  check('the guest from the invite takes seat 1 (on a phone)', (await untilRoom(grace, (r) => r.seat === 1))?.seat === 1);
  await shortTimers(grace);
  const corner = await grace.page.evaluate(() => {
    const r = (el) => el && el.getBoundingClientRect();
    const b = r(document.querySelector('p3p2-panel'));
    const hit = ['btn-view', 'p-top', 'p-bottom', 'room-note'].map((id) => r(document.getElementById(id)))
      .some((c) => c && c.width && b.x < c.right && c.x < b.right && b.y < c.bottom && c.y < b.bottom);
    return { inside: b.right <= innerWidth && b.bottom <= innerHeight && b.width > 0, hit };
  });
  check("on the phone, p3p2's button is in its corner and clear of the HUD", corner.inside && !corner.hit, corner);

  // Lin finds both seats taken, is asked, and gets in line; Mo only watches.
  const lin = await person(browser, 'Lin', 'laptop', invite);
  everybody.push(lin);
  await answer(lin, true);
  const linRoom = await untilRoom(lin, (r) => r.place === 0);
  check('the third one is asked "play or watch?", and gets in line', linRoom?.seat === -1 && linRoom?.place === 0, linRoom ? { line: linRoom.line } : {});
  await shortTimers(lin);
  const mo = await person(browser, 'Mo', 'laptop', invite);
  everybody.push(mo);
  await answer(mo, false);
  const moRoom = await untilRoom(mo, () => true);
  check('the fourth one chooses to watch: not in line', moRoom?.seat === -1 && moRoom?.place === -1 && moRoom?.line.length === 1);
  await shortTimers(mo);
  check("the watcher's note says who plays next", /Watching · Next: Lin/.test(await mo.page.locator('#room-note').textContent()));
  people = [ada, grace, lin, mo];
  const agreed0 = await agree(people);
  check('all four pages start from the same table', !!agreed0, { fingerprint: agreed0?.[0].room.fingerprint.slice(0, 120) });
  check('the plates name the players', (await grace.page.locator('#p-bottom .name').textContent()).includes('Grace') && (await grace.page.locator('#p-top .name').textContent()).includes('Ada'));

  // Out of turn, and watching, playing a move on the board does nothing. (Who moves first may be either seat: Backgammon's opening
  // roll decides it)
  const offTurn = (await st(ada)).turn === 0 ? grace : ada;
  for (const p of [offTurn, mo]) {
    const legal = await p.page.evaluate(() => window.__game.legal());
    if (legal[0]) await lib.humanOf(p).play(legal[0], { others: [], legal }).catch(() => {});
  }
  await new Promise((r) => setTimeout(r, 1200));
  check('a move out of turn, or by a watcher, does nothing', (await st(ada)).room.moves.length === 0 && (await st(offTurn)).room.sent === null && (await st(mo)).room.sent === null);

  // The game, every page agreeing after every move. Halfway, the guest reloads.
  const rng = lib.scriptRng(args.seed);
  let disagreed = 0;
  // a long run (--plies above 24) may end the game by its rules: the phone turns and the guest reloads within the first 24 plies,
  // and the next game waits 25 s, so the checks of the game that ended can still see its game-over box
  const span = Math.min(args.plies, 24);
  const timersNow = args.plies > 24 ? { ...TIMERS, next: 25000 } : TIMERS;
  if (timersNow !== TIMERS) for (const p of people) await shortTimers(p, timersNow);
  for (let k = 0; k < args.plies; k++) {
    const r = await playOne(people, rng);
    if (!r) break;
    report.moves.push(r.id);
    const all = await agree(people);
    if (!all) { disagreed++; issues.push({ type: 'pages-disagree-after', ply: r.ply }); continue; }
    for (const p of people) {
      const scene = await p.page.evaluate(() => window.__game.checkScene());
      if (scene.length) issues.push({ type: 'scene-mismatch', who: p.name, ply: r.ply, scene: scene.slice(0, 3) });
    }
    if (k === Math.floor(span / 4)) {
      // the phone turned mid-game: the canvas fills it, and every page still agrees
      const vp = grace.page.viewportSize();
      await grace.page.setViewportSize({ width: vp.height, height: vp.width });
      await new Promise((r) => setTimeout(r, 900));
      const c = await grace.page.evaluate(() => window.__game.canvasSize());
      check('the phone turned mid-game: the canvas fills it and the pages agree', Math.abs(c.css[0] - vp.height) <= 2 && Math.abs(c.css[1] - vp.width) <= 2 && !!(await agree(people)), { canvas: c.css });
      await grace.page.setViewportSize(vp);
      await new Promise((r) => setTimeout(r, 500));
    }
    if (k === Math.floor(span / 2)) {
      await grace.page.reload();
      const back = await untilRoom(grace, (x) => x.seat === 1, 20000);
      await closePanel(grace);
      check('after a reload the guest is back in the same seat and game', back?.seat === 1 && !!(await agree(people)), { ply: r.ply });
      await shortTimers(grace, timersNow);
    }
  }
  check(`${report.moves.length} plies played, every page agreeing after each`, report.moves.length >= Math.min(args.plies, 6) && !disagreed, { plies: report.moves.length });
  // a game that ended by its own rules (Go's count after the marking, with --plies long enough): the same result on every page
  const ended = await agree(people);
  const endedByRules = !!ended?.[0]?.over;
  // the table holds the moves the script played, in order (a tap that made another move than meant would still move the ply on)
  if (ended) {
    const table = ended[0].moves;
    const same = table.length === report.moves.length && table.every((m, k) => m === report.moves[k]);
    check('the table holds the moves played, in order', same, same ? { moves: table.length } : { played: report.moves.slice(-12), table: table.slice(-12) });
  }
  if (endedByRules) {
    const r0 = JSON.stringify(ended[0].result);
    check('the game ended by its rules, with the same result on every page', ended.every((x) => x.over && JSON.stringify(x.result) === r0), { result: ended[0].result?.reason });
  }

  // Mo reloads: having said "just watch", Mo is not asked again.
  await mo.page.reload();
  await untilRoom(mo, () => true, 20000);
  await closePanel(mo);
  await mo.page.waitForTimeout(1500);
  check('after a reload, "just watch" is not asked again', (await mo.page.evaluate(() => window.__game.overlay())) !== 'ask');
  await shortTimers(mo, timersNow);

  // A draw: Ada offers; Grace says no to the question, thinks again, and accepts from ☰. (Not if the game has ended by its rules:
  // then the game that ended is the one whose next game the checks below follow.)
  const s = endedByRules ? ended[0] : await st(ada);
  // a game with no draws (def.draws false: Backgammon) ends the first game by seat 0's resignation instead: the same player goes
  // to the line next
  const noDraws = !s.over && (await ada.page.evaluate(() => window.__game.draws?.() === false));
  if (noDraws) {
    await menu(ada, /Resign/);
    await lib.pressButton(ada, 'Resign');
    const resigned = await agree(people, 8000, (all) => all.every((x) => x.over));
    check('a game with no draws: seat 0 resigns from the menu, and every page agrees', resigned && resigned.every((x) => x.result.reason === 'resign'));
  } else if (!s.over) {
    await menu(ada, /Offer a draw/);
    await grace.page.getByRole('button', { name: 'Accept the draw' }).waitFor({ timeout: 10000 });
    await lib.pressButton(grace, 'Cancel');
    check('the plate says a draw is offered', !!(await until(async () => /Offers a draw/.test(await grace.page.locator('#p-top .sub').textContent()), 5000)));
    let drawn = null;
    for (let tries = 0; tries < 3 && !drawn; tries++) {
      // An op on its way when the connection drops is lost (p3p2 sends it once): then it is given again.
      if (tries) issues.push({ type: 'note', text: 'an accept did not arrive, and was sent again from the menu' });
      await menu(grace, /Accept the draw/);
      drawn = await agree(people, 6000, (all) => all.every((x) => x.over));
    }
    check('a draw offered on one page is accepted from the menu on the other', drawn && drawn.every((x) => x.result.reason === 'agreed'));
  } else {
    issues.push({ type: 'note', text: `the game ended by itself (${s.result.reason}) before the draw offer` });
  }

  // Somebody waits, so the next game starts by itself. After a draw between two who sat down together, seat 0 (Ada) goes to the
  // back of the line; Grace stays and changes sides, and Lin comes in.
  const n1 = endedByRules ? ended[0].room.n : (await room(ada)).n;
  const told = await until(async () => /Next game: .*back of the line/.test(await ada.page.locator('.overlay[data-name="over"]').textContent().catch(() => '')), 10000);
  check('the game-over box says who plays next, and who goes to the line', !!told);
  const game2 = await agree(people, endedByRules || timersNow.next > 15000 ? timersNow.next + 20000 : 20000, (all) => all.every((x) => x.room.n === n1 + 1));
  const r2 = game2 && Object.fromEntries(people.map((p, k) => [p.name, game2[k].room]));
  check('with somebody waiting, the next game starts by itself; the loser goes to the back, the winner stays',
    !!r2 && (s.over || (r2.Grace.seat === 0 && r2.Lin.seat === 1 && r2.Ada.place === 0 && r2.Ada.line.join() === 'Ada')),
    r2 ? { names: r2.Ada.names, line: r2.Ada.line } : {});
  for (const p of people) await p.page.getByRole('button', { name: /View board/ }).click({ timeout: 2000 }).catch(() => {});

  // Game 2: two plies, then seat 1 resigns; seat 0 stays, and Ada (first in line) starts the next one herself.
  for (let k = 0; k < 2; k++) {
    const r = await playOne(people, rng);
    if (r) report.moves.push(r.id);
  }
  const seat1 = people.find((p) => r2 && r2[p.name].seat === 1) || lin;
  const seat0 = people.find((p) => r2 && r2[p.name].seat === 0) || grace;
  for (const p of people) await shortTimers(p, { next: 60000 });
  await menu(seat1, /Resign/);
  await lib.pressButton(seat1, /^Resign$/);
  const resigned = await agree(people, 15000, (all) => all.every((x) => x.over));
  check('resigning ends the game on every page', resigned && resigned.every((x) => x.result.reason === 'resign' && x.result.winner === 0));
  const start = ada.page.getByRole('button', { name: /Start now/ });
  const canStart = await start.waitFor({ timeout: 10000 }).then(() => true, () => false);
  check('the first in line may start the next game ("Start now")', canStart);
  if (canStart) await start.click();
  const game3 = await agree(people, 15000, (all) => all.every((x) => x.room.n === n1 + 2));
  const r3 = game3 && Object.fromEntries(people.map((p, k) => [p.name, game3[k].room]));
  check('the winner stays and changes sides; the newcomer plays the other side; the loser is at the back',
    !!r3 && r3.Ada.seat === 0 && r3[seat0.name].seat === 1 && r3[seat1.name].place === 0, r3 ? { names: r3.Ada.names, line: r3.Ada.line } : {});
  for (const p of people) await p.page.getByRole('button', { name: /View board/ }).click({ timeout: 2000 }).catch(() => {});
  for (const p of people) await shortTimers(p);

  // Mo changes their mind and gets in line from ☰: second, behind the loser.
  await menu(mo, /Get in line/);
  const moLine = await untilRoom(mo, (r) => r.place === 1, 10000);
  check('a watcher gets in line from the menu, at the back', !!moLine, moLine ? { line: moLine.line } : {});
  check("the note on the HUD shows the watcher's place", /#2 in line/.test(await mo.page.locator('#room-note').textContent()));

  // Game 3 has not begun. Its seat-1 player closes the page: after a while the other player (Ada) may skip them, and the first in
  // line sits down for the same game.
  const gone = people.find((p) => r3 && r3[p.name].seat === 1) || seat0;
  const firstInLine = people.find((p) => r3 && r3[p.name].place === 0) || seat1;
  await gone.context.close();
  gone.closed = true;
  people = people.filter((p) => p !== gone);
  const skipButton = ada.page.getByRole('button', { name: new RegExp(`Skip ${gone.name}`) });
  const offered = await until(async () => {
    await ada.page.click('#btn-menu');
    if (await skipButton.isVisible().catch(() => false)) return true;
    await ada.page.keyboard.press('Escape');
    return false;
  }, 20000, 1000);
  check('a player who is not there may be skipped by the other player, once somebody waits', !!offered);
  if (offered) await skipButton.click();
  const skipped = await agree(people, 15000, (all) => all.every((x) => x.room.seats[1] && x.room.names[1] !== gone.name));
  const rs = skipped && Object.fromEntries(people.map((p, k) => [p.name, skipped[k].room]));
  check('the first in line takes the seat of the one skipped, who is not put in line',
    !!rs && rs[firstInLine.name].seat === 1 && !rs.Ada.line.includes(gone.name), rs ? { names: rs.Ada.names, line: rs.Ada.line } : {});

  // Ada gives up her seat before a move: Mo, first in line now, takes it at once.
  await menu(ada, /Give up my seat/);
  const seated = await untilRoom(mo, (r) => r.seat !== -1, 10000);
  check('a seat given up goes to the first in line', !!seated, { seat: seated?.seat });

  // Ada, seatless now and not in line, is asked "play or watch?": she watches, then leaves the room, and the title is back.
  const asked = await ada.page.getByRole('button', { name: /Just watch$/ }).waitFor({ timeout: 5000 }).then(() => true, () => false);
  check('somebody who gave up the seat, with both seats taken, is asked "play or watch?"', asked);
  if (asked) await answer(ada, false);
  await menu(ada, /Leave the room/);
  const titled = await until(async () => (await st(ada)).room === null && (await ada.page.evaluate(() => window.__game.overlay())) === 'title', 10000);
  check('leaving the room brings back the title menu', !!titled);
} catch (e) {
  check('the run finished', false, { crash: String(e?.stack || e).slice(0, 1500) });
} finally {
  for (const p of everybody) {
    report[p.name] = { errors: p.errors };
    if (!p.closed) await lib.closeGame(p, { dir: video ? DIR : null, name: p.name }).catch(() => {});
  }
  await browser.close();
  await game.close();
  stopAll();
}

const errors = everybody.flatMap((p) => p.errors.filter((e) => !/WebSocket|ERR_CONNECTION|net::/.test(e)).map((e) => ({ who: p.name, e })));
report.finished = new Date().toISOString();
lib.writeJson(join(DIR, 'report.json'), report);
const failed = checks.filter((c) => !c.ok).length;
const problems = issues.filter((i) => i.type !== 'note');
console.log(`\nMoves: ${report.moves.join(' ')}`);
if (problems.length) console.log(`Issues: ${JSON.stringify(problems).slice(0, 1500)}`);
if (errors.length) console.log(`Page errors: ${JSON.stringify(errors).slice(0, 1500)}`);
console.log(`Report: ${join(DIR, 'report.json')}`);
console.log(failed || problems.length || errors.length ? `✗ ${failed} failed check(s), ${problems.length} issue(s), ${errors.length} error(s)` : '✓ all room checks passed');
process.exitCode = failed || problems.length || errors.length ? 1 : 0;
