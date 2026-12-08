// Checkers lessons: four tracks for the lesson engine (shared/src/tutorial/engine.js). Squares are the standard numbers 1–32.
// You play Dark: Dark starts on 1–12 and moves toward 32; Light starts on 21–32 and moves toward 1.
//
// Every position and move here is played through the rules by tests/lessons.test.mjs. The endgames follow Richard Pask,
// "Complete Checkers: Insights": First Position (Lesson 23), Second Position (Lessons 24 and 116) and the king-row
// breakthrough (Diagram 95). They are turned around the board (square n becomes 33 - n) so that you play Dark.

const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
const START = { dark: range(1, 12), light: range(21, 32), turn: 0 };

/** Board points for square numbers */
const sq = (L, ...ns) => ns.map((n) => L.point(n));
/** Arrows between squares: arrows(L, [11, 15], [15, 18]) */
function arrows(L, ...pairs) { for (const [a, b] of pairs) L.arrow(L.point(a), L.point(b)); }
/** Glow some squares and draw arrows, after clearing the old marks */
function mark(L, glow, ...pairs) { L.unmark(); L.glow(sq(L, ...glow)); arrows(L, ...pairs); }

// ---------------------------------------------------------------- Basic moves

const bSetup = {
  id: 'b-setup', title: 'The board and setup',
  run: async (L) => {
    await L.setup(START);
    await L.say(['Hi, I’m Pip! Let’s learn checkers.', 'The game is played only on the 32 dark squares. Books number them 1 to 32, so every move has a name.']);
    mark(L, range(1, 12));
    await L.say('You play <b>Dark</b>. Your 12 men start on squares 1 to 12, the three rows nearest you.');
    mark(L, range(21, 32));
    await L.say('Light’s 12 men start on 21 to 32, at the far side. The two middle rows start empty.');
    mark(L, [11, 15], [11, 15]);
    await L.say('Dark always moves first. A favourite first move is <b>11-15</b>: the man on 11 steps to 15, toward the middle.');
    await L.ask({ moves: ['11-15'], say: 'Move your man from 11 to 15.', wrong: 'Try the glowing man: from 11 to 15.' });
    L.unmark();
    await L.bot('23-19');
    await L.say('Light answered <b>23-19</b>. You take turns, one move each. That’s all there is to the board!');
  }
};

const bMoving = {
  id: 'b-moving', title: 'Moving men',
  run: async (L) => {
    await L.setup({ dark: [10, 13], light: [27, 32], turn: 0 });
    mark(L, [10], [10, 14], [10, 15]);
    await L.say(['Men move <b>one square diagonally forward</b>, onto an empty dark square.', 'Forward for you means toward Light, to bigger numbers.']);
    await L.ask({ moves: ['10-14', '10-15'], say: 'Move the man on 10 one square forward.', wrong: 'Move the glowing man on 10, one square diagonally forward.' });
    L.unmark();
    await L.bot('27-23');
    mark(L, [13], [13, 17]);
    await L.say('A man never moves backward. And a man on the side of the board has only one square to go to.');
    await L.ask({ moves: ['13-17'], say: 'Move the man on 13. It has just one square: 17.', wrong: 'Move the man on the side, from 13 to 17.' });
    L.unmark();
    await L.bot('32-28');
    await L.say('Now make any move you like. A square that’s already taken is off limits.');
    await L.ask({ any: true, say: 'Your move: any man, one square forward.' });
  }
};

const bJumping = {
  id: 'b-jumping', title: 'Jumping, and why you must',
  run: async (L) => {
    await L.setup({ dark: [9, 14], light: [18, 27, 32], turn: 0 });
    mark(L, [14, 18], [14, 23]);
    await L.say(['When an enemy piece is right in front of yours, diagonally, and the square behind it is empty, you can <b>jump</b> over it.', 'The piece you jump is taken off the board.']);
    await L.say('And here’s the big rule: <b>if you can jump, you must</b>. So your man on 9 can’t move now.');
    await L.ask({ moves: ['14x23'], say: 'Jump from 14 over 18, to 23.', wrong: 'You have a jump, so you must take it: 14 over 18.' });
    mark(L, [27, 23], [27, 18]);
    await L.bot('27x18');
    L.unmark();
    await L.say('Light had to jump back, by the same rule. One for one: that’s a <b>trade</b>. Your opponent can force you to jump too, so always look a move ahead.');
    await L.quiz('You can jump, but you’d rather make another move. Can you?', ['Yes, jumping is up to me', 'No: if I can jump, I must'], 1,
      ['Not in checkers! A jump is never optional: if you can take, you must.']);
  }
};

const bMulti = {
  id: 'b-multi', title: 'Multi-jumps',
  run: async (L) => {
    await L.setup({ dark: [9], light: [14, 23, 30], turn: 0 });
    mark(L, [9, 14, 23], [9, 18], [18, 27]);
    await L.say('After a jump, if the same man can jump again, it keeps going in the same move. That’s a <b>multi-jump</b>, and you must finish it.');
    await L.ask({ moves: ['9x18x27'], say: 'Jump 14 and then 23: from 9 to 18 to 27.', wrong: 'Keep jumping with the man on 9: over 14 to 18, then over 23 to 27.' });
    L.unmark();
    await L.bot('30-26');
    await L.setup({ dark: [10], light: [14, 15, 23], turn: 0 });
    mark(L, [10, 14, 15, 23], [10, 17], [10, 19], [19, 26]);
    await L.say('Here you have two jumps to choose from. You may take either one, even the shorter. But why take one man when you can take two?');
    await L.ask({ moves: ['10x19x26'], say: 'Pick the jump that takes two men.', wrong: 'That jump is allowed, but it takes only one man. Go over 15 instead, then keep going.' });
    L.unmark();
    await L.say('Two men in one move!');
  }
};

const bKings = {
  id: 'b-kings', title: 'Kings, and how the game ends',
  run: async (L) => {
    await L.setup({ dark: [27], light: [12], turn: 0 });
    mark(L, [27, 31, 32], [27, 31], [27, 32]);
    await L.say('When a man reaches the far row (29 to 32 for you) it’s <b>crowned</b>: it becomes a king, and its move ends there.');
    await L.ask({ moves: ['27-31', '27-32'], say: 'Move your man onto the last row.', wrong: 'Move the man on 27 onto the last row.' });
    L.unmark();
    await L.bot('12-8');
    await L.say('A king moves one square diagonally in <b>any</b> direction, forward or backward.');
    await L.ask({ any: true, say: 'Move your king. Backward is fine now!' });
    await L.bot('8-3');
    await L.setup({ dark: [18], light: [6, 14], kings: [18], turn: 0 });
    mark(L, [18, 14, 6], [18, 9], [9, 2]);
    await L.say('Kings jump in any direction too, and can chain jumps. Take both of Light’s men!');
    await L.ask({ moves: ['18x9x2'], say: 'Jump with your king: over 14, then over 6.', wrong: 'Jump with the king: over 14 to 9, then over 6 to 2.' });
    L.unmark();
    L.check((m) => m.result?.winner === 0);
    await L.say(['Light has no pieces left: <b>you win!</b>', 'You also win when your opponent can’t move at all, because every piece is blocked. And if neither side can make progress, it’s a draw.']);
  }
};

// ---------------------------------------------------------------- Beginner

const gBackRow = {
  id: 'g-back-row', title: 'Guard your back row',
  run: async (L) => {
    await L.setup({ dark: [1, 3, 21], light: [10, 32], turn: 0 });
    mark(L, [1, 3]);
    await L.say(['Light gets a king by reaching your back row, squares 1 to 4. Men left there stand guard.', 'Men on 1 and 3 make a strong guard called the <b>bridge</b>.']);
    mark(L, [1, 3, 10], [10, 6], [10, 7]);
    await L.say('Light’s man on 10 wants to crown. If it steps to 6, your man on 1 jumps it. If it steps to 7, your man on 3 does.');
    mark(L, [21], [21, 25]);
    await L.ask({ moves: ['21-25'], say: 'Keep your guards at home: move your other man.', wrong: 'That opens a door for Light’s man to crown. Keep 1 and 3 at home, and move the man on 21.' });
    L.unmark();
    await L.bot('10-6');
    mark(L, [1, 6], [1, 10]);
    await L.ask({ moves: ['1x10'], say: 'Light tried to sneak through. Jump it!' });
    L.unmark();
    await L.say('Keep two men on your back row as long as you can, best on 1 and 3. Bring them out late, when you need them.');
  }
};

const gCentre = {
  id: 'g-centre', title: 'Control the centre',
  run: async (L) => {
    await L.setup(START);
    mark(L, [14, 15, 18, 19]);
    await L.say(['The middle of the board is the place to be. A man there has two squares to go to, and gets in the way of Light’s men.', 'A man on the side has only one.']);
    mark(L, [11, 15], [11, 15]);
    await L.ask({ moves: ['11-15'], say: 'Take a centre square: 11 to 15.', wrong: 'Move toward the middle: 11 to 15.' });
    L.unmark();
    await L.bot('23-19');
    mark(L, [15, 8, 11], [8, 11]);
    await L.say('Light took one too. Now back up your man on 15, so it never stands alone.');
    await L.ask({ moves: ['8-11'], say: 'Fill in behind it: 8 to 11.', wrong: 'Fill the square behind your man on 15: 8 to 11.' });
    L.unmark();
    await L.bot('22-17');
    mark(L, [4, 8], [4, 8]);
    await L.ask({ moves: ['4-8'], say: 'And again: 4 to 8 keeps your men together.', wrong: 'Bring up the man on 4, to 8.' });
    L.unmark();
    await L.say('This opening is called the <b>Old Fourteenth</b>. Your men hold the middle, each one backed up, and three guards are still at home.');
  }
};

const gGroups = {
  id: 'g-groups', title: 'Move in groups, not alone',
  run: async (L) => {
    await L.setup({ dark: [3, 6, 7, 15], light: [23, 24, 30], turn: 0 });
    mark(L, [15, 10, 11]);
    await L.say(['Your man on 15 is out on its own. If a Light man steps next to it, that man can jump it, because the squares behind it, 10 and 11, are empty.', 'A man with a friend right behind it can’t be jumped from the front.']);
    mark(L, [7, 11, 15], [7, 11]);
    await L.ask({ moves: ['7-11'], say: 'Bring a friend up behind 15: 7 to 11.', wrong: 'Fill a square behind your man on 15: 7 to 11.' });
    L.unmark();
    await L.bot('23-19');
    mark(L, [19, 15, 10], [19, 10]);
    await L.say('Light comes from the other side: from 19 it would jump 15 and land on 10. Fill that square!');
    await L.ask({ moves: ['6-10'], say: 'Back it up again: 6 to 10.', wrong: 'Fill the square 10, behind your man on 15.' });
    L.unmark();
    await L.say('Now 10, 11 and 15 hold each other up. Move your men together, like a team: a man on its own is easy prey.');
  }
};

const gTrade = {
  id: 'g-trade', title: 'Trade when you’re ahead',
  run: async (L) => {
    await L.setup({ dark: [8, 11, 15], light: [22, 29], turn: 0 });
    await L.say(['You have three men, Light has two. When you’re ahead, swap pieces one for one.', 'Three against two becomes two against one, and your extra man counts for more and more.']);
    mark(L, [15, 18, 22, 11], [15, 18]);
    await L.ask({ moves: ['15-18'], say: 'Offer a trade: put a man where Light must jump it, and where you can jump back.', wrong: 'Look for a move that lets Light jump one man, so that you jump back. Try 15 to 18.' });
    L.unmark();
    await L.bot('22x15');
    mark(L, [11, 15], [11, 18]);
    await L.ask({ moves: ['11x18'], say: 'Jump back!' });
    L.unmark();
    await L.say('Two against one now, and that wins. When you’re behind, it’s the other way round: avoid trades.');
  }
};

const gSafe = {
  id: 'g-safe', title: 'Don’t leave a man to be jumped',
  run: async (L) => {
    await L.setup({ dark: [1, 3, 9, 10, 15], light: [19, 22, 24, 30, 31], turn: 0 });
    mark(L, [10, 15, 19]);
    await L.say(['Light’s man on 19 is next to your man on 15, but it can’t jump it: your man on 10 fills the landing square.', 'Before every move, ask: <b>after this, what can Light jump?</b>']);
    mark(L, [10, 15, 18, 22]);
    await L.say('Moving 10 would leave 15 to be jumped. Moving 15 to 18 walks into a jump from 22. Find a safe move instead.');
    L.unmark();
    await L.ask({ moves: ['9-13', '9-14'], say: 'Make a safe move.', wrong: 'Careful! Check what Light could jump after that move. (And keep your guards on 1 and 3 at home.)' });
    await L.bot('30-26');
    await L.quiz('If you now moved 15 to 18, what would Light do?',
      ['Jump it from 22, and maybe keep going', 'Nothing: 18 is safe'], 0,
      [null, 'Look again: from 22, Light jumps over 18 and lands on 15, the square your man just left.']);
    await L.say('Right. A man is safe when no enemy piece next to it has an empty square to land on behind it.');
  }
};

// ---------------------------------------------------------------- Intermediate

const iShot = {
  id: 'i-shot', title: 'The two-for-one shot',
  run: async (L) => {
    await L.setup({ dark: [1, 3, 6, 10], light: [17, 19, 30], turn: 0 });
    mark(L, [6, 10, 19]);
    await L.say(['Jumps are forced, so you can choose where Light’s man lands. That’s the secret of the <b>shot</b>.', 'Look: if a Light man stood on 10, your man on 6 could jump it, and then jump 19 too.']);
    mark(L, [10, 14, 17], [10, 14]);
    await L.ask({ moves: ['10-14'], say: 'Give Light a man on 14. Its man on 17 must jump it, and land on 10.', wrong: 'Give a man where Light’s jump lands on 10: try 10 to 14.' });
    L.unmark();
    await L.bot('17x10');
    mark(L, [6, 10, 19], [6, 15], [15, 24]);
    await L.ask({ moves: ['6x15x24'], say: 'Now take two: 6 over 10, then over 19.' });
    L.unmark();
    await L.say('You gave one and took two: a <b>two-for-one</b>. When an enemy man lands where you want it, check for a double jump.');
  }
};

const iForce = {
  id: 'i-force', title: 'Forcing your opponent’s jump',
  run: async (L) => {
    await L.setup({ dark: [15, 23, 28], light: [30, 32], turn: 0 });
    mark(L, [28, 32]);
    await L.say(['Your man on 28 wants to crown, but Light’s man on 32 blocks the only way in.', 'Jumps are forced, so you can make that man move: give it something to jump.']);
    mark(L, [23, 27, 32], [23, 27]);
    await L.ask({ moves: ['23-27'], say: 'Give a man on 27. Light’s man on 32 must jump it.', wrong: 'Put a man on 27, where the man on 32 has to jump it.' });
    L.unmark();
    await L.bot('32x23');
    mark(L, [28, 32], [28, 32]);
    await L.ask({ moves: ['28-32'], say: 'The door is open: crown!' });
    mark(L, [15, 23, 18, 19]);
    await L.say('Light’s man on 23 is stuck too: if it steps to 18 or 19, your man on 15 jumps it.');
    await L.bot('23-19');
    mark(L, [15, 19], [15, 24]);
    await L.ask({ moves: ['15x24'], say: 'Take it!' });
    L.unmark();
    await L.say('One man given, a king made and a man won back. Forcing a jump moves your opponent’s pieces where you want them.');
  }
};

const iBreeches = {
  id: 'i-breeches', title: 'The breeches with a king',
  run: async (L) => {
    await L.setup({ dark: [1, 3, 14], light: [15, 22, 28], kings: [14], turn: 0 });
    mark(L, [15, 22, 18]);
    await L.say(['Light’s men on 15 and 22 sit on one diagonal, with an empty square between them.', 'Put your king in the middle, on 18. That’s called the <b>breeches</b>.']);
    mark(L, [14, 18], [14, 18]);
    await L.ask({ moves: ['14-18'], say: 'Move your king between them: 14 to 18.', wrong: 'Move the king to 18, between the two Light men.' });
    mark(L, [18, 15, 22], [18, 11], [18, 25]);
    await L.say('Now your king threatens both men. Light can move only one of them out of the way.');
    await L.bot('22-17');
    mark(L, [18, 15], [18, 11]);
    await L.ask({ moves: ['18x11'], say: 'Take the man that stayed.' });
    L.unmark();
    await L.say('A man won. Look for two enemy pieces on one line with empty squares beyond them: a king between them wins one.');
  }
};

const iTrapKing = {
  id: 'i-trap-king', title: 'Trapping a king',
  run: async (L) => {
    await L.setup({ dark: [3, 14, 18], light: [21], kings: [21], turn: 0 });
    mark(L, [21, 17, 25]);
    await L.say(['A king is strongest in the middle. On the side of the board it has only two squares, and you can cover both.', 'Light’s king on 21 can go to 17 or 25.']);
    mark(L, [14, 17], [14, 21]);
    await L.say('If it goes to 17, your man on 14 jumps it. So only 25 is safe. Take that square away too.');
    mark(L, [18, 22, 25], [18, 22]);
    await L.ask({ moves: ['18-22'], say: 'Cover 25: move 18 to 22.', wrong: 'Find the move that guards 25 as well. Try 18 to 22.' });
    L.unmark();
    await L.bot('21-17');
    mark(L, [14, 17], [14, 21]);
    await L.ask({ moves: ['14x21'], say: 'The king had to move. Take it!' });
    L.unmark();
    L.check((m) => m.result?.winner === 0);
    await L.say('Trapped! Drive enemy kings to the side, then cover their squares. Your own kings should stay near the middle.');
  }
};

const iCrown = {
  id: 'i-crown', title: 'When to crown, and when to wait',
  run: async (L) => {
    await L.setup({ dark: [1, 3, 18, 27], light: [13, 23, 29], turn: 0 });
    mark(L, [27, 31, 32]);
    await L.say(['Your man on 27 can crown right now. A king is strong, so crowning is usually right.', 'But look around first!']);
    mark(L, [23, 18, 14], [23, 14]);
    await L.say('Light’s man on 23 is ready to jump your man on 18. Crowning ends your move, so Light would jump it. Nothing can stop your man on 27, so the crown can wait.');
    mark(L, [18, 22], [18, 22]);
    await L.ask({ moves: ['18-22'], say: 'Save your man first: step 18 to 22.', wrong: 'Your man on 18 is in danger. Move it to safety first: 18 to 22.' });
    L.unmark();
    await L.bot('13-9');
    mark(L, [27, 31, 32], [27, 31], [27, 32]);
    await L.ask({ moves: ['27-31', '27-32'], say: 'Now crown, safely.', wrong: 'Now crown the man on 27.' });
    L.unmark();
    await L.say('Crown when it’s safe. When crowning would cost you a man, deal with that first: a man that can’t be stopped will still be there next turn.');
  }
};

// ---------------------------------------------------------------- Advanced

// Dark's "system": the four columns that start on Dark's back row (squares 1–4)
const SYSTEM = [...range(1, 4), ...range(9, 12), ...range(17, 20), ...range(25, 28)];

const aMove = {
  id: 'a-move', title: 'The Move, and counting it',
  run: async (L) => {
    await L.setup({ dark: [11], light: [23], turn: 0 });
    await L.say(['In endings, <b>the Move</b> (also called the opposition) decides many games.', 'When two men face each other in the same column, two rows apart, the side that must move loses: either step lands next to the other man, and gets jumped.']);
    mark(L, [11, 15, 23], [11, 15]);
    await L.ask({ moves: ['11-15'], say: 'Step to 15: in line with Light’s man on 23, two rows apart.', wrong: 'Put your man in the same column as Light’s man on 23, two rows apart: that’s 15.' });
    L.unmark();
    await L.bot('23-18');
    mark(L, [15, 18], [15, 22]);
    await L.ask({ moves: ['15x22'], say: 'Light had to step next to you. Jump!' });
    L.unmark();
    await L.say('Light had to move, and lost its man: you <b>had the Move</b>. How do you know before it happens? You count.');
    await L.setup({ dark: [8, 10], light: [18, 20], turn: 0 });
    L.glow(sq(L, ...SYSTEM));
    await L.say('On your turn, with equal pieces, count every piece, yours and Light’s, on the glowing squares (the columns that start on your back row). <b>Odd: you have the Move.</b> Even: Light has it.');
    await L.quiz('Count the pieces on the glowing squares. Do you have the Move?', ['Yes: 3 pieces, an odd number', 'No: the number is even'], 0,
      [null, 'Count again: 10, 18 and 20 glow, and 8 doesn’t. That’s 3, an odd number.']);
    mark(L, [8, 12, 10, 18, 20], [8, 12]);
    await L.ask({ moves: ['8-12', '8-11'], say: 'You do. Use it: 8 to 12 puts both your men in line with Light’s, two rows apart.', wrong: 'That walks into a jump. Use your spare man: 8 to 12.' });
    L.unmark();
    await L.bot('18-14');
    mark(L, [10, 14], [10, 17]);
    await L.ask({ moves: ['10x17'], say: 'Light ran out of safe moves. Jump!' });
    L.unmark();
    await L.say('In an ending, count before you move or trade: a trade changes the count. Having the Move means your opponent runs out of safe moves first.');
  }
};

// First Position (Pask, Diagram 100, turned around): Dark kings 14 and 22 against Light's king on 1 and man on 29
const FIRST = { dark: [14, 22], light: [1, 29], kings: [1, 14, 22], turn: 0 };
const FIRST_1 = ['18-15', '5-1', '15-10', '1-5', '10-6', '5-1', '14-10', '1-5', '6-1', '5-9', '1-5', '9-13'];
const FIRST_2 = ['14-18', '9-6', '18-15', '29-25', '15-18', '6-10', '5-1', '25-21', '1-5', '10-6', '18-15', '21-17', '5-1', '6-9', '15-18', '9-5'];
const FIRST_3 = ['1-6', '5-1', '6-2', '14-10', '22-18', '1-5'];

const aFirst = {
  id: 'a-first', title: 'First Position',
  run: async (L) => {
    await L.setup(FIRST);
    mark(L, [14, 22, 1, 29]);
    await L.say(['<b>First Position</b>: two kings against a king and a man. It’s the most important ending in checkers.', 'Light’s king hides in the double corner, on 1 and 5. Its man on 29 is far behind, and you have the Move.']);
    await L.say('The plan: drive the king out of its corner. When it runs out of safe squares, Light must push its man, and then the man gets caught.');
    mark(L, [22, 18], [22, 18]);
    await L.ask({ moves: ['22-18'], say: 'Start: bring your king in, 22 to 18.', wrong: 'Start with the king on 22: to 18.' });
    L.unmark();
    await L.bot('1-5');
    await L.play(FIRST_1);
    mark(L, [10, 14, 13], [10, 14]);
    await L.ask({ moves: ['10-14'], say: 'Light’s king is out. Now 10-14! (10-15 lets it run back to safety beside its man.)', wrong: 'Play 10-14, to keep Light’s king away from its man.' });
    L.unmark();
    await L.bot('13-9');
    await L.play(FIRST_2);
    mark(L, [18, 22, 17], [18, 22]);
    await L.say('See? Light ran out of king moves and had to push its man. Now 18-22! cuts it off. (18-15 would let it through.)');
    await L.ask({ moves: ['18-22'], say: 'Cut the man off: 18 to 22.', wrong: 'Play 18-22, to block Light’s man.' });
    L.unmark();
    await L.bot('17-14');
    await L.play(FIRST_3);
    mark(L, [18, 14], [18, 14]);
    await L.ask({ moves: ['18-14'], say: 'The last squeeze: 18 to 14.', wrong: 'Play 18-14.' });
    L.unmark();
    await L.bot('10-7');
    mark(L, [2, 7], [2, 11]);
    await L.ask({ moves: ['2x11'], say: 'Every Light move lost a piece. Take the man!' });
    L.unmark();
    await L.say('Two kings against one is a sure win. That’s First Position: corner the king, and make the man move.');
  }
};

// Second Position (Pask, Diagrams 101 and 282, turned around): men and a king each; Light's men are held one at a time
const SECOND = { dark: [1, 3, 6], light: [8, 12, 13], kings: [1, 8], turn: 0 };
const SECOND_1 = ['8-11', '5-9', '11-15', '9-14', '15-11', '14-18', '11-16', '18-15', '16-20'];
// 50 moves later, both Dark men have crowned (the king on 14 held the man on 13 while the man on 6 crowned)
const SECOND_END = { dark: [6, 11, 19], light: [12, 13, 32], kings: [6, 11, 19, 32], turn: 0 };

const aSecond = {
  id: 'a-second', title: 'Second Position',
  run: async (L) => {
    await L.setup(SECOND);
    mark(L, [1, 3, 6, 8, 12, 13]);
    await L.say(['<b>Second Position</b>: two men and a king each. Light’s men on 12 and 13 are close to crowning, but your pieces hold them back.', 'You have the Move, and with a patient plan that wins.']);
    mark(L, [1, 11, 12, 8], [11, 4]);
    await L.say('Step one: your king goes to 11. From there it holds Light’s man on 12: if that man steps to 8, your king jumps it.');
    await L.ask({ moves: ['1-5'], say: 'Start the king’s trip: 1 to 5.', wrong: 'Move the king on 1 to 5.' });
    L.unmark();
    await L.play(SECOND_1);
    mark(L, [15, 11], [15, 11]);
    await L.ask({ moves: ['15-11'], say: 'Into place: 15 to 11.', wrong: 'Put your king on 11.' });
    L.unmark();
    await L.bot('20-24');
    mark(L, [3, 7], [3, 7]);
    await L.ask({ moves: ['3-7'], say: 'Light’s man on 12 is held. Now your man on 3 is free to walk to a crown.', wrong: 'Start your man on 3 on its way: 3 to 7.' });
    L.unmark();
    await L.say('That man crowns in a few moves. Then the same trick on the other side: a king on 14 holds the man on 13, and your man on 6 crowns too. Let’s skip ahead.');
    await L.setup(SECOND_END);
    await L.play(['19-24', '32-28']);
    mark(L, [11, 16, 24, 28], [11, 16]);
    await L.ask({ moves: ['11-16'], say: 'Three kings against a king and two men. Trade kings: 11 to 16. Light must jump your king on 24, and your king on 16 jumps back.', wrong: 'Offer the trade: 11 to 16.' });
    L.unmark();
    await L.play(['28x19', '16x23', '12-8', '23-18', '8-3', '18-14', '3-7', '6-1', '7-11']);
    mark(L, [14, 9, 13], [14, 9]);
    await L.ask({ moves: ['14-9'], say: 'Trade again: 14 to 9. Light’s man must jump, and your king on 1 jumps back.', wrong: 'Offer the second trade: 14 to 9.' });
    L.unmark();
    await L.play(['13x6', '1x10', '11-16', '10-15', '16-20']);
    mark(L, [15, 19, 20], [15, 19]);
    await L.ask({ moves: ['15-19'], say: 'Light’s last king is on the side. Trap it: 15 to 19.', wrong: 'Trap the king on 20: move to 19.' });
    L.unmark();
    await L.bot('20-24');
    await L.ask({ moves: ['19x28'], say: 'It had to move next to you. Take it!' });
    L.check((m) => m.result?.winner === 0);
    await L.say('That’s Second Position: hold one man, crown; hold the other, crown; then trade down at the right moment.');
  }
};

// The king-row breakthrough (Pask, Diagram 95, turned around): only 23-27 saves the game
const aBreak = {
  id: 'a-break', title: 'The breakthrough',
  run: async (L) => {
    await L.setup({ dark: [14, 18, 23], light: [6, 30, 32], kings: [6], turn: 0 });
    mark(L, [6, 30, 32]);
    await L.say(['Light has a king and you don’t. Light’s men on 30 and 32 guard its back row, so your men can’t just walk in.', 'Wait, and the king picks off your men one by one. You must <b>break through</b>, now.']);
    mark(L, [23, 27, 32, 18], [23, 27], [18, 27]);
    await L.say('Give a man on 27. Light’s man on 32 must jump it, and that opens the door: your man on 18 jumps back to 27, one step from a crown.');
    await L.ask({ moves: ['23-27'], say: 'Break through: 23 to 27.', wrong: 'Every other move loses a man. Try 23 to 27.' });
    L.unmark();
    await L.bot('32x23');
    mark(L, [18, 23], [18, 27]);
    await L.ask({ moves: ['18x27'], say: 'Jump back!' });
    L.unmark();
    await L.bot('6-10');
    mark(L, [10, 14, 17], [10, 17], [14, 17]);
    await L.ask({ moves: ['14-17'], say: 'Light’s king is about to jump 14. Your man on 27 can’t be stopped, so save 14 first: 14 to 17.', wrong: 'Your man on 14 is under attack, and crowning would leave it there. Step it to 17.' });
    L.unmark();
    await L.bot('10-15');
    mark(L, [27, 31, 32], [27, 31], [27, 32]);
    await L.ask({ moves: ['27-32', '27-31'], say: 'Now crown!', wrong: 'Crown the man on 27.' });
    L.unmark();
    await L.say('A king of your own just in time, and the game is level. Any other first move would have lost: in endings, timing is everything.');
  }
};

export const TRACKS = [
  { id: 'basics', title: 'Basic moves', practice: 2, lessons: [bSetup, bMoving, bJumping, bMulti, bKings] },
  { id: 'beginner', title: 'Beginner', practice: 4, lessons: [gBackRow, gCentre, gGroups, gTrade, gSafe] },
  { id: 'intermediate', title: 'Intermediate', practice: 6, lessons: [iShot, iForce, iBreeches, iTrapKing, iCrown] },
  { id: 'advanced', title: 'Advanced', practice: 8, lessons: [aMove, aFirst, aSecond, aBreak] }
];
