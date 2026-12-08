// Checkers: the shared boot with this game's definition, view, bot and island.
import { boot } from '@board/shared/shell/boot.js';
import { BotClient } from '@board/shared/bots/client.js';
import oak from '@board/shared/assets/trees/oak.bin?url';
import apple from '@board/shared/assets/trees/apple.bin?url';
import broadleaf from '@board/shared/assets/trees/broadleaf-a.bin?url';
import def from './def.js';
import { CheckersView } from './view.js';

boot({
  def,
  createView: (stage) => new CheckersView(stage),
  createBot: () => new BotClient({
    spawn: () => (__SINGLE__
      ? import('./bot/worker.js?worker&inline').then((m) => new m.default())
      : new Worker(new URL('./bot/worker.js', import.meta.url), { type: 'module' })),
    local: () => import('./bot/brain.js').then((m) => m.createBrain())
  }),
  room: () => import('@board/shared/net/company.js'),
  env: {
    palette: 'dusk',
    banners: [['#4a2f35', '#e8b65a'], ['#f1e2c2', '#b5523a']],
    trees: () => import('@board/shared/render/environment/trees.js').then((m) => m.loadTrees([oak, apple, broadleaf]))
  }
});
