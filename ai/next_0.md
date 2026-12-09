# Plan 0: what was built, what was measured, what's next

Plan 0 (`ai/plan_0.md`, from `ai/prompt_0.md`) set out five board games on one shared base, each its own static site and
Cloudflare Worker: Checkers (the base, Part 3), Go (Part 4), Connect 5 (Part 5), Xiangqi (Part 6) and Backgammon (Part 7), then the
merge (Part 8). All five are on `main`. Each game's own summary, with every number its session measured and what it left, is in
`ai/next_0/<id>.md` (Checkers, built with the base, has none); this file draws them together with Part 8's checks.

How it went: the plan meant four sessions in parallel worktrees. Connect 5 was done first; from 2026-12-08 (your decision) the rest
went one at a time in this checkout: Go, Backgammon, then Xiangqi. Each was built on its branch (`game/connect5`, `game/go`,
`game/backgammon`, `game/xiangqi`), merged into `main` with `--no-ff`, and followed by its shared requests as separate commits. The
branches stay, and no worktrees are left. Nothing was pushed or deployed (deploys were `--dry-run` only).

## The set

| Game | Site | Lessons | Bot | Tests | Before play (gzip) |
|---|---|---|---|---|---|
| Backgammon | bo0.maize.live | 20 | a TD-Gammon-style network, one ply (two at the top) | 68 | 216.3 KB |
| Checkers | bo1.maize.live | 19 | alpha-beta over bitboards | 58 | 203.3 KB |
| Go | bo2.maize.live | 21 | MCTS (UCT + RAVE) with pattern priors | 61 | 207.9 KB |
| Connect 5 | bo3.maize.live | 18 | alpha-beta with a threat search (VCF, VCT) | 52 | 201.9 KB |
| Xiangqi | bo4.maize.live | 21 | alpha-beta with piece-square tables, a node budget at the top | 71 | 219.4 KB |

Every game: three play modes (the bot, adaptive or at a level 1–10; a friend on the same screen; an online room for two players
and a line of others), lessons in four tracks, hints and result cards that say why, rewind with the animations played backward,
saves, three graphics levels chosen for the device, and a single-file build that opens from disk.

## Part 8: the checks on `main`

- **`npm test`** at the root: 361/361 (the games' 310 and 51 shared).
- **`npm run build`**: all five within the 250 KB budget before play (201.9–219.4 KB gzip); each single file opens from disk.
- **`npm run deploy -- --dry-run`**: all five read their `dist` (27–28 files) and stop before uploading.
- **`perf`, `loadtime` and `room --lag`**, one game at a time, this PC alone:

  | Game | GPU, every level, CPU ×1 / ×4 / ×6 | SwiftShader, Low at rest | Draw calls, Low / Medium | Interactive: laptop / mid phone / slow phone | Over the wire (phone) | `room --lag` |
  |---|---|---|---|---|---|---|
  | Checkers | 60 fps (p95 16.7–16.8 ms) | 15 fps (p95 117 ms) | 97 / 139 | 283 / 625 / 1099 ms | 240 KB | all pass |
  | Go | 60 fps | 15 fps (p95 117 ms) | 28–37 / 34 | 304 / 678 / 1117 ms | 203 KB | all pass |
  | Connect 5 | 60 fps | 17 fps (p95 100 ms) | 36 / 48 | 343 / 702 / 1117 ms | 194 KB | all pass |
  | Xiangqi | 60 fps | 18 fps (p95 133 ms) | 161 / 207 | 458 / 801 / 1165 ms | 209 KB | all pass |
  | Backgammon | 60 fps (see below) | 12 fps (p95 83 ms) | 107–109 / 116–118 | 431 / 706 / 1209 ms | 211 KB | all pass |

  - **On the GPU** (this PC's RTX 3060), at rest, while a piece moves and while a capture shatters: no long frames, except once:
    Backgammon on High at CPU ×6 dropped itself to Medium (48 fps during a move). Run again on its own, twice: 60 fps, p95
    16.7–16.8 ms. A one-off. High shows 1 draw call: the post-processing pass hides the scene's count.
  - **In SwiftShader** (software, the stand-in for the weakest GPUs) every game starts at Low and holds 12–18 fps; Medium and High
    drop to Low by themselves, as designed.
  - **Load**: every game interactive in under 0.5 s on the laptop, about 0.8 s at most on the mid phone and 1.21 s on the slow phone
    (Fast 4G, CPU 4× slower), against the Spec's 2–3 s (1 s ideal, 4 s at most). Medians of 5 cold loads; the laptop's spread is
    wide (Xiangqi 318–715 ms), so its medians move by 100 ms between runs.
  - **Rooms**: four people in a room (two playing, one in line, one watching), a phone turned mid-game, with 150 ms ± 50 of lag each
    way: every check passes in every game.

## Fixed in Part 8

- **Switching the graphics level leaked GPU memory**, in every game: about 15 textures each time High was chosen, since
  `EffectComposer.dispose` doesn't free its passes (the bloom's eleven render targets) and the environment's dispose dropped the sun
  without its shadow map. Now steady (Go: High 18 textures, Medium 5, Low 3, however many switches).
- **A disc's label** (Xiangqi's shared request): `DiscView.setLabel` disposed a texture passed in and shared by other pieces, and
  never freed its old cap's geometry, nor anything on a rebuild. It now frees what it made, and only that (`shared/tests/disc.test.mjs`).
- **Backgammon's request 5: a points board reports its cell** (a point column), so viewports and Pip's clearance read it from the
  board, and Backgammon's `CELL` export is gone (viewports 0 problems, lessons 20/20).
- **Xiangqi's request 5: the river at a tabletop**: `LineBoard.setOrientation(side, { tabletop })` passes the flag to the river
  painter, and Xiangqi writes 楚河 for Red and 漢界 for Black. (The coordinates still read for Red only.)
- **Docs**: the root README for the set, a README in each game, and `THIRD_PARTY_NOTICES.md` (three.js, three-pinata,
  `@p3p2/client` and tree.js: MIT; Rapier: Apache-2.0; the glyphs from Noto Serif CJK: OFL-1.1; and the credit for ElephantEye's
  piece-square tables in Xiangqi's bot, LGPL-2.1), with the license texts.
- **Already applied at each game's merge**: Go's and Connect 5's requests but the two listed below, and Backgammon's 1 and 3
  (its viewports part); Xiangqi's 1 (its two hooks, documented in `shared/API.md`). Xiangqi's 3 is the disc label above.

## Shared requests still open

From the four summaries, those not applied (each summary's own section has the detail):

1. **Backgammon's 2: `def.skill.canResign(match)`.** The director resigns after four hopeless moves, as in chess. Where resigning
   concedes more than a loss (a gammon), the game needs a say; Backgammon keeps its score above the line inside its brain instead.
2. **Backgammon's 3: the landscape layout.** `computeInsets` ignores a plate wider than 35% of the screen and caps the left inset at
   28%, and `#game-actions` sit over the board's near corner. Backgammon narrowed its plates and moved its buttons in its own
   `index.html`; viewports now checks every board point against the interface, and all five pass, so this is latent.
3. **Backgammon's 4: pause clears the input**, the steps of a half-made play included; clearing only the selection would keep them.
4. **Backgammon's 6: the clicker's view.** Go's clicker can pinch the points it needs off screen; `lib.playMove` could reset the
   view when a target is off screen, as Backgammon's clicker does itself.
5. **Backgammon's 9: `balance --players`** (several fresh players a strategy, one worker each) for the other games: Xiangqi's
   Learner alone took 99 minutes on one core.
6. **Connect 5's 5: the board's height.** The goban stands on legs, and the stage and input assume the board's top is at y = 0;
   the goban's view works round it.
7. **Go's 7: flat-bottomed skill tables.** Go needed `def.skill.floor` and `informative` (both off by default) because its table
   pooled several weak strengths into one rating. Checkers' and Connect 5's tables haven't been checked for the same.
8. **Xiangqi's 2: a shared snap.** Backgammon (`view.nearest`) and Xiangqi (`view.floor`) each snap a tap that missed to the
   nearest legal point; an option on the path input would give it to every game, Checkers included.

## What's next

In the order I'd take them:

1. **Real devices.** Every frame rate and load time here comes from this PC: its RTX 3060, Chrome's CPU throttling and SwiftShader.
   The plan's "Not verified" list still stands for an Intel UHD laptop, a Mali-G52 phone, an older iPhone and iOS Safari (its
   gestures, the loupe, Tabletop on an iPad, the single file from `file://`). SwiftShader at Low draws 12–18 fps; a
   real integrated GPU should do far better, but that's the number to measure first. The bots' strength on a phone too: Go's
   MCTS level depends on playouts a second, and Xiangqi's top levels are cut at 2 s a move.
2. **Your deploy.** `npm run deploy` needs `wrangler login`, and the five Worker names and `bo0`–`bo4.maize.live` free in your
   Cloudflare account (not checked). Each game's "Fork me on GitHub" link points at its folder on
   `github.com/doublependu/board`'s `main`, so it works once that repository is public and `main` is pushed.
3. **The landscape layout and the shared snap** (requests 2 and 8 above): both make phones easier, the first for every game.
4. **The steep steps in Xiangqi's ladder** (580 → 810 and 1270 → 1500, `ai/next_0/xiangqi.md`), and the evaluation's missing
   mobility term.
5. **`canResign` and `balance --players`** (requests 1 and 5): small, and they remove a workaround and an hour from a check.
