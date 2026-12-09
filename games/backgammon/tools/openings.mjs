// The bot's opening plays against the standard ones (every opening roll, White to play), at 1 ply and at the top level
import { best } from '@board/shared/bots/expectimax.js';
import { create } from '../src/rules.js';
import { botPos, gameFor } from '../src/bot/brain.js';

const BOOK = {
  21: ['13/11 6/5', '24/23 13/11'], 31: ['8/5 6/5'], 41: ['24/23 13/9', '13/9 6/5'], 51: ['13/8 6/5', '24/23 13/8'], 61: ['13/7 8/7'],
  32: ['24/21 13/11', '13/10 13/11'], 42: ['8/4 6/4'], 52: ['13/8 13/11'], 62: ['24/18 13/11'], 43: ['24/20 13/10', '13/9 13/10', '24/21 13/9'],
  53: ['8/3 6/3'], 63: ['24/18 13/10'], 54: ['24/20 13/8', '13/8 13/9'], 64: ['24/18 13/9', '8/2 6/2', '24/18 18/14'], 65: ['24/18 18/13']
};
const game = gameFor('full');
const same = (a, b) => a.split(' ').sort().join(' ') === b.split(' ').sort().join(' ');
const inBook = (id, want) => want.some((w) => same(w, id));
let ok1 = 0, ok2 = 0, n = 0;
for (const [k, want] of Object.entries(BOOK)) {
  const a = Math.floor(k / 10), b = k % 10;
  const pos = botPos(create({ setup: { turn: 0, dice: [a, b] } }));
  const one = best(game, pos, [a, b], 0, { plies: 1 });
  const two = best(game, pos, [a, b], 0, { plies: 2, filter: 8 });
  n++;
  if (inBook(one.id, want)) ok1++;
  if (inBook(two.id, want)) ok2++;
  console.log(`${a}-${b}: 1-ply ${one.id.padEnd(14)} ${inBook(one.id, want) ? 'ok' : '  '}  2-ply ${two.id.padEnd(14)} ${inBook(two.id, want) ? 'ok' : '  '}  (book ${want.join(' | ')})`);
}
console.log(`1 ply: ${ok1}/${n}, 2 plies: ${ok2}/${n}`);
