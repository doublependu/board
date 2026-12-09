// Backgammon, as the shared shell and controller see it (the game definition in shared/API.md).
import rules, { SIDE_NAMES, RESULT_TEXT, BAR, OFF, DICE, CUBE, describePlay, pipCounts, pointsOf, canDouble, bearOffPlay } from './rules.js';
import { explain, explainHint, whyNot } from './explain.js';
import { createInput } from './input.js';
import { optionsFor, countGame } from './score.js';
import { SKILL } from './skill.js';
import { OPS, opOnly, roomTick, roomRoll, onRoomOp } from './roomdice.js';

export const RULES_HTML = `
<p>Two players, 15 checkers each, race them round the board in opposite directions, into their home board and off. <b>The first to bear
off all 15 wins.</b> White moves from its 24-point down to its 1-point (bottom right); Black the other way.</p>
<ul>
  <li><b>The roll</b>: each turn, roll two dice and move by each number: one checker by both, or two checkers. A <b>double</b> moves
  four times. To start, each player rolls one die: the higher moves first, with those two numbers.</li>
  <li><b>Where you can land</b>: any point not held by two or more of the other side's checkers. Two of yours make a point: safe.</li>
  <li><b>Hits</b>: landing on a single checker of the other side (a <b>blot</b>) sends it to the <b>bar</b>. A checker on the bar
  must come in first, in the other side's home board, before any other checker moves.</li>
  <li><b>You must use both dice</b> if you can (or as many of a double as you can); if only one can be used, the higher one.</li>
  <li><b>Bearing off</b>: once all 15 are in your home board, move them off by the numbers rolled. A higher number may bear off from
  the highest point you hold.</li>
  <li><b>The score</b>: a win is 1 point; a <b>gammon</b> (the loser bore off none) 2; a <b>backgammon</b> (and still has a checker on
  the bar or in the winner's home board) 3.</li>
  <li><b>The doubling cube</b>: before you roll, you may double the stakes. The other side takes (and owns the cube: only they may
  double next) or drops and loses at the stakes before the double. In a match, no doubling in the game after a player gets within one
  point of winning (the Crawford rule).</li>
</ul>
<p>Plays are written from the mover's side: <b>13/8 13/10</b> moves two checkers from the 13-point; <b>bar/22*</b> comes in from the bar
and hits.</p>
<p><b>Playing here</b>: tap the dice's place (or 🎲 Roll) to roll, and the cube to double. Tap a checker to see where it can go, then tap
a ring, or drag it there; tap it twice quickly to move it by the higher die. Steps can be taken back with ↶ Undo step until you press
✓ Confirm (or tap the dice). Once the race is on and all your checkers are home, bearing off goes by itself. Both can be turned off in
Settings. Online, the dice come from both players' devices, so neither can choose them.</p>`;

/** Whose seat may press the game's buttons now: yours against the bot or in a lesson, the side to move with a friend, your seat online */
const mine = (match, ctrl) => (ctrl.room ? match.turn === ctrl.mySeat : ctrl.seats?.[match.turn] === 'you');

const moveName = (move) => {
  if (move.kind === 'play') return describePlay(move.steps.map((s) => [s.from, s.to, s.hit, s.die]));
  if (move.kind === 'roll') return move.dice ? `Roll ${move.dice.join('-')}` : 'Roll';
  return { double: 'Double', take: 'Take', drop: 'Drop' }[move.kind] ?? move.id;
};

const scoreLine = (s, names) => `${names[0]} ${s.pts[0]} – ${s.pts[1]} ${names[1]}`;

export const def = {
  id: 'backgammon',
  title: 'Backgammon',
  sideNames: SIDE_NAMES,
  sideColors: ['#efe4cf', '#3a2a2e'],
  sideIcons: ['⚪', '⚫'],
  menuLead: 'Backgammon on a floating island: tumbling dice, a doubling cube, matches to 3, 5 or 7. The bot adapts to how you play.',
  rulesHtml: RULES_HTML,
  rules,
  interaction: (ctrl) => createInput(ctrl),
  turnCamera: true,
  settings: [
    { key: 'length', label: 'Play', options: [[0, 'Single games (running score)'], [3, 'Match to 3'], [5, 'Match to 5'], [7, 'Match to 7']], default: 0 },
    { key: 'cube', label: 'Doubling cube', options: [[true, 'On'], [false, 'Off']], default: true },
    { key: 'autoRoll', label: 'Roll for me when I can’t double', options: [[false, 'Off'], [true, 'On']], default: false },
    { key: 'confirm', label: 'Confirm each play', options: [[true, 'On: steps can be undone until I confirm'], [false, 'Off: the last step plays']], default: true },
    { key: 'autoBear', label: 'Bear off for me once there’s no contact', options: [[true, 'On'], [false, 'Off']], default: true }
  ],
  /** The match's options: the cube, and the score so far (a match to N, or the running score of single games) */
  options: (settings, ctx) => optionsFor(settings, ctx),
  resultText: RESULT_TEXT,
  describe: (move) => moveName(move),
  label(match) {
    const st = match.state;
    const [a, b] = pipCounts(st);
    const what = st.phase === 'roll' ? 'to roll' : st.phase === 'doubled' ? 'doubled' : 'to move';
    return `Roll ${st.rolls} · ${SIDE_NAMES[match.turn]} ${what} · pips ${a}–${b}`;
  },
  /** The plates' caps: the pip count, and under it the score (the match's, or the running score) and the cube if it's theirs.
   *  Two short lines keep the plate narrow enough for the camera to fit the wide board beside it on a small landscape phone */
  caps(match) {
    const st = match.state;
    const pips = pipCounts(st);
    const o = match.options ?? {};
    // the options hold the score before this game: once it's over, the winner's plate counts it too, as the result does
    const r = match.result;
    const won = (s) => (r && r.winner === s && (o.match || o.tally) ? pointsOf(st, r) : 0);
    const sc = o.match ? (s) => `${Math.min(o.match.to, o.match.score[s] + won(s))}/${o.match.to}`
      : o.tally ? (s) => `${o.tally[s] + won(s)} pts` : () => '';
    const cube = (s) => (st.owner === s && st.cube > 1 ? `cube ${st.cube}` : '');
    return [0, 1].map((s) => {
      const under = [sc(s), cube(s)].filter(Boolean).join(' · ');
      return under ? `${pips[s]} pips\n${under}` : `${pips[s]} pips`;
    });
  },
  /** A banner after a move: no move for that roll, a double, a take, a hit */
  alert(match, rec) {
    if (rec.kind === 'roll' && rec.blocked) return `${SIDE_NAMES[rec.side]} rolled ${rec.dice.join('-')}: no move`;
    if (rec.kind === 'double') return `${SIDE_NAMES[rec.side]} doubles to ${rec.value}`;
    if (rec.kind === 'take') return `${SIDE_NAMES[rec.side]} takes: the cube is on ${rec.value}`;
    if (rec.kind === 'play' && !match.over && rec.steps.some((s) => s.hit)) return rec.steps.filter((s) => s.hit).length > 1 ? 'Two hit!' : 'Hit!';
    return null;
  },
  /** Roll and Double before the roll; Take and Drop when doubled; Undo step while a play is being made */
  actions(match, ctrl) {
    if (match.over || !mine(match, ctrl)) return [];
    const st = match.state;
    if (st.phase === 'roll') {
      const out = [];
      // online, a roll is the room's dice op (src/roomdice.js): this seat's link goes in
      out.push({ id: 'roll', label: '🎲 Roll', primary: true, run: () => (ctrl.room ? roomRoll(ctrl) : ctrl.submit('roll')) });
      if (canDouble(st)) out.push({ id: 'double', label: `Double to ${st.cube * 2}`, run: () => ctrl.submit('double') });
      return out;
    }
    if (st.phase === 'doubled') {
      return [
        { id: 'take', label: `✔ Take (cube to ${st.cube * 2})`, primary: true, run: () => ctrl.submit('take') },
        { id: 'drop', label: `✖ Drop (lose ${st.cube})`, run: () => ctrl.submit('drop') }
      ];
    }
    if (st.phase === 'move' && ctrl.input?.ready) {
      return [
        { id: 'confirm', label: '✓ Confirm', primary: true, run: () => ctrl.input.confirm() },
        { id: 'undo-step', label: '↶ Undo step', run: () => ctrl.input.undoStep() }
      ];
    }
    if (st.phase === 'move' && ctrl.input?.made?.length) return [{ id: 'undo-step', label: '↶ Undo step', run: () => ctrl.input.undoStep() }];
    return [];
  },
  /** Played without asking: the only legal play; the bot's roll when it can't double; yours too if you ask for it; your bearing off
   *  once there's no contact (the autoBear setting, on unless turned off) */
  auto(match, ctrl) {
    if (ctrl.lesson || ctrl.mode === 'lesson') return null;
    const st = match.state;
    const legal = match.legal();
    if (st.phase === 'move' && legal.length === 1) return legal[0].id;
    if (st.phase === 'move' && ctrl.seats?.[match.turn] === 'you' && ctrl.settings?.rules?.autoBear !== false) {
      const id = bearOffPlay(st);
      const m = id && match.find(id);
      if (m) return m.id;
    }
    if (st.phase === 'roll' && legal.length === 1 && legal[0].id === 'roll') {
      const seat = ctrl.seats?.[match.turn];
      if (seat === 'bot' || (seat === 'you' && ctrl.settings?.rules?.autoRoll)) return 'roll';
    }
    return null;
  },
  /** The points the game was worth, and the score after it (counted once a game) */
  resultExtra(ctrl) {
    if (ctrl.room || (ctrl.mode !== 'bot' && ctrl.mode !== 'local')) return null;
    const m = ctrl.match;
    const r = m.result;
    if (!r || r.winner === null || r.winner === undefined) return null;
    const pts = pointsOf(m.state, r);
    const s = countGame(ctrl.mode, ctrl.humanSide, m, pts);
    const names = ctrl.mode === 'bot' ? ['You', 'Bot'] : [SIDE_NAMES[0], SIDE_NAMES[1]];
    const worth = `${pts} point${pts === 1 ? '' : 's'}${r.reason === 'gammon' || r.reason === 'backgammon' ? ` (a ${r.reason})` : ''}`;
    if (s.won !== null && s.won !== undefined) {
      const who = ctrl.mode === 'bot' ? (s.won === 0 ? 'You win' : 'The bot wins') : `${names[s.won]} wins`;
      return { text: `${worth}. ${who} the match to ${s.length}, ${Math.max(...s.pts)}–${Math.min(...s.pts)}! The next game starts a new match.`, actions: [] };
    }
    if (s.length) return { text: `${worth}. Match to ${s.length}: ${scoreLine(s, names)}.`, actions: [] };
    return { text: `${worth}. Running score: ${scoreLine(s, names)}.`, actions: [] };
  },
  explain,
  explainHint,
  whyNot,
  /** A lesson names points as White counts them (1–24), or 'bar', 'off', 'dice', 'cube' */
  lessonPoint(name) {
    if (typeof name === 'number') return name - 1;
    return { bar: BAR[0], off: OFF[0], dice: DICE, cube: CUBE }[name] ?? null;
  },
  roomVersion: 1,
  draws: false,
  // online: single games with the cube, and dice from both players' hash chains (src/roomdice.js)
  checkOptions: (o) => ({ cube: o?.cube !== false, chain: true, match: null }),
  ops: OPS,
  opOnly,
  roomRoll,
  roomTick,
  onRoomOp,
  skill: SKILL, // the adaptive bot's rating table and a new player's start (src/skill.js)
  lessons: () => import('./lessons/index.js')
};

export default def;
