// Shared by every game's play scripts, viewports, perf, load-time and look checks (card's tools/play/lib.mjs, for boards): serve a
// game's production build as Cloudflare would (brotli on text), drive the installed Chrome, open the game at a device profile, read
// what it shows through ?test (window.__game: shared/src/shell/testHooks.js), and act on it through the real interface: buttons by
// their labels, board points by window.__game.screenOf(point), moves by tapping (or dragging) their paths with the human driver.
// Runs in a game's folder.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import { dirname, extname, join, relative, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { constants, brotliCompressSync } from 'node:zlib';
import { chromium } from 'playwright-core';
import { Match } from '../../src/game/match.js';
import { currentGame, recordingsDir } from '../games.mjs';
import { Human } from './human.mjs';

export { Human };
export const GAME = currentGame();
export const RECORDINGS = recordingsDir(GAME.id);
export const CHROME = process.env.CHROME ?? '/usr/bin/google-chrome';

export const PROFILES = {
  desktop: { viewport: { width: 1920, height: 1080 } },
  laptop: { viewport: { width: 1280, height: 720 } },
  // The mid phone: the CPU slowed 4× (which flatters a real phone's GPU), 50 Mbps
  phone: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, touch: true, cpuThrottle: 4, mbps: 50, latency: 40 },
  'phone-landscape': { viewport: { width: 844, height: 390 }, deviceScaleFactor: 3, touch: true, cpuThrottle: 4, mbps: 50, latency: 40 },
  'small-phone': { viewport: { width: 360, height: 640 }, deviceScaleFactor: 2, touch: true },
  'small-landscape': { viewport: { width: 640, height: 360 }, deviceScaleFactor: 2, touch: true },
  // The slow case: "Fast 4G" (about 9 Mbps, 170 ms) and a 4× slower CPU
  'slow-phone': { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, touch: true, cpuThrottle: 4, mbps: 9, latency: 170 },
  tablet: { viewport: { width: 820, height: 1180 }, deviceScaleFactor: 2, touch: true },
  'tablet-landscape': { viewport: { width: 1180, height: 820 }, deviceScaleFactor: 2, touch: true },
  'touch-laptop': { viewport: { width: 1280, height: 720 }, touch: true, mobile: false },
  ultrawide: { viewport: { width: 2560, height: 1080 } }
};
PROFILES['mid-phone'] = PROFILES.phone;

const CONTENT_TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.json': 'application/json',
  '.woff2': 'font/woff2', '.wasm': 'application/wasm', '.bin': 'application/octet-stream', '.png': 'image/png', '.jpg': 'image/jpeg',
  '.webp': 'image/webp', '.ico': 'image/x-icon', '.txt': 'text/plain'
};

/**
 * A snapshot of dist/ in memory, each text file brotli-compressed up front (so the first load doesn't pay for compressing). Taken
 * once: a rebuild of dist/ by someone else while a check runs doesn't pull files out from under the page. Waits (up to a minute) for a
 * build in progress to finish: index.html there, and every file it names.
 */
async function snapshot(root) {
  const COMPRESS = ['.html', '.js', '.css', '.json', '.svg', '.wasm', '.bin'];
  for (let tries = 0; ; tries++) {
    try {
      const files = new Map();
      const walk = (dir) => {
        for (const e of readdirSync(dir, { withFileTypes: true })) {
          const full = join(dir, e.name);
          if (e.isDirectory()) walk(full);
          else files.set('/' + relative(root, full).split(sep).join('/'), readFileSync(full));
        }
      };
      walk(root);
      const html = files.get('/index.html')?.toString('utf8');
      const named = html ? [...html.matchAll(/(?:src|href)="\.?\/?(assets\/[^"]+)"/g)].map((m) => `/${m[1]}`) : null;
      if (html && named.every((f) => files.has(f))) {
        const out = new Map();
        for (const [path, body] of files) {
          const ext = extname(path);
          out.set(path, { body, ext, br: COMPRESS.includes(ext) ? brotliCompressSync(body, { params: { [constants.BROTLI_PARAM_QUALITY]: 9 } }) : null });
        }
        return out;
      }
    } catch { /* a build in progress: files come and go */ }
    if (tries >= 60) throw new Error(`No complete build of ${GAME.id} in ${root}: run "npm run build" first.`);
    await new Promise((r) => setTimeout(r, 1000));
  }
}

/** Serves (a snapshot of) the game's dist/ as Cloudflare would: brotli on text. Resolves to { url, close } */
export async function serveDist(port = 0, root = join(GAME.dir, 'dist')) {
  if (!existsSync(root)) throw new Error(`No build found for ${GAME.id}: run "npm run build" first.`);
  const files = await snapshot(root);
  const server = http.createServer((req, res) => {
    let path = decodeURIComponent(new URL(req.url, 'http://local').pathname);
    if (path.endsWith('/')) path += 'index.html';
    const file = files.get(path);
    if (!file) {
      res.writeHead(404).end();
      return;
    }
    const headers = { 'content-type': CONTENT_TYPES[file.ext] || 'application/octet-stream', 'cache-control': 'no-store' };
    let body = file.body;
    if (file.br && /\bbr\b/.test(req.headers['accept-encoding'] || '')) {
      body = file.br;
      headers['content-encoding'] = 'br';
    }
    headers['content-length'] = body.length;
    res.writeHead(200, headers).end(body);
  });
  return new Promise((done) => server.listen(port, '127.0.0.1', () => done({
    url: `http://127.0.0.1:${server.address().port}/`,
    close: () => new Promise((closed) => { server.close(closed); server.closeAllConnections(); })
  })));
}

const GPU_ARGS = {
  // the machine's GPU (headless Chrome otherwise draws in SwiftShader); GPU_ARGS='--use-angle=vulkan --enable-features=Vulkan' for
  // ANGLE's Vulkan backend instead of its GL one
  hardware: process.env.GPU_ARGS ? process.env.GPU_ARGS.split(/\s+/) : ['--enable-gpu'],
  // drawing in software: a pessimistic stand-in for a weak GPU, and what works on a machine without one
  software: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader']
};

async function rendererOf(browser) {
  const page = await browser.newPage();
  try {
    return await page.evaluate(() => {
      const gl = document.createElement('canvas').getContext('webgl2');
      if (!gl) return null;
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      return ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
    });
  } finally {
    await page.close();
  }
}

/**
 * The installed Chrome (CHROME=… for another), drawing with the machine's GPU by default, so perf, loadtime and viewports measure a
 * real one. gpu: 'auto' (the GPU; SwiftShader if Chrome gets no WebGL 2 from it), 'hardware' (the GPU or nothing) or 'software'
 * (SwiftShader: SW=1 or GPU=software). The browser's `renderer` says which it got.
 */
export async function launchBrowser({ headed = !!process.env.HEADED, gpu = process.env.SW ? 'software' : process.env.GPU ?? 'auto', args: extra = [] } = {}) {
  const base = ['--ignore-gpu-blocklist', '--enable-precise-memory-info', '--autoplay-policy=no-user-gesture-required', '--hide-scrollbars', ...extra];
  const launch = (kind) => chromium.launch({ executablePath: CHROME, headless: !headed, args: [...base, ...GPU_ARGS[kind]] });
  let kind = gpu === 'software' ? 'software' : 'hardware';
  let browser = await launch(kind);
  let renderer = await rendererOf(browser);
  if (gpu === 'auto' && (!renderer || /swiftshader/i.test(renderer))) {
    await browser.close();
    kind = 'software';
    browser = await launch(kind);
    renderer = await rendererOf(browser);
  }
  if (!renderer) throw new Error(`Chrome (${CHROME}) has no WebGL 2 with gpu=${kind}`);
  browser.gpu = kind;
  browser.renderer = renderer;
  return browser;
}

const warmedUp = new WeakSet();
/**
 * Opens the game in a fresh context (nothing cached) at a device profile, and waits until the title menu answers (the game is
 * interactive then). Settings are seeded into localStorage first (sound off unless given). Returns the handle the other helpers
 * take: { context, page, cdp, errors, warnings, ttiMs (navigation start → interactive, the page's own mark), wallMs, profile, touch }.
 */
export async function openGame(browser, url, {
  profile = 'laptop', query = '', timeout = 60000, stayThrottled = false, video = null, trace = false, storage = null, settings = {},
  settle = true, routes = null
} = {}) {
  const p = PROFILES[profile];
  if (!p) throw new Error(`No profile "${profile}": ${Object.keys(PROFILES).join(', ')}`);
  const { viewport, deviceScaleFactor = 1, touch = false, mobile = touch, cpuThrottle, mbps, latency = 40 } = p;
  if (!warmedUp.has(browser)) {
    // the first page in a browser pays for starting the GPU process: not the game's time
    warmedUp.add(browser);
    const warm = await browser.newContext();
    const page = await warm.newPage();
    await page.goto('data:text/html,<!doctype html><body style="background:%23000"><canvas></canvas><script>document.querySelector("canvas").getContext("webgl2")</script>');
    await page.waitForTimeout(600);
    await warm.close();
  }
  const context = await browser.newContext({ viewport, deviceScaleFactor, hasTouch: touch, isMobile: mobile, ...(video ? { recordVideo: { dir: video, size: viewport } } : {}) });
  // DOM snapshots per action (small); the video has the pictures, so no screenshots in the trace (they made it 150 MB a game)
  if (trace) await context.tracing.start({ screenshots: false, snapshots: true });
  // routes: { glob: body } served in place of the build's files (a module under test)
  for (const [glob, body] of Object.entries(routes ?? {})) await context.route(glob, (r) => r.fulfill({ status: 200, contentType: 'text/javascript', body }));
  const page = await context.newPage();
  const errors = [], warnings = [];
  page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
    else if (m.type() === 'warning') warnings.push(m.text());
  });
  const saved = { [`sky${GAME.id}.settings.v1`]: JSON.stringify({ sound: false, ...settings }), ...(storage ?? {}) };
  await page.addInitScript((s) => {
    if (!sessionStorage.getItem('seeded')) {
      for (const [k, v] of Object.entries(s)) if (v !== null) localStorage.setItem(k, v);
      sessionStorage.setItem('seeded', '1');
    }
  }, saved);
  const cdp = await context.newCDPSession(page);
  if (cpuThrottle) await cdp.send('Emulation.setCPUThrottlingRate', { rate: cpuThrottle });
  if (mbps) {
    await cdp.send('Network.enable');
    await cdp.send('Network.emulateNetworkConditions', { offline: false, latency, downloadThroughput: mbps * 125000, uploadThroughput: mbps * 40000 });
  }
  const started = Date.now();
  const failed = [];
  page.on('requestfailed', (r) => failed.push(`${r.url()} (${r.failure()?.errorText})`));
  page.on('response', (r) => { if (r.status() >= 400) failed.push(`${r.url()} (${r.status()})`); });
  await page.goto(`${url}?test${query ? `&${query}` : ''}`, { waitUntil: 'commit' });
  try {
    await page.waitForFunction(() => {
      if (document.querySelector('#loading .fail')) return true;
      const g = window.__game;
      return g && (g.stub || g.overlay?.() === 'title');
    }, null, { timeout, polling: 50 });
  } catch (error) {
    const status = await page.evaluate(() => document.getElementById('load-status')?.textContent ?? '').catch(() => '');
    await context.close().catch(() => {});
    throw new Error(`${GAME.id} wasn't interactive after ${timeout / 1000} s on ${profile} (loading: "${status}"; failed requests: ${failed.slice(0, 3).join(', ') || 'none'}; errors: ${errors.slice(0, 3).join(' | ') || 'none'})`);
  }
  const wallMs = Date.now() - started;
  const fail = await page.evaluate(() => document.querySelector('#loading .fail')?.textContent ?? null);
  if (fail) throw new Error(`The game failed to start: ${fail.trim().slice(0, 300)} ${errors.slice(0, 3).join(' | ')}`);
  const ttiMs = await page.evaluate(() => {
    const mark = performance.getEntriesByName('tti', 'mark')[0];
    return Math.round(mark ? mark.startTime : (window.__tti ?? 0) + (window.__t0 ?? 0));
  });
  const stub = await page.evaluate(() => !!window.__game.stub);
  if (cpuThrottle && !stayThrottled) await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
  if (mbps && !stayThrottled) await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
  if (settle) await page.waitForTimeout(300);
  return { context, page, cdp, errors, warnings, wallMs, ttiMs, profile, touch, stub, human: null };
}

/**
 * Closes a game's context, keeping its video as `<dir>/<name>.mp4` (re-encoded with the system's ffmpeg: Playwright's webm runs to
 * ~20 MB a minute; the webm is kept if there's no ffmpeg) and its trace as `<dir>/<name>-trace.zip` if they were on.
 */
export async function closeGame(game, { dir = null, name = 'video', trace = false } = {}) {
  if (trace && dir) await game.context.tracing.stop({ path: join(dir, `${name}-trace.zip`) }).catch(() => {});
  const video = game.page.video();
  await game.context.close();
  if (!video || !dir) return null;
  const webm = join(dir, `${name}.webm`), mp4 = join(dir, `${name}.mp4`);
  await video.saveAs(webm).catch(() => {});
  await video.delete().catch(() => {});
  if (!existsSync(webm)) return null;
  const r = spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', webm, '-vf', 'scale=trunc(iw/2)*2:trunc(ih/2)*2', '-c:v', 'libx264', '-preset', 'veryfast',
    '-crf', '30', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', mp4], { stdio: ['ignore', 'ignore', 'inherit'] });
  if (r.status === 0 && existsSync(mp4)) { rmSync(webm, { force: true }); return mp4; }
  return webm;
}

/** The human driver for a game, made once (a finger on touch profiles) */
export function humanOf(game, { rng = Math.random, style = process.env.STYLE ?? 'fast' } = {}) {
  game.human ??= new Human(game.page, { touch: game.touch, rng, style });
  return game.human;
}

export const state = (game) => game.page.evaluate(() => window.__game.state());

/** Waits until nothing moves: the camera settled, no animation, not the bot's turn (window.__game.idle()) */
export const idle = (game, timeout = 60000) => game.page.evaluate((ms) => Promise.race([
  window.__game.idle(), new Promise((_, no) => setTimeout(() => no(new Error(`not idle after ${ms} ms`)), ms))
]), timeout);

/** Where a board point is on screen (CSS px) */
export const screenOf = (game, point, y) => game.page.evaluate(([p, h]) => window.__game.screenOf(p, h ?? undefined), [point, y ?? null]);

/** Waits until fn(state) is true, polling the hook */
export async function until(game, fn, { timeout = 30000, every = 100 } = {}) {
  const end = Date.now() + timeout;
  for (;;) {
    const s = await state(game);
    if (fn(s)) return s;
    if (Date.now() > end) throw new Error(`Timed out waiting; last state: ${JSON.stringify({ ...s, legal: s.legal?.length }).slice(0, 700)}`);
    await game.page.waitForTimeout(every);
  }
}

/** What the screen shows, with the interface over it */
export async function screenshot(game, path) {
  mkdirSync(dirname(path), { recursive: true });
  const shot = await game.page.screenshot().catch(() => null);
  if (shot) writeFileSync(path, shot);
  return !!shot;
}

/** A real click or tap on an element (the human driver's, if given) */
export async function press(game, selector, human = null) {
  const el = typeof selector === 'string' ? game.page.locator(selector).first() : selector;
  await el.waitFor({ state: 'visible', timeout: 10000 });
  if (human) await human.click(el);
  else if (game.touch) await el.tap();
  else await el.click();
}

/** Presses a button by its label (a regex or a substring), in the topmost overlay if there is one */
export async function pressButton(game, label, human = null) {
  const re = label instanceof RegExp ? label : new RegExp(label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  const top = game.page.locator('#overlay-root .overlay').last();
  const scope = (await top.count()) ? top : game.page.locator('body');
  await press(game, scope.locator('button', { hasText: re }).first(), human);
}

/** Presses an element if it's there and visible; false if not */
export async function pressIfVisible(game, selector, human = null) {
  const el = game.page.locator(selector).first();
  if (!(await el.isVisible().catch(() => false)) || (await el.isDisabled().catch(() => true))) return false;
  await press(game, el, human);
  return true;
}

/** A real click or tap at a point (CSS px) */
export async function tapAt(game, x, y) {
  if (game.touch) await game.page.touchscreen.tap(x, y);
  else await game.page.mouse.click(x, y);
}

/** The title menu → "Play vs bot" → a side (0, 1 or 'random') */
export async function startVsBot(game, side = 0, human = null) {
  await pressButton(game, 'Play vs bot', human);
  await game.page.locator('.overlay[data-name="side"]').waitFor({ timeout: 10000 });
  if (side === 'random') await pressButton(game, 'Random side', human);
  else await press(game, game.page.locator('.overlay[data-name="side"] .menu .row button').nth(side), human);
  await until(game, (s) => s.phase !== 'title' && !s.overlay, { timeout: 20000 });
}

/** The title menu → "Play with a friend here" */
export async function startLocal(game, human = null) {
  await pressButton(game, 'Play with a friend here', human);
  await until(game, (s) => s.mode === 'local' && s.phase !== 'title', { timeout: 20000 });
}

/**
 * Plays a move (an id from state().legal) through the board: its path tapped, or dragged, by the human driver. Waits until the game
 * has taken it (the ply moved on); one retry by plain taps if it didn't. Returns how it was made, or throws.
 */
export async function playMove(game, id, { human = humanOf(game), drag = false, timeout = 8000 } = {}) {
  const before = await state(game);
  const legal = await game.page.evaluate(() => window.__game.legal());
  const move = legal.find((m) => m.id === id);
  if (!move) throw new Error(`${id} isn't legal now (legal: ${legal.map((m) => m.id).join(' ')})`);
  // the start points of the other moves, for the human driver's look (a move with no point, a pass or a swap, has none)
  const others = [...new Set(legal.map((m) => m.path?.[0] ?? m.at))].filter((p) => p !== undefined && p !== null);
  const pointless = !move.path?.length && move.at === undefined;
  // a move with no point (a pass, a swap) is the game's button for it (def.actions: data-action = the move's id)
  const button = () => press(game, game.page.locator(`#game-actions [data-action="${id}"]`).first(), human).then(() => 'button');
  // placing with confirm: the first tap shows the ghost, the second places (not an `instant` move, which the first tap makes: a
  // second would make it again once the first is in, as Go's toggle of a group in the count, which keeps the turn)
  const confirm = !pointless && !move.instant && (move.path?.length ?? 1) === 1 && (await game.page.evaluate((t) => window.__game.confirmsPlace?.(t) ?? false, game.touch ? 'touch' : 'mouse'));
  let how = pointless ? await button() : await human.play(move, { drag, others, legal, confirm });
  // a game whose move, made on the board, waits for its Confirm button (Backgammon: __game.awaitsConfirm): pressed when it shows
  const confirmBtn = () => game.page.locator('#game-actions [data-action="confirm"]').first();
  const took = async () => {
    const t0 = Date.now();
    while (Date.now() - t0 < timeout) {
      const s = await state(game);
      if (s.ply > before.ply || s.over || s.overlay === 'choose') return true;
      if (await game.page.evaluate(() => window.__game.awaitsConfirm?.() ?? false).catch(() => false)) {
        await press(game, confirmBtn(), human).catch(() => {});
        if (!how.includes('confirm')) how += ' + confirm';
      }
      await game.page.waitForTimeout(60);
    }
    return false;
  };
  if (!(await took())) {
    // a miss (a piece's body in the way, a toast, the camera moving): tap the path again, plainly
    await game.page.waitForTimeout(300);
    const again = await state(game);
    if (again.ply === before.ply && again.legal.includes(id)) {
      how += ' (missed; tapped again)';
      if (pointless) await button();
      else await human.play(move, { drag: false, others: [], legal, confirm });
      if (!(await took())) throw new Error(`move ${id} wasn't taken (${how}); state: ${JSON.stringify({ ...again, legal: again.legal.length }).slice(0, 400)}`);
    }
  }
  const s = await state(game);
  if (s.overlay === 'choose') {
    // "Which way?": two captures share their ends; pick the one by id
    await pressButton(game, id, human);
    await until(game, (x) => x.ply > before.ply || x.over, { timeout });
  }
  return how;
}

/** The rects of the interface (CSS px), for the viewport checks */
export const hudRects = (game) => game.page.evaluate(() => {
  const rect = (el) => { const r = el.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; };
  const shown = (el) => el && !el.closest('[hidden]') && getComputedStyle(el).visibility !== 'hidden' && el.getBoundingClientRect().width > 0;
  const scrolls = (el) => {
    for (let p = el.parentElement; p; p = p.parentElement) {
      const o = getComputedStyle(p).overflowY;
      if ((o === 'auto' || o === 'scroll') && p.scrollHeight > p.clientHeight + 1) return true;
    }
    return false;
  };
  // what's on top at a button's centre (and at its corners, inset a little): another element there covers it
  const coveredBy = (b) => {
    // a disabled button may have pointer-events: none, which hit-testing skips: make it hit-testable while it's checked
    const before = b.style.pointerEvents;
    b.style.pointerEvents = 'auto';
    try { return coveredAt(b); } finally { b.style.pointerEvents = before; }
  };
  const coveredAt = (b) => {
    const r = b.getBoundingClientRect();
    const pts = [[0.5, 0.5], [0.2, 0.2], [0.8, 0.2], [0.2, 0.8], [0.8, 0.8]].map(([u, v]) => [r.x + r.width * u, r.y + r.height * v]);
    for (const [x, y] of pts) {
      if (x < 0 || y < 0 || x >= innerWidth || y >= innerHeight) continue;
      const top = document.elementFromPoint(x, y);
      if (top && top !== b && !b.contains(top)) {
        const by = top.closest('[id]');
        return by ? `#${by.id}` : top.className || top.tagName.toLowerCase();
      }
    }
    return null;
  };
  const buttons = [...document.querySelectorAll('#ui button, #overlay-root button')].filter(shown)
    .map((b) => ({ id: b.id || null, label: b.textContent.trim().slice(0, 40), rect: rect(b), scrolls: scrolls(b), coveredBy: coveredBy(b), inOverlay: !!b.closest('#overlay-root') }));
  const named = {};
  for (const id of ['gl', 'version', 'hud', 'p-top', 'p-bottom', 'btn-menu', 'btn-undo', 'btn-save', 'btn-hint', 'btn-view', 'hud-actions', 'hud-actions-top', 'game-actions', 'coach', 'coach-mini', 'room-note']) {
    const el = document.getElementById(id);
    named[id] = shown(el) ? rect(el) : null;
  }
  const p3p2 = document.querySelector('p3p2-panel');
  if (shown(p3p2)) named.p3p2 = rect(p3p2);
  return { viewport: { w: innerWidth, h: innerHeight }, buttons, named, overlay: document.querySelector('#overlay-root .overlay:last-child')?.dataset.name ?? null };
});

export function stamp() {
  return new Date().toISOString().replace(/[:T]/g, '-').slice(0, 16);
}

export function writeJson(path, data) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, JSON.stringify(data, null, 2));
}

let strategies = null;
/** The game's own test strategies: games/<id>/tests/strategies.mjs (tools/strategies.mjs is looked at too) */
export async function gameStrategies() {
  if (strategies) return strategies;
  const file = ['tests/strategies.mjs', 'tools/strategies.mjs'].map((f) => join(GAME.dir, f)).find((f) => existsSync(f));
  if (!file) throw new Error(`${GAME.id} has no tests/strategies.mjs yet`);
  strategies = await import(pathToFileURL(file).href);
  return strategies;
}

/** The match a state shows (window.__game.state()), rebuilt in Node with the game's rules (from its strategies module) */
export function matchOf(s, rules = strategies?.rules) {
  if (!rules) throw new Error('matchOf needs the game\'s rules: load gameStrategies() first, or pass them');
  const m = new Match(rules, { options: s.options, seed: s.seed, moves: s.moves });
  if (s.over && s.result && !m.over) m.decide(s.result);
  return m;
}

/** A tiny seeded generator for the scripts' own choices */
export function scriptRng(seed = 1) {
  let s = seed >>> 0 || 1;
  return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
}

/** Bails out of a check on a stub game (the island and a "coming soon" card: nothing to play yet) */
export function requireGame(game) {
  if (game.stub) {
    console.log(`${GAME.id} is a stub (no game yet): nothing to check.`);
    process.exit(0);
  }
}
