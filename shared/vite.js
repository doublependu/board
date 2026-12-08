// The Vite config every game shares (from card's). A game's vite.config.js is one call:
//   makeConfig({ id, title, chinese, tagline, accent, port })
//
// - The version: v.ab12, the first four characters of the monorepo's commit (WORKERS_CI_COMMIT_SHA on Cloudflare's builds, else git),
//   put into the markup so it paints with the loading screen, and into the JS as __APP_VERSION__.
// - The loading screen: one template (loading.html) filled with the game's title, so five copies of the markup can't drift.
// - Two builds: the site into dist/, and with --mode single one HTML file with everything inlined, copied to dist/<id>.html. Workers
//   are inlined there, and __SINGLE__ leaves Rapier out (the JS fallback baker simulates instead).
// - What loads before play is one script; the lessons, the coach, the bots, the room and the rest follow lazily.
// - dist/_headers: assets cached for a year, the HTML no-cache.
// - optimizeDeps leaves Rapier and p3p2 alone, as chess needs; workers are ES modules with the wasm plugin (Rapier).
// - A dev server port per game (5301–5305), so dev servers in parallel worktrees don't collide.
import { execSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';
import wasm from 'vite-plugin-wasm';

export const REPO = 'https://github.com/doublependu/board';
const SHARED = fileURLToPath(new URL('.', import.meta.url));

// Slice the full hash: --short=4 grows when four characters are ambiguous
export function commitPrefix() {
  const env = process.env.WORKERS_CI_COMMIT_SHA || process.env.CF_PAGES_COMMIT_SHA || process.env.GITHUB_SHA;
  if (env) return env.slice(0, 4);
  try {
    return execSync('git rev-parse HEAD', { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).slice(0, 4);
  } catch {
    return 'dev0';
  }
}

const TEMPLATE = readFileSync(new URL('./loading.html', import.meta.url), 'utf8');

/** The head and body parts of the shared shell, filled in for one game */
export function shellParts({ id, title, chinese = '', tagline, accent = '#f2c46d', version }) {
  const fill = (s) => s
    .replaceAll('%TITLE%', title)
    .replaceAll('%NATIVE%', chinese ? `<b class="aka" lang="zh">${chinese}</b> · ` : '')
    .replaceAll('%TAGLINE%', tagline)
    .replaceAll('%ACCENT%', accent)
    .replaceAll('%REPO_URL%', `${REPO}/tree/main/games/${id}`)
    .replaceAll('%SINGLE_NAME%', `${id}.html`)
    .replaceAll('%APP_VERSION%', version);
  const [, head, body] = TEMPLATE.split(/<!--board:(?:head|body)-->/);
  return { head: fill(head), body: fill(body) };
}

export function headersFor(id) {
  return `# Vite puts a hash of each file's contents in its name under assets/
/assets/*
  Cache-Control: public, max-age=31536000, immutable

/
  Cache-Control: public, max-age=0, must-revalidate
/index.html
  Cache-Control: public, max-age=0, must-revalidate

/${id}.html
  Cache-Control: public, max-age=86400
`;
}

// Lazy: the lessons and coach, the bots, the room, physics and fracture, post-processing and the trees (shared's and each game's)
const LAZY = /\/(shared\/src\/(tutorial|net|bots\/(alphabeta|brain|serve|mcts|expectimax)|destruction\/(fracture|local|bake|dice)|render\/post|render\/environment\/trees)|src\/(lessons|tutorial|net|bot))[/.]|three-pinata|rapier|p3p2|postprocessing|EffectComposer|UnrealBloom/;

export function makeConfig(game) {
  const { id, port } = game;
  const version = commitPrefix();
  const parts = shellParts({ ...game, version });
  // The single file can fetch nothing, its icon included: inline the favicon
  const favicon = (single) => {
    if (!single || !existsSync('public/favicon.svg')) return null;
    return `data:image/svg+xml,${encodeURIComponent(readFileSync('public/favicon.svg', 'utf8').trim())}`;
  };
  const shell = (single) => ({
    name: 'board-shell',
    transformIndexHtml: (html) => {
      let out = html.replace('</head>', `${parts.head}  </head>`).replace('<!--board:shell-->', parts.body.trim());
      const icon = favicon(single);
      if (icon) out = out.replace('href="./favicon.svg"', `href="${icon}"`);
      return out;
    }
  });
  const singleName = `${id}.html`;
  const placeSingle = () => ({
    name: 'place-single',
    apply: 'build',
    closeBundle() {
      mkdirSync('dist', { recursive: true });
      copyFileSync('dist-single/index.html', `dist/${singleName}`);
      rmSync('dist-single', { recursive: true, force: true });
    }
  });
  const headers = () => ({
    name: 'board-headers',
    apply: 'build',
    writeBundle() { writeFileSync('dist/_headers', headersFor(id)); }
  });
  return defineConfig(({ mode, command }) => {
    const single = mode === 'single';
    return {
      base: './',
      define: {
        __SINGLE__: JSON.stringify(single),
        __APP_VERSION__: JSON.stringify(`v.${version}`),
        __GAME__: JSON.stringify({
          id, title: game.title, chinese: game.chinese ?? '', tagline: game.tagline, singleName, repo: `${REPO}/tree/main/games/${id}`,
          site: game.domain ? `https://${game.domain}/` : 'https://maize.live/'
        })
      },
      plugins: [shell(single), ...(single ? [viteSingleFile({ removeViteModuleLoader: true }), placeSingle()] : [headers()])],
      // Rapier's wasm glue must not be pre-bundled (two module instances), nor p3p2's client (its room client and panel load only
      // when a room is opened)
      optimizeDeps: { exclude: ['@dimforge/rapier3d', '@p3p2/client'] },
      // The single file's workers are classic (iife): a module worker made from a blob doesn't start on a file:// page, and Vite's
      // data: fallback never runs (the failure comes later, as an error event)
      worker: { format: single ? 'iife' : 'es', plugins: () => (single ? [] : [wasm()]) },
      resolve: { dedupe: ['three'] },
      build: {
        target: 'es2022',
        outDir: single ? 'dist-single' : 'dist',
        emptyOutDir: true,
        assetsInlineLimit: single ? 100000000 : 4096,
        chunkSizeWarningLimit: 1500,
        modulePreload: { polyfill: false },
        reportCompressedSize: false,
        rolldownOptions: single ? {} : {
          output: {
            codeSplitting: {
              groups: [{ name: (moduleId) => (LAZY.test(moduleId) ? null : 'index'), debugName: 'eager' }]
            }
          }
        }
      },
      server: { port, strictPort: true, host: true, fs: { allow: [SHARED, '.', '../..'] } },
      preview: { port: port + 100, strictPort: true }
    };
  });
}
