// Connect 5 isn't built yet (Part of ai/plan_0.md's wave): the island with its board. The wave's session replaces this with the
// shared boot (see games/checkers/src/main.js and shared/API.md).
import { stub } from '@board/shared/shell/stub.js';
import { LineBoard } from '@board/shared/render/boards/lines.js';

stub({
  title: 'Connect 5',
  board: (tier) => new LineBoard({ cols: 15, rows: 15, legs: true, textureSize: tier.boardTex ?? 2048 })
});
