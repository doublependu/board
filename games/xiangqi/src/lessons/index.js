// Xiangqi lessons: four tracks for the lesson engine (shared/src/tutorial/engine.js). Points are named by file a–i (from Red's left)
// and rank 0–9 (from Red's side): Red's general starts on e0, Black's on e9. You play Red.
//
// Every position and move here is played through the rules by tests/lessons.test.mjs. Each claim was checked when the lesson was
// written: the mates by an exhaustive search (the mating move is the only win in the position), the middlegame ideas by the bot at
// full strength (the move asked for is its choice, and the others it names lose material).

const START = 'Ra0 Nb0 Bc0 Ad0 Ke0 Af0 Bg0 Nh0 Ri0 Cb2 Ch2 Pa3 Pc3 Pe3 Pg3 Pi3 ' +
  'ra9 nb9 bc9 ad9 ke9 af9 bg9 nh9 ri9 cb7 ch7 pa6 pc6 pe6 pg6 pi6';
const start = { pieces: START, turn: 0 };

/** Board points for point names */
const pts = (L, ...names) => names.map((n) => L.point(n));
/** Glow some points and draw arrows (pairs of names), after clearing the old marks */
function mark(L, glow, ...pairs) {
  L.unmark();
  L.glow(pts(L, ...glow));
  for (const [a, b] of pairs) L.arrow(L.point(a), L.point(b));
}
const PALACE = ['d0', 'e0', 'f0', 'd1', 'e1', 'f1', 'd2', 'e2', 'f2'];

// ---------------------------------------------------------------- Basic moves

const bBoard = {
  id: 'b-board', title: 'The board, river and palace',
  run: async (L) => {
    await L.setup(start);
    await L.say(['Hi, I’m Pip! Let’s learn xiangqi, Chinese chess.', 'The pieces stand on the <b>points</b> where the lines cross, not in the squares: 9 files across, 10 ranks deep.']);
    mark(L, ['a4', 'b4', 'c4', 'd4', 'e4', 'f4', 'g4', 'h4', 'i4', 'a5', 'b5', 'c5', 'd5', 'e5', 'f5', 'g5', 'h5', 'i5']);
    await L.say('The gap across the middle is the <b>river</b>. Some pieces may never cross it, and soldiers get stronger once they do.');
    mark(L, PALACE);
    await L.say(['The box with the cross is your <b>palace</b>. Your general and its two advisors never leave it.', 'Points have names: files a to i from your left, ranks 0 to 9 from your side. Your general stands on <b>e0</b>.']);
    mark(L, ['h2', 'e2'], ['h2', 'e2']);
    await L.ask({ moves: ['h2e2'], say: 'Red always moves first. Move your cannon from h2 to e2, the favourite opening.', wrong: 'Try the glowing cannon: from h2 across to e2.' });
    L.unmark();
    await L.bot('h9g7');
    await L.say('Black answered with a horse. You take turns, one move each. That’s the board!');
  }
};

const bGeneral = {
  id: 'b-general', title: 'The general and advisors',
  run: async (L) => {
    await L.setup({ pieces: 'Ke0 Ae1 Af0 kf9 pa6', turn: 0 });
    mark(L, PALACE, ['e0', 'd0']);
    await L.say(['Your <b>general</b> (帥) moves one point straight: forward, back or sideways.', 'It never leaves the palace. Lose it, and you lose the game.']);
    await L.ask({ moves: ['e0d0'], say: 'Move your general one point, from e0 to d0.', wrong: 'Your advisors block e1 and f0: step the general sideways to d0.' });
    L.unmark();
    await L.bot('a6a5');
    mark(L, ['d0', 'f0', 'e1', 'd2', 'f2'], ['e1', 'd2'], ['e1', 'f2']);
    await L.say('The <b>advisors</b> (仕) move one point diagonally, along the palace’s lines. That gives them just five points they can ever stand on.');
    await L.ask({ moves: ['e1d2', 'e1f2'], say: 'Move the advisor on e1 diagonally forward.', wrong: 'Advisors move diagonally only: from e1 to d2 or f2.' });
    L.unmark();
    await L.say('They’re bodyguards: they stay close and block the way to your general.');
  }
};

const bElephantHorse = {
  id: 'b-elephant-horse', title: 'Elephants and horses',
  run: async (L) => {
    await L.setup({ pieces: 'Ke0 Bc0 Bg0 Nh0 kf9 pa6', turn: 0 });
    mark(L, ['c0'], ['c0', 'a2'], ['c0', 'e2']);
    await L.say(['The <b>elephant</b> (相) moves exactly two points diagonally. It can’t cross the river: it’s a defender.', 'If the point between (its <b>eye</b>) is taken, it can’t go that way.']);
    await L.ask({ moves: ['c0e2', 'c0a2'], say: 'Move the elephant on c0 two points diagonally.', wrong: 'Two points diagonally: from c0 to e2 or a2.' });
    L.unmark();
    await L.bot('a6a5');
    mark(L, ['h0', 'g0'], ['h0', 'g2'], ['h0', 'i2']);
    await L.say(['The <b>horse</b> (傌) moves one point straight, then one diagonally outward.', 'If the point next to it in that direction (its <b>leg</b>) is taken, it can’t go that way. Here your elephant on g0 blocks the way to f1.']);
    await L.ask({ moves: ['h0g2', 'h0i2'], say: 'Move the horse on h0.', wrong: 'The leg on g0 is blocked, so f1 is out: try g2 or i2.' });
    L.unmark();
    await L.bot('a5a4');
    await L.say('Unlike a chess knight, a horse can be blocked. Watching the legs is half of xiangqi!');
  }
};

const bChariotCannon = {
  id: 'b-chariot-cannon', title: 'Chariots and cannons',
  run: async (L) => {
    await L.setup({ pieces: 'Ke0 Ra0 Ch2 Pe3 ke9 na7 ch7 nh9', turn: 0 });
    mark(L, ['a0', 'a7'], ['a0', 'a7']);
    await L.say(['The <b>chariot</b> (俥) moves any distance in a straight line, and takes by landing on a piece. It’s your strongest piece.', 'Black’s horse on a7 is in its path.']);
    await L.ask({ moves: ['a0a7'], say: 'Take the horse: chariot from a0 to a7.', wrong: 'Run the chariot straight up the a file to a7.' });
    L.unmark();
    await L.bot('e9f9');
    mark(L, ['h2', 'h7', 'h9'], ['h2', 'h9']);
    await L.say(['The <b>cannon</b> (炮) moves like a chariot. But to <b>take</b>, it must jump exactly one piece on the way, of either side: the <b>screen</b>.', 'Black’s cannon on h7 is a screen, and the horse on h9 is behind it.']);
    await L.ask({ moves: ['h2h9'], say: 'Jump the screen: cannon from h2 to h9.', wrong: 'The cannon on h2 can jump Black’s cannon on h7 to take the horse on h9.' });
    L.unmark();
    await L.say('With no screen a cannon can’t take anything, and with two in the way it can’t either.');
  }
};

const bSoldiers = {
  id: 'b-soldiers', title: 'Soldiers, before and after the river',
  run: async (L) => {
    await L.setup({ pieces: 'Ke0 Pc4 Pg5 kd9 pa6', turn: 0 });
    mark(L, ['c4'], ['c4', 'c5']);
    await L.say('<b>Soldiers</b> (兵) move one point forward. Before the river, that’s all they can do.');
    await L.ask({ moves: ['c4c5'], say: 'Move the soldier on c4 forward, across the river.', wrong: 'Before the river a soldier only goes forward: c4 to c5.' });
    L.unmark();
    await L.bot('a6a5');
    mark(L, ['g5'], ['g5', 'g6'], ['g5', 'f5'], ['g5', 'h5']);
    await L.say('Across the river, a soldier may also step <b>sideways</b>. It never moves backward.');
    await L.ask({ moves: ['g5g6', 'g5f5', 'g5h5'], say: 'Move the soldier on g5: forward or sideways.', wrong: 'Soldiers never go back or diagonally: g6, f5 or h5.' });
    L.unmark();
    await L.bot('a5a4');
    await L.say('One soldier is weak, but crossed soldiers near the enemy palace are dangerous. Don’t push them all the way to the last rank: there they can only go sideways.');
  }
};

const bCheckMate = {
  id: 'b-check-mate', title: 'Check, mate, and no moves',
  run: async (L) => {
    await L.setup({ pieces: 'Kd0 Rb0 Ri8 ke9 ad7 af7', turn: 0 });
    mark(L, ['e9', 'i8'], ['i8', 'e8']);
    await L.say(['Attacking the general is <b>check</b>. The side in check must get out of it at once: move the general, block, or take the checker.', 'No way out is <b>checkmate</b>, and the game is over. Your chariot on i8 already holds rank 8.']);
    mark(L, ['b0', 'd0'], ['b0', 'b9']);
    await L.say('The two <b>generals may never face each other</b> on an open file. So your general on d0 keeps Black’s off the d file.');
    await L.ask({ moves: ['b0b9'], say: 'Checkmate in one: check along rank 9 with the chariot on b0.', wrong: 'The chariot on b0 can go all the way to b9.' });
    L.check((m) => m.over && m.result.winner === 0 && m.result.reason === 'checkmate');
    await L.setup({ pieces: 'Ke0 Pe7 kd9', turn: 0 });
    mark(L, ['d9', 'd8', 'e9']);
    await L.say(['One more rule: a side with <b>no legal move</b> loses, even if it isn’t in check.', 'Black’s general here has two points to go to. Take them both away.']);
    await L.ask({ moves: ['e7e8', 'e7d7'], say: 'Move the soldier so Black’s general has nowhere to go.', wrong: 'Try e8: the soldier covers d8 and e9 from there.' });
    L.check((m) => m.over && m.result.winner === 0);
    await L.quiz('Red’s general is on e0, Black’s on e9, with nothing between them. Can that happen?', ['Yes', 'No: the generals may never face each other'], 1,
      ['Never: a move that leaves the generals facing on an open file is illegal.']);
  }
};

// ---------------------------------------------------------------- Beginner

const gValues = {
  id: 'g-values', title: 'What the pieces are worth',
  run: async (L) => {
    await L.setup({ pieces: 'Kd0 Re4 ke9 ad9 af9 pe6 nb4 pa6 pi6', turn: 0 });
    mark(L, ['e4', 'e6', 'b4'], ['e4', 'e6'], ['e4', 'b4']);
    await L.say(['Roughly: a <b>chariot</b> is worth 9, a <b>cannon</b> 4½, a <b>horse</b> 4, an <b>advisor</b> or <b>elephant</b> 2, and a <b>soldier</b> 1, or 2 once across the river.', 'Your chariot can take a soldier or a horse, and neither is protected.']);
    await L.ask({ moves: ['e4b4'], say: 'Take the piece worth more.', wrong: 'A soldier is worth 1, a horse 4: take the horse on b4.' });
    L.unmark();
    await L.say('Cannons are best early, with plenty of screens about; horses get better in the endgame, as the board empties.');
    await L.quiz('Black offers its horse for your chariot. Good trade for you?', ['Yes', 'No: a chariot is worth more than two horses'], 1,
      ['A chariot (9) for a horse (4) loses a lot. Keep it.']);
  }
};

const gChariots = {
  id: 'g-chariots', title: 'Get your chariots out early',
  run: async (L) => {
    await L.setup(start);
    mark(L, ['i0', 'h0'], ['h0', 'g2']);
    await L.say(['Your chariots start in the corners, doing nothing. Get them out early: they’re your strongest pieces.', 'First the horse in front moves, and the chariot can follow along the back rank.']);
    await L.ask({ moves: ['h0g2'], say: 'Develop the horse: h0 to g2.', wrong: 'Start with the horse on h0: up to g2.' });
    L.unmark();
    await L.bot('h9g7');
    mark(L, ['i0'], ['i0', 'h0']);
    await L.ask({ moves: ['i0h0'], say: 'Now the chariot: i0 to h0, onto the open h file.', wrong: 'Bring the chariot on i0 over to h0.' });
    L.unmark();
    await L.bot('b9c7');
    mark(L, ['b0', 'a0'], ['b0', 'c2'], ['b0', 'a2']);
    await L.say('The same on the other wing: horse first, then chariot.');
    await L.ask({ moves: ['b0c2', 'b0a2'], say: 'Move the horse on b0.', wrong: 'The horse on b0 can go to c2 or a2.' });
    L.unmark();
    await L.bot('i9h9');
    mark(L, ['a0'], ['a0', 'b0']);
    await L.ask({ moves: ['a0b0', 'a0a1'], say: 'And get the chariot on a0 moving.', wrong: 'Move the chariot on a0.' });
    L.unmark();
    await L.say('Both chariots in play in a few moves. A player whose chariots are still in the corners is fighting a piece or two down.');
  }
};

const gCentralCannon = {
  id: 'g-central-cannon', title: 'The Central Cannon opening',
  run: async (L) => {
    await L.setup(start);
    mark(L, ['h2', 'e2', 'e6'], ['h2', 'e2']);
    await L.say(['The most popular first move: a cannon to the centre, <b>h2 to e2</b>.', 'It aims down the e file at Black’s central soldier on e6, with your own soldier on e3 as the screen.']);
    await L.ask({ moves: ['h2e2'], say: 'Play the Central Cannon: h2 to e2.', wrong: 'Move the cannon on h2 to the centre, e2.' });
    L.unmark();
    await L.bot('i6i5');
    mark(L, ['e2', 'e3', 'e6'], ['e2', 'e6']);
    await L.say('Black didn’t defend e6. Your cannon can jump your soldier on e3 and take it.');
    await L.ask({ moves: ['e2e6'], say: 'Take the central soldier: e2 to e6.', wrong: 'The cannon on e2 jumps the screen on e3 to take on e6.' });
    L.unmark();
    await L.setup(start);
    await L.play(['h2e2']);
    mark(L, ['g7', 'e6'], ['h9', 'g7']);
    await L.bot('h9g7');
    await L.say('That’s why Black almost always answers with a horse: the horse on g7 guards e6. Next comes your own horse, and then the chariot behind it.');
    L.unmark();
    await L.ask({ moves: ['h0g2'], say: 'Develop your horse: h0 to g2.', wrong: 'Bring out the horse on h0, to g2.' });
  }
};

const gHome = {
  id: 'g-home', title: 'Keep your advisors and elephants home',
  run: async (L) => {
    await L.setup({ pieces: 'Ke0 Ad0 Af0 Bc0 Bg0 Pg3 Pe3 Ra1 ke9 ad9 af9 cg7 rb9 pc6', turn: 0 });
    mark(L, ['g7', 'g3', 'g0'], ['g7', 'g0']);
    await L.say(['Advisors and elephants are your general’s guards. Keep them home, and keep them together.', 'Black’s cannon on g7 aims at your elephant on g0, with your soldier on g3 as its screen.']);
    mark(L, ['c0', 'g0', 'e2'], ['c0', 'e2'], ['g0', 'e2']);
    await L.say('Put an elephant on <b>e2</b>: the two elephants then guard each other. Linked elephants are the backbone of a good defence.');
    await L.ask({ moves: ['c0e2', 'g0e2'], say: 'Link your elephants on e2.', wrong: 'Bring an elephant to e2, so the two guard each other.' });
    L.unmark();
    await L.say('Advisors work the same way. An advisor on <b>e1</b>, the palace centre, guards both sides of the palace, just where enemy horses like to land.');
    await L.quiz('You can win a soldier, but only by letting Black take one of your elephants. Usually worth it?', ['Yes: a soldier is a soldier', 'No: the guards are worth more'], 1,
      ['An elephant is worth about two soldiers, and without it your general is easier to attack.']);
  }
};

const gMates = {
  id: 'g-mates', title: 'Simple mates',
  run: async (L) => {
    await L.setup({ pieces: 'Kd0 Ra1 Rb2 ke9', turn: 0 });
    mark(L, ['a1', 'a8'], ['a1', 'a8']);
    await L.say(['Two chariots mate easily. One cuts the general off, the other checks.', 'Your general on d0 already keeps Black’s off the d file.']);
    await L.ask({ moves: ['a1a8'], say: 'Cut the general off rank 8: a1 to a8.', wrong: 'Put the chariot on a1 on rank 8 first.' });
    L.unmark();
    await L.bot('e9f9');
    mark(L, ['b2', 'b9'], ['b2', 'b9']);
    await L.ask({ moves: ['b2b9'], say: 'Now check on rank 9: checkmate!', wrong: 'The other chariot goes to the back rank: b2 to b9.' });
    L.check((m) => m.over && m.result.reason === 'checkmate');
    await L.setup({ pieces: 'Kd0 Ng7 Ca2 Pe5 ke9 pa6', turn: 0 });
    mark(L, ['g7', 'f9', 'e8'], ['a2', 'e2']);
    await L.say(['A cannon and a horse work well together. Your horse on g7 covers f9 and e8; your general covers d9.', 'The cannon needs a screen on the e file, and your soldier on e5 is one.']);
    await L.ask({ moves: ['a2e2'], say: 'Checkmate with the cannon.', wrong: 'Bring the cannon to the e file: a2 to e2.' });
    L.check((m) => m.over && m.result.reason === 'checkmate');
  }
};

// ---------------------------------------------------------------- Intermediate

const iScreenHorses = {
  id: 'i-screen-horses', title: 'Central Cannon against Screen Horses',
  run: async (L) => {
    await L.setup(start);
    mark(L, ['h2', 'e2'], ['h2', 'e2']);
    await L.ask({ moves: ['h2e2'], say: 'Open with the Central Cannon.', wrong: 'h2 to e2.' });
    L.unmark();
    await L.bot('h9g7');
    mark(L, ['h0', 'g2'], ['h0', 'g2']);
    await L.say(['Black’s classic answer is the <b>Screen Horses</b> (屏风马): both horses out to c7 and g7, guarding the centre like a folding screen.', 'You develop just as quickly: horse, then chariot.']);
    await L.ask({ moves: ['h0g2'], say: 'Horse to g2.', wrong: 'h0 to g2.' });
    L.unmark();
    await L.bot('i9h9');
    mark(L, ['i0', 'h0'], ['i0', 'h0']);
    await L.ask({ moves: ['i0h0'], say: 'Chariot out to h0.', wrong: 'i0 to h0.' });
    L.unmark();
    await L.bot('b9c7');
    mark(L, ['h0', 'h6', 'g3', 'g4', 'b0'], ['h0', 'h6'], ['g3', 'g4'], ['b0', 'c2']);
    await L.say(['There they are: Black’s two horses on c7 and g7. Now three good plans:', 'the chariot to <b>h6</b>, pressing Black’s right side; the soldier to <b>g4</b>, freeing your horse; or the other horse out to <b>c2</b>.']);
    await L.ask({ moves: ['h0h6', 'g3g4', 'b0c2'], say: 'Pick a plan: h0 to h6, g3 to g4, or b0 to c2.', wrong: 'Try one of the three arrows.' });
    L.unmark();
    await L.say('This is one of the oldest battles in xiangqi. Both sides develop fast, and the fight is over the centre and the river.');
  }
};

const iPins = {
  id: 'i-pins', title: 'Pins along a cannon’s screen',
  run: async (L) => {
    await L.setup({ pieces: 'Kd0 Ra1 Ce2 Pe5 ke9 ne7 ad9 af9 pc6 pg6', turn: 0 });
    mark(L, ['e2', 'e5', 'e7', 'e9']);
    await L.say(['Look down the e file: your cannon, your soldier on e5 as its screen, then Black’s horse on e7, then Black’s general.', 'If the horse moves, your cannon checks. The horse is <b>pinned</b>: it can’t leave.']);
    mark(L, ['a1', 'e7'], ['a1', 'a7']);
    await L.say('A pinned piece is a target. Attack it, and it can’t run away.');
    await L.ask({ moves: ['a1a7'], say: 'Attack the pinned horse with the chariot.', wrong: 'Bring the chariot to rank 7: a1 to a7.' });
    L.unmark();
    await L.bot('f9e8');
    mark(L, ['a7', 'e7'], ['a7', 'e7']);
    await L.ask({ moves: ['a7e7'], say: 'Black’s advisor came too late. Take the horse.', wrong: 'The chariot on a7 can take on e7.' });
    L.unmark();
    await L.say('Pins along the e file are everywhere in xiangqi, because the central cannon and the general both sit on it.');
  }
};

const iForks = {
  id: 'i-forks', title: 'Forks with the horse',
  run: async (L) => {
    await L.setup({ pieces: 'Ke0 Pe3 Ng5 Ri0 ke9 ad9 af9 rd6 pa6 pc6', turn: 0 });
    mark(L, ['g5', 'f7'], ['g5', 'f7']);
    await L.say(['A horse attacks up to eight points at once, so it’s the best piece for a <b>fork</b>: one move, two targets.', 'From f7 your horse would check Black’s general and attack the chariot on d6.']);
    await L.ask({ moves: ['g5f7'], say: 'Fork: horse to f7, with check.', wrong: 'Jump the horse from g5 to f7.' });
    mark(L, ['f7', 'e9', 'd6'], ['f7', 'e9'], ['f7', 'd6']);
    await L.bot('e9e8');
    await L.say('Black had to answer the check, so the chariot is left behind.');
    await L.ask({ moves: ['f7d6'], say: 'Take the chariot.', wrong: 'The horse on f7 takes on d6.' });
    L.unmark();
    await L.say('Before every move, look at where the enemy horses could land next. Then look at where yours could.');
  }
};

const iBlockLeg = {
  id: 'i-block-leg', title: 'Blocking a horse’s leg',
  run: async (L) => {
    await L.setup({ pieces: 'Ke0 Rg0 Cb1 Pa3 Pc3 Pe3 Pi3 ke9 ad9 af9 ng4 ra9 pa6 pc6', turn: 1 }, { side: 0 });
    mark(L, ['g4', 'f2']);
    await L.say('Black’s horse on g4 is about to jump into your palace.');
    await L.bot('g4f2');
    mark(L, ['f2', 'f1', 'e0', 'g0'], ['f2', 'e0'], ['f2', 'g0']);
    await L.say(['Check, and it attacks your chariot on g0 too. Moving the general would lose the chariot.', 'But both jumps go the same way, over the <b>leg</b> on f1. Block that one point and both are stopped.']);
    await L.ask({ moves: ['b1f1'], say: 'Block the horse’s leg.', wrong: 'Put a piece on f1: the cannon on b1 can get there.' });
    L.unmark();
    await L.say('The horse is lame now. In defence, look for the leg: one piece in the right place can stop a horse cold.');
  }
};

const iTrade = {
  id: 'i-trade', title: 'Trading into a good endgame',
  run: async (L) => {
    await L.setup({ pieces: 'Ke0 Ad0 Af0 Rb2 Nc4 Ng4 Pe3 ke9 ad9 af9 rb7 nc9 pg6 pi6', turn: 0 });
    mark(L, ['b2', 'b7'], ['b2', 'b7']);
    await L.say(['You’re a horse up. While Black still has a chariot, it can make trouble.', 'When you’re ahead, <b>trade</b>: every swap makes your extra piece count for more.']);
    await L.ask({ moves: ['b2b7'], say: 'Trade chariots: take on b7.', wrong: 'Take Black’s chariot on b7.' });
    L.unmark();
    await L.bot('c9b7');
    mark(L, ['c4', 'g4']);
    await L.say('Now it’s two horses against one, and Black has nothing that moves fast. A winning endgame.');
    await L.quiz('You’re behind in material. Should you trade pieces?', ['Yes, as many as I can', 'No: keep pieces on, and look for chances'], 1,
      ['When you’re behind, trades make it worse: the fewer pieces, the more the extra one counts.']);
  }
};

// ---------------------------------------------------------------- Advanced

const aMatesA = {
  id: 'a-mates-a', title: 'Classic mates: iron bolt and smothered',
  run: async (L) => {
    await L.setup({ pieces: 'Ke0 Ce2 Pe3 Rd4 kd9 ad7 af9', turn: 0 });
    mark(L, ['e2', 'e3', 'e9', 'e8'], ['d4', 'd7']);
    await L.say(['The <b>iron bolt</b> (铁门栓): your central cannon, with a screen, bolts the e file, so Black’s general can’t step into the centre.', 'Then a chariot comes down the side file.']);
    await L.ask({ moves: ['d4d7'], say: 'Checkmate with the chariot.', wrong: 'The chariot on d4 takes the advisor on d7, with check.' });
    L.check((m) => m.over && m.result.reason === 'checkmate');
    await L.setup({ pieces: 'Kd0 Cb2 ke9 ad9 ae8', turn: 0 });
    mark(L, ['d9', 'e8', 'e9'], ['b2', 'b9']);
    await L.say(['The <b>smothered mate</b> (闷宫): Black’s own advisors box the general in.', 'A cannon on the back rank uses the advisor on d9 as its screen.']);
    await L.ask({ moves: ['b2b9'], say: 'Smother the general.', wrong: 'The cannon goes to b9, jumping the advisor on d9.' });
    L.check((m) => m.over && m.result.reason === 'checkmate');
  }
};

const aMatesB = {
  id: 'a-mates-b', title: 'Classic mates: double cannon and horse behind cannon',
  run: async (L) => {
    await L.setup({ pieces: 'Kd0 Ce2 Cb6 ke9 ad9 af9', turn: 0 });
    mark(L, ['e2', 'e9'], ['b6', 'e6']);
    await L.say(['<b>Double cannon</b> (重炮): two cannons on one file. The back one checks, using the front one as its screen.', 'Block in between, and the blocker becomes the front cannon’s screen: check again.']);
    await L.ask({ moves: ['b6e6'], say: 'Line up the cannons for mate.', wrong: 'Put the second cannon on the e file: b6 to e6.' });
    L.check((m) => m.over && m.result.reason === 'checkmate');
    await L.setup({ pieces: 'Kd0 Ce2 Ng6 ke9', turn: 0 });
    mark(L, ['g6', 'e7', 'd9', 'f9'], ['g6', 'e7']);
    await L.say(['<b>Horse behind cannon</b> (马后炮), the most famous mate: the horse covers the general’s side points and becomes the screen for a cannon behind it.', 'Your general on d0 helps too.']);
    await L.ask({ moves: ['g6e7'], say: 'Horse to e7: checkmate.', wrong: 'Jump the horse onto the e file, at e7.' });
    L.check((m) => m.over && m.result.reason === 'checkmate');
  }
};

const aChariot = {
  id: 'a-chariot', title: 'Chariot against advisors and elephants',
  run: async (L) => {
    await L.setup({ pieces: 'Ke1 Rb5 kd9 af9 ae8', turn: 0 });
    mark(L, ['b5', 'd5'], ['b5', 'd5']);
    await L.say(['A chariot and general beat a general with two advisors.', 'Check down the d file: the general can’t step to e9 for long, with your general and chariot both working.']);
    await L.ask({ moves: ['b5d5'], say: 'Check on the d file.', wrong: 'Chariot to d5, with check.' });
    L.unmark();
    await L.bot('e8d7');
    mark(L, ['d5', 'd7'], ['d5', 'd7']);
    await L.ask({ moves: ['d5d7'], say: 'The advisor blocked. Take it: checkmate.', wrong: 'The chariot takes the advisor on d7.' });
    L.check((m) => m.over && m.result.reason === 'checkmate');
    await L.say('With two advisors <b>and</b> two elephants (“full guards”), though, a lone chariot usually can’t break through: it’s a draw. So keep your guards, and they may save a lost game.');
    await L.quiz('Your lone chariot against a general with both advisors and both elephants. Usually?', ['A win', 'A draw'], 1,
      ['Full guards hold: a single chariot can’t break them.']);
  }
};

const aSoldiers = {
  id: 'a-soldiers', title: 'Soldier endgames',
  run: async (L) => {
    await L.setup({ pieces: 'Kf1 Pd5 ke9', turn: 0 });
    mark(L, ['f1', 'f9', 'f8', 'd5'], ['d5', 'd6']);
    await L.say(['A single soldier can beat a bare general, with help from your own general.', 'Yours on f1 holds the f file, so Black’s general can’t use it.']);
    await L.ask({ moves: ['d5d6'], say: 'March the soldier: d5 to d6.', wrong: 'Forward with the soldier: d5 to d6.' });
    L.unmark();
    await L.bot('e9e8');
    mark(L, ['d6'], ['d6', 'd7']);
    await L.ask({ moves: ['d6d7'], say: 'Keep going: d6 to d7.', wrong: 'Soldier on to d7.' });
    await L.bot('e8e9');
    mark(L, ['d7', 'd9', 'e8'], ['d7', 'd8']);
    await L.say('Now the last step. Stop on rank 8, not 9: from d8 the soldier covers d9 and e8.');
    await L.ask({ moves: ['d7d8'], say: 'd7 to d8: Black has no move left.', wrong: 'The soldier goes to d8.' });
    L.check((m) => m.over && m.result.winner === 0);
    await L.quiz('Why not push a soldier all the way to the last rank?', ['It can only move sideways there, and does little', 'It turns into a chariot'], 0,
      ['', 'No promotion in xiangqi: an “old soldier” on the last rank just shuffles sideways.']);
  }
};

const aPerpetual = {
  id: 'a-perpetual', title: 'Perpetual check and chase',
  run: async (L) => {
    await L.setup({ pieces: 'Kd0 Ra8 ke9', turn: 0 });
    mark(L, ['a8', 'a9'], ['a8', 'a9']);
    await L.say(['In xiangqi you may <b>not</b> check forever to save a game. Let’s see what happens.', 'Check from a9, then from a8, and watch.']);
    await L.ask({ moves: ['a8a9'], say: 'Check: a8 to a9.', wrong: 'Chariot to a9.' });
    await L.bot('e9e8');
    mark(L, ['a9', 'a8'], ['a9', 'a8']);
    await L.ask({ moves: ['a9a8'], say: 'Check again: a9 to a8.', wrong: 'Chariot back to a8.' });
    await L.bot('e8e9');
    mark(L, ['a8', 'f8'], ['a8', 'f8']);
    await L.say(['The same position twice, by your checks: the warning. A third time, and the side giving every check <b>loses</b>.', 'So stop checking. Chariot to f8 leaves Black’s general no move, and that wins.']);
    await L.ask({ moves: ['a8f8'], say: 'Win with a8 to f8.', wrong: 'Not another check: a8 to f8.' });
    L.check((m) => m.over && m.result.winner === 0);
    await L.say('Chasing works the same way: attacking the same unprotected piece over and over loses on the third time round. If nobody checks or chases, a repetition is a draw.');
    await L.quiz('Your chariot keeps chasing Black’s unprotected cannon back and forth, and the position comes round a third time. What happens?', ['A draw', 'You lose', 'Black loses'], 1,
      ['Only when neither side checks or chases.', '', 'The cannon is just running away: it’s the chaser who must stop.']);
  }
};

export const TRACKS = [
  { id: 'basics', title: 'Basic moves', practice: 2, lessons: [bBoard, bGeneral, bElephantHorse, bChariotCannon, bSoldiers, bCheckMate] },
  { id: 'beginner', title: 'Beginner', practice: 4, lessons: [gValues, gChariots, gCentralCannon, gHome, gMates] },
  { id: 'intermediate', title: 'Intermediate', practice: 6, lessons: [iScreenHorses, iPins, iForks, iBlockLeg, iTrade] },
  { id: 'advanced', title: 'Advanced', practice: 8, lessons: [aMatesA, aMatesB, aChariot, aSoldiers, aPerpetual] }
];
