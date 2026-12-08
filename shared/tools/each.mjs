// npm run build (at the root): runs a script in every game folder in turn, and stops at the first failure (from card's). A stub (no
// vite.config.js, or nothing in src/ yet) is skipped, and so is a game without that script.
//   node shared/tools/each.mjs <script> [game ...]
import { spawnSync } from 'node:child_process';
import { allGames, builds, ROOT } from './games.mjs';

const [script, ...only] = process.argv.slice(2);
if (!script) {
  console.error('Usage: node shared/tools/each.mjs <script> [game ...]');
  process.exit(1);
}
const unknown = only.filter((id) => !allGames().includes(id));
if (unknown.length) {
  console.error(`No such game: ${unknown.join(', ')}. Games: ${allGames().join(', ')}`);
  process.exit(1);
}
const ran = [], skipped = [];
for (const id of only.length ? only : allGames()) {
  if (!builds(id)) {
    console.log(`\n=== ${id}: skipped (a stub: no vite.config.js or nothing in src/ yet)`);
    skipped.push(id);
    continue;
  }
  console.log(`\n=== ${id}: npm run ${script}`);
  const r = spawnSync('npm', ['run', script, '-w', `games/${id}`, '--if-present'], { stdio: 'inherit', cwd: ROOT });
  if (r.status !== 0) {
    console.error(`\n${id}: npm run ${script} failed`);
    process.exit(r.status ?? 1);
  }
  ran.push(id);
}
console.log(`\nnpm run ${script}: ok for ${ran.join(', ') || 'none'}${skipped.length ? ` (skipped: ${skipped.join(', ')})` : ''}`);
