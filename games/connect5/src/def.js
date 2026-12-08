// Connect 5, as the shared shell and controller see it (the game definition in shared/API.md).
import rules, { SIDE_NAMES, RESULT_TEXT, SIZES, SWAP_PLY, nameOf, pointOf, checkOptions } from './rules.js';
import { explain, explainHint, whyNot } from './explain.js';
import { threatAt } from './shape.js';
import { SKILL } from './skill.js';

export const RULES_HTML = `
<p>Two players take turns placing a stone on an empty point. <b>Black moves first.</b> Stones never move and are never taken.</p>
<ul>
  <li><b>You win</b> with five of your stones in an unbroken line: across, up and down, or diagonally.</li>
  <li><b>Five or more</b> (freestyle, the default): a line of six or more wins too. With <b>exactly five</b> (a setting), only five does.</li>
  <li><b>A draw</b>: the board fills up with no five.</li>
  <li><b>The Swap opening</b> (a setting), because Black's first move is a big advantage: Black places three stones (black, white,
  black). Then White may <b>swap</b>, taking the black stones (the colours change over and Black, now holding the other stones,
  moves next), or play on as White.</li>
</ul>
<p>Points are named Go-style: a letter for the column (A–T, no I) and a number for the row. <b>H8</b> is the centre of 15×15.</p>
<p>A <b>four</b> (four in a line with room for a fifth) must be blocked at once. An <b>open three</b> (three with both ends free) must be
answered too, or it becomes an <b>open four</b>, which can't be stopped.</p>`;

const count = (state) => {
  let x = 0, o = 0;
  for (const ch of state.b) { if (ch === 'X') x++; else if (ch === 'O') o++; }
  return [x, o];
};

export const def = {
  id: 'connect5',
  title: 'Connect 5',
  sideNames: SIDE_NAMES,
  sideColors: ['#2b2b33', '#f2ede2'],
  sideIcons: ['⚫', '⚪'], // the emoji keep their colours: on the dark panels the text glyph ● reads as a white stone
  menuLead: 'Five in a row on a goban, on a floating island. The bot reads threats deep, and adapts to how you play.',
  rulesHtml: RULES_HTML,
  rules,
  interaction: 'place',
  turnCamera: false,
  settings: [
    { key: 'size', label: 'Board', options: SIZES.map((n) => [n, `${n}×${n}`]), choices: SIZES.map((n) => [n, `${n}×${n}`]), default: 15 },
    { key: 'exact', label: 'Winning line', options: [[false, 'Five or more'], [true, 'Exactly five']], choices: [[false, 'Five or more'], [true, 'Exactly five']], default: false },
    { key: 'swap', label: 'Opening', options: [[false, 'Black starts'], [true, 'Swap']], choices: [[false, 'Black starts'], [true, 'Swap']], default: false }
  ],
  options(settings) {
    const r = settings?.rules ?? {};
    return checkOptions({ size: r.size ?? 15, exact: !!r.exact, swap: !!r.swap });
  },
  resultText: RESULT_TEXT,
  describe(move, match) {
    if (move.swap) return 'Swap';
    const st = match?.state;
    if (st && st.swap && !st.swapped && st.ply < SWAP_PLY && st.stone !== st.turn) return `${move.id} (white stone)`;
    return move.id;
  },
  label(match) {
    const st = match.state;
    if (st.swap && !st.swapped && st.ply < SWAP_PLY) return `Swap opening · Black places ${st.stone === 0 ? 'a black' : 'a white'} stone`;
    if (st.swap && !st.swapped && st.ply === SWAP_PLY) return 'Swap opening · White may swap';
    return `Move ${match.ply + 1} · ${SIDE_NAMES[match.turn]} to move`;
  },
  caps(match) {
    const [x, o] = count(match.state);
    const st = match.state;
    const tag = st.swapped ? ' · swapped' : '';
    return [`${x} stone${x === 1 ? '' : 's'}${tag}`, `${o} stone${o === 1 ? '' : 's'}`];
  },
  /** A four on the board (one stone from five) gets a banner, so a learner sees it */
  alert(match, rec) {
    if (rec.swap) return 'Swap!';
    if (rec.at === null || rec.at === undefined || match.over) return null;
    const t = threatAt(match.state, rec.at, rec.colour);
    if (t === 'open4') return 'Open four!';
    if (t === 'double4' || t === 'four3' || t === 'four') return 'Four!';
    return null;
  },
  /** The Swap opening's choice: White takes Black's stones, or places a stone */
  actions(match, ctrl) {
    if (!match.find('swap')) return [];
    // (in a lesson the seats change when Pip asks for a move, after the buttons were set: show it, and submit refuses it out of turn)
    const mine = ctrl.room ? match.turn === ctrl.mySeat : ctrl.mode === 'lesson' || ctrl.seats?.[match.turn] === 'you';
    if (!mine || match.over) return [];
    // not primary: in the HUD, #game-actions .btn's dark background wins over .btn.primary's, and its dark text can't be read (a shared request)
    return [{ label: 'Swap colours', id: 'swap', run: () => ctrl.submit('swap') }];
  },
  explain,
  explainHint,
  whyNot,
  /** A lesson names points Go-style: 'H8' */
  lessonPoint: (name, match) => pointOf(match?.state?.n ?? 15, name),
  roomVersion: 1,
  skill: SKILL, // the adaptive bot's rating table and a new player's start (src/skill.js)
  lessons: () => import('./lessons/index.js')
};

export { nameOf };
export default def;
