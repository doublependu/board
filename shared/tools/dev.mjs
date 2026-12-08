// npm run dev -- go: one game's dev server, on its own port (5301–5305, from its vite.config.js), so dev servers in parallel worktrees
// don't collide. Extra arguments go to vite: npm run dev -- go --open
import { spawn } from 'node:child_process';
import { allGames, builds, GAMES, ROOT } from './games.mjs';

const id = process.argv[2];
const list = () => allGames().map((g) => `  ${g.padEnd(11)} ${GAMES[g] ? `http://localhost:${GAMES[g].port}/` : ''}${builds(g) ? '' : '  (a stub: nothing to serve yet)'}`).join('\n');
if (!allGames().includes(id)) {
  console.error(`Which game? npm run dev -- <game>\n${list()}`);
  process.exit(1);
}
if (!builds(id)) {
  console.error(`${id} is a stub: it has no vite.config.js or nothing in src/ yet.`);
  process.exit(1);
}
spawn('npm', ['run', 'dev', '-w', `games/${id}`, '--', ...process.argv.slice(3)], { stdio: 'inherit', cwd: ROOT })
  .on('exit', (code) => process.exit(code ?? 0));
