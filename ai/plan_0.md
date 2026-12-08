# Plan 0: Five board games on the sky island

This plan answers `ai/prompt_0.md` and follows the Spec in `CLAUDE.md`.

Nothing is implemented yet. This file is the only change to the repo.

## Where things stand

- **This repo is still the static web game template.** It holds `README.md` (the template's own), `CLAUDE.md`, a Node `.gitignore`,
  the GPL-3.0 `LICENSE` and `ai/prompt_0.md`. There is no code and no `package.json`. The remote is `github.com/doublependu/board`.
- **The reference is Sky Arena Chess** in `~/Repos/mine/public/chess`, at plan 2 (`4788e7c`). Its numbers below come from its
  `ai/next_2.md`. Here's what it has that this plan reuses:
  - **The look.**
    - The floating island over a sea of clouds, with the sky, pillars, banners, grass, petals and far islands
      (`src/render/environment/index.js`).
    - One wind uniform drives all of it.
    - Toon materials with an outline that's never thinner than a pixel (`src/render/materials.js`).
    - Procedural pieces that are manifold by construction, so they can be fractured.
  - **The trees are the weak spot.** Today each tree is a 6-sided cylinder with three icosahedra on top (`makeTrees`). The prompt
    asks for better ones (see "Trees" below).
  - **The motion.**
    - Every clip is a pure `apply(t)`, so reverse playback is exact (`src/anim/`).
    - Captures get hit-stop, slow motion, a shockwave, camera shake and a punch-in.
  - **The destruction.**
    - three-pinata fractures in a worker, and Rapier bakes the debris to keyframes. Rapier is lazy: 1.17 MB gzip.
    - A pure-JS fallback baker covers the time before Rapier loads.
    - A wind gust blows the shards off the island (`src/destruction/`).
  - **Reverse time.** Three checkpoint slots and an autosave. Loading one rewinds: shards fly back and fuse, attacks play backwards,
    then the game fast-forwards along the checkpoint's own branch (`src/save/`, `src/game/controller.js`).
  - **The AI.**
    - Alpha-beta in a Web Worker.
    - A skill model that grades your moves.
    - A director that aims for a fair fight and makes only plausible mistakes (`src/ai/`).
  - **Online play** over `@p3p2/client` 0.2.0:
    - The room's op log is the game (`src/net/table.js`).
    - p3p2's own corner button and panel.
    - Spectators take turns: winner stays, loser goes to the back of the line.
    - Moves are resent until they're seen.
  - **Graphics levels.** A device probe, a 2 s benchmark, and a dynamic-resolution governor with Low, Medium and High
    (`src/render/quality.js`).
  - **The checks.**
    - A human-like pointer driver with minimum-jerk paths and real touch (`playtest/human.mjs`).
    - Personas, a headless balance sim, UI playtests, a four-person room test, and perf scripts for size, load and fps.
  - **Measured.**
    - 194.2 KB gzip before play.
    - Interactive in 1.07 s on desktop, 2.11 s on a mid phone (10 Mbps, 4× CPU) and 2.70 s on a slow one (5 Mbps, 6× CPU).
    - The mid-phone figure is over its own 2.0 s warning line.
- **The sibling `card` repo answered a near-identical prompt** ("own folder, own Worker, deploy one or all") for seven card games.
  Its `ai/plan_0.md` even notes that its layout "would serve" this repo. What it proved, per its `ai/next_0.md`:
  - **The npm workspace works**: a `shared/` package and `games/<id>/` folders. Each folder has its own `wrangler.jsonc`,
    `npm run deploy`, single-file build and checks.
  - **`deploy-all.mjs`** builds and checks every game before it deploys any of them.
  - **The single-file download works**: `vite-plugin-singlefile` writes `dist/<id>.html`, and `check-dist.mjs` checks that it
    fetches nothing.
  - **The lesson engine works**: Pip the coach, placed clear of the pieces, plus a script that finishes every lesson.
  - **Parallel sessions work.** One session per game, each in its own `games/<id>/` folder of the same checkout. They only add to
    `shared/` and file "shared requests" that a merge session applies.
  - **Your last commit there** gave each game a Custom Domain (`ca0`…`ca6.maize.live`) and turned off `workers_dev`.
- **tree.js** (`@casmo/tree.js` 0.10.0, MIT, from github.com/casmo/tree.js).
  - **The catch.** It draws only through `WebGPURenderer` and TSL node materials (`three/webgpu`). Chess, and every port below, is
    built on `WebGLRenderer` and GLSL patches.
  - **The way round it.** Its generator is pure ("No three.js, no GPU, no globals; runs in Node"), and it exports `bakeTree()`:
    static geometry with plain materials.
  - **I checked this here**, in a scratch folder, with three 0.187.0:
    - `createTree` + `bakeTree` run in Node in 15–30 ms a tree;
    - the low-poly style has no textures;
    - a broadleaf is 1.3 k triangles and a conifer 2.2 k. An oak with fruit is 5.7 k.
    - Packed (int16 positions, uint8 colours) and gzipped: broadleaf 8 KB, conifer 14 KB, oak 35 KB.
  - **It needs three ≥ 0.187.** Chess is on 0.186.1, so the port moves to 0.187.0, which card already uses.
- **Tools on this PC**: Node 24.18, npm 11.16, Chrome. As in chess and card, weak hardware can only be estimated here, with CPU
  throttling and SwiftShader.

## Prompt items

| Prompt item | How | Part |
|---|---|---|
| Backgammon | Standard rules, the doubling cube, gammons. Physics dice. Online dice that neither player can rig (Decision 9) | 7 |
| Checkers | English draughts (American checkers) on 8×8, forced captures, multi-jumps, kings | 3 |
| Go, with a few small boards for fast games | 5×5, 7×7, 9×9 (the default), 13×13 and 19×19. Capture Go on the small boards for beginners | 4 |
| Connect 5, on the same board as Go | Go's board and stones, at 15×15 by default (9, 13 and 19 too). Five or more in a row wins | 5 |
| Chinese chess | Xiangqi (象棋), standard rules. Chinese characters on the pieces, with Western symbols as a setting | 6 |
| Each game in its own folder, with its own Worker name | `games/<id>/`, each with its own `wrangler.jsonc` (Decision 2) | 1 |
| `npm run deploy` in a game's folder, and all games together | The same script in each folder. At the root, `npm run deploy` builds and checks all five, then deploys each in turn | 1 |
| The reference: sky island, better trees (tree.js), pieces, destruction, reverse time, etc. | Chess's island, materials, clips, destruction, rewind, AI director, quality levels, p3p2 table and human driver, ported into `shared/` and generalized. Trees baked from tree.js (Decision 11) | 1, 2 |
| Play against a bot | One AI kit per game family, in a worker. Adaptive by default, as in chess, with fixed levels 1–10 | 2–7 |
| Play against a local friend (pass the iPad) | Pass-and-play, with the view turning to the side to move, or a top-down Tabletop view for a tablet lying between two people (Decision 7) | 2 |
| Play against online friends through p3p2 | Chess's room code, generalized over any game's rules, with spectators taking turns | 2 |
| Tutorials: basic moves, beginner, intermediate and advanced strategies | Four lesson tracks per game, with Pip the coach, set-up positions and scripted replies. Hints and "Why?" in normal play | 2–7 |
| Loading and pause screens: "Fork me on GitHub" and "More games on Maize.Live" | On both screens in every game. The fork link opens that game's folder on GitHub | 1 |
| A static site; Cloudflare via wrangler; preview URLs off | Assets-only Workers with `"preview_urls": false` | 1 |
| `v.<first 4 of commit>` in an unused corner | Bottom-left in every game, as in chess. `viewports` checks nothing covers it | 1 |
| Full screen and responsive; rotation mid-game; no stuck zoom | Chess's viewport handling: the camera refits on rotation, and a pinch zooms the game camera, not the page. `viewports` turns the phone mid-game | 1, 2 |
| Scripts that play as a human; balance and fun; recordings not committed | Per-game strategies driven through real Chrome by chess's human driver, headless sims and balance targets. `recordings/` is git-ignored | 3–8 |
| Download the whole game as one HTML file | `dist/<id>.html` per game, linked from the loading and pause screens | 1 |
| three.js | `WebGLRenderer` on WebGL2, three 0.187.0 | 1 |
| p3p2 | `@p3p2/client` 0.2.0 | 2 |
| A physics engine | Rapier, as in chess, loaded after play starts. It bakes shards and dice throws in a worker. The single file uses the JS fallback instead (Decision 10) | 2 |
| Spec: interactive in 2–3 s, 4 s at most | About 200–240 KB gzip before play per game (an estimate). Each game's budget check fails above 250 KB, and its load check above 3 s | 1, 8 |
| Spec: iGPU PCs and entry-level phones; probe the device; options up and down | Chess's probe, benchmark, governor, and Auto/Low/Medium/High. Up to 361 Go stones in two draw calls | 1, 2, 8 |

## Decisions

Tell me if you want any of these changed. **Decisions 2, 4 and 13 are the ones I most want you to confirm.** Decision 6 is as you
set it.

1. **All three play modes in plan 0, in every game.** Card left p3p2 out of its plan 0, but this prompt asks for it. Chess already
   has the hard parts: the table, rooms, taking turns, resends and the room test. The port makes them work with any game's rules.
2. **The layout is card's: an npm workspace with one shared package and one folder per game.**
   - `shared/` (`@board/shared`) holds what the five games share:
     - the stage and island;
     - boards, pieces, clips, destruction and rewind;
     - the shell, saves and quality levels;
     - the AI kit and director, the room table, and the lesson engine;
     - the checks and the Vite config.
   - `games/<id>/` holds that game's rules, AI, lessons, board dressing, tests and strategies, plus its own `package.json`,
     `wrangler.jsonc`, `vite.config.js` and `index.html`.
   - **The folders and Worker names**: `backgammon`, `checkers`, `go`, `connect5` and `xiangqi`.
     - `go` and `checkers` are generic enough to clash with something else in your Cloudflare account. Say if you'd rather prefix
       them (`board-go`, …).
   - **Domains, following card's last commit.** Each Worker is served only at a Custom Domain on maize.live, with `workers_dev` off.
     - The subdomains would be `bo0`…`bo4`, in the prompt's order: `bo0` backgammon, `bo1` checkers, `bo2` go, `bo3` connect5,
       `bo4` xiangqi.
     - **The prefix is a guess.** Name the ones you want, or say "workers.dev for now".
   - **The cost of sharing.** A fork of one game is a fork of the repo, and needs a root `npm install`. Each game's README says so,
     and the fork link opens that game's folder.
3. **Each game is its own site, with no landing page for the set.** Maize.Live is where people find games. The pause screen gets a
   "More board games" row linking the other four, once their domains are settled.
4. **The rule defaults.** Where the rules leave a choice, or the full rules are too much for plan 0, I've marked "(my pick)". The
   rules are data and small functions, so a house rule is a setting and a test, not a fork.

   | Game | Default | Settings |
   |---|---|---|
   | Backgammon | Standard rules. A single game at a time, with a running score. The doubling cube is on, and gammons and backgammons count. No Jacoby rule, beavers or automatic doubles (my pick) | Matches to 3, 5 or 7 points, with the Crawford rule. Cube off |
   | Checkers | English draughts: 8×8, dark squares, dark moves first. Captures are forced, and you may choose any capture, not only the longest. A multi-jump must be finished. Men move and capture forward only. Kings move one square in any diagonal. A man that's crowned ends its move. Draw by threefold repetition, or by 40 moves each with no capture and no man moved (automatic: my pick) | - (flying kings and backward captures, as in Russian draughts, would be a later setting) |
   | Go | Chinese area scoring, positional superko, no suicide. Komi 7.5 on 9×9, 13×13 and 19×19. 7×7 uses komi 9, its solved fair value, so a draw is possible. 5×5 plays Capture Go (my pick). Handicap stones go on the star points, with komi 0.5 | Board size. Capture Go: first capture wins, or first to 3 or 5, on any board. Komi. Handicap |
   | Connect 5 | Freestyle: five or more in a row wins. 15×15 on Go's board, black first, colours alternating each game (my pick). A full board is a draw | Board 9, 13, 15 or 19. Exactly five. The Swap opening, to even out black's advantage |
   | Xiangqi | Standard rules: the flying-general rule, and a player with no legal move loses. Repetition is simplified from WXF (my pick): a side that repeats the position a third time by perpetual check, or by perpetually chasing the same unprotected piece, loses. Any other repetition is a draw. A draw after 60 moves each with no capture (my pick) | Piece labels: Chinese characters, Western symbols, or both |

5. **The build order: a base first, then the four other games side by side.**
   - **The base** (Parts 1–3, one session in this checkout):
     - the workspace and everything in `shared/`;
     - **Checkers**, the game closest to chess, as the worked example. It uses alpha-beta, discs that shatter, rewind, all three
       modes and the lessons, so it proves every shared piece from first move to last.
   - **One wave of four sessions** (Parts 4–7): Go, Connect 5, Xiangqi and Backgammon.
     - **Why one wave**, where card used two. The base already builds both boards these games stand on: the square grid and the
       line grid (Go, Connect 5 and Xiangqi all play on intersections). It also builds the stones and the AI kit. After that, the
       four games share little new: MCTS is Go's alone, threat search Connect 5's, and dice and the cube Backgammon's.
   - **A final merge** (Part 8) applies the shared requests and runs every check.
   - **One session at a time also works**, in the same order, in this checkout on `main`, committing as it goes, if you'd rather
     not run sessions side by side.
6. **Each parallel session gets its own worktree and branch. Sessions commit and merge locally; nothing is pushed.**
   - **Your instruction for this plan**: sessions may commit, and the merge session may merge, but no session pushes. Pushing is
     yours. `CLAUDE.md` forbids commits unless the prompt says otherwise, so each session's prompt says so (see "Starting a game
     session").
   - **The base session** commits to `main` in this checkout, then creates the four worktrees.
   - **Each game session** works in `../board-<id>` on branch `game/<id>`, and commits only there.
   - **The merge session**, back in this checkout, merges the four branches into `main` with `--no-ff`.
   - **Unlike card**, where the sessions shared one checkout and couldn't commit, a session that stops midway leaves its work
     committed on its branch. Each branch's `shared/` additions are also visible as a diff before they're merged.
   - **The cost**: each worktree needs its own `node_modules`, a few hundred MB each.
7. **Local play is pass-and-play, with two views.**
   - **Facing** (the default on phones and PCs). After each move the camera swings round to the side to move, over about 0.6 s. In
     Go and Connect 5 the camera stays put, since the board looks the same from both sides.
   - **Tabletop** (offered on tablets, and a setting everywhere).
     - The camera looks straight down, for a tablet lying flat between two people.
     - Each side's labels face their owner: Xiangqi's characters, Backgammon's dice and the coordinates.
     - The player plates and buttons appear at both ends, with the far ones turned 180°.
   - **No game has hidden information**, so there's no "pass the device" screen.
   - Undo and checkpoints work in local play, as against a bot.
8. **Bots never cheat, and adapt by default.**
   - Chess's skill model and director are generalized to every game: "Adaptive (default)", plus fixed levels 1–10.
   - **Adapting changes only how well the bot plays**, never the dice or the rules.
   - **In Go, the director also suggests a handicap** for the next game. It shows the suggestion, and you choose.
9. **Online Backgammon dice come from both players, through hash chains.**
   - **The problem.** p3p2 has no server-side dice, and a page that rolls for itself could pick its rolls.
   - **The scheme:**
     - When sitting down, each player logs the head of a SHA-256 chain, `H^N(secret)`, with the secret kept in `localStorage`.
     - Each roll combines one fresh link from each player. The opponent's link comes with their previous move. The roller's link
       comes with the roll op.
     - Every page checks each link against the chain, using the synchronous SHA-256 from poker's `src/net/commit.js`.
   - **What it can't stop.** Whoever reveals second could see the roll first and refuse to reveal. That's a stall, which the room's
     skip rule already handles.
   - **Losing a secret** (another device): a `reseed` op logs a new chain head. Any of the opponent's links already shown are void,
     and the roll waits for a fresh one, so a reseed can't fish for a roll.
   - No change to p3p2 is needed.
10. **Rapier stays, as in chess, and stays off the critical path.**
    - It bakes shards and Backgammon's dice throws in a worker, after play starts.
    - **The single file leaves Rapier out** and uses chess's JS fallback baker. Inlining 3 MB of wasm as base64 would make a 5 MB
      file, against about 1 MB without it.
11. **Trees are tree.js, baked at build time and drawn by our own materials.**
    - `shared/tools/bake-trees.mjs` runs `createTree` and `bakeTree` in Node for a few species and seeds, in the low-poly style.
      It packs them as above and commits the result (about 8–35 KB gzip a tree).
    - At runtime the trees load after play starts and draw with chess's toon material and wind patch, in `WebGLRenderer`.
    - **The other way would be a full move to `WebGPURenderer`.** That means rewriting chess's GLSL patches (outline, wind, time
      warp) in TSL and loading a larger three build, for trees alone. It's a risk to the load time and to weak phones that trees
      don't justify.
    - **Per game:** pines by the Go board, plum and willow at the Xiangqi pavilion, oaks and apple trees for the others, chosen
      from tree.js's species. Low gets two trees, Medium five and High eight to ten, as chess does.
12. **The island stays; each game dresses it.**
    - **Backgammon**: a wooden case open on a table.
    - **Checkers**: a stone board set into the plateau, as in chess.
    - **Go and Connect 5**: a thick goban on legs, on a stone terrace.
    - **Xiangqi**: a board in a small pavilion, with lanterns and red banners.
    - Each game has its own time of day and palette, from one shared set of parameters.
13. **The lessons: four tracks per game, four to six lessons each**, so about 100 lessons in all.
    - Each lesson is a short script: set up a position, let the bot play scripted moves, ask for a move, highlight points, and
      have Pip speak.
    - **Pip is card's coach**, so the Maize games share one teacher. Say if you'd rather have a new one for board games.
    - The lesson lists are under each game below. They're the outline to check: the tracks are long, and the content is where
      your eye matters most.
14. **English throughout, with the Chinese names beside the Chinese titles**: 象棋 for Xiangqi and 五子棋 for Connect 5 (Gomoku).
    - **Xiangqi's characters are drawn in code, from glyph outlines.** A build tool reads the 14 piece characters, plus 楚河 漢界
      for the river, from an OFL-licensed font (LXGW WenKai or Noto Serif TC; Part 1 picks one). It stores their outlines as a
      few KB of path data.
    - So no font is downloaded, and a phone or PC without Chinese fonts still shows them.
15. **Tests use `node --test`**, as card does; chess's Vitest tests are ported to it. The browser checks use `playwright-core` with
    the installed Chrome, as card's do.
16. **Running deploys is yours.** I stop at `npm run deploy -- --dry-run`, which validates each Worker's config and assets without
    publishing. The real `npm run deploy` (one game or all) is left to you, like pushes.

## Design: what every game shares

### The workspace and the build (Part 1, from card)

- **The root `package.json`** sets `"workspaces": ["shared", "games/*"]` and holds the dev tools once:
  - `vite`, `vite-plugin-singlefile`, `playwright-core` and `wrangler`;
  - in `shared/`: `three` 0.187.0, `@dgreenheck/three-pinata`, `@dimforge/rapier3d` and `@p3p2/client` 0.2.0, pinned, so one
    copy of each is hoisted;
  - dev-only: `@casmo/tree.js` for the tree bake, and `opentype.js` for the glyph bake.
- **The root scripts.**

  | Script | What it does |
  |---|---|
  | `npm run dev -- go` | Starts one game's dev server |
  | `npm run build` | Builds every game, with its budget and dist checks |
  | `npm test` | The shared tests and every game's tests |
  | `npm run deploy` | All five games (below) |
  | `npm run deploy -- go xiangqi` | Only those |
  | `npm run deploy -- --dry-run` | Validates all five without publishing |

- **A game's folder** has the same script names, which call the shared tools: `dev`, `build`, `test`, `deploy`, `sim`, `balance`,
  `play`, `lessons`, `viewports`, `room`, `perf`, `loadtime`, `look` and `reel`.
  - `npm run deploy` runs `predeploy` (a warning about a dirty tree), then `build`, then `wrangler deploy`, using that folder's
    `wrangler.jsonc`.
  - npm puts the root's `node_modules/.bin` on the path in a workspace folder, so `wrangler` and `vite` need no per-game install.
- **`shared/vite.js` exports `makeConfig({ id, title, chinese, tagline, accent, port })`.** Each game's `vite.config.js` is a call to
  it. It covers:
  - the version tag, `v.` plus the first 4 characters of the monorepo's commit (`WORKERS_CI_COMMIT_SHA`, or else
    `git rev-parse HEAD`). It goes into the HTML so it paints with the loading screen, and into the JS;
  - the loading screen, from one shared template filled with the game's title;
  - `--mode single`, using the single-file plugin, copied to `dist/<id>.html`. Workers are inlined, and `__SINGLE__` drops Rapier;
  - `dist/_headers`: assets cached for a year, the HTML `no-cache`;
  - `optimizeDeps.exclude` for Rapier and p3p2, as chess needs;
  - a dev port per game, 5301–5305, so dev servers in parallel sessions don't collide.
- **`wrangler.jsonc` per game**:
  - `name`, `compatibility_date`, `"preview_urls": false`;
  - `"assets": { "directory": "./dist", "not_found_handling": "none" }`;
  - and, if Decision 2 stands, `"workers_dev": false` and a Custom Domain route.
- **`npm run deploy` at the root** runs `shared/tools/deploy-all.mjs`, card's script:
  1. It warns once about a dirty tree.
  2. It builds and checks every game first, and deploys nothing if any of them fails.
  3. It deploys each game in turn and prints each URL. A failed upload doesn't stop the rest. It's named in the summary, the exit
     code is 1, and `npm run deploy` in that folder retries just that one.
  - It skips folders without a `wrangler.jsonc`, so a stub isn't deployed.
- **`.gitignore`** adds `recordings/`, `.wrangler/`, `test-results/` and `dist-single/`.
- **Recordings always go to this checkout's `recordings/<id>/`**, even from a worktree. The harness finds this checkout with
  `git rev-parse --git-common-dir`, so the recordings survive `git worktree remove`.

### The shell (Part 1, from chess and card)

- **The loading screen** is painted by inline CSS before any JS runs. It has:
  - the title and a progress bar;
  - "Fork me on GitHub" (the octocat corner) to `github.com/doublependu/board/tree/main/games/<id>`;
  - "More games on Maize.Live";
  - "Download to play offline" (`<id>.html`);
  - the version.
- **The menu**: Play vs bot, Play with a friend here, Play online, Learn, Continue, Load, Settings, Rules (a short illustrated
  page) and Stats.
- **The pause screen**: Resume, Undo, Save, Load, New game, Resign, Settings, the bot's level note, and the same links as the
  loading screen.
- **The corners, as in chess:**
  - top-left: ☰ pause;
  - top-right: 💾 and ⏪ (save and undo; hidden in rooms);
  - bottom-left: the version, with `pointer-events: none`;
  - bottom-right: p3p2's own button, with ⌖ (reset view) above it.
- **The settings, in every game**: graphics level, animation speed (1×, 2×, instant), idle motion (chess's Auto, Full, Calm, Off),
  sound, show legal moves, coordinates, hints, difficulty, local view (Facing or Tabletop), and the game's own rules.
- **No stuck zoom, and rotation**: chess's handling.
  - The viewport meta; `touch-action: none` on the canvas; `gesturestart` and double-tap blocked for iOS.
  - `overscroll-behavior: none`, and `100dvh` with safe areas.
  - One resize handler for `resize`, `visualViewport` and `orientationchange`. The size is re-read over two frames, and the camera
    refits smoothly.
  - **A pinch zooms the game camera**, within bounds, with ⌖ to reset, so you can always zoom back out.
- **The offline file.** Bot, local play and lessons all work in it. Play online opens the website instead: a `file://` page has a
  `null` origin, which the p3p2 server may refuse. Part 1 tries it, and the button stays if it works.

### The stage, boards and pieces (Parts 1 and 2, from chess)

- **The stage** is chess's `stage.js`, `camera.js`, `materials.js`, particles, post and environment, moved into `shared/src/render/`.
  The board and pieces become plug-ins.
- **The camera.**
  - **The fit** is chess's: the board plus a margin fits both the horizontal and vertical field of view, for any aspect ratio.
  - **The pitch is per game.** Grid games look down more steeply (about 70–80°), so intersections stay even and easy to tap.
  - **Pinch and wheel** zoom; a drag on empty space orbits within limits.
- **Three kinds of board**, each one mesh with highlights from a data texture (one draw call), as chess's is:
  - **The square grid** (Checkers). Chess's board, generalized to N×N.
  - **The line grid** (Go, Connect 5, Xiangqi). Lines, star points and coordinates drawn into the board texture.
    - Xiangqi adds the river, the palace diagonals and the position marks.
    - The size is a parameter, from 5×5 to 19×19, plus Xiangqi's 9×10.
    - A goban gets thickness and legs.
  - **The points board** (Backgammon). The case with 24 points, the bar, the bear-off trays, and a dice cup and tray.
- **Pieces**, all procedural, manifold, toon-shaded and outlined:
  - **Discs**: Checkers men; a king is two stacked men with a crown inlay. Xiangqi pieces: thick wooden discs, with the characters
    engraved and inked in red or black. Backgammon checkers.
  - **Stones**: lens-shaped, slate and shell. Each colour is one `InstancedMesh` with an instanced outline hull, so 361 stones
    cost 4 draw calls.
  - **Dice and the doubling cube**: rounded cubes with inset pips, and the cube's numbers drawn from glyph paths.
- **The characters on Xiangqi pieces** are drawn at runtime from the baked glyph paths (Decision 14). They go into a small texture
  array, with a matching normal map for the engraving.
  - The Western symbols are drawn into the same array.
  - In Tabletop view, each piece's label is turned to face its owner.
- **Trees**: the tree.js bake (Decision 11), loaded after play starts, with chess's trees as the stand-in until it arrives.

### Motion, destruction and reverse time (Part 2, from chess)

- **The clip rule stays**: every move's effect is a pure `apply(t)` of the state before, the move, a seed and `t`, so reverse
  playback, skipping and tests are exact.
- **What each game does with it:**

  | Game | Move | Capture | Destruction |
  |---|---|---|---|
  | Checkers | A slide with anticipation and overshoot | The man leaps over its victim and stomps it mid-jump; a multi-jump chains leaps. Crowning drops a second man on top with a flash | Captured men shatter (fracture + Rapier), and the gust blows the shards off the island |
  | Xiangqi | Per piece: the chariot slides, the horse leaps its L, the elephant steps two diagonals, the soldier marches | Six attack styles: the chariot rams, the horse stomps, the cannon vaults its screen and slams down, the elephant crushes, the advisor slashes, the soldier headbutts | Captured pieces shatter, as in chess. Mate ends with the general's disc cracking in two |
  | Go | The stone drops with a clack and a ripple across the board | Neighbours press in; the captured group cracks and crumbles | Cheap crumble: each stone breaks into one of a few pre-fractured variants, on analytic paths blown by the gust. 30 stones at once can't each get a fracture and a physics bake |
  | Connect 5 | The stone drops with a clack | No captures | None. The winning five light up in turn, and a gust sweeps the board |
  | Backgammon | The checker hops point to point, by die | A hit knocks the blot spinning onto the bar | None: a hit checker comes back into play. Bearing off drops checkers into the tray |

- **Idle motion** is chess's Auto, Full, Calm and Off. Discs bob and tilt gently on the side to move. Stones stay still, and only
  the last stone's marker pulses: 361 swaying stones would be noise.
- **Destruction** is chess's pipeline: fracture in a worker at move commit, a Rapier bake, keyframe playback, the gust, the
  fallback baker, and an LRU cache. Go's crumble uses the same playback with analytic paths.
- **Backgammon's dice** are "simulate first, then play back":
  1. The roll is decided first: by a local RNG, or by the hash chains online.
  2. The physics worker simulates a throw into the tray and reads which faces end up.
  3. The die's starting orientation is rotated so that the decided number ends on top.
  - On Low, and before Rapier has loaded, an analytic tumble does the same job.
  - Played backwards, the dice fly back into the cup.
- **Reverse time**: chess's checkpoints and rewind in every game.
  - **Three slots and an autosave** per game, with thumbnails.
  - **Loading a checkpoint rewinds** with the sepia time warp: shards and pebbles fly back and fuse, hits fly back off the bar,
    dice roll back into the cup. Then it fast-forwards along the checkpoint's branch.
  - **Undo** (⏪, against a bot or in local play) takes back your last move, and the bot's reply, with the same reverse clips at
    speed.
    - In Backgammon, a turn's moves can be undone freely until you confirm, as in every backgammon app.
    - **A takeback keeps that turn's dice.** Rolls are fixed per game and turn, from the game's seed, so undo can't fish for a
      better roll.
  - **In a room**, undo, checkpoints and rewind are off, as in chess, because the history is shared.
- **Sound**: chess's synthesized `Synth`, with new voices: the stone clack, wood knocks for Xiangqi, the checker slide, and the dice
  rattle in the cup and tray.

### Play modes (Part 2)

- **One controller per game, three seat kinds.** The controller drives turns from the rules and asks each seat for a move:
  - **you**: pointer and keyboard input;
  - **a bot**: the AI worker;
  - **the room**: the move arrives as an op.
  - Local play is two "you" seats. So the three modes are one code path.
- **Input**, with Pointer Events for mouse, touch and pen:
  - **Checkers, Xiangqi**: tap a piece to see its targets, then tap one; or drag and drop. Captures show as red rings. When a
    capture is forced, the pieces that must capture glow.
  - **Go, Connect 5** (on touch screens): the first tap shows a ghost stone, and a second tap on it places it. A tap elsewhere
    moves the ghost. On 15×15 and 19×19 on a phone, a loupe above the finger magnifies the point. With a mouse, a click places at
    once. Both can be changed in Settings.
  - **Backgammon**: tap the dice to roll. Tap a checker to see where each die takes it, then tap a target, or drag. A double tap
    plays the higher die. Confirm and Undo buttons. Bearing off goes automatically once there's no contact (a setting).
  - **The keyboard**: arrows move a cursor over the board, Enter selects or places, U undoes, Esc pauses.
- **Online**: chess's room code, generalized (`shared/src/net/`).
  - **The table** keeps chess's seats, line, winner-stays rotation, skip and resend. It delegates `move` to the game's rules:
    `check(state, move)` validates and `apply` plays.
  - **Each game adds its own ops**, also validated by every page alike:
    - Go: `pass`, then `mark`, `agree` and `resume` for dead stones (below);
    - Backgammon: `roll` (a chain reveal), `double`, `take`, `drop` and `reseed`;
    - Connect 5: `swap`, when the Swap opening is on;
    - Checkers and Xiangqi need only `move`, `resign`, `offer` and `accept`.
  - **Each game is its own p3p2 game**: id `sky-arena-<id>`, with `version` set to that game's table version. So rooms never mix
    games, and a deploy that only changes graphics doesn't split players.
  - **p3p2's corner button and panel are used as they come**, as in chess's plan 2, with "Play online" in the menus opening the
    same panel, and the link to `https://p3p2.me/#start`.
  - **Dead stones in Go, online.** After two passes, the bot's ownership estimate marks the dead groups. Either player can toggle
    a group (`mark`). The result stands once both have `agree`d to the same marking, which is checked by a hash of it. Either player
    can `resume` instead, and play on.
  - **A plain visit contacts no server.** p3p2's entry is under 2 KB on the critical path; the room client and panel load when a
    room is opened.

### Bots and hints (Part 2, then each game)

- **They run in a Web Worker** that starts loading alongside the main script.
  - **Effort is counted in nodes or playouts, not milliseconds**, so a seed gives the same game, and `sim` and `balance` don't
    depend on how busy the PC is. A time limit stays in the browser as a safety net.
  - **To cancel, the worker is terminated and respawned**, as in chess (for example, when you load a checkpoint while the bot
    thinks).
  - The bot then waits a human-looking 0.4–1.5 s, scaled by the speed setting.
- **The kit** (`shared/src/bots/`):

  | Module | What | Used by |
  |---|---|---|
  | `alphabeta.js` | Chess's search made generic: iterative deepening, PVS, transposition table, killers and history, optional null move, LMR, quiescence. The game supplies move generation, make and unmake, evaluation and hashing | Checkers, Xiangqi, Connect 5 |
  | `mcts.js` | UCT with RAVE, a playout-policy hook, tree reuse between moves, and ownership statistics | Go |
  | `expectimax.js` | Search over the 21 distinct rolls, at 1 or 2 plies | Backgammon |
  | `skill.js`, `director.js` | Chess's player model and director. A move's loss is measured in the game's own units: centipawns, or the drop in win chance. The director aims for the player to score about 55%, with a comeback window inside a game. Only plausible mistakes: a filter per game removes moves that throw a game away in plain sight | All |
  | `hint.js` | The best move from a full-strength analysis, with a one-line reason from the game's `explain.js` | All |

- **The strength knobs**, from one strength value as in chess: the budget, softmax over the moves near the best, evaluation noise,
  and the mistake filter.
- **Resigning**: bots resign hopeless games above the lowest levels, so you get a clean win. In Go they also pass properly at the
  end.
- **Why?** explains what just happened, from each game's `explain.js`. For example:
  - "You lost 2 stones: they had one liberty left";
  - "The cannon jumped the horse to take your chariot";
  - "Two-for-one: your jump left a man open to a double jump".

  On the result card it sums up the game's turning point. In lessons, Pip says it.

### Learning (Part 2, then each game)

- **The engine is card's** (`shared/src/tutorial/engine.js`, `coach.js`), moved from cards to positions. A lesson is a short async
  script:
  - `setup(position)`;
  - `bot(move)`, a scripted reply;
  - `ask({ moves | any })`;
  - `glow(points)` and `arrow(from, to)`;
  - `say(text)`;
  - `check(fn)`.

  The game's own rules play every move, as anywhere else.
- **Pip never covers the board's key points.** The bubble picks its spot from the free bands the layout reports, and collapses to a
  small Pip button if there's no room. `viewports` checks the bubble against every glowing point in every step.
- **Each game has four tracks**: Basic moves, Beginner strategies, Intermediate strategies and Advanced strategies. Each track is
  a lazy chunk. Finished lessons are ticked in the Learn menu.
- **After a track**, a "practice game" against the bot at a level suited to it.
- **`npm run lessons`** finishes every lesson through the interface, in every game.

### Graphics levels and load (Parts 1, 2 and 8)

- **`quality.js` is chess's**, with save keys per game: the probe, the 2 s benchmark, and the governor that drops resolution and
  then a level.
- **What's added for these games:**
  - **Trees per level** (Decision 11).
  - **Go's stones**: always instanced. On Low, the outline hull is left out of 19×19 boards when it's under a pixel.
  - **Captures per level**: shard counts follow chess's 8, 14 and 20. Go's crumble has a pebble count per level.
- **Before play**, each game loads three, the shared stage and shell, and its own rules, board and pieces in one script. The
  estimate is 200–240 KB gzip (chess's 194 KB, less its chess code, plus the lesson engine's entry). The Xiangqi glyphs (about
  10–20 KB) are included.
- **After play starts**:
  - the bot worker;
  - Rapier and three-pinata;
  - the trees;
  - the lessons;
  - the p3p2 room client;
  - the higher levels' extras (grass, petals, bloom).
- **The targets.** The Spec allows 4 s at most.
  - About 1 s on desktop.
  - 2 s or less on chess's mid-phone profile. Chess measured 2.11 s there, so Part 1 must win back time: environment detail built
    after the first frame, and fewer shader variants compiled before it.
  - `loadtime` warns above 2 s and fails above 3 s. `check-budget` fails above 250 KB.

### Checks (every part)

These are shared scripts, run from a game's folder. Recordings go to `recordings/<id>/…`.

| Script | Checks |
|---|---|
| `npm test` | Rules (perft-style move counts against published figures where they exist, every rule's edge cases), the reducer never throwing, bots never playing an illegal move, scoring, the table's ops, clip reversibility, saves |
| `npm run sim` | Bots against bots, headless, by level: no stuck games, every level stronger than the one below |
| `npm run balance` | The test strategies against Adaptive and the fixed levels, headless, against the game's targets |
| `npm run play -- solid adaptive 3 phone` | A strategy playing through the real UI in Chrome with chess's human driver (pointer paths, real touch), with video, trace and console errors |
| `npm run lessons` | Every lesson finished through the UI |
| `npm run viewports` | Small phone to ultrawide, both orientations, turning the phone mid-game. Checks: the canvas fills the screen; buttons are on screen; the version is uncovered; Pip is clear of glowing points; tap targets are at least 28 CSS px, or the loupe is on |
| `npm run room` | Four pages in a p3p2 room (chess's `play-room.mjs`): sitting, moves, the line, rotation, `--lag`. Go's marking and Backgammon's chained dice are added for those games |
| `npm run perf` | Frame times in play and in captures at each level, the CPU slowed 4× and 6×, and SwiftShader; draw calls and memory |
| `npm run loadtime` | Time to interactive on laptop, mid phone and slow phone |
| `npm run look` / `reel` | Screenshots and short videos per level and orientation, for review |

**Each game has the same four test strategies**, written apart from the bots so that a bot's weakness can't hide:
- **Novice**: a random legal move, but takes a free capture.
- **Solid**: a sensible heuristic of its own.
- **Clicker**: random taps, drags and pinches, including illegal ones, to shake out UI bugs.
- **Learner**: follows the hints.

**The balance targets, for every game with a bot:**
- **Adaptive, after the first five games:** every strategy's rolling score is between 35% and 60% (chess's target).
- **Novice** wins at least one of its first five games.
- **Fixed levels:** each beats the level below in at least 55% of games, in `sim`.
- Backgammon's dice add luck, so its targets are measured over more games (below).

## Design: each game

### Checkers (Part 3, in the base)

- **The board**: 8×8 set into the plateau, dark squares in walnut and light in maple. 12 men a side, in dark and light lacquer.
- **The rules** (Decision 4): bitboards on the 32 dark squares, shared by the rules and the bot.
- **The bot** (`alphabeta.js`):
  - **Evaluation**: material (a man 100, a king about 140), a back-rank guard, the centre, mobility, tempo, runaway men, and kings
    trapped in a corner.
  - **A small opening book** for variety, and an endgame knowledge of the double corner.
  - **The mistake filter** keeps out moves that give up a two-for-one in plain sight, except at the lowest levels.
  - At full strength it should be far stronger than a casual player, so Adaptive has room at the top.
- **Lessons:**
  1. **Basic moves** (5): the board and setup; moving men; jumping, and why you must; multi-jumps; crowning and how kings move,
     and how the game ends.
  2. **Beginner** (5): guard your back row; control the centre; move in groups, not alone; trade when you're ahead; don't leave a
     man to be jumped.
  3. **Intermediate** (5): the two-for-one shot; forcing your opponent's jump; the breeches with a king; trapping a king; when to
     crown and when to wait.
  4. **Advanced** (4): the Move (opposition) and counting it; First Position; Second Position; the breakthrough.
- **Pace**: a game takes 5–10 minutes.

### Go (Part 4)

- **The board**: a thick kaya-coloured goban on legs, slate and shell stones in bowls at each side. Sizes 5, 7, 9, 13 and 19.
  - **On a 19×19 board on a phone held upright**, points are about 18 CSS px apart, so the loupe is on by default. Part 4's
    `viewports` checks every size.
- **The rules** (Decision 4).
  - Ko messages are in plain words: "Ko: you can't retake at once. Play elsewhere first."
  - **Capture Go** is its own mode in the menu, and the first lesson track uses it.
- **The bot** (`mcts.js`):
  - **Playouts** use 3×3 patterns, capture and atari-escape rules, never fill their own eyes, and read ladders.
  - **The ownership map** does three jobs: dead-stone marking, a live score estimate (a setting, off by default), and deciding
    when the bot passes or resigns.
  - **Handicap** (Decision 8): after two lost games in a row at Adaptive, the result card suggests a handicap stone, and you choose.
  - **Expected strength.** Strong on 5×5 and 7×7, and a fair club opponent on 9×9 within a phone's playout budget. **Weak on
    19×19**, perhaps 15 kyu. That's fine for most players, but a strong one will beat it (Risk 3).
- **End of game.** After two passes, the dead stones are marked from the ownership map. You may toggle a group, and the bot accepts
  any marking its own estimate agrees with. The territory is then shaded and counted, with the komi, step by step.
- **Lessons:**
  1. **Basic moves** (6): placing stones; liberties and capture; Capture Go on 5×5; no suicide, and ko; passing and the end; counting
     the area.
  2. **Beginner** (5): atari and escaping; ladders; nets; connecting and cutting; two eyes to live.
  3. **Intermediate** (5): the 9×9 opening (corners, then sides, then centre); good and bad shape; killing shapes (straight three,
     bent four, the bulky five); ko fights; sente and gote in the endgame.
  4. **Advanced** (5): capturing races and counting liberties; tesuji (snapback, throw-in, squeeze); invasion and reduction on
     13×13; influence versus territory; a first look at 19×19 openings and joseki.
- **Pace**: 5×5 in 1–2 minutes; 9×9 in 5–10; 19×19 in 30 minutes or more, saved and resumed.

### Connect 5 (Part 5)

- **The board**: Go's goban and stones, at 15×15 by default. The last stone is marked, and so are the five that win.
- **The rules** (Decision 4).
- **The bot** (`alphabeta.js` with threat search):
  - **Candidates**: points within two of any stone.
  - **Evaluation**: line patterns from lookup tables (five, open four, four, open three, three, two).
  - **Threat search**: VCF (wins by continuous fours), searched deep, and VCT (continuous threats), searched shallow.
  - **At full strength it's very hard to beat**, especially with black. The mistake filter's "plausible" mistake is missing an open
    three, never missing a four.
  - **Black's advantage** in freestyle is large. Colours alternate, and the balance targets are measured per colour.
- **Lessons:**
  1. **Basic moves** (4): placing stones; five in a row in any direction; blocking; a full board.
  2. **Beginner** (5): open twos and threes; block an open three at once; the four must be answered; build in more than one
     direction; the centre.
  3. **Intermediate** (5): the four-three; the three-three; winning with continuous fours (VCF); defending with your own fours;
     tempo.
  4. **Advanced** (4): winning with continuous threats (VCT); direct and diagonal openings; black's advantage and the Swap
     opening; Renju's restrictions, in brief.
- **Pace**: 2–5 minutes a game.

### Xiangqi (Part 6)

- **The board**: 9×10 on the line grid, with the river (楚河 漢界), palaces and position marks. It stands in a small pavilion with
  lanterns. Red pieces are engraved and inked in red, black in black, on pale wooden discs.
  - Red: 帥 仕 相 俥 傌 炮 兵.
  - Black: 將 士 象 車 馬 砲 卒.
  - The Western symbols setting shows a simple icon for each piece's move, for learners.
- **The rules** (Decision 4).
  - The move hints show why a move isn't legal, in plain words: "The horse's leg is blocked", "The generals would face each
    other", "The cannon needs exactly one piece to jump".
  - **Perpetual check and chase are detected** from the position history, as in Decision 4. A warning appears on the second
    repetition.
- **The bot** (`alphabeta.js`):
  - **The board** is a padded mailbox; move generation handles the horse's leg, the elephant's eye, the cannon's screen and the
    flying general.
  - **Evaluation**: material (chariot 900, cannon 450, horse 400, advisor and elephant 200, soldier 100, rising to 200 across the
    river), piece-square tables, king safety (the advisors and elephants), and mobility.
  - **A small opening book**: the Central Cannon, Screen Horses, Same Direction Cannons and the Elephant opening.
  - **Expected strength**: like chess's engine, far above a casual player at full strength.
- **Lessons:**
  1. **Basic moves** (6): the board, river and palace; the general and advisors; elephants and horses (and their blocks);
     chariots and cannons (and the screen); soldiers before and after the river; check, mate, the flying general, and why having
     no moves loses.
  2. **Beginner** (5): what the pieces are worth; get your chariots out early; the Central Cannon opening; keep your advisors and
     elephants home; simple mates with two chariots, and with cannon and horse.
  3. **Intermediate** (5): Central Cannon against Screen Horses; pins along a cannon's screen; forks with the horse; blocking a
     horse's leg in defence; trading into a good endgame.
  4. **Advanced** (5): classic mates (the iron bolt 铁门栓, smothered 闷宫, double cannon 重炮, horse behind cannon 马后炮); chariot
     against advisors and elephants; soldier endgames; perpetual check and chase.
- **Pace**: 10–20 minutes a game.

### Backgammon (Part 7)

- **The board**: a wooden case open on a table on the island. Two dice cups, the doubling cube on the bar, and trays for borne-off
  checkers. Pip counts beside the plates (a setting).
- **The rules** (Decision 4). The legal moves enforce "use both dice if you can, and the higher one if only one can be used".
- **The dice** (Decision 9; physics in "Motion" above). Offline, the rolls come from a per-game seed: random with `crypto`, or fixed
  with `?seed=` for tests and recordings.
- **The bot** (`expectimax.js`):
  - **Evaluation**: in a race, an effective pip count with wastage. With contact: blots weighted by the shots that hit them, made
    points, primes, anchors, home-board strength and checkers on the bar.
  - **Lower levels** play 1-ply over their own moves. The top levels add a 2-ply look over the 21 rolls.
  - **A neural evaluation** in the TD-Gammon style is a stretch goal. It would be trained by self-play in Node (`tools/train.mjs`),
    and its weights shipped int8-quantized (about 10–20 KB). It ships only if it beats the hand-written evaluation over 5,000 games.
  - **The cube** comes from win and gammon chances: estimated from the evaluation, or from a race formula in races. It takes at
    25% or better, with a doubling window at about 68–70% in single games.
  - **Adapting** changes only the move and cube choices, never the dice.
- **Lessons:**
  1. **Basic moves** (6): the board and direction; moving by the dice, and doubles; hitting and the bar; entering from the bar;
     bearing off; winning, gammon and backgammon.
  2. **Beginner** (5): the best opening move for each roll; making points; safe play against bold play; the pip count; racing.
  3. **Intermediate** (5): the doubling cube (when to double, when to take: 25%); priming; anchors (the golden point); the blitz;
     placing checkers so that bad rolls are few.
  4. **Advanced** (4): back games and holding games; bearing off against contact; the cube in races; match play and the Crawford
     rule.
- **Balance.** Luck makes short runs noisy, so the targets are over 200 games per strategy:
  - Adaptive keeps Solid between 40% and 60%;
  - Novice wins at least 25%;
  - the top level beats Solid by at least 0.3 points a game.
- **Pace**: 5–8 minutes a single game.

## Working in parallel

After the base, each game lives in its own folder, so the four games can be built side by side. Each game gets one Claude session in
its own git worktree and branch (Decision 6). Sessions commit locally, and the merge session merges. Nobody pushes: that's yours.

### Who does what

| Session | Where | Builds | Commits | Merges |
|---|---|---|---|---|
| The base | This checkout, on `main` | Parts 1–3 | To `main` | - |
| A game | `../board-<id>`, on branch `game/<id>` | Its part | To `game/<id>` only | Never |
| The merge | This checkout, on `main` | Part 8 | The merges and its own fixes, to `main` | The four branches into `main` |

Git won't check out `main` in two worktrees at once, so merges can only happen in this checkout.

### Setting up the worktrees

The base session does this as its last step, after committing the base to `main`:

```bash
for id in go connect5 xiangqi backgammon; do
  git worktree add ../board-$id -b game/$id
  (cd ../board-$id && npm install)
done
```

Every branch then starts from the same base commit, with the same `package-lock.json`. Each worktree's `node_modules` takes a few
hundred MB.

### Starting a game session

```bash
cd ../board-connect5 && claude
```

Then tell the session: "Implement Part 5 (Connect 5) of `ai/plan_0.md` in this worktree. You may commit to `game/connect5`. Don't
push or merge."

**Keep the last two sentences in the prompt.** `CLAUDE.md` forbids commits unless the prompt allows them, and the session reads its
prompt, not this conversation.

### The rules for a game session

1. **Work in `games/<id>/`.**
2. **Only add to `shared/`**: new files, new exports, and new options whose defaults keep today's behaviour. Never change what
   existing shared code does. If the game needs that, work around it inside the game's folder and write it down as a shared request.
3. **Leave alone**: every dependency (so `package-lock.json` never changes), the root `README.md`, `THIRD_PARTY_NOTICES.md` and
   `ai/plan_0.md`.
4. **Commit to `game/<id>` only, as each piece works**: the rules, the bot, the board, each lesson track, the checks. The history
   then reads well, and a session that stops midway leaves its work committed. **Never push, never merge, and never check out
   `main`.**
5. **Write the summary to `ai/next_0/<id>.md`** and commit it with the branch: what's in, what was measured, what's left, and a
   "Shared requests" list. Screenshots go in `ai/next_0/<id>/`.
6. **Run every check except `perf` and `loadtime`.** The merge runs those one game at a time, because several slowed-CPU Chromes on
   one PC would skew every session's timings.
7. **If the game can't be finished**, commit what's there, with the summary saying what's left. The merge doesn't merge an
   unfinished game, and a later session picks up its branch in the same worktree.

### A merge

In this checkout, on `main`, when the four sessions are done:

1. **Merge each branch** with `git merge --no-ff game/<id>`, in part order: Go, Connect 5, Xiangqi, Backgammon.
   - With the add-only rule, conflicts should be rare. In `shared/` they're resolved by keeping both additions; `API.md` and the
     index files are the likely places.
   - **Before each merge**, read the branch's `shared/` diff and its shared requests, to catch a second copy of a shared piece.
2. **Run `npm test` and `npm run build` after each merge**, so a branch that breaks another game is caught at its own merge, not
   at the end.
3. **Apply the shared requests** from each `ai/next_0/<id>.md`, and remove the workarounds they replace, as separate commits.
4. **Run the rest of Part 8's checks**, then commit.
5. **Remove the merged worktrees** (`git worktree remove ../board-<id>`). The branches stay, for you to push or delete. Nothing is
   pushed.

### What the base sets up for this

- **All five game folders** (Part 1). The four not yet built are stubs with `package.json`, `vite.config.js` and an `index.html`
  showing the island. So the workspace list and `package-lock.json` are final before any branch starts. A stub has no
  `wrangler.jsonc`, so deploys skip it.
- **Every dependency any game needs** (Part 2).
- **A dev port per game** (Part 1), so dev servers in the four worktrees don't collide.
- **Recordings in this checkout's `recordings/`**, from any worktree (Part 1).
- **`shared/API.md`** (Part 2): the interfaces every game session reads first.
- **A sandbox** (`?sandbox`): any board kind and size, any pieces, captures and rewinds on demand.
- **The four worktrees**, each with its `npm install` done (above).

## Parts

Every part ends with something that builds, passes its checks and passes `npm run deploy -- --dry-run`.

### The base: one session, in this checkout

#### Part 1: The workspace, the shell and the island

- **The build**: the workspace, `makeConfig`, the loading-screen template, the per-game `wrangler.jsonc` and `_headers`,
  `deploy-all.mjs`, the predeploy warning, the single-file build, and the budget, dist and load-time checks.
- **The port from chess** into `shared/`:
  - the stage, camera, materials, environment, quality levels and input;
  - the shell, with card's menu structure;
  - zoom and rotation handling, saves and sound.
- **The five game folders**: Checkers' with its `wrangler.jsonc`, the rest as stubs.
- **Three spikes**, each with its finding written into `shared/API.md`:
  1. **Trees**: `bake-trees.mjs` writes the packed trees; the island draws them with the toon material and wind, in `WebGLRenderer`.
  2. **Glyphs**: the font is picked (license checked), and the 18 characters baked and drawn onto a disc.
  3. **Physics in the workspace**: Rapier and three-pinata in Vite module workers from `shared/`, in the dev server, the build,
     and the single file (where the fallback baker takes over).

**Done when**:
- `npm run build` and `npm run deploy -- --dry-run` work from the root and from `games/checkers`;
- `v.abcd` shows;
- the single file opens from disk with nothing fetched;
- the island with the new trees runs on all three levels;
- the measured bundle confirms or corrects the 200–240 KB estimate;
- `loadtime` on the mid phone is at or under chess's 2.11 s.

#### Part 2: Pieces for every board game

- **Boards**: the square grid, the line grid (5–19, plus Xiangqi's 9×10), and the points board.
- **Pieces**: discs (with stacking and labels), instanced stones with outlines, dice and the cube.
- **Motion**: the clip library (slide, leap, hop, drop, attack styles, knock-back, crumble) and the reverse player.
- **Destruction**: chess's fracture and bake, plus the crumble. The dice throw bake.
- **Saves**: checkpoints, autosave, undo and the rewind.
- **The controller** with its three seat kinds; Facing and Tabletop views.
- **The AI kit**: the worker host, `alphabeta.js`, `mcts.js`, `expectimax.js`, the skill model, the director and hints.
- **The room**: the generalized table, game ops, rooms, the line and resends.
- **Learning**: the lesson engine and Pip, Why?, and `window.__game` test hooks.
- **The checks**: the play harness with chess's human driver, the four test strategies' frame, and the room test.
- **Every dependency installed**, and **`shared/API.md`** with a short example of each interface.

**Done when**:
- the sandbox shows every board kind and size, captures with shatter and crumble, and rewinds them exactly, on every level;
- `viewports` passes for a 19×19 board on a small phone, with the loupe;
- `perf` with 361 stones and a 30-stone crumble holds chess's frame rates at each level.

#### Part 3: Checkers

The rules, bot, lessons (all four tracks), Why?, the strategies, balance, all three modes, and every check.

**Done when**:
- a game plays through by hand and by `npm run play`, against the bot, locally and in a room;
- `npm run lessons` finishes all 19 lessons;
- balance is inside its targets;
- `viewports`, `room`, `perf` and `loadtime` pass.

The base session then commits the base to `main` and sets up the four worktrees ("Setting up the worktrees" above). The wave
branches from that commit.

### The wave: four sessions, one worktree each

The same "done when" as Part 3, except that `perf` and `loadtime` move to Part 8.

#### Part 4: Go

All five sizes, Capture Go, the loupe, MCTS with patterns and ladders, the ownership map, scoring and dead-stone marking (offline
and online), handicaps, and 21 lessons.

#### Part 5: Connect 5

The goban at 9–19, freestyle and exactly-five, the Swap opening, threat search, balance per colour, and 18 lessons.

#### Part 6: Xiangqi

The pavilion and the 9×10 board, glyph discs and Western symbols, the six attack styles, the full rules with perpetual check and
chase, the engine and book, and 21 lessons.

#### Part 7: Backgammon

The case and the points board, physics dice, the doubling cube and matches, chained dice online, the bot and its cube, the optional
neural evaluation, and 20 lessons.

### Part 8: The merge, in this checkout

- Merge the four branches into `main`, one at a time with the root tests and build after each, as in "A merge" above.
- Apply the shared requests from the four `ai/next_0/<id>.md` files, and remove the workarounds they replace.
- `npm run build`, `npm test` and `npm run deploy -- --dry-run` for all five.
- `perf` and `loadtime` in each game, one at a time, and `room` with `--lag` in each.
- Tuning against what they find.
- The root README for the set, each game's README, and `THIRD_PARTY_NOTICES.md`:
  - three, three-pinata, `@p3p2/client` and tree.js (its generated geometry): MIT;
  - Rapier: Apache-2.0;
  - the glyph font: OFL-1.1.
- Then `ai/next_0.md`, drawn from the summaries in `ai/next_0/`.
- Commit to `main`, and remove the four worktrees. The branches stay. Nothing is pushed: `main`, and the branches if you want them,
  are yours to push.

## Not verified

- **Real weak hardware.** An Intel UHD laptop, a Mali-G52 phone or an older iPhone can only be stood in for here, by CPU throttling
  and SwiftShader.
- **iOS Safari**: its zoom gestures, the loupe, Tabletop on an iPad, and `file://` for the single file.
- **Whether a `file://` page can join a p3p2 room** (the offline file's Play online, Part 1).
- **The tree bake in the browser.** The bake itself was checked in Node; drawing it with chess's materials is Part 1's spike.
- **Rapier and three-pinata in workers inside an npm workspace**, and their exclusion from the single file (Part 1).
- **Whether `github.com/doublependu/board` is public.** The fork links depend on it.
- **Whether the five Worker names and the domains are free** in your Cloudflare account.
- **The bots' real strength on a phone**: MCTS playouts a second on an entry-level Android decide Go's level, and the Backgammon
  neural evaluation may not beat the hand-written one.
- **Every size, time and frame rate in this plan is an estimate** until Parts 1 and 2 measure them.

## Risks

1. **Scope.** Five games, three play modes each, about 100 lessons, and a shared base ported from two repos.
   - **Mitigation.** The base carries most of the work, and the four games are built side by side. Expect six sessions: the base,
     four games and the merge.
   - **If the base runs long**, Part 3's lessons can move into the wave's first session, as long as the lesson engine is finished
     in Part 2.
2. **Load time.** Chess is already at 2.11 s on its mid-phone profile, over its 2.0 s warning, and these games add a lesson engine
   and a bigger shell.
   - Part 1 has to win time back, by building environment detail after the first frame and compiling fewer shaders before it.
   - It's measured from Part 1 on, not at the end.
3. **Go on 19×19.** JS MCTS on a phone is weak on a big board.
   - **The mitigations**: honest labels ("Level 10 ≈ 15 kyu on 19×19"), the mini boards where the bot is strong, and handicaps.
   - **A small policy network** is the real fix, and a later plan, if players ask for it.
4. **Tapping on dense boards.** 19×19 and 15×15 on a small phone held upright put points about 18 px apart. The two-tap ghost
   stone and the loupe are the answer, and `viewports` checks every size.
5. **Fairness of online dice.** The hash chains stop rigged rolls but not a stall, which the skip rule handles. A lost secret needs
   `reseed`, which is easy to get wrong, so the room test plays reseeds on purpose.
6. **Rule disputes.** The house rules people expect vary: Xiangqi's chase rules, Checkers' variants, Go's komi and scoring, and
   Connect 5's restrictions.
   - The defaults are standard and stated, the simplifications are marked in the rules pages, and the common variants are settings.
   - The full Asian or WXF chase rules are out of scope for plan 0.
7. **A change in `shared/` reaches every game.** The root `npm test` and `npm run build` run every game's tests and budget, so a change
   that breaks one game fails at once. In the wave, sessions only add to `shared/`.
8. **Merges in `shared/`.** Four branches that keep to the add-only rule rarely conflict, but a session might not, or a workaround
   might grow into a second copy of a shared piece.
   - The merge reads each branch's `shared/` diff and its shared requests before merging it.
   - It runs the root tests and build after each merge, so a bad branch shows up at its own merge.
   - A branch that can't be merged cleanly stays unmerged, with the reason in `ai/next_0.md`, rather than being forced in.
9. **Lesson quality.** About 100 lessons is a lot of text and set-up positions. The scripts prove they finish, not that they teach
   well, so they'll want a round of your feedback.
10. **Taste.** The look of the discs and stones, each game's dressing of the island, and the pace of the animations will also want a
   round of your feedback, as chess's look did.

## Files

```
package.json                  workspaces; build, test and deploy for every game; the dev tools
README.md                     the set: what each game is, how to run, test and deploy one or all
THIRD_PARTY_NOTICES.md        three, three-pinata, p3p2, tree.js (MIT), Rapier (Apache-2.0), the glyph font (OFL-1.1)
.gitignore                    + recordings/, .wrangler/, test-results/, dist-single/
shared/
  package.json                @board/shared; three 0.187.0, three-pinata, Rapier, @p3p2/client 0.2.0
  vite.js                     makeConfig(): version tag, loading template, single file (no Rapier), workers, _headers, dev port
  API.md                      the interfaces game sessions build on, with examples
  loading.html                the loading screen: title, progress, fork corner, Maize.Live, download, version
  assets/                     trees.bin (baked from tree.js), glyphs.json (baked from the OFL font)
  src/
    boot.js                   probe, loading → menu (from chess's main.js)
    quality.js                levels, benchmark, governor (from chess), keys per game
    save.js                   versioned saves, checkpoints, autosave, keys per game
    render/                   stage, camera (fit, per-game pitch, Facing/Tabletop), materials, post, particles, coords
      environment/            island, sky, clouds, pillars, banners, grass, petals, trees (baked), per-game dressing
      boards/                 square.js, lines.js (Go, Connect 5, Xiangqi), points.js (Backgammon)
      pieces/                 disc.js (stacks, labels), stones.js (instanced), dice.js, cube.js, glyphs.js
    anim/                     timeline, clips (slide, leap, hop, drop, attacks, knock-back, crumble, finales), rewind
    destruction/              fracture + bake worker, fallback baker, crumble, dice throw bake, wind
    game/                     controller (seat kinds), input (tap, drag, ghost stone, loupe, keyboard), undo
    bots/                     worker host, alphabeta.js, mcts.js, expectimax.js, skill.js, director.js, hint.js
    net/                      table.js (generic; line, rotation, skip), company.js (p3p2), chain.js (dice hash chains), sha256.js
    tutorial/                 engine (positions, scripts), coach (Pip, placed clear of glowing points)
    ui/                       dom, shell (menu, pause, settings, rules, stats), plates, result card, toasts, style.css
    audio/                    synthesized sounds (from chess), plus clack, knock, slide and rattle
  tools/
    predeploy.mjs, deploy-all.mjs, each.mjs, dev.mjs, check-budget.mjs, check-dist.mjs, loadtime.mjs, perf.mjs
    bake-trees.mjs            tree.js → assets/trees.bin
    bake-glyphs.mjs           OFL font → assets/glyphs.json
    play/                     lib.mjs (harness, profiles), human.mjs (from chess), run, lessons, viewports, room, look, reel
  tests/                      clips, rewind, table, chain, quality, save, camera fit, geometry (manifold)
games/
  backgammon/ checkers/ go/ connect5/ xiangqi/
    package.json              dev, build, test, deploy, sim, balance, play, lessons, viewports, room, perf, loadtime, look, reel
    wrangler.jsonc            name "<id>", "preview_urls": false, assets from ./dist (stubs have none)
    vite.config.js            makeConfig({ id, title, chinese, tagline, accent, port })
    index.html                title and description; the loading screen comes from the shared template
    public/favicon.svg
    src/
      main.js                 registers the game: rules, board, pieces, AI, lessons, settings, strings
      rules/                  the game's pure rules: create, legal, check, apply, result, notation
      view.js                 the board dressing, the pieces' clips, the HUD extras
      bots/                   evaluation, move ordering, the mistake filter, book (go: playout policy; backgammon: cube)
      lessons/                one file per track
      explain.js              Why?
      strings.js              every string the game shows
    tests/
    tools/                    strategies.mjs, sim.mjs, balance.mjs (backgammon: train.mjs)
    README.md                 the game, its rules and settings, and how to fork it
ai/next_0/<id>.md             each game session's summary and shared requests (screenshots in ai/next_0/<id>/)
ai/next_0.md                  written by the merge
recordings/<id>/              git-ignored
```
