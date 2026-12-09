// Xiangqi, as the shared shell and controller see it (the game definition in shared/API.md).
import rules, { SIDE_NAMES, RESULT_TEXT, NAMES, describe, material, pointOf } from './rules.js';
import { explain, explainHint, whyNot, whyNotMove, alert } from './explain.js';
import { SKILL } from './skill.js';

export const RULES_HTML = `
<p>Two armies of 16 on a board of 9 × 10 lines. Pieces stand on the <b>points</b> where lines cross, not in the squares. <b>Red
moves first.</b> Take turns moving one piece; land on an enemy piece to take it.</p>
<ul>
  <li><b>General</b> (帥/將): one point straight, and never out of its <b>palace</b> (the 3 × 3 box with the diagonals).</li>
  <li><b>Advisors</b> (仕/士): one point diagonally, along the palace's diagonals.</li>
  <li><b>Elephants</b> (相/象): exactly two points diagonally, never across the <b>river</b> (the gap in the middle), and not if the
  point between (its <b>eye</b>) is taken.</li>
  <li><b>Horses</b> (傌/馬): one point straight, then one diagonally outward. If the point next to it in that direction (its
  <b>leg</b>) is taken, it can't go that way.</li>
  <li><b>Chariots</b> (俥/車): any distance straight, like a rook.</li>
  <li><b>Cannons</b> (炮/砲): move like a chariot, but to <b>take</b> they jump over exactly one piece (the <b>screen</b>).</li>
  <li><b>Soldiers</b> (兵/卒): one point forward; across the river, sideways too. Never backward.</li>
  <li><b>The flying general</b>: the two generals may never face each other on the same file with nothing between.</li>
  <li><b>You win</b> by checkmate, or when the other side has <b>no legal move</b> at all (in xiangqi that loses too).</li>
  <li><b>Repetition</b>: if the same position comes round a third time, a side that got there by checking with every move loses;
  if neither did, a side that kept chasing the same unprotected piece loses; otherwise it's a draw. You're warned the second
  time.</li>
  <li><b>A draw</b> also after 60 moves each with no capture, or when neither side has a piece left that can attack.</li>
</ul>
<p>Points are named by file a–i (from Red's left) and rank 0–9 (from Red's side): Red's central cannon opening is <b>h2–e2</b>.
The <b>Pieces</b> setting shows Western symbols instead: a letter (K, A, E, H, R, C, P) with a little diagram of how the piece
moves round it. <b>Both</b> keeps the characters and draws the diagram round them.</p>`;

export const def = {
  id: 'xiangqi',
  title: 'Xiangqi',
  sideNames: SIDE_NAMES,
  sideColors: ['#b01e28', '#1d1916'],
  sideIcons: ['帥', '將'],
  menuLead: 'Chinese chess in a pavilion on a floating island, with lanterns. Pieces shatter when taken. The bot adapts to how you play.',
  rulesHtml: RULES_HTML,
  rules,
  interaction: 'path',
  turnCamera: true,
  settings: [
    { key: 'labels', label: 'Pieces', options: [['chinese', 'Chinese characters'], ['western', 'Western symbols'], ['both', 'Characters and moves']], default: 'chinese' }
  ],
  options: () => ({}),
  resultText: RESULT_TEXT,
  describe: (move) => describe(move),
  label(match) {
    return `Move ${Math.floor(match.ply / 2) + 1} · ${SIDE_NAMES[match.turn]} to move${match.state.check ? ' · check' : ''}`;
  },
  /** The plates' caps: what each side has taken, by the pieces' characters */
  caps(match) {
    const m = material(match.state);
    const FULL = [0, 1, 2, 2, 2, 2, 2, 5];
    const CH = [['', '帥', '仕', '相', '傌', '俥', '炮', '兵'], ['', '將', '士', '象', '馬', '車', '砲', '卒']];
    return [0, 1].map((s) => {
      const o = s ^ 1;
      let out = '';
      for (const t of [5, 6, 4, 3, 2, 7]) { const lost = FULL[t] - m[o][t]; if (lost > 0) out += CH[o][t].repeat(lost); }
      return out ? `took ${out}` : '';
    });
  },
  explain,
  explainHint,
  whyNot,
  whyNotMove,
  alert,
  /** A lesson names points as 'e0' (file a–i, rank 0–9 from Red's side) */
  lessonPoint: (name) => pointOf(name),
  roomVersion: 1,
  skill: SKILL, // the adaptive bot's rating table and a new player's start (src/skill.js)
  lessons: () => import('./lessons/index.js'),
  pieceName: (type) => NAMES[type]
};

export default def;
