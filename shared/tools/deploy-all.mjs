// npm run deploy (at the root): every game with a wrangler.jsonc, or only those named (npm run deploy -- go xiangqi). From card's.
//   1. Warns once if the tree has uncommitted changes, since the version would show the last commit.
//   2. Builds and checks every game first (the budget and the dist checks). If any build fails, nothing is deployed, so the live set
//      never mixes versions because of a broken build.
//   3. Then deploys each in turn and prints what wrangler says. A failed upload doesn't stop the rest; the summary names it and the
//      exit code is 1. `npm run deploy` in that game's folder retries just that one.
// A stub (no wrangler.jsonc) is skipped. Flags go to wrangler: npm run deploy -- --dry-run checks every Worker's config and assets
// without publishing anything.
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { allGames, deploys, GAMES, GAMES_DIR, ROOT } from './games.mjs';

const args = process.argv.slice(2);
const flags = args.filter((a) => a.startsWith('-'));
const named = args.filter((a) => !a.startsWith('-'));
const dry = flags.includes('--dry-run');
const unknown = named.filter((id) => !allGames().includes(id));
if (unknown.length) {
  console.error(`No such game: ${unknown.join(', ')}. Games: ${allGames().join(', ')}`);
  process.exit(1);
}
const skipped = [];
const games = (named.length ? named : allGames()).filter((id) => {
  if (deploys(id)) return true;
  skipped.push(id);
  if (named.length) console.warn(`${id}: no wrangler.jsonc yet, skipped`);
  return false;
});
if (!games.length) {
  console.error('Nothing to deploy: no game folder has a wrangler.jsonc.');
  process.exit(1);
}
if (skipped.length && !named.length) console.log(`Not deployed (no wrangler.jsonc yet): ${skipped.join(', ')}`);

spawnSync('node', [join(ROOT, 'shared/tools/predeploy.mjs')], { stdio: 'inherit', cwd: ROOT });

for (const id of games) {
  console.log(`\n=== build ${id}`);
  const r = spawnSync('npm', ['run', 'build', '-w', `games/${id}`], { stdio: 'inherit', cwd: ROOT });
  if (r.status !== 0) {
    console.error(`\n${id} failed to build: nothing was deployed.`);
    process.exit(1);
  }
}

const failed = [];
for (const id of games) {
  console.log(`\n=== deploy ${id}${flags.length ? ` (${flags.join(' ')})` : ''}`);
  const r = spawnSync('npx', ['wrangler', 'deploy', ...flags], {
    stdio: 'inherit', cwd: join(GAMES_DIR, id), env: { WRANGLER_SEND_METRICS: 'false', ...process.env }
  });
  if (r.status !== 0) failed.push(id);
  else if (!dry && GAMES[id]?.domain) console.log(`${id}: https://${GAMES[id].domain}/`);
}
const ok = games.filter((g) => !failed.includes(g));
console.log(`\n${dry ? 'Dry run passed (nothing uploaded)' : 'Deployed'}: ${ok.join(', ') || 'none'}`);
if (failed.length) {
  console.error(`${dry ? 'Dry run failed' : 'Failed'}: ${failed.join(', ')}. Retry one with npm run deploy in its folder.`);
  process.exit(1);
}
