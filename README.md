# board

Five board games on a floating island, each its own static site and Cloudflare Worker:

| Game | Site | Folder | Dev port |
|---|---|---|---|
| Backgammon | [bo0.maize.live](https://bo0.maize.live) | [`games/backgammon`](games/backgammon) | 5301 |
| Checkers | [bo1.maize.live](https://bo1.maize.live) | [`games/checkers`](games/checkers) | 5302 |
| Go | [bo2.maize.live](https://bo2.maize.live) | [`games/go`](games/go) | 5303 |
| Connect 5 | [bo3.maize.live](https://bo3.maize.live) | [`games/connect5`](games/connect5) | 5304 |
| Xiangqi | [bo4.maize.live](https://bo4.maize.live) | [`games/xiangqi`](games/xiangqi) | 5305 |

Every game has the same three ways to play: against a bot that adapts to how you play (or at a fixed level), with a friend on the
same screen, or online in a room. Each also has lessons in four tracks (Basic moves, Beginner, Intermediate, Advanced), hints that
say why, and a rewind that plays the animations backward. What's captured shatters (Go's stones crumble to pebbles).

They're built with three.js, load in under a second and a half on a phone (about 210 KB before play), and pick a graphics level
(Low, Medium or High) for the device, with a setting to change it.

## Setup and run

```bash
npm install
npm run dev -- go          # one game's dev server, on its own port
npm run sandbox            # any board kind and size, any pieces, captures and rewinds on demand
```

## Checks

At the root:

```bash
npm test                   # every game's tests and the shared ones
npm run build              # every game: the build, the load budget (250 KB gzip before play) and the dist check
npm run deploy -- --dry-run
```

In a game's folder, besides `npm run dev`, `build`, `test` and `deploy`:

| Script | What it does |
|---|---|
| `npm run sim` | the bot's levels against each other: each should beat the one below |
| `npm run balance` | test players (novice, solid, learner) against the adaptive bot, headless: each should score 35–60% |
| `npm run play` | plays games through the real interface in a browser, as a person would, and checks the scene |
| `npm run lessons` | finishes every lesson through the interface |
| `npm run viewports` | the board, the interface and touch targets on 9 screens, phones to desktops |
| `npm run room` | four people in one online room (two players, one in line, one watching), on a local p3p2 server; `-- --lag` adds latency |
| `npm run perf` | frame times at each graphics level, on the GPU, a slowed CPU and in software |
| `npm run loadtime` | time to interactive from a cold cache: a laptop, a mid phone and a slow phone (throttled CPU and network) |
| `npm run look` | screenshots of each profile and level |

Recordings and screenshots go to `recordings/<game>/` (not committed).

## Deploy

```bash
npx wrangler login
npm run deploy             # every game; or npm run deploy -- go xiangqi
```

Each game deploys from its `dist` to the domain in its `wrangler.jsonc`.

## Layout

- `shared/`: what the games share: the stage and island, boards, pieces, clips, destruction and rewind, the shell, saves and graphics
  levels, the bot kit and the adaptive director, rooms, lessons, and the check tools. Its interface is in
  [`shared/API.md`](shared/API.md).
- `games/<id>/`: one game: its rules, bot, view, lessons, tests and tools.
- `ai/`: the plans and what each part did ([`ai/next_0.md`](ai/next_0.md), and one summary per game in `ai/next_0/`).

## License

GPL-3.0-only ([`LICENSE`](LICENSE)). The work this builds on, and its licenses, are in
[`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md).

## Backed by

Man & Bot

Web games, 
- browse and play on [Maize.Live](https://maize.live),
- watch on YouTube [@RadWebGame](https://www.youtube.com/@RadWebGame),
- latest on X [RadWebGame](https://x.com/RadWebGame).
