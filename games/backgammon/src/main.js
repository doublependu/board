// Backgammon isn't built yet (Part of ai/plan_0.md's wave): the island with its board. The wave's session replaces this with the
// shared boot (see games/checkers/src/main.js and shared/API.md).
import { stub } from '@board/shared/shell/stub.js';
import { PointsBoard } from '@board/shared/render/boards/points.js';

stub({
  title: 'Backgammon',
  board: (tier) => new PointsBoard({ textureSize: tier.boardTex ?? 1024 })
});
