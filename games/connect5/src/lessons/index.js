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

// ---------------------------------------------------------------- Intermediate

const iFourThree = {
  id: 'i-four3', title: 'The four-three',
  run: async (L) => {
    await pos(L, ['E8', 'F8', 'G8', 'H6', 'H7'], ['D8', 'G9', 'J6', 'K10', 'F5']);
    mark(L, ['E8', 'F8', 'G8', 'H6', 'H7']);
    await L.say(['Two of your lines meet at one point: a closed three across, and an open two up the H column.', 'A stone there makes a <b>four</b> and an <b>open three</b> at once: a <b>four-three</b>.']);
    mark(L, ['H8']);
    await L.ask({ moves: ['H8'], say: 'Make the four-three.', wrong: 'The point where both lines meet is glowing.' });
    L.unmark();
    await L.bot('J8');
    await L.say('White had to block the four at J8. That left your open three free.');
    await openFourThenFive(L, ['H5', 'H9'], { H9: ['H10', 'H5'], H5: ['H4', 'H9'] });
    await L.say('The four-three: White must stop the four, and the three becomes an open four. It’s the most common way to win.');
  }
};

const iThreeThree = {
  id: 'i-three3', title: 'The three-three',
  run: async (L) => {
    await pos(L, ['F8', 'G8', 'H6', 'H7'], ['G10', 'L7', 'E5', 'L11']);
    mark(L, ['F8', 'G8', 'H6', 'H7']);
    await L.say('Two open twos, one across and one up, meet at H8. A stone there makes <b>two open threes at once</b>: a three-three.');
    mark(L, ['H8']);
    await L.ask({ moves: ['H8'], say: 'Make the three-three.', wrong: 'The glowing point makes two open threes.' });
    L.unmark();
    await L.bot('J8');
    await L.say('White blocked the three across. The one up the H column is still open.');
    await openFourThenFive(L, ['H5', 'H9'], { H9: ['H10', 'H5'], H5: ['H4', 'H9'] });
    await L.say('White can answer one open three, never two. (Renju, the tournament version, forbids Black the three-three for this very reason: it’s too strong.)');
  }
};

const iVcf = {
  id: 'i-vcf', title: 'Winning with fours (VCF)',
  run: async (L) => {
    await pos(L, ['E8', 'F8', 'G8', 'H9', 'H10', 'K7', 'L7'], ['D8', 'H11', 'G10', 'L9', 'E5', 'N12', 'C11']);
    await L.say(['A four must always be answered, and the answer is forced: one point.', 'So a chain of fours gives your opponent no time at all. That’s a <b>VCF</b>, a victory by continuous fours.']);
    mark(L, ['H8']);
    await L.ask({ moves: ['H8'], say: 'First four: across row 8.', wrong: 'Start with the glowing point: it makes a four across.' });
    L.unmark();
    await L.bot('J8');
    mark(L, ['H7']);
    await L.say('Forced. Now your column H has H8, H9 and H10.');
    await L.ask({ moves: ['H7'], say: 'Second four: up the H column.', wrong: 'The glowing point makes a four in the H column.' });
    L.unmark();
    await L.bot('H6');
    await L.say('Forced again. And H7 just joined your two stones in row 7, K7 and L7, with one gap at J7.');
    await openFourThenFive(L, ['J7'], { J7: ['G7', 'M7'] }, 'Fill the gap: an open four in row 7.');
    await L.say('Three moves, each one forced, and White never had a move of its own. Look for chains of fours: the bot does!');
  }
};

const iDefend4 = {
  id: 'i-defend4', title: 'Defending with your own fours',
  run: async (L) => {
    await pos(L, ['F7', 'F8', 'F9', 'J7'], ['F6', 'G10', 'H10', 'J10', 'L8']);
    mark(L, ['G10', 'H10', 'J10']);
    await L.say('White has an open three in row 10. You must answer it. But look at your column F.');
    mark(L, ['F10'], ['F9', 'F10']);
    await L.say('F10 blocks White’s three at one end, and makes a <b>four</b> of your own: F7 to F10.');
    await L.ask({ moves: ['F10'], say: 'Block with a four.', wrong: 'The glowing point blocks and makes a four.' });
    L.unmark();
    await L.bot('F11');
    await L.say(['White had to answer your four at F11, and its three is closed now: G10 to J10 can only become a four you can block.', 'Your defence came with a threat, so you kept the initiative.']);
    await L.quiz('White has an open three, and you can make a four on one of its ends. What’s best?', ['Ignore White’s three', 'Make the four that blocks it'], 1,
      ['An open three ignored becomes an open four. Block it, with a four of your own if you can.']);
  }
};

const iTempo = {
  id: 'i-tempo', title: 'Tempo: keep the initiative',
  run: async (L) => {
    await pos(L, ['G8', 'H8', 'J9'], ['F9', 'J7', 'K10']);
    await L.say(['Every open three and every four must be answered. While you make them, your opponent only answers.', 'That’s called having the <b>initiative</b>, or tempo.']);
    mark(L, ['F8', 'J8']);
    const rec = await L.ask({ moves: ['F8', 'J8'], say: 'Make an open three across row 8.', wrong: 'Extend your two in row 8: a glowing point.' });
    L.unmark();
    await L.bot(rec.id === 'J8' ? 'K8' : 'E8');
    await L.say('White had to block your three. It played where you made it play, not where it wanted to.');
    await L.quiz('Why did White play there instead of building its own line?', ['It liked that point', 'It had to stop my open three'], 1,
      ['White had no choice: an open three left alone becomes an open four.']);
    await L.say('Strong players keep making threats until one of them becomes a double threat. Give your opponent time, and it will start its own.');
  }
};

// ---------------------------------------------------------------- Advanced

const aVct = {
  id: 'a-vct', title: 'Winning with threats (VCT)',
  run: async (L) => {
    await pos(L, ['E12', 'F11', 'G8', 'H10', 'J11'], ['K8', 'D9', 'M5', 'F13', 'L12']);
    await L.say(['A chain of fours (VCF) is the surest win. When there isn’t one, open threes can force the way too: a <b>VCT</b>, a victory by continuous threats.', 'An open three must be answered, so it buys you a move, just like a four.']);
    mark(L, ['G10'], ['F11', 'G10']);
    await L.ask({ moves: ['G10'], say: 'Make an open three on the diagonal E12, F11, G10.', wrong: 'The glowing point makes the open three.' });
    L.unmark();
    await L.bot('H9');
    mark(L, ['G9']);
    await L.say(['White blocked at H9. Now G9 makes two open threes at once: G8, G9, G10 up the column, and G9, H10, J11 on the diagonal.', 'Your first three put the second stone in place.']);
    await L.ask({ moves: ['G9'], say: 'Make the three-three.', wrong: 'The glowing point makes two open threes.' });
    L.unmark();
    await L.bot('K12');
    await openFourThenFive(L, ['G7', 'G11'], { G7: ['G11', 'G6'], G11: ['G7', 'G12'] }, 'White blocked the diagonal: make an open four up the column.');
    await L.say('Three, three-three, open four, five. The bot searches for these chains too, at its higher levels.');
  }
};

const aOpenings = {
  id: 'a-openings', title: 'Direct and diagonal openings',
  run: async (L) => {
    await pos(L, [], []);
    await L.say('Openings are named by where White’s first stone goes, next to Black’s centre stone.');
    mark(L, ['H8']);
    await L.ask({ moves: ['H8'], say: 'Start at the centre.', wrong: 'The centre: H8.' });
    L.unmark();
    await L.bot('H9');
    await L.say('White’s stone is straight next to yours: a <b>direct</b> opening.');
    const near = ['G7', 'J7', 'G8', 'J8', 'G9', 'J9', 'H7'];
    mark(L, near);
    await L.ask({ moves: near, say: 'Place your second stone close to both: any glowing point.', wrong: 'Keep it close: one of the glowing points.' });
    L.unmark();
    await pos(L, [], []);
    mark(L, ['H8']);
    await L.ask({ moves: ['H8'], say: 'The centre again.', wrong: 'The centre: H8.' });
    L.unmark();
    await L.bot('J9');
    await L.say('This time White’s stone touches yours only at the corner: a <b>diagonal</b> (or indirect) opening.');
    const diag = ['G7', 'H7', 'J7', 'G8', 'J8', 'G9', 'H9'];
    mark(L, diag);
    await L.ask({ moves: diag, say: 'Your second stone: close to both again.', wrong: 'Keep it close: one of the glowing points.' });
    L.unmark();
    await L.quiz('White’s first stone touches Black’s only at a corner. Which opening is that?', ['Direct', 'Diagonal'], 1, ['Direct means straight next to it; touching at the corner is diagonal.']);
    await L.say('In both, Black’s best second stones stay within a step or two of the first two. Far away, they don’t help each other.');
  }
};

const aSwap = {
  id: 'a-swap', title: 'Black’s advantage and the Swap opening',
  run: async (L) => {
    await L.setup({ black: [], white: [], turn: 0 }, { options: { size: 15, swap: true } });
    await L.say(['Moving first is a big advantage. In the 1990s, computers proved that on an open 15×15 board Black can always force a win with perfect play.', 'The <b>Swap opening</b> (a setting) makes it fair.']);
    await L.say('Black places three stones: black, white, black. Watch.');
    await L.play(['H8', 'J9', 'J7']);
    mark(L, ['H8', 'J7', 'J9']);
    await L.say(['Now White chooses: <b>swap</b>, taking the two black stones (the colours change over, and the other player moves next), or play on as White.', 'So Black places the three stones to be as even as possible: a good placing leaves White nothing to gain either way.']);
    L.unmark();
    await L.quiz('If Black places three stones that make a strong black shape, what does White do?', ['Plays on as White', 'Swaps, and takes the strong stones'], 1,
      ['White would swap, and enjoy Black’s strong shape. That’s why Black keeps them even.']);
    await L.bot('swap');
    await L.say('White swapped: the stones changed colour. Black, with one stone now, moves next.');
    mark(L, ['G9', 'K6'], ['H8', 'J7']);
    await L.say('You play Black from here. White’s two stones, H8 and J7, make a diagonal two.');
    await L.ask({ moves: ['G9', 'K6'], say: 'Place a stone at one end of White’s diagonal.', wrong: 'Block the diagonal at one of its glowing ends.' });
    L.unmark();
    await L.say('In this game you choose the Swap opening in Settings, under Rules. Against the bot, it decides to swap or not by searching both choices.');
  }
};

const aRenju = {
  id: 'a-renju', title: 'Renju’s restrictions, in brief',
  run: async (L) => {
    await pos(L, ['F8', 'G8', 'H6', 'H7'], ['G10', 'L7', 'E5', 'L11']);
    await L.say(['Tournaments play <b>Renju</b>, a version that limits Black to balance its first move.', 'In Renju, Black may not make a three-three, a four-four, or six or more in a row. White has no limits.']);
    mark(L, ['H8']);
    await L.say('Here H8 is a three-three. In Renju, Black couldn’t play it. Here, in freestyle, it’s allowed.');
    L.unmark();
    await L.quiz('In Renju, which of these is Black allowed to make?', ['A three-three', 'A four-three', 'Six in a row'], 1,
      ['The three-three is forbidden for Black in Renju.', '', 'Six in a row (an overline) doesn’t count for Black in Renju.']);
    await pos(L, ['E8', 'F8', 'G8', 'H6', 'H7'], ['D8', 'G9', 'J6', 'K10', 'F5']);
    mark(L, ['H8']);
    await L.say('The four-three is Black’s winning shape in Renju. This game’s “Exactly five” setting is close to Renju’s overline rule, but for both colours: six in a row doesn’t win.');
    await L.ask({ moves: ['H8'], say: 'Make the four-three: allowed even in Renju.', wrong: 'The glowing point makes a four and an open three.' });
    L.unmark();
    await L.bot('J8');
    await openFourThenFive(L, ['H5', 'H9'], { H9: ['H10', 'H5'], H5: ['H4', 'H9'] });
  }
};

export const TRACKS = [
  { id: 'basics', title: 'Basic moves', practice: 2, lessons: [bPlacing, bFive, bBlocking, bFull] },
  { id: 'beginner', title: 'Beginner', practice: 4, lessons: [gThrees, gBlock3, gFour, gDirections, gCentre] },
  { id: 'intermediate', title: 'Intermediate', practice: 6, lessons: [iFourThree, iThreeThree, iVcf, iDefend4, iTempo] },
  { id: 'advanced', title: 'Advanced', practice: 8, lessons: [aVct, aOpenings, aSwap, aRenju] }
];
