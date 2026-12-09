# Xiangqi (plan 0, Part 6): what's in, what was measured, what's left

Branch `game/xiangqi`, from `main` after Backgammon (`33e76ca`). The game is in `games/xiangqi/`, served at `bo4.maize.live`
(`wrangler.jsonc`), dev port 5305, preview 5405. Screenshots are in `ai/next_0/xiangqi/`.

Two sessions built it, alone in the main checkout (plan 0 goes one game at a time). The first wrote the rules, the bot, the
strategies and the tools; the second, after a context summary, wrote the front end (view, definition, explanations, lessons), tuned
the levels and measured everything below.

## What's in

- **Rules** (`src/core.js`, `src/rules.js`), plan 0's Decision 4:
  - the standard moves: the horse's leg, the elephant's eye and the river, the palace, the cannon's screen, soldiers sideways once
    across the river; the generals may never face each other on an open file (the flying general);
  - **a player with no legal move loses**, in check (checkmate) or not;
  - **repetition**: when a position comes round the third time, a side that got there by checking with every move loses; if neither
    did, a side that got there by chasing the same unprotected piece with every move loses; any other repetition is a draw. A chase
    here: the piece just moved (not a general or soldier) attacks an enemy piece it could legally take, other than the general and a
    soldier still at home, that is unprotected or worth more than it. Discovered attacks don't count;
  - **draws**: 60 moves each with no capture, or neither side left with a piece that can attack (chariot, horse, cannon, soldier);
  - points are named file a–i from Red's left and rank 0–9 from Red's side; a move's id is `h2e2`, its name "Cannon h2–e2".
  - Perft from the start: 44, 1 920, 79 666 (the published counts).
- **Board and pieces** (`src/view.js`, `src/labels.js`): the shared line board, 9 × 10, with the river (楚河 漢界, both reading the
  right way for whoever sits at the bottom), the palaces' diagonals and the position marks; the coordinates sit outside the back
  ranks' pieces. Pale wooden discs, engraved and inked red or black, with the characters drawn from the baked glyphs (帥 仕 相 傌 俥 炮
  兵 / 將 士 象 馬 車 砲 卒; no font is loaded). The **Pieces** setting shows instead a Western letter (K A E H R C P) with a diagram of
  how the piece moves round it, or the characters with the diagram round them. The labels face whoever sits at the bottom, or each
  piece's owner at a tabletop; the soldier's arrow points its way forward.
- **Moves on the board**: a slide (the horse and elephant hop a little); a capture in chess's way, each kind with its strike (the
  horse and cannon vault, the chariot rams, the elephant stomps, the advisor slashes, the general slams, the soldier butts); and at
  checkmate (or no move left) the losing general shatters. A general in check pulses red.
- **Input**: the shared path input (tap a piece, then a target; or drag). Two additions:
  - **refusals in plain words** (`def.whyNotMove`, a new optional shared hook): tap the horse and then a point its leg blocks, and
    the toast says "The horse's leg is blocked: there's a piece on g0"; likewise the elephant's eye, the river, the palace, the
    cannon's screen, the generals facing, a general left in check. A piece with no move says why when tapped (`def.whyNot`);
  - **the snap** (`view.floor`): with a piece picked up, a tap that lands between points goes to the nearest of its legal targets
    within 0.7 of a point's spacing (a tap within 0.3 of any point is that point). On the smallest phone the points are 24–27 px apart
    (the board is 9 × 10 and stands back in perspective); the snap is what makes them easy to hit.
- **Words** (`src/explain.js`): a "Check!" banner; the repetition warning the second time round ("Red is repeating checks: a third
  time loses", the chase and draw versions too); a hint's reason (takes the horse for free, trades your cannon for their horse, the
  general steps out of check, the cannon checks over a screen, the soldier crosses the river, …); the result card's turning point
  ("Horse g4–f6 left your chariot on b2 unprotected: Chariot b7×b2 took it").
- **The bot** (`src/bot/`), on the shared alpha-beta brain:
  - **engine** (`engine.js`): core.js's mailbox made and unmade in place, Zobrist keys, and the evaluation plan 0 asked for: material
    (chariot 900, cannon 450, horse 400, advisor and elephant 200, soldier 100, about 200 across the river), piece-square tables, the
    general's guard against the attackers left, cannons and horses by the stage of the game, a cannon on the enemy general's file. In
    the search a repeated position is a draw unless one side checked all the way round (it loses);
  - **book** (`book.js`): the Central Cannon (and the Screen Horses, Same Direction and Opposite Cannons against it), the Elephant and
    Horse openings and the Immortal Pointing the Way, each also mirrored;
  - **brain** (`brain.js`): the mistake filter (the lower levels don't hang pieces outright) and the repetition rule: a move that would
    lose by perpetual check or chase is never chosen while there's another;
  - about 500 000 nodes a second on this PC.
- **Levels** (`src/skill.js`, `xiangqiParams`): the shared curve below 1500; from 1500 the full search, with a node budget from
  15 000 growing 2.5 times a level to about 590 000 at 2400 (1.2 s a move here, cut at the shared 2 s on slower devices). The shared
  curve alone had a cliff where its full search starts (2190 beat 1960 95%) and a top step that didn't hold (2400 48% against 2190).
- **The adaptive bot**: the shared director, with this game's table (`SKILL`): a player's average loss per move,
  graded by one 20 000-node search, read as a rating. A new player starts at 450.
- **Lessons** (`src/lessons/index.js`): 21, in plan 0's four groups:
  - Basic moves (6): the board, river and palace; the general and advisors; elephants and horses (the eye and the leg); chariots and
    cannons (the screen); soldiers before and after the river; check, mate, the flying general and why no moves loses;
  - Beginner (5): what the pieces are worth; get your chariots out early; the Central Cannon (and why Black answers with a horse);
    keep your advisors and elephants home (linked elephants); simple mates with two chariots, and with cannon and horse;
  - Intermediate (5): Central Cannon against Screen Horses; a pin along the cannon's screen; a horse fork; blocking a horse's leg
    (both its targets behind one leg); trading into a won endgame;
  - Advanced (5): the iron bolt and the smothered mate; double cannon and horse behind cannon; chariot against two advisors (and
    why full guards draw); a soldier and general against a bare general; perpetual check and chase.
  - Every claim was checked when written: each mate by an exhaustive search (the move asked for is the only win in the position;
    scratch tools, not in the repo), the middlegame ideas by the bot at full strength (the move asked for is its choice, and the
    alternatives it names lose material).
- **Settings**: Pieces (Chinese characters, Western symbols, characters and moves); the shared ones (coordinates, view, …).
- **The look**: the night palette; plum, cherry and broadleaf trees; the pavilion behind Black's end with lanterns under its eaves,
  and lantern posts at the board's corners; banners red and gold, black and cream.
- **Online**: the shared room, `roomVersion` 1.

## What was measured

- **Tests**: game `npm test` 71/71 (rules 15, bot 6, lessons 43, explanations 7). Root `npm test` (every game) 358/358.
- **Build**: 219.2 KB gzip before play (budget 250 KB); check-dist ok, `xiangqi.html` 1.25 MB opens from disk. `npm run deploy --
  --dry-run`: reads 28 files from `dist`, stops before uploading.
- **`npm run sim`** (20 games a pairing, sides alternating): every step passes.

  | Pairing | Score | | Pairing | Score |
  |---|---|---|---|---|
  | L2 580 vs L1 350 | 73% | | L7 1730 vs L6 1500 | 70% |
  | L3 810 vs L2 580 | 100% | | L8 1960 vs L7 1730 | 78% |
  | L4 1040 vs L3 810 | 70% | | L9 2190 vs L8 1960 | 73% |
  | L5 1270 vs L4 1040 | 60% | | L10 2400 vs L9 2190 | 78% |
  | L6 1500 vs L5 1270 | 95% | | | |

  With the shared curve alone: L7 50% (fail), L9 95%, L10 48% (fail).
- **The strategies on the bot's scale** (`calibrate --vs`, 16–24 games each): Novice 81% against 350, 66% against 580, 0% against
  810; Solid 98% against 580, 47% against 810, 28% against 1040, 9% against 1270; Learner (every hint) 72% against 1730, 75% against
  1960, 38% against 2190. So Novice ≈ 620, Solid ≈ 800, Learner ≈ 2100.
- **Calibration** (`tools/calibrate.mjs`, 8 games a player against a bot of its own strength): the levels 350 and 580 lose about
  123 a move (a soldier is 100), Novice 101.5, Solid 65, 810 64.5, 1040 38, 1270 26, Learner 19.8. Above about 1300 the grade can't
  tell players apart (1730–2400 lose 18–26 a move by it, since they search deeper than the grader, and 1500 grades as 6.8, since it
  thinks like the grader), so the table's top rests on Learner, and its last row (10 → 2400) is a guess. Table: 135 → 300,
  123 → 465, 101.5 → 620, 65 → 800, 38 → 1040, 26 → 1270, 19.8 → 2100, 10 → 2400.
- **`npm run balance`** (200 games a strategy, one fresh player each; targets: every strategy 35–60% after game 5, Novice wins one of
  its first five):

  | Strategy | Games 6–200 | First five | Draws | Rating after 200 |
  |---|---|---|---|---|
  | Novice | 53.3% | 4 won | 22 | 585 |
  | Solid | 49.7% | 4 drawn, 1 lost | 90 | 797 |
  | Learner | 50.8% | 5 won | 52 | 1839 |

  PASS for all three, in 99 minutes (Learner's games are the long ones: 134 plies on average, the bot near 2000). By blocks of 25
  games, Novice scored 48–60%, Solid 44–54%, Learner 44–54% after its first 25 (70%, while its rating climbed from 450). After game
  25 the ratings stayed within 325–729 (Novice), 679–930 (Solid) and 1787–2306 (Learner). The bot resigned 35 of Learner's games.
  Solid's draws are nearly all repetitions (89), and it lost 33 games by perpetual check: its one-ply search knows nothing of the
  rule, where a person gets the warning the second time round.
- **Through the interface** (`npm run play`): Solid against the adaptive bot on a laptop, two runs of 2 games, 4/4 won (119 moves
  through the board; the first run found the scene check calling the general shattered at checkmate missing, fixed); Learner on a
  phone, 2/2 won (31 moves); the clicker against level 2 on a phone, 0/2 (53 moves; random taps, drags, pinches and illegal moves).
  No scene issues after the fix, no page errors.
- **`npm run lessons`**: 21/21 finished through the interface.
- **`npm run viewports`**: 9 profiles and a lesson, 0 problems. First 9: the points were 24–26 px apart on the small phones and
  phones held sideways (under 28). The board's margin came down (1.25 → 1.05 of a point) and the snap went in (`SNAP` in
  `tests/strategies.mjs`).
- **The snap** (a browser script, as Backgammon's magnet): every move made by a plain tap on the piece and then a tap 0.6 of a point
  off its target, toward an empty point that isn't a target: small phone 8/8, small phone sideways 6/6; after the snap moved to the
  rules' targets (so it works with Show moves off), small phone 6/6 with Show moves on and 6/6 with it off.
- **The refusal toast**, in the browser: the horse on h0 to f1 says "The horse's leg is blocked: there's a piece on g0."
- **`npm run room`**: every check passes, `--lag` too.
- **`npm run perf`** (this PC's RTX 3060 at CPU ×1, ×4 and ×6, then SwiftShader): with the GPU, 60 fps (p95 16.7–16.8 ms) at every
  level, at rest, during a move and during a capture, no long frames. Low 161 draw calls (36 000 triangles), Medium 207 (84 000); High
  shows 1, the post-processing pass. Heap 15–21 MB. SwiftShader: Low 15 fps at rest (p95 83 ms), 14 during a capture; Medium and High
  dropped to Low by themselves, as in the other games.
- **`npm run loadtime`** (median of 5 cold loads): laptop 338 ms, phone 742 ms, slow phone 1187 ms; 208 KB over the wire on phones,
  317 KB on the laptop.
- **`npm run look`**: 16 screenshots (laptop and phone, Low and High) and the Pieces styles. They found: the river's 漢界 upside down
  from both sides and the file letters under Red's back rank (fixed: the river is painted for the viewer, the margin grew); the
  diagrams invisible under the characters in "both" and the Western letters small (fixed: the diagram has its own band round the
  middle); Low's 128 px labels blurry on a phone (now 256 at every level: with a balance run beside it, SwiftShader drew Low at
  13 fps with either size, and the GPU stayed at 60).

## What's left

- **Two steep steps in the ladder**: 580 → 810 (100%), where the shared curve starts looking at recaptures (`qsLimit` 0 → 2 at
  800), and 1270 → 1500 (95%), where the full search starts. Novice (≈ 620) and Solid (≈ 800) sit at the first, and the adaptive
  bot still holds them near 50%: it plays between the levels, not only on them.
- **No mobility term** in the evaluation, which plan 0 listed: the piece-square tables stand in for it (a chariot on an open file
  or a horse in the centre scores through its table, not by counting its moves). Counting moves at every leaf would slow the
  search (not measured); worth trying against the ladder.
- **The chase rule** counts only the piece just moved (no discovered chases) and treats any attack on a more valuable piece as a
  chase, protected or not; WXF's tables have more cases (a horse may chase a chariot it's protected from, mutual chases, and so on).
  The search itself treats chases as draws; only the root steps round a losing chase.
- **At a tabletop** the pieces face their owners, but the river's 楚河 漢界 reads for Red (the line board's river painter gets only
  the orientation).
- **The Western letters** are small on the far side of the board on a laptop.
- **The top level** spends 1.2 s a move here; on a phone it's cut at 2 s and plays a little weaker.
- **Part 8's notices**: the bot's piece-square tables are adapted from ElephantEye's (an LGPL engine; the repo is GPL-3.0, so they
  can be used). `THIRD_PARTY_NOTICES.md` should credit it.

## Shared requests

1. **Two new optional hooks** (default behaviour unchanged), in `shared/API.md`: `def.whyNotMove(match, from, to)`, which the path
   input asks when a picked-up piece is tapped onto a point it can't reach; and `settings` in `view.highlight(…)`, so a view can
   follow a game setting (Xiangqi's piece labels). Review them as shared interface.
2. **The snap could be shared**: Backgammon and Xiangqi each snap a missed tap to the nearest legal point (`view.nearest`,
   `view.floor`). A shared option on the path input (`snap: reach`) would give it to Checkers too.
3. **`DiscView.setLabel` disposes the old texture**, even one passed in as a shared texture; Xiangqi's labels are cached and shared,
   so the view sets a label only when it changes (a disposed texture is uploaded again on its next use). `setLabel` could dispose
   only what it made from a canvas.
4. **`core.attacked` is for generals**: it counts the other general along an open file. Xiangqi's explanations first used it for
   ordinary pieces and called a free soldier defended; they now generate the real captures. Noted here for whoever reuses it.
5. **The line board's river painter** gets only the orientation; a tabletop flag would let it turn one pair of 楚河 漢界 to each player.
6. Still open from Backgammon (its 2–6 and 9): `def.skill.canResign`, the landscape layout (`computeInsets` and `#game-actions`),
   pause keeping the steps, the points board's `cell`, Go's clicker view reset, and `balance --players` for the other games
   (Xiangqi's balance is Checkers', one worker per strategy: Learner alone took 99 minutes on one core).
