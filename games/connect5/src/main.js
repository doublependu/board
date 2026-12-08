// Connect 5: the shared boot with this game's definition, view, bot and island (a goban on a stone terrace, at noon).
import { boot } from '@board/shared/shell/boot.js';
import { BotClient } from '@board/shared/bots/client.js';
import oak from '@board/shared/assets/trees/oak.bin?url';
import apple from '@board/shared/assets/trees/apple.bin?url';
import broadleaf from '@board/shared/assets/trees/broadleaf-b.bin?url';
import def from './def.js';
import { Connect5View, dressGoban } from './view.js';

boot({
  def,
  createView: (stage) => new Connect5View(stage),
  createBot: () => new BotClient({
    spawn: () => (__SINGLE__
      ? import('./bot/worker.js?worker&inline').then((m) => new m.default())
      : new Worker(new URL('./bot/worker.js', import.meta.url), { type: 'module' })),
    local: () => import('./bot/brain.js').then((m) => m.createBrain())
  }),
  room: () => import('@board/shared/net/company.js'),
  env: {
    palette: 'noon',
    banners: [['#2b2b33', '#d9b45a'], ['#f2ede2', '#7a4a24']],
    dress: dressGoban,
    trees: () => import('@board/shared/render/environment/trees.js').then((m) => m.loadTrees([oak, apple, broadleaf]))
  }
});
