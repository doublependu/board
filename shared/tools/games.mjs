// The game folders, for the tools that work across them (from card's): every folder in games/, which of them build (a vite.config.js
// and a src/ with something in it: the stubs have neither yet) and which deploy (a wrangler.jsonc), each game's dev port and domain,
// the game a tool runs in, and where recordings go.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export const ROOT = fileURLToPath(new URL('../../', import.meta.url));
export const GAMES_DIR = join(ROOT, 'games');

/** The five games, in the order of their ports and domains (bo0..bo4.maize.live) */
export const GAMES = {
  backgammon: { port: 5301, domain: 'bo0.maize.live' },
  checkers: { port: 5302, domain: 'bo1.maize.live' },
  go: { port: 5303, domain: 'bo2.maize.live' },
  connect5: { port: 5304, domain: 'bo3.maize.live' },
  xiangqi: { port: 5305, domain: 'bo4.maize.live' }
};

/** Every game folder (one with a package.json), in port order, then any others by name */
export function allGames() {
  const order = Object.keys(GAMES);
  return readdirSync(GAMES_DIR, { withFileTypes: true })
    .filter((d) => d.isDirectory() && existsSync(join(GAMES_DIR, d.name, 'package.json')))
    .map((d) => d.name)
    .sort((a, b) => ((order.indexOf(a) + 1 || 99) - (order.indexOf(b) + 1 || 99)) || a.localeCompare(b));
}

/** A game that builds: it has a vite.config.js and a src/ with files in it (a stub doesn't yet) */
export function builds(id) {
  const dir = join(GAMES_DIR, id);
  if (!existsSync(join(dir, 'vite.config.js'))) return false;
  try { return readdirSync(join(dir, 'src')).length > 0; } catch { return false; }
}

/** A game that deploys: it has a wrangler.jsonc (a stub doesn't, so it's never published) */
export const deploys = (id) => existsSync(join(GAMES_DIR, id, 'wrangler.jsonc'));

/** The game whose folder the tool runs in (npm runs a workspace's scripts there) */
export function currentGame(cwd = process.cwd()) {
  const file = join(cwd, 'package.json');
  if (!existsSync(file)) throw new Error(`Run this in a game's folder (games/<id>/): no package.json in ${cwd}`);
  const pkg = JSON.parse(readFileSync(file, 'utf8'));
  const id = pkg.name.replace(/^@board\//, '');
  if (!GAMES[id] && !existsSync(join(GAMES_DIR, id))) throw new Error(`Run this in a game's folder (games/<id>/): ${cwd} is "${pkg.name}"`);
  return { id, dir: cwd, ...(GAMES[id] ?? {}) };
}

/** The main checkout: git's common dir is its .git, even from a worktree */
export function mainCheckout() {
  try {
    const common = execSync('git rev-parse --path-format=absolute --git-common-dir', { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    return join(common, '..');
  } catch {
    return ROOT; // not a git checkout: use this one
  }
}

/** Where recordings go: always the main checkout's recordings/<id>/, even from a worktree, so they survive `git worktree remove` */
export function recordingsDir(id) {
  return join(mainCheckout(), 'recordings', id);
}
