# Backgammon

Backgammon on a floating island: physics dice, a doubling cube and matches, and a bot that adapts to how you play. Play at [bo0.maize.live](https://bo0.maize.live).

## The rules

Standard Backgammon: hits, the bar, entering and bearing off; both dice used if they can be, else the higher. Gammons and
backgammons count, and the doubling cube is on (no Jacoby rule, beavers or automatic doubles). Single games with a running score,
or matches to 3, 5 or 7 with the Crawford rule. The dice come from the game's seed, so a replay and a room see the same rolls;
online, both players contribute to them through hash chains.

## The bot

A neural network evaluation in the TD-Gammon style, trained by self-play (`tools/train.mjs`) and shipped as 8.6 KB of int8
weights. Every level looks one ply ahead over its own plays, the top level two. It doubles, takes and drops from the network's chances of
winning and of a gammon, against Janowski's take point.

## Lessons

20, in four tracks: Basic moves (6), Beginner (5), Intermediate (5) and Advanced (4).

## Run and check

```bash
npm run dev                # this game's dev server, on port 5301
npm test                   # the rules, the bot, the room's dice and every lesson
npm run build              # the build, the load budget and the dist check
npm run deploy -- --dry-run
```

The game's checks (`sim`, `balance`, `play`, `lessons`, `viewports`, `room`, `perf`, `loadtime`, `look`) are listed in the
[root README](../../README.md#checks).

What was built and measured: [`ai/next_0/backgammon.md`](../../ai/next_0/backgammon.md).

GPL-3.0-only; see the root [`LICENSE`](../../LICENSE) and [`THIRD_PARTY_NOTICES.md`](../../THIRD_PARTY_NOTICES.md).
