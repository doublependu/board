// Connect 5 lessons: four tracks for the lesson engine (shared/src/tutorial/engine.js). Points are named Go-style, a column letter
// (A–T, no I) and a row number from the near side: H8 is the centre of the 15×15 board.
//
// Every position and move here is played through the rules by tests/lessons.test.mjs, and the threats each lesson talks about (a
// four, an open three, a four-three…) are checked there with src/shape.js.

/** A position: black and white stones by name, the side to move, the board size (15 unless given) */
const pos = (L, black, white, { turn = 0, size = 15, exact = false } = {}) => {
  const setup = { black, white, turn };
  return L.setup(setup, { options: { size, exact, setup } });
};
/** Board points from names */
const pts = (L, ...names) => names.map((n) => L.point(n));
/** Glow some points and draw arrows, after clearing the old marks: mark(L, ['H8'], ['H8', 'J9']) */
function mark(L, glow, ...arrows) {
  L.unmark();
  if (glow.length) L.glow(pts(L, ...glow));
  for (const [a, b] of arrows) L.arrow(L.point(a), L.point(b));
}
/** The first of these points that is still empty (a scripted reply that works whatever you played) */
const free = (L, ...names) => names.find((n) => L.match.find(n));

/**
 * The end of a winning attack: you make an open four (one of `fours`), the other side blocks one end, and you make five at the
 * other. `ends` gives, for each open-four point, the two ends: [blocked by the reply, the five].
 */
async function openFourThenFive(L, fours, ends, say = 'Make the open four: four in a row with both ends free.') {
  mark(L, fours);
  const rec = await L.ask({ moves: fours, say, wrong: 'Make the open four on a glowing point.' });
  const [block, five] = ends[rec.id];
  L.unmark();
  await L.bot(block);
  mark(L, [five]);
  await L.say('Your open four had two ends. One is blocked: the other is still free.');
  await L.ask({ moves: [five], say: 'Make five in a row.', wrong: 'Five in a row: the glowing point.' });
  L.unmark();
}

// ---------------------------------------------------------------- Basic moves

const bPlacing = {
  id: 'b-placing', title: 'Placing stones',
  run: async (L) => {
    await pos(L, [], []);
    await L.say(['Hi, I’m Pip! Let’s learn Connect 5, also called gomoku.', 'It’s played on a Go board: stones go on the <b>points</b>, where the lines cross, not in the squares.']);
    await L.say('Black always moves first. The best first move is the centre, <b>H8</b>: column H, row 8. It has room in every direction.');
    mark(L, ['H8']);
    await L.ask({ moves: ['H8'], say: 'Place your stone on the centre, H8.', wrong: 'The glowing point in the middle: H8.' });
    L.unmark();
    await L.bot('J9');
    await L.say(['White answered at J9, right beside your stone.', 'Stones never move, and they’re never taken off the board. Every stone you place stays for the whole game.']);
    mark(L, ['G7', 'G9', 'J7', 'H9']);
    const rec = await L.ask({ moves: ['G7', 'G9', 'J7', 'H9'], say: 'Place another stone on one of the glowing points.', wrong: 'Pick one of the glowing points.' });
    L.unmark();
    await L.bot(free(L, rec.id === 'H9' ? 'H10' : 'H7', 'K10', 'F6'));
    await L.quiz('Where do the stones go?', ['In the squares', 'On the points where lines cross'], 1, ['Not in Connect 5: stones go on the crossing points, like in Go.']);
  }
};

const bFive = {
  id: 'b-five', title: 'Five in a row, any direction',
  run: async (L) => {
    await pos(L, ['F8', 'G8', 'H8', 'J8'], ['E10', 'K6', 'L9', 'G11']);
    await L.say('You win with <b>five of your stones in an unbroken line</b>: across, up and down, or diagonally.');
    mark(L, ['F8', 'G8', 'H8', 'J8']);
    await L.say('You have four in a row across. One more makes five.');
    mark(L, ['E8', 'K8']);
    await L.ask({ moves: ['E8', 'K8'], say: 'Make five in a row: either end will do.', wrong: 'Put the fifth stone at an end of your four.' });
    await L.say('Five in a row: you win!');
    await pos(L, ['E5', 'F6', 'G7', 'H8'], ['F7', 'G5', 'J7', 'K10']);
    mark(L, ['E5', 'F6', 'G7', 'H8']);
    await L.say('Diagonals count too. These four stones run corner to corner.');
    mark(L, ['D4', 'J9']);
    await L.ask({ moves: ['D4', 'J9'], say: 'Finish the diagonal: five in a row.', wrong: 'Put the fifth stone at an end of the diagonal.' });
    L.unmark();
    await L.quiz('Black has F8, G8, H8, K8 and L8: five stones in row 8, with J8 empty. Is that five in a row?', ['Yes, five stones in a line', 'No: the line has a gap'], 1,
      ['Not yet: the five must touch, with no gap. Black still needs J8.']);
  }
};

const bBlocking = {
  id: 'b-blocking', title: 'Blocking',
  run: async (L) => {
    await pos(L, ['F9', 'H8', 'G7'], ['G9', 'H9', 'J9', 'K9'], { turn: 0 });
    mark(L, ['G9', 'H9', 'J9', 'K9']);
    await L.say(['White has <b>four in a row</b>: G9 to K9. You blocked one end already, at F9.', 'If you don’t block the other end now, White makes five next move and wins.']);
    mark(L, ['L9']);
    await L.ask({ moves: ['L9'], say: 'Block the open end of White’s four.', wrong: 'White wins at L9 next: block it there.' });
    L.unmark();
    await L.say('Blocked! A four with both ends covered can never become five.');
    await pos(L, ['D3', 'F4', 'J5'], ['E4', 'F5', 'G6', 'H7'], { turn: 0 });
    mark(L, ['E4', 'F5', 'G6', 'H7']);
    await L.say('Fours hide on the diagonals too. White has four in a diagonal line.');
    mark(L, ['J8']);
    await L.ask({ moves: ['J8'], say: 'Block White’s diagonal four.', wrong: 'Where does the diagonal go next? The glowing point.' });
    L.unmark();
    await L.quiz('White has four in a row with one end still open. What must you do?', ['Build my own line first', 'Block the open end at once'], 1,
      ['White would make five and win before your line is ready. A four is always answered at once.']);
  }
};

// The full board: (x + 2y) mod 4 colours the points in pairs that never make five in any direction
const FULL = (() => {
  const letters = 'ABCDEFGHJ';
  const black = [], white = [];
  for (let y = 0; y < 9; y++) for (let x = 0; x < 9; x++) {
    const name = `${letters[x]}${y + 1}`;
    if (name === 'E5') continue;
    ((x + 2 * y) % 4 < 2 ? black : white).push(name);
  }
  return { black, white };
})();

const bFull = {
  id: 'b-full', title: 'A full board',
  run: async (L) => {
    await pos(L, FULL.black, FULL.white, { size: 9 });
    await L.say(['Here’s a small 9×9 board, almost full. Nobody has five in a row anywhere.', 'One point is left, in the middle.']);
    mark(L, ['E5']);
    await L.ask({ moves: ['E5'], say: 'Place the last stone.', wrong: 'Only one point is left: the glowing one.' });
    L.unmark();
    await L.say('The board is full and there’s no five: the game is a <b>draw</b>. On a big board that’s rare: someone usually makes five long before.');
    await L.quiz('The board fills up and nobody has five in a row. Who wins?', ['Whoever has more stones', 'Nobody: it’s a draw'], 1,
      ['Stones aren’t counted in Connect 5: with no five, it’s a draw.']);
  }
};

// ---------------------------------------------------------------- Beginner

const gThrees = {
  id: 'g-threes', title: 'Open twos and threes',
  run: async (L) => {
    await pos(L, ['H8', 'J8'], ['F10', 'L6']);
    mark(L, ['H8', 'J8']);
    await L.say(['Lines grow one stone at a time. Two stones side by side with room at both ends are an <b>open two</b>.', 'Add one more and it’s an <b>open three</b>.']);
    mark(L, ['G8', 'K8']);
    await L.ask({ moves: ['G8', 'K8'], say: 'Make an open three: three in a row with both ends free.', wrong: 'Add a stone right next to your two, in row 8.' });
    L.unmark();
    await L.say(['That’s an open three. Next move it could become an <b>open four</b>, with two ends to win at, and nobody can block two ends at once.', 'That’s why an open three is a threat.']);
    await pos(L, ['G8', 'H8', 'J8'], ['F8', 'L6']);
    mark(L, ['F8']);
    await L.say('Here White has blocked one end at F8. This three is <b>closed</b>: it can only become a four with one open end, and a four with one end is easy to block.');
    L.unmark();
    await L.quiz('Black has G8, H8, J8 and White has a stone at F8. Is Black’s three open or closed?', ['Open', 'Closed'], 1,
      ['White’s stone at F8 closes that end, so the three is closed.']);
  }
};

const gBlock3 = {
  id: 'g-block3', title: 'Block an open three at once',
  run: async (L) => {
    await pos(L, ['H8', 'G10'], ['G9', 'H9', 'J9', 'M3']);
    mark(L, ['G9', 'H9', 'J9']);
    await L.say('White has an <b>open three</b>: G9, H9, J9, with both ends free. Block it now, right at one end.');
    mark(L, ['F9', 'K9']);
    const rec = await L.ask({ moves: ['F9', 'K9'], say: 'Block White’s open three at one end.', wrong: 'Block right at an end: one of the glowing points.' });
    L.unmark();
    const [four, block] = rec.id === 'F9' ? ['K9', 'L9'] : ['F9', 'E9'];
    await L.bot(four);
    mark(L, [block]);
    await L.say('White made a four anyway, but it has only one free end now.');
    await L.ask({ moves: [block], say: 'Block the four.', wrong: 'Block the free end of the four.' });
    L.unmark();
    await L.say('Safe. Now see what happens when the open three is left alone.');
    await pos(L, ['H8', 'G10'], ['G9', 'H9', 'J9', 'M3']);
    await L.bot('M12');
    await L.bot('K9');
    mark(L, ['F9', 'L9']);
    await L.say('Black played somewhere else, and White made an <b>open four</b>: two ends, F9 and L9. Black can block only one.');
    await L.bot('F9');
    await L.bot('L9');
    L.unmark();
    await L.say('White made five. An open three must be answered at once, before it becomes an open four.');
  }
};

const gFour = {
  id: 'g-four', title: 'A four must be answered',
  run: async (L) => {
    await pos(L, ['G8', 'H8', 'J8', 'H6'], ['F8', 'G6', 'K10']);
    mark(L, ['G8', 'H8', 'J8']);
    await L.say('Your three is closed at F8. It can still become a <b>four</b>, and a four is a threat White must answer at once.');
    mark(L, ['K8']);
    await L.ask({ moves: ['K8'], say: 'Make a four.', wrong: 'Extend your three to four: the glowing point.' });
    L.unmark();
    await L.bot('L8');
    await L.say(['White had to block at L8. Whatever White wanted to do, it had to wait.', 'Making threats that must be answered is how you take control of the game.']);
    await pos(L, ['D10', 'H8', 'J9', 'G7'], ['E10', 'F10', 'G10', 'K11'], { turn: 1 });
    await L.bot('H10');
    mark(L, ['E10', 'F10', 'G10', 'H10']);
    await L.say('Now White made a four, E10 to H10. Its other end is blocked by your stone at D10.');
    mark(L, ['J10']);
    await L.ask({ moves: ['J10'], say: 'Answer the four.', wrong: 'White makes five at J10 next: block it.' });
    L.unmark();
  }
};

const gDirections = {
  id: 'g-directions', title: 'Build in more than one direction',
  run: async (L) => {
    await pos(L, ['G7', 'J7', 'H9'], ['G9', 'J9', 'K6']);
    await L.say(['A stone works along four lines at once: across, up and down, and two diagonals.', 'The best stones join your others along several lines.']);
    mark(L, ['H8'], ['G7', 'H8'], ['J7', 'H8'], ['H9', 'H8']);
    await L.say('H8 touches all three of your stones: diagonally to G7, diagonally to J7, and straight to H9.');
    await L.ask({ moves: ['H8'], say: 'Place the stone that joins all three.', wrong: 'The glowing point joins your three stones.' });
    L.unmark();
    await L.bot('H7');
    await L.say('Now you have twos in three directions. Each could grow into a three, and White can’t stop them all.');
    await L.quiz('Which stone is usually stronger?', ['One far from my other stones', 'One that joins my stones in several directions'], 1,
      ['A lonely stone makes one line at best. Stones that work together make threats faster.']);
  }
};

const gCentre = {
  id: 'g-centre', title: 'The centre',
  run: async (L) => {
    await pos(L, [], []);
    await L.say(['A stone in the middle can make five along any of its four lines, in many places.', 'A stone near the edge runs out of room: lines toward the edge stop there.']);
    const centre = ['G7', 'H7', 'J7', 'G8', 'H8', 'J8', 'G9', 'H9', 'J9'];
    mark(L, centre);
    const rec = await L.ask({ moves: centre, say: 'Start in the centre: any glowing point.', wrong: 'Stay in the middle of the board: one of the glowing points.' });
    L.unmark();
    await L.bot(free(L, rec.id === 'H8' ? 'J9' : 'H8', 'G9'));
    await L.say('White answers close by: the fight is in the middle, where both sides have room.');
    await L.quiz('Which has more room to make five: a stone in a corner or one in the centre?', ['In a corner', 'In the centre'], 1,
      ['A corner stone can only go two ways along each line, and soon hits the edge. The centre has room everywhere.']);
  }
};

export const TRACKS = [
  { id: 'basics', title: 'Basic moves', practice: 2, lessons: [bPlacing, bFive, bBlocking, bFull] },
  { id: 'beginner', title: 'Beginner', practice: 4, lessons: [gThrees, gBlock3, gFour, gDirections, gCentre] }
];
