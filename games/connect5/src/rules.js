// Connect 5 (gomoku, 五子棋), as pure functions over plain state (the rules interface in shared/API.md).
//
// Freestyle by default: Black and White take turns placing a stone on an empty intersection, Black first, and five or more in a row
// (across, down or diagonally) wins. A full board is a draw. The options (Decision 4 in ai/plan_0.md):
//   size   9, 13, 15 (the default) or 19
//   exact  "exactly five": a line of six or more (an overline) doesn't win, for either colour
//   swap   the Swap opening: Black places the first three stones (black, white, black); White then either places the fourth stone,
//          as White, or swaps. In the classic rule the players change colours; here colours stay with the players and the stones
//          change instead (the two black stones turn white and the white one black, and Black moves next), which is the same game:
//          freestyle treats both colours alike, so only who owns which stones and who moves next matter.
//   setup  a lesson's position: { black: ['H8', …], white: […], turn: 0 | 1 }
//
// Points are the shared line board's: row * n + col, row 0 nearest Black (side 0), col 0 at Black's left. A point's name is Go's:
// a column letter A–T without I, and the row number from 1, so the centre of 15×15 is H8, as in gomoku books.
//
// State: { n, b: string of n*n ('.' empty, 'X' black, 'O' white), turn: the seat to move, stone: the colour of the next stone,
//          ply, stones, last: the last stone's point (-1), win: null | { colour, line: [points] }, exact, swap (the Swap opening is
//          on), swapped }
// Moves: { id: 'H8', at: point } and, in the Swap opening at ply 3, { id: 'swap', swap: true }
export const SIZES = [9, 13, 15, 19];
export const SIDE_NAMES = ['Black', 'White'];
export const LETTERS = 'ABCDEFGHJKLMNOPQRST';
export const CH = ['X', 'O'];
export const SWAP_PLY = 3;
export const DIRS = [[1, 0], [0, 1], [1, 1], [1, -1]]; // across, up, the rising diagonal, the falling one

export const colOf = (n, p) => p % n;
export const rowOf = (n, p) => Math.floor(p / n);
export const nameOf = (n, p) => `${LETTERS[p % n]}${Math.floor(p / n) + 1}`;

/** A point from its name ('H8'), or -1 */
export function pointOf(n, name) {
  const m = /^([A-HJ-T])(\d{1,2})$/.exec(String(name).toUpperCase());
  if (!m) return -1;
  const x = LETTERS.indexOf(m[1]), y = Number(m[2]) - 1;
  return x >= 0 && x < n && y >= 0 && y < n ? y * n + x : -1;
}

/** The stone on a point: 0 black, 1 white, -1 empty */
export const at = (state, p) => (state.b[p] === 'X' ? 0 : state.b[p] === 'O' ? 1 : -1);

/** Throws on options a table or a save shouldn't take */
export function checkOptions(o = {}) {
  const size = o.size ?? 15;
  if (!SIZES.includes(size)) throw new Error(`board size ${size}: ${SIZES.join(', ')}`);
  return { size, exact: !!o.exact, swap: !!o.swap };
}

/** The empty board, or a lesson's position */
export function create(options = {}, seed = 1) {
  const { size: n, exact, swap } = checkOptions(options);
  const cells = new Array(n * n).fill('.');
  let turn = 0, stones = 0;
  const setup = options.setup;
  if (setup) {
    for (const [c, list] of [[0, setup.black], [1, setup.white]]) {
      for (const name of list ?? []) {
        const p = pointOf(n, name);
        if (p < 0 || cells[p] !== '.') throw new Error(`setup: bad or doubled point ${name}`);
        cells[p] = CH[c];
        stones++;
      }
    }
    turn = setup.turn ?? 0;
  }
  return {
    n, b: cells.join(''), turn, stone: turn, ply: 0, stones, last: -1, win: null, exact, swap: swap && !setup, swapped: false, seed
  };
}

export const turn = (state) => state.turn;

/** The stones in a row through p of colour c, along d: [points], from one end to the other */
export function runThrough(b, n, p, c, [dx, dy]) {
  const ch = CH[c], x0 = p % n, y0 = Math.floor(p / n);
  const line = [p];
  for (const s of [1, -1]) {
    let x = x0 + dx * s, y = y0 + dy * s;
    while (x >= 0 && y >= 0 && x < n && y < n && b[y * n + x] === ch) {
      if (s > 0) line.push(y * n + x); else line.unshift(y * n + x);
      x += dx * s; y += dy * s;
    }
  }
  return line;
}

/** The winning line a stone of colour c on p makes (p already on the board), or null */
export function fiveThrough(b, n, p, c, exact) {
  for (const d of DIRS) {
    const line = runThrough(b, n, p, c, d);
    if (exact ? line.length === 5 : line.length >= 5) return line;
  }
  return null;
}

export function legal(state) {
  if (state.win || state.stones >= state.n * state.n) return [];
  const out = [];
  const { n, b } = state;
  for (let p = 0; p < n * n; p++) if (b[p] === '.') out.push({ id: nameOf(n, p), at: p });
  if (state.swap && !state.swapped && state.ply === SWAP_PLY) out.push({ id: 'swap', swap: true });
  return out;
}

/** Who moves after a stone at ply `ply`, and with which colour */
function nextTurn(state) {
  if (state.swap && state.ply < 2) return { turn: 0, stone: state.ply === 0 ? 1 : 0 }; // Black places black, white, black
  const t = state.turn ^ 1;
  return { turn: t, stone: t };
}

export function play(state, move) {
  const { n } = state;
  if (move.swap) {
    // the stones change colour; Black (who now has one stone) moves next
    const b = state.b.replace(/[XO]/g, (ch) => (ch === 'X' ? 'O' : 'X'));
    const changes = [];
    for (let p = 0; p < n * n; p++) if (b[p] !== '.') changes.push({ point: p, piece: { side: b[p] === 'X' ? 0 : 1 } });
    const next = { ...state, b, turn: 0, stone: 0, ply: state.ply + 1, swapped: true };
    return { state: next, rec: { change: { changes }, swap: true, at: null, colour: null, win: null } };
  }
  const p = move.at, c = state.stone;
  const b = state.b.slice(0, p) + CH[c] + state.b.slice(p + 1);
  const line = fiveThrough(b, n, p, c, state.exact);
  const { turn: t, stone } = nextTurn(state);
  const next = { ...state, b, turn: t, stone, ply: state.ply + 1, stones: state.stones + 1, last: p, win: line ? { colour: c, line } : null };
  return { state: next, rec: { change: { adds: [{ point: p, piece: { side: c } }] }, at: p, colour: c, win: line, swap: false } };
}

export function result(state) {
  if (state.win) return { winner: state.win.colour, reason: 'five', line: state.win.line };
  if (state.stones >= state.n * state.n) return { winner: null, reason: 'full' };
  return null;
}

/** Every stone, for the view: [{ point, piece: { side } }] */
export function pieces(state) {
  const out = [];
  for (let p = 0; p < state.b.length; p++) if (state.b[p] !== '.') out.push({ point: p, piece: { side: state.b[p] === 'X' ? 0 : 1 } });
  return out;
}

export const RESULT_TEXT = { five: 'five in a row', full: 'the board is full', resign: 'by resignation', agreed: 'agreed' };

export const rules = { create, turn, legal, play, result, pieces };
export default rules;
