# The shared API

What every game builds on. Read this before writing a game; `games/checkers/` is the worked example of all of it.

A game is five things: **rules** (pure functions), a **definition** (`def.js`: names, rules, hooks for the shell), a **view** (the board
and pieces on the stage, and the clips for each move), a **bot** (a Web Worker brain), and **lessons** (async scripts). `main.js` is
one call to `boot`.

```
games/<id>/
  index.html            <!--board:shell--> and the main.js script (the shared loading screen is filled in by shared/vite.js)
  vite.config.js        makeConfig({ id, title, chinese?, tagline, accent, domain, port })
  wrangler.jsonc        only when the game is ready to deploy (deploy-all skips folders without one)
  public/favicon.svg
  src/main.js           boot({ def, createView, createBot, env, room })
  src/def.js            the game definition
  src/rules.js          create / turn / legal / play / result
  src/view.js           the board, pieces and clips
  src/explain.js        Why?: explain, explainHint, whyNot
  src/bot/              engine.js, brain.js, worker.js
  src/lessons/index.js  export const TRACKS
  tests/*.test.mjs      node:test, run by `npm test` at the root
  tools/sim.mjs, tools/balance.mjs
```

Imports use the package name: `@board/shared/<path under shared/src>` (for example `@board/shared/game/match.js`),
`@board/shared/vite.js`, `@board/shared/assets/...`.

## Rules

Pure functions over plain, JSON-safe state. No classes, no randomness that isn't from `seed`.

```js
export const rules = {
  create(options, seed) → state,          // options from def.options(settings), or a lesson's { setup }
  turn(state) → 0 | 1,                    // the side to move
  legal(state) → [move],                  // each move has a unique short string `id`; 'path' games add `path` (board points, from
                                          // first to last); 'place' games add `at` (the point)
  play(state, move) → { state, rec },     // rec.change says what the view animates (below); add whatever else the clips need
  result(state, history) → null | { winner: 0 | 1 | null, reason },   // history: every state so far, oldest first, current last
  pieces(state) → [{ point, piece }],     // what the view shows (piece: anything the view understands, e.g. { side, king })
};
export default rules;
```

`rec.change`, for `PieceSet.apply`: `{ moves: [[from, to]], removes: [point], adds: [{ point, piece }], changes: [{ point, piece }] }`
(any of them may be missing).

Board points are integers. Square and line boards: `row * cols + col` (row 0 is side 0's back row). The points board:
0–23 the points, 24–25 the bars, 26–27 borne off (`BAR`, `OFF` in `render/boards/points.js`).

## Match (`game/match.js`)

The history of one game, played by the rules. Saves, room ops and bot requests are all `{ options, seed, moves }` (move ids).

```js
import { Match } from '@board/shared/game/match.js';
const m = new Match(rules, { options, seed, moves: ['11-15'] });
m.legal(); m.find('23-19'); const rec = m.play('23-19');   // throws on an illegal id; rec gets id, ply, side, move
m.state; m.turn; m.ply; m.last; m.ids;
m.result; m.over;                                         // the rules' result, or a resignation/agreement/decision
m.undo(); m.resign(side); m.agree(); m.decide({ winner, reason }); m.copy(); m.toJSON();
```

## The definition (`def.js`)

```js
export const def = {
  id: 'checkers', title: 'Checkers',
  sideNames: ['Dark', 'Light'], sideColors: ['#4a2f35', '#f1e2c2'], sideIcons: ['⛀', '⛂'],
  menuLead: 'One line under the title.',
  rulesHtml: '<p>…</p>',                  // the Rules screen
  rules,                                  // the rules object above
  interaction: 'path',                    // 'path' | 'place' | (ctrl) => input object (see Input)
  turnCamera: true,                       // the camera swaps sides with the player in local games
  settings: [{ key, label, options: [[value, label]], default }],   // the game's own options, under settings.rules, shown in Settings
  actions(match, ctrl) → [{ id, label, run, primary }],   // buttons above the bottom plate; a move with no point (pass, swap) has one, id = the move's id
  options: (settings, ctx) => ({}),       // the match options for a new game (board size, komi, rule variant…); ctx: { mode, side }
                                          // for a game against the bot or on this screen (none for a room's table)
  resultText: { reason: 'text' },
  describe: (move, match) => move.id,     // a move's name in hints, Why? and the move list
  label: (match) => 'Move 12 · Dark to move',   // a checkpoint's label
  caps: (match) => ['12 men', '11 men'],  // the plates' second line, per side
  explain(match, rec, reply) → string,    // Why?: what just happened (Pip, the result card's turning point)
  explainHint(match, move) → string,      // a hint's reason
  whyNot(match, point, moves) → string,   // why that tap isn't a move ("You must jump: 11 can take")
  whyNotMove(match, from, to) → string,   // 'path' games: why the piece picked up on `from` can't go to `to` (Xiangqi's refusals)
  lessonPoint: (name) → point,            // a lesson names points the game's way (square numbers, 'D4', 'e3')
  lessons: () => import('./lessons/index.js'),
  roomVersion: 1,                         // bump when the room ops change
  // optional:
  auto(match, ctrl) → id | null,          // a move played without asking (a forced pass, a single forced move)
  alert(match, rec) → string | null,      // a banner after a move ('Check!', 'Atari')
  actions(match, ctrl) → [{ label, run, primary, id }],   // buttons in the HUD (Pass, Roll, Double…)
  roomActions(ctrl) → [{ label, run }],   // extra buttons in the room menu
  draws: false,                           // no draw offers in rooms
  ops: { type: (table, op, pid) → bool }, // room ops of the game's own (see Room)
  opOnly(id) → bool,                      // a move id only a game op may play: the move op refuses it (Backgammon's rolls online)
  checkOptions(o) → options | null,       // a room table's options, checked (and completed: Backgammon's chained dice)
  roomTick(ctrl),                         // the game's page work in a room, each second and on presence changes
  onRoomOp(what, { ctrl, ui, table, me, mine, who }),   // after one of the game's own ops is applied
  menuItems: [{ id, label, run(ctrl, ui) }],   // the title menu's own entries, under Play vs bot (Go's Capture Go). run may open
                                          // ui.showSidePicker({ title, lead, onSide(side) }) and start ctrl.newGame({ variant })
  resultExtra(ctrl, { score }) → { text, actions: [{ id, label, run, primary }] } | null,   // a line and buttons on the result card
                                          // (Go's handicap offer after two lost games in a row)
};
export default def;
```

## The view

The board and pieces on the stage. The controller and input call these:

```js
class View {
  constructor(stage)                      // build the board and pieces for stage.tier; stage.scene.add(...); stage.setBoard({ hx, hz, height })
  board                                   // the board (has .cell, used for tap-target size checks)
  reset(state)                            // show this position (no animation); clears the history
  forward(rec, { audio, key, silent }) → clip | null   // bookkeeping changes at once; the clip shows it. key: a destruction cache key
  again({ audio, key }) → clip | null     // the last move's clip again (to play it backward)
  backward()                              // undo the last move's bookkeeping
  settle()                                // snap everything to the bookkeeping
  rebuild(tier)                           // a graphics level change: rebuild, same pieces
  update(dt, time)                        // each frame: idle motion, highlights
  get animating()                         // true while something moves outside the animator (keeps frames coming)
  highlight({ last, selected, targets: { quiet, captures }, must, cursor, ghost, hint, glow, arrows, busy, match, settings })
                                          // settings: the player's (a game setting a view follows: settings.rules)
  pick(x, y) → point | null               // the point under the pointer (pieces first)
  floor?(x, y) → point | null             // the board point under the pointer, ignoring pieces (drags, place games)
  ghost?(point | null, side)              // the place-mode ghost stone
  shake(point)                            // a refused tap
  setOrientation(side); setLabels(on)
  step?(cursor, dx, dy) → point           // keyboard cursor movement
  finale?(match, { audio }) → clip        // the game-over flourish
  screenOf(point, y) → { x, y }           // CSS px (tests, Pip's layout)
  checkScene() → [problems]               // tests: pieces where the rules say, nothing left over
  dragStart?(point), dragMove?(x, y), dragEnd?()
}
```

**A clip is a pure function of time**: `clip.apply(t)` must give the same picture whatever `t` came before, so the rewind is the same
frames backward. Pose every piece the clip touches at every `t` (at rest before it starts and after it ends). `shared/tests/clips.test.mjs`
checks this for the shared clips; test a game's own clips the same way.

### Boards (`render/boards/`)

```js
new SquareBoard({ size: 8, cell: 1, light, dark, rim: [a, b], slab, files, ranks, textureSize, receiveShadow, cellLabel: (c, r) => '11' })
new LineBoard({ cols: 19, rows: 19, width: 9.4, margin, wood, line, edge, stars, labels: 'go' | null, legs, xiangqi: { river, marks }, textureSize })
new PointsBoard({ felt, pointA, pointB, wood, rimWood, textureSize })   // column(id), slot(id, k) → { x, z }
// every board: .group (add to the scene), .cell, .hx/.hz or .half, pos(point) → { x, z }, at(x, z) → point,
// highlight([[point, kind]]) (HIGHLIGHT kinds: last, selected, danger, hover, hint, glow, must), markers(quiet, captures), glow(points),
// arrows([[a, b]]), setOrientation(side), setLabels(on), update(time), dispose()
```

### Pieces (`render/pieces/`)

```js
const factory = new DiscFactory({ segments: tier.segments, blobShadows: tier.shadows === 'blob', outlineThickness: 0.012 });
const v = new DiscView(factory, { shape: { r: 0.4, h: 0.15, dish: 0.1, edge: 0.24 }, side, look: { color, rim, rimColor }, id: point, label: canvas | null });
v.setStacked(on); v.setLabel(canvas); v.setLabelYaw(yaw); v.placeAt(x, z); v.setFlash(amount, color); v.dispose();
// v.root (add to the scene), v.pick (raycast target, layer PICK_LAYER), v.facing (yaw), v.inClip (counter)
idleDiscs(views, { params: IDLE[level], time, dt, sideToMove, selected, frozen });

new PieceSet({ create(piece, point) → view, place(view, point), restyle(view, piece) })   // reset(list), apply(change) → inv, undo(), byPoint, views

const stones = new StoneSet(lineBoard, { segments, outlines });   // instanced: hundreds of stones in two draw calls
stones.set(cells /* Int8Array: -1, 0, 1 */); stones.lift(point, color) → mesh (for a clip); stones.settle(); stones.setGhost(point, color); stones.setLast(point)

drawGlyph(ctx, glyphs, '帥', x, y, size, { fill, stroke, lineWidth, rotate });   // glyphs from @board/shared/assets/glyphs.json (lazy)
new DieView({ size }), new CubeView(), throwClip(stage, dice, bakeResult, values, { audio })
```

### Clips (`anim/clips.js`)

| Clip | For |
|---|---|
| `slideClip(stage, view, A, B, { audio })` | a quiet move |
| `leapClip(stage, view, path, victims, { audio, key, seed, statics })` | jumps; each victim `{ view, at, parts, look }` is stomped and shatters |
| `attackClip(stage, attacker, A, B, victim, ATTACK.style, opts)` | a capture with a strike: headbutt, stomp, slash, slam, ram, crush, vault |
| `crownClip(stage, view, at, { audio })` | a second disc drops on top |
| `dropClip(stage, mesh, at, { audio })` | a stone placed |
| `crumbleClip(stage, stones, { audio, looks, radius, seed })` | captured stones crack into pebbles that blow away; `stones: [{ mesh, at, color, delay }]` |
| `hopClip`, `knockClip`, `finaleClip` | bear-off hops, a knock-back, the winner's flourish |
| `sequence([clips])`, `parallel([clips])` | one after another / together, still pure in time |

`staticsOf(views, except)` lists the standing pieces that shards bounce off. `key` names a destruction result in the cache
(`${key}:${tier}`): the same key gives the same shards, so the rewind and a replay match.

## The bot

A Web Worker per game. Effort is counted in nodes or playouts, never milliseconds, so a seed gives the same game.

```js
// src/bot/worker.js
import { serve } from '@board/shared/bots/serve.js';
import { createBrain } from './brain.js';
serve(createBrain());

// a brain answers four requests; payloads are { options, seed, moves, elo }
brain.choose(req) → { id, score, depth, nodes, book?, oversight?, elo }
brain.analyze(req) → { score, best, depth }          // score from the side to move's view
brain.hint(req) → { best, score }
brain.grade(req) → { ply, choices, best, scores: { id: score } }   // every move scored by one search (side to move's view)
```

**The adaptive bot.** While you think, the controller asks for `grade`; the move you make is graded `best − scores[id]` (forced
moves and decided positions are left out). `director.js` turns the average loss into a rating with the game's own table and sets the
bot's strength move by move; `skill.js` keeps the player's model between games. Each game gives `def.skill`:

```js
skill: { start: 600,                                   // a new player's rating
         table: [[75, 300], [47, 870], [3.8, 2100]],   // average loss per move → rating on this bot's scale, loss falling
         reach: 1100,                                  // optional: above it the grade can't tell players apart; results alone
         floor: 700,                                   // optional: nor below it (the table's flat bottom): a loss there only
                                                       //   says "no stronger than the floor", pulling a rating above it down
         informative: 600,                             // optional: a move counts while its best scores less than this either
                                                       //   way (the grade's units); beyond it the position is decided
         streakCap: 2.5,                               // optional: how far a winning (or losing) streak speeds the rating up
         k: 64,                                        // optional: the smallest rating step after the first games (Elo's K)
         evalScale: 1,                                 // optional: evaluation units per chess centipawn, for the director's
                                                       //   thresholds (comeback window, resigning)
         directorCp: (score) => cp }                   // optional, in place of evalScale: the game's score (choose's, and
                                                       //   the grade's) → chess centipawns, any curve (Backgammon's equity)
```

`choose`'s `score` is what the director reads, in chess centipawns once divided by `evalScale`. A search whose scores aren't
centipawn-like can map them itself instead (Go's `directorScore`: a winrate, with 250 at 85% and −1000 at about 2%), or give
`directorCp`, which the director applies to every score it reads, the grade's after your move included (Backgammon: equity in
millipoints, with 250 at 0.85 points, about an 80–85% favourite).

`streakCap` (default 2.5) is for a game whose grading can't tell a strong player from a middling one (Connect 5: a shallow grader
scores a hint follower's moves about as a one-ply player's). Its rating then climbs on results alone, and a strong player would win
ten games in a row before the bot caught up; a higher cap (Connect 5: 4) lets a streak move the rating faster.

Measure the table, don't guess it: chess's doesn't fit other games (in checkers forced captures make every move look accurate). See
`games/checkers/tools/calibrate.mjs`: each test strategy's rating comes from its score against fixed levels (`--vs`), and its loss is
measured against a bot of its own strength, since a player's loss depends on the opponent. Make the levels' strength rise without
cliffs (`params` in the brain; Checkers' `src/skill.js`): a director straddling a cliff can't settle. Then `npm run sim` (each level
beats the one below) and `npm run balance` (every strategy's score 35–60% after the first five games, over 30 games).

The kit (`bots/`):

- `alphabeta.js` + `brain.js`: `createAlphaBetaBrain({ engine, position(req), id(pos, m), book, filter, params, nullMove, ttBits })`.
  The engine: `moves(pos)`, `noisy?(pos)`, `make(pos, m)`, `unmake(pos, m)`, `evaluate(pos)` (side to move's view), `hash(pos)`,
  `key(pos)`, `terminal?(pos)`, `forced?(pos)`, `order?(pos, moves)`. See `games/checkers/src/bot/`.
- `mcts.js`: `new MCTS({ clone, moves, play, turn, over, value, playout?, owner?, prior?, key?, maxPlayout }, { c, rave, seed })`;
  `search(pos, { playouts, points })` → `{ move, winrate, children, ownership }`; `advance(move)` keeps the tree; `pickByVisits` for
  weaker levels.
- `expectimax.js`: `best(game, pos, roll, side, { plies: 1 | 2, filter, noise })` and `rollEquity(game, pos, side)` over `ROLLS`
  (the 21 distinct rolls); the game gives `plays(pos, roll) → [{ id, pos }]`, `evaluate(pos, side)`, `over?(pos)`.
- `strength.js` (`strengthParams(elo)`, `pickMove`, `mulberry32`), `skill.js` and `director.js` (the player model and the adaptive
  level), `hint.js` (`hintText`, `hintFromRanked`), `client.js` (the main-thread side, below).

```js
// main.js
createBot: () => new BotClient({
  spawn: () => (__SINGLE__ ? import('./bot/worker.js?worker&inline').then((m) => new m.default())
                           : new Worker(new URL('./bot/worker.js', import.meta.url), { type: 'module' })),
  local: () => import('./bot/brain.js').then((m) => m.createBrain())   // if workers fail
})
```

Levels 1–10 map to `levelElo(L) = 350 + (L − 1) × 230`.

## Input (`game/input.js`)

`'path'`: tap a piece, then a target (or drag); a multi-step move is tapped step by step or by its last point. `'place'`: a ghost on
first tap (touch), a place on the second; a mouse places at once; a loupe on big boards on phones. A game with its own way passes
`interaction: (ctrl) => ({ tap(point), highlights() → {…}, refresh(), clear(), reject(why), movable?(point), dragStart?, drop? })`.
A placed move with `instant: true` (Go's marking of dead stones) is made on the first tap, touch or not, with no ghost first.
Two optional parts for a move made in steps (Backgammon's play: a checker a step, then ✓ Confirm):
- `takesWhileBusy?() → bool`: true while the game's own animation runs but it still takes presses (the next step while the last one
  hops), so a press on a movable piece starts a drag rather than an orbit;
- `awaitsConfirm?() → bool`: true when a move made on the board waits for the game's own Confirm button (`__game.awaitsConfirm()`;
  the play harness presses `#game-actions [data-action="confirm"]`).

`ctrl.newGame({ mode, side, options, level, variant })`: a `variant` ({ name, options }) is a game's own kind of game (a menu item's,
a result card's): its options are used when `options` isn't given, and the result card's Rematch and Switch sides keep it.

## Lessons (`tutorial/engine.js`)

```js
export const TRACKS = [{ id: 'basics', title: 'Basic moves', practice: 2 /* the practice game's level */, lessons: [
  { id: 'b-moving', title: 'Moving men', run: async (L) => {
    await L.setup({ dark: [11], light: [22], turn: 0 });          // match options' setup (each game reads its own)
    await L.say('Men move one square diagonally forward.');        // Pip; waits for Next
    L.glow([L.point(11)]); L.arrow(L.point(11), L.point(15));      // L.point: the game's name for a point → board point
    await L.ask({ moves: ['11-15'], say: 'Move the glowing man.', wrong: 'Not that one.' });   // { any: true } for any move
    await L.bot('22-18');                                          // a scripted reply
    await L.quiz('Which can move?', ['A', 'B'], 1, ['Not A: …']);
    L.check((match) => match.ply === 2);
  } }] }];
```

Four tracks per game: Basic moves, Beginner, Intermediate, Advanced. `npm run lessons` plays every lesson through the interface.
Pip keeps clear of glowing points and arrows (or shrinks to its button). Test every lesson's moves in Node too, with a fake `L` over
`Match` (see `games/checkers/tests/lessons.test.mjs`).

## Room (`net/`)

`main.js` passes `room: () => import('@board/shared/net/company.js')`. The table plays the game's own rules: the move op is
`{ t: 'move', n, ply, m: id }`, checked by playing it on a `Match`. A game's own ops go in `def.ops`:
`{ pass: (table, op, pid) → bool }` validates and applies one (an unknown type is ignored). The p3p2 game id is `sky-arena-<id>`.
See `net/table.js` for the rest (seats, the line, winner stays, offers, resends, the snapshot).

## Saves (`save/slots.js`)

`new Saves(id, rules)`: settings, the player model, finished lessons, stats, three checkpoint slots and an autosave, in
`localStorage` under `sky<id>.…`. A checkpoint is `{ options, seed, moves }`, replayed through the rules.

## The test hooks (`?test`)

`window.__game`: `state()`, `legal()`, `screenOf(point)`, `pxPerUnit()`, `board()`, `idle()`, `checkScene()`, `coach()`, `lesson()`,
`lessons()`, `tti()`, `renderInfo()`, `frameStats()`, `setTier(name)`, `overlay()`, `events()`, `draws()`, `awaitsConfirm()`. The
play harness (`shared/tools/play/`) drives games through these and real pointer events. `lesson()` is `{ id, step, glow, moves, done }`:
`moves` the ids an `L.ask` waits for (null for any move, or when it isn't waiting), which the lessons walker tries first. `board()` is
`{ cell, corners, points }` for a grid board (`points`: how many); a points board gives only its `cell` (a point column). `draws()` is false for a game with no draw offers (the room check
resigns instead).

What the harness reads from a move in `legal()`: `path` (the points to tap), `drags` (a move that moves several pieces: each
`[from, to]` dragged in turn), `capturePoints` (the captures, which perf and look wait for; Backgammon's hits). And from a game's
`tests/strategies.mjs`, besides `STRATEGIES` and `UI`: `SETTINGS` (the settings perf opens the game with), `CELL` (world units per cell, where `board()` has none), `CORNERS` (the corner points),
`POINTS` (the ids viewports keeps clear of the interface, for a board that isn't a grid), `LOUPE` (the game magnifies under the
finger), `SNAP` (it snaps a tap that missed to the nearest legal point): the last two lift viewports' smallest-cell limit.

## The sandbox

`npm run sandbox` (port 5300): every board kind and size, discs and stones, slide, leap, attack, drop and crumble, each rewindable.
`?test` exposes `window.__sandbox` (`setBoard`, `slide`, `leap`, `attack`, `drop`, `crumble`, `rewind`, `state`, `setTier`).

## Build and checks

- `npm run dev` (all games) or `cd games/<id> && npm run dev` (its own port, 5301–5305).
- `npm run build`: the site in `dist/`, the single file `dist/<id>.html`, then the budget (250 KB gzip before play) and dist checks.
  What loads before play is one script; anything under `src/bot`, `src/lessons`, `src/net`, `src/tutorial`, and shared's bots, net,
  tutorial, destruction and post-processing is split off lazily (`LAZY` in `shared/vite.js`). Keep big things out of the eager path.
- `npm test` at the root: every `tests/*.test.mjs`.
- `npm run play`, `lessons`, `viewports`, `room`, `perf`, `loadtime`, `look`, `reel` in a game's folder (`shared/tools/`).
  Recordings go to the main checkout's `recordings/<id>/`, even from a worktree.
- `npm run deploy -- --dry-run`. Never deploy for real from a session.

## Spike findings (Part 1)

1. **Trees**: `npm run bake:trees` writes seven packed trees (`shared/assets/trees/*.bin`, 15–41 KB each, with a per-vertex sway
   weight). `render/environment/trees.js` loads three after the first frame (lazily) and swaps them in for the placeholder cones; they
   use the toon material with wind, in `WebGLRenderer`.
2. **Glyphs**: Noto Serif CJK TC Bold (SIL OFL 1.1). `npm run bake:glyphs` writes the outlines of the characters the games draw
   (Xiangqi's 14 piece characters, 楚河 漢界, the titles) to `shared/assets/glyphs.json` (17 KB); `render/pieces/glyphs.js` draws
   them into a canvas, so no font is downloaded and devices without CJK fonts show them.
3. **Physics**: Rapier and three-pinata run in a Vite module worker from `shared/` (`destruction/destruction.worker.js`) in the dev
   server and the build. The single file leaves Rapier out (`__SINGLE__`) and the JS fallback baker simulates instead. Checkers' build:
   the eager bundle is about 200 KB gzip (three's core included), inside the 200–240 KB estimate.
