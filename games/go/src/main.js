// Go isn't built yet (Part of ai/plan_0.md's wave): the island with its board. The wave's session replaces this with the
// shared boot (see games/checkers/src/main.js and shared/API.md).
import { stub } from '@board/shared/shell/stub.js';
import { LineBoard } from '@board/shared/render/boards/lines.js';

stub({
  title: 'Go',
  board: (tier) => new LineBoard({ cols: 19, rows: 19, legs: true, textureSize: tier.boardTex ?? 2048 })
});
