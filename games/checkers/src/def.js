// Checkers, as the shared shell and controller see it (the game definition in shared/API.md).
import rules, { SIDE_NAMES, RESULT_TEXT, material, pointOf } from './rules.js';
import { explain, explainHint, whyNot } from './explain.js';
import { SKILL } from './skill.js';

export const RULES_HTML = `
<p>Two players, 12 men each, on the dark squares. <b>Dark moves first.</b> Take turns moving one piece.</p>
<ul>
  <li><b>Men</b> move one square diagonally <b>forward</b>, onto an empty dark square.</li>
  <li><b>Jumping</b>: a man next to an enemy piece, with an empty square behind it, jumps over it and takes it. <b>If you can jump,
  you must</b> (any jump you like), and you keep jumping with the same piece while you can.</li>
  <li><b>Kings</b>: a man that reaches the far row is crowned (another man on top), and its move ends. Kings move and jump one
  square in <b>any</b> diagonal direction.</li>
  <li><b>You win</b> when the other side has no move left: every piece taken, or every piece blocked.</li>
  <li><b>A draw</b>: the same position three times, or 40 moves each with no jump and no man moved.</li>
</ul>
<p>The squares are numbered 1–32, as in checkers books: a move is written <b>11-15</b>, a jump <b>15x22</b>.</p>`;

export const def = {
  id: 'checkers',
  title: 'Checkers',
  sideNames: SIDE_NAMES,
  sideColors: ['#4a2f35', '#f1e2c2'],
  sideIcons: ['⛀', '⛂'],
  menuLead: 'English draughts on a floating island. Jumped men shatter. The bot adapts to how you play.',
  rulesHtml: RULES_HTML,
  rules,
  interaction: 'path',
  turnCamera: true,
  settings: [],
  options: () => ({}),
  resultText: RESULT_TEXT,
  describe: (move) => move.id,
  label(match) {
    const m = material(match.state);
    return `Move ${Math.floor(match.ply / 2) + 1} · ${SIDE_NAMES[match.turn]} to move · ${m.men[0] + m.kings[0]}–${m.men[1] + m.kings[1]}`;
  },
  caps(match) {
    const m = material(match.state);
    const lost = (s) => 12 - m.men[s] - m.kings[s];
    return [0, 1].map((s) => `${m.men[s]} men${m.kings[s] ? ` · ${m.kings[s]} ♛` : ''}${lost(s ^ 1) ? ` · took ${lost(s ^ 1)}` : ''}`);
  },
  explain,
  explainHint,
  whyNot,
  /** A lesson names squares by their numbers, 1–32 */
  lessonPoint: (n) => pointOf(n - 1),
  roomVersion: 1,
  skill: SKILL, // the adaptive bot's rating table and a new player's start (src/skill.js)
  lessons: () => import('./lessons/index.js')
};

export default def;
