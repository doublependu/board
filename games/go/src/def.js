// Go, as the shared shell and controller see it (the game definition in shared/API.md).
import rules, { SIDE_NAMES, SIZES, RESULT_TEXT, normalize, scoreOf, defaultKomi } from './rules.js';
import { parsePoint, estimateDead, handicapPoints } from './board.js';
import { explain, explainHint, whyNot } from './explain.js';
import { SKILL } from './skill.js';
import { live } from './live.js';

export const RULES_HTML = `
<p>Two players take turns placing a stone on an empty point, where the lines cross. <b>Black moves first.</b> Stones never move.</p>
<ul>
  <li><b>Liberties</b>: the empty points next to a stone (up, down, left, right). Stones of one colour side by side share them.</li>
  <li><b>Capture</b>: when you fill a group's last liberty, it's taken off the board. A group with one liberty left is in <b>atari</b>.</li>
  <li><b>No suicide</b>: you can't play where your stone would have no liberties, unless it captures.</li>
  <li><b>Ko</b>: you can't retake a single stone at once if it would repeat the position: play elsewhere first. No move may
  repeat an earlier position (positional superko).</li>
  <li><b>The end</b>: when you think there's nothing left to gain, <b>pass</b>. Two passes in a row end the game. Then dead stones
  are marked (tap a group to toggle it), and both press <b>Done</b>, or <b>Play on</b> to settle it on the board.</li>
  <li><b>The count</b> (Chinese area scoring): your stones on the board plus the empty points only you surround. White gets
  <b>komi</b> for moving second: 7.5 points on 9×9 and up, 9 on 7×7 (a draw is possible there).</li>
  <li><b>Capture Go</b> (the default on 5×5, a mode on any board): the first to capture wins (or the first to take 3 or 5).</li>
  <li><b>Handicap</b>: the weaker player takes Black, with 2 to 9 stones on the star points; White then moves first, and komi is 0.5.</li>
</ul>
<p>Points are named by a letter for the column (A–T, no I) and a number for the row, from Black's side: <b>E5</b> is the centre of 9×9.</p>`;

const pts = (x) => `${x}`;

/** Whose seat may press the game's buttons now: yours against the bot or in a lesson, the side to move with a friend, your seat online */
const mine = (match, ctrl) => (ctrl.room ? match.turn === ctrl.mySeat : ctrl.seats?.[match.turn] === 'you');

/** The count as it stands: the marking after two passes, the rules' estimate while playing */
function countOf(state) {
  const dead = state.phase === 'play' ? estimateDead(state.b, state.n, state.turn + 1) : state.dead;
  return scoreOf(state, dead);
}
let cached = { key: null, count: null };
const countCached = (state) => {
  const key = `${state.key}`;
  if (cached.key !== key) cached = { key, count: countOf(state) };
  return cached.count;
};

const HANDICAP_MAX = { 7: 4, 9: 5, 13: 9, 19: 9 };

export const def = {
  id: 'go',
  title: 'Go',
  chinese: '围棋',
  sideNames: SIDE_NAMES,
  sideColors: ['#2b2b33', '#f2ede2'],
  sideIcons: ['⚫', '⚪'], // the emoji keep their colours on the dark panels
  menuLead: 'Go on a floating island, 5×5 to 19×19. Captured groups crumble to pebbles. The bot adapts to how you play.',
  rulesHtml: RULES_HTML,
  rules,
  interaction: 'place',
  turnCamera: false,
  settings: [
    { key: 'size', label: 'Board', options: SIZES.map((n) => [n, `${n}×${n}`]), default: 9 },
    { key: 'mode', label: 'Game', options: [['auto', 'Go (Capture Go on 5×5)'], ['go', 'Go'], ['capture', 'Capture Go']], default: 'auto' },
    { key: 'target', label: 'Capture Go wins at', options: [[1, 'First capture'], [3, '3 stones'], [5, '5 stones']], default: 1 },
    { key: 'komi', label: 'Komi', options: [['auto', 'By size'], [0.5, '0.5'], [5.5, '5.5'], [6.5, '6.5'], [7.5, '7.5']], default: 'auto' },
    { key: 'handicap', label: 'Handicap (Black’s stones)', options: [[0, 'None'], [2, '2'], [3, '3'], [4, '4'], [5, '5'], [6, '6'], [9, '9']], default: 0 },
    { key: 'estimate', label: 'Score estimate while playing', options: [[false, 'Off'], [true, 'On']], default: false }
  ],
  options(settings) {
    const r = settings?.rules ?? {};
    const size = SIZES.includes(Number(r.size)) ? Number(r.size) : 9;
    const o = { size, target: Number(r.target) || 1 };
    if (r.mode === 'go' || r.mode === 'capture') o.mode = r.mode;
    if (r.komi !== undefined && r.komi !== 'auto') o.komi = Number(r.komi);
    if (r.handicap) o.handicap = Math.min(Number(r.handicap), HANDICAP_MAX[size] ?? 0);
    return o;
  },
  resultText: RESULT_TEXT,
  describe(move) {
    if (move.id === 'pass') return 'Pass';
    if (move.id === 'done') return 'Done';
    if (move.id === 'resume') return 'Play on';
    if (move.mark) return `Mark ${move.id.slice(5)}`;
    return move.id;
  },
  label(match) {
    const st = match.state;
    const what = st.mode === 'capture' ? `Capture Go ${st.n}×${st.n}` : `${st.n}×${st.n}`;
    if (st.phase === 'mark') return `${what} · counting · ${SIDE_NAMES[match.turn]} to mark`;
    return `${what} · move ${match.ply + 1} · ${SIDE_NAMES[match.turn]} to move`;
  },
  caps(match) {
    const st = match.state;
    if (st.mode === 'capture') {
      const goal = st.target > 1 ? ` of ${st.target}` : '';
      return [0, 1].map((s) => `took ${st.caps[s]}${goal}`);
    }
    const took = (s) => (st.caps[s] ? ` · took ${st.caps[s]}` : '');
    if (st.phase !== 'play' || live.estimate) {
      const c = countCached(st);
      const est = st.phase === 'play' ? '≈' : '';
      return [`${est}${pts(c.black)} points${took(0)}`, `${est}${pts(c.white)} + ${c.komi} komi${took(1)}`];
    }
    return [`${took(0).slice(3) || 'no captures'}`, `${st.komi} komi${took(1)}`];
  },
  /** A banner after a move: atari, a pass, the count starting */
  alert(match, rec) {
    const st = match.state;
    if (rec.pass) return st.phase === 'mark' ? 'Both passed: the count' : `${SIDE_NAMES[rec.side]} passes`;
    if (rec.resume) return 'Play on';
    if (match.over) return null;
    if (rec.atari?.length && st.mode === 'go') return 'Atari!';
    if (rec.atari?.length) return 'Atari: capture next!';
    return null;
  },
  /** Pass, and in the count: Done or Play on */
  actions(match, ctrl) {
    if (match.over || !mine(match, ctrl)) return [];
    if (match.state.phase === 'mark') {
      return [
        { id: 'done', label: '✔ Done: count', primary: true, run: () => ctrl.submit('done') },
        { id: 'resume', label: '▶ Play on', run: () => ctrl.submit('resume') }
      ];
    }
    return [{ id: 'pass', label: 'Pass', run: () => ctrl.submit('pass') }];
  },
  /** The title menu's Capture Go: 5×5, the first capture wins */
  menuItems: [{
    id: 'capture', label: '⚡ Capture Go (5×5)',
    run(ctrl, ui) {
      ui.showSidePicker({
        title: 'Capture Go', lead: 'The first to capture a stone wins. Black moves first.',
        onSide: (side) => ctrl.newGame({ mode: 'bot', side, variant: { name: 'capture', options: { size: 5, mode: 'capture', target: 1 } } })
      });
    }
  }],
  /** After two lost games in a row against the adaptive bot: a handicap game, if you want one */
  resultExtra(ctrl, { score }) {
    if (ctrl.mode !== 'bot' || ctrl.settings.difficulty !== 'auto' || ctrl.practiceLevel || score !== 0) return null;
    const st = ctrl.match.state;
    const h = ctrl.player.history ?? [];
    if (st.mode !== 'go' || st.n < 7 || h.length < 2 || h.slice(-2).some((x) => x.score !== 0)) return null;
    const max = HANDICAP_MAX[st.n] ?? 0;
    const stones = Math.min(max, st.handicap ? st.handicap + 1 : 2);
    if (stones < 2 || (st.handicap && stones === st.handicap)) return null;
    const options = { ...ctrl.match.options, size: st.n, mode: 'go', handicap: stones };
    delete options.setup;
    delete options.komi;
    return {
      text: `Two in a row to the bot. Try a handicap? You take Black, with ${stones} stones on the star points to start.`,
      actions: [{ id: 'handicap', label: `⚫ Play with ${stones} stones`, primary: false, run: () => ctrl.newGame({ mode: 'bot', side: 0, variant: { name: 'handicap', options } }) }]
    };
  },
  explain,
  explainHint,
  whyNot,
  /** A lesson names points Go-style: 'E5' */
  lessonPoint: (name, match) => (typeof name === 'number' ? name : parsePoint(name, match?.state?.n ?? 9)),
  roomVersion: 1,
  skill: SKILL, // the adaptive bot's rating table and a new player's start (src/skill.js)
  lessons: () => import('./lessons/index.js')
};

export { normalize, defaultKomi, handicapPoints };
export default def;
