// Go lessons: four tracks for the lesson engine (shared/src/tutorial/engine.js). Points are named by a column letter (A–T, no I) and
// a row number from Black's side: E5 is the centre of 9×9.
//
// Every position and move here is played through the rules by tests/lessons.test.mjs, which also checks what the lessons claim: that
// the capture takes the stones it says, the ladder reaches the edge, the net holds, the race is won, the snapback snaps back. While
// a lesson waits for a move, the glowing points are exactly the moves it accepts (the lessons walker plays a glowing point; with
// nothing glowing, the move is Pass or Done, pressed through its button).
import { chainAt } from '../board.js';

/** A position: black and white stones by name, the side to move, the board size (9 unless given), the mode (Go unless given) */
const pos = (L, black, white, { turn = 0, size = 9, mode = 'go', target = 1, komi = null, side = turn } = {}) => {
  const setup = { size, black, white, turn, mode, target, ...(komi !== null ? { komi } : {}) };
  return L.setup(setup, { options: { size, mode, target, setup }, side });
};
/** Board points from names */
const pts = (L, ...names) => names.map((n) => L.point(n));
/** Glow some points and draw arrows, after clearing the old marks: mark(L, ['E5'], ['E5', 'F6']) */
function mark(L, glow, ...arrows) {
  L.unmark();
  if (glow.length) L.glow(pts(L, ...glow));
  for (const [a, b] of arrows) L.arrow(L.point(a), L.point(b));
}
/** The first of these points that is still free to play (a scripted reply that works whatever you played) */
const free = (L, ...names) => names.find((n) => L.match.find(n));
/** Asks for one of these points, glowing them; clears the marks after */
async function askAt(L, names, say, wrong = 'Try one of the glowing points.') {
  mark(L, names);
  const rec = await L.ask({ moves: names, say, wrong });
  L.unmark();
  return rec;
}
/** Asks for a pass, or Done in the count: no point glows, the button does it */
async function askButton(L, id, say, wrong) {
  L.unmark();
  return L.ask({ moves: [id], say, wrong });
}
const stones = (k) => `${k} stone${k === 1 ? '' : 's'}`;

// ---------------------------------------------------------------- Basic

const bPlacing = {
  id: 'b-placing', title: 'Placing stones',
  run: async (L) => {
    await pos(L, [], []);
    await L.say(['Hi, I’m Pip! Let’s learn Go, the oldest board game still played.', 'Stones go on the <b>points</b>, where the lines cross, not in the squares.']);
    await L.say('Black moves first. The small dots are the <b>star points</b>: good places to start on a 9×9 board.');
    const first = await askAt(L, ['C3', 'G3', 'C7', 'G7', 'E5'], 'Place your stone on one of the glowing star points.', 'Pick one of the glowing star points.');
    await L.bot(free(L, first.id === 'G7' ? 'C3' : 'G7', 'C7'));
    await L.say(['White answered. Players take turns, one stone each.', 'Stones never move. A stone stays where it is placed, unless it is captured: the next lesson.']);
    const near = { C3: ['C5', 'E3'], G3: ['G5', 'E3'], C7: ['C5', 'E7'], G7: ['G5', 'E7'], E5: ['E3', 'C5'] }[first.id];
    await askAt(L, near, 'Place another stone, two points from your first: stones that work together claim more of the board.');
    await L.bot(free(L, 'G3', 'C7', 'C3'));
    await L.quiz('Where do the stones go?', ['In the squares', 'On the points where the lines cross'], 1, ['Not in Go: stones go on the crossing points.']);
    await L.quiz('Can a stone move once it is placed?', ['Yes, one step at a time', 'No: it stays, unless it is captured'], 1, ['Stones never move in Go. They can only be captured.']);
  }
};

const bCapture = {
  id: 'b-capture', title: 'Liberties and capture',
  run: async (L) => {
    await pos(L, ['D5', 'E6'], ['E5']);
    mark(L, ['E4', 'F5']);
    await L.say(['A stone’s <b>liberties</b> are the empty points next to it: up, down, left and right (not the diagonals).', 'White’s stone on E5 had four. Your stones took two: two are left, glowing.']);
    const r = await askAt(L, ['E4', 'F5'], 'Take another liberty: play on one of them.');
    await L.say('White has one liberty left. A stone with one liberty left is in <b>atari</b>: it can be captured next move.');
    await L.bot('B7');
    const last = r.id === 'E4' ? 'F5' : 'E4';
    const cap = await askAt(L, [last], 'White played elsewhere. Fill the last liberty: capture!');
    L.check(() => cap.captured.length === 1);
    await L.say('Captured! The stone comes off the board. Each stone you capture is a point for you.');
    await pos(L, ['C5', 'D6', 'E6', 'F5', 'D4'], ['D5', 'E5', 'H3']);
    mark(L, ['D5', 'E5']);
    await L.say('Stones side by side, along the lines, form a <b>group</b> and share their liberties. These two white stones have one left.');
    const cap2 = await askAt(L, ['E4'], 'Capture both at once: fill the group’s last liberty.');
    L.check(() => cap2.captured.length === 2);
    await L.say('Two stones in one go. A group is captured when its last liberty is filled.');
    await L.quiz('How many liberties does a single stone in a corner have?', ['2', '3', '4'], 0, ['', 'Count the empty points next to it: a corner stone has only two.', 'A corner stone has only two neighbours on the board.']);
  }
};

const bCaptureGo = {
  id: 'b-capture-go', title: 'Capture Go on 5×5',
  run: async (L) => {
    await pos(L, ['B3', 'C2'], ['C3', 'D3'], { size: 5, mode: 'capture' });
    await L.say(['<b>Capture Go</b> is the best way to start: the first to capture a stone wins.', 'It’s played on a small 5×5 board, and it’s on the menu.']);
    mark(L, ['C3', 'D3']);
    await L.say('White’s two stones share four liberties: C4, D4, E3 and D2.');
    const r = await askAt(L, ['C4', 'D4', 'E3', 'D2'], 'Take one of them.');
    await L.bot(free(L, ...{ C4: ['D4', 'E3'], D4: ['C4', 'D2'], E3: ['D4', 'C4'], D2: ['D4', 'C4'] }[r.id]));
    L.check((m) => !m.over);
    await L.say('White added a stone to the group: more liberties again. Stones that stay connected are hard to capture.');
    await pos(L, ['A2', 'B3', 'C2', 'C4'], ['B2', 'C3', 'D3'], { size: 5, mode: 'capture' });
    mark(L, ['B2']);
    await L.say('Now White’s stone on B2 is in atari: one liberty left.');
    await askAt(L, ['B1'], 'Capture it and win.');
    L.check((m) => m.over && m.result.winner === 0);
    await L.say('You captured first: you win the game of Capture Go!');
    await L.quiz('In Capture Go, who wins?', ['Whoever has more stones on the board', 'Whoever captures first'], 1, ['Not in Capture Go: the first capture wins (a setting makes it 3 or 5 stones).']);
  }
};

const bKo = {
  id: 'b-ko', title: 'No suicide, and ko',
  run: async (L) => {
    await pos(L, ['B7', 'G2'], ['D5', 'F5', 'E4', 'E6']);
    mark(L, ['E5']);
    await L.say(['E5 is surrounded by white stones. A black stone there would have <b>no liberties</b> at all.', 'That’s <b>suicide</b>, and it isn’t allowed.']);
    await pos(L, ['D6', 'F6', 'E7', 'C5', 'D4', 'G5', 'F4', 'E3'], ['D5', 'F5', 'E4', 'E6']);
    mark(L, ['E5']);
    await L.say('Here E5 is surrounded again, but now each white stone has only that one liberty left.');
    const cap = await askAt(L, ['E5'], 'Play E5: it captures, so it isn’t suicide.');
    L.check(() => cap.captured.length === 4);
    await L.say('A stone that captures makes its own liberties: always allowed.');
    await pos(L, ['E6', 'D5', 'E4', 'B3'], ['F6', 'G5', 'F4', 'E5', 'H7']);
    mark(L, ['E5']);
    await L.say('Now <b>ko</b>. White’s stone on E5 is in atari.');
    const take = await askAt(L, ['F5'], 'Capture it at F5.');
    L.check(() => take.captured.length === 1);
    mark(L, ['F5']);
    await L.say(['Your stone on F5 is now in atari too: White could take it back at E5…', '…and then you could take back again, forever. So: <b>you can’t retake a ko at once</b>. Play elsewhere first.']);
    L.check((m) => !m.find('E5'));
    await L.bot('C7');
    await askAt(L, ['E5'], 'White played elsewhere. End the ko: fill E5.');
    await L.quiz('Black just took a single stone in a ko. Can White take back at once?', ['Yes', 'No: White must play elsewhere first'], 1, ['That would repeat the position: White must play elsewhere first.']);
  }
};

const bPassing = {
  id: 'b-passing', title: 'Passing and the end',
  run: async (L) => {
    const wall = (c) => [1, 2, 3, 4, 5].map((r) => `${c}${r}`);
    await pos(L, wall('C'), wall('D'), { size: 5, komi: 0.5 });
    await L.say(['This little game is finished: the walls are closed, and nothing is left to take.', 'When you have nothing useful to play, you <b>pass</b>.']);
    await askButton(L, 'pass', 'Press Pass.', 'Press the Pass button.');
    await L.bot('pass');
    L.check((m) => m.state.phase === 'mark');
    await L.say(['Two passes in a row end the game.', 'First, any <b>dead stones</b> are marked: stones that can’t escape capture. Here there are none.']);
    await askButton(L, 'done', 'Press Done to accept the count.', 'Press Done.');
    await L.bot('done');
    L.check((m) => m.over && m.result.winner === 0);
    await L.say(`${L.match.result.reason[0].toUpperCase()}${L.match.result.reason.slice(1)}. The next lesson shows how the count works.`);
    await L.quiz('When does a game of Go end?', ['When the board is full', 'When both players pass, one after the other'], 1, ['Nobody fills the board: the game ends when both pass.']);
  }
};

const bCounting = {
  id: 'b-counting', title: 'Counting the area',
  run: async (L) => {
    // a 7×7: Black's wall on D, White's on E, a dead white stone on A6 in Black's area
    const black = ['D1', 'D2', 'D3', 'D4', 'D5', 'D6', 'D7', 'B5'];
    const white = ['E1', 'E2', 'E3', 'E4', 'E5', 'E6', 'E7', 'A6'];
    await pos(L, black, white, { size: 7, komi: 0.5 });
    await L.play(['pass', 'pass']);
    L.check((m) => m.state.phase === 'mark');
    await L.say(['Both passed. Now the count: Chinese <b>area scoring</b>.', 'Your score is your stones on the board, plus the empty points only you surround.']);
    const dead = L.point('A6');
    if (!L.match.state.dead.includes(dead)) {
      mark(L, ['A6']);
      await L.ask({ moves: ['mark:A6'], say: 'White’s stone on A6 can’t live inside your area. Tap it to mark it dead.', wrong: 'Tap the glowing white stone.' });
      L.unmark();
    }
    mark(L, ['A6']);
    await L.say('The white stone on A6 is <b>dead</b>: it comes off, and its point counts for you. The small squares show who owns each point.');
    L.unmark();
    await L.say('An empty point that touches both colours would belong to nobody. Here the walls meet, so every point has an owner.');
    await L.say('White gets <b>komi</b> for moving second: points added to its score. It’s 7.5 on 9×9 and up; this lesson uses 0.5, so there’s no tie.');
    await askButton(L, 'done', 'Press Done to accept the count.', 'Press Done.');
    await L.bot('done');
    L.check((m) => m.over && m.result.score.black === 28 && m.result.score.white === 21);
    await L.say(`Black: 8 stones and 20 points around them (A6 included). White: 7 stones and 14 points, plus 0.5. ${L.match.result.reason[0].toUpperCase()}${L.match.result.reason.slice(1)}.`);
    await L.quiz('Black has 20 stones on the board and surrounds 10 empty points. What is Black’s area?', ['20', '30', '10'], 1, ['Add the empty points Black surrounds too.', '', 'Add the stones on the board too.']);
  }
};

// ---------------------------------------------------------------- Beginner

const gAtari = {
  id: 'g-atari', title: 'Atari and escaping',
  run: async (L) => {
    await pos(L, ['D5', 'E6'], ['E5']);
    const r = await askAt(L, ['E4', 'F5'], 'Put White’s stone in atari: one liberty left.');
    await L.bot(r.id === 'E4' ? 'F5' : 'E4');
    mark(L, ['E5', L.match.last.move.id]);
    await L.say('White <b>escaped</b>: it extended from its last liberty, and the two stones have three liberties now.');
    await pos(L, ['D5', 'B3'], ['C5', 'D6', 'E5', 'G3']);
    mark(L, ['D5']);
    await L.say('Your turn to escape. Your stone on D5 is in atari: one liberty left, at D4.');
    const run = await askAt(L, ['D4'], 'Extend to D4: run out of the atari.');
    L.check(() => run.at !== undefined && !run.captured.length);
    await L.say('Now your two stones share three liberties: C4, E4 and D3. Safe for now.');
    await pos(L, ['D5', 'E6', 'F5', 'B3'], ['C5', 'D6', 'E5', 'G7']);
    mark(L, ['D5', 'E5']);
    await L.say(['In atari again, on D5. But look: White’s stone on E5 is in atari too, with one liberty at E4.', 'Capturing it is the best escape.']);
    const cap = await askAt(L, ['E4'], 'Capture the white stone at E4.');
    L.check(() => cap.captured.length === 1);
    await L.say('Capturing a stone that’s in atari gives your stones liberties back.');
    await L.quiz('Your stone is in atari. What can save it?', ['Adding a stone so the group has more liberties', 'Waiting', 'Nothing ever'], 0, ['', 'Waiting lets the other side capture it next move.', 'Extending or capturing a neighbour can save it.']);
  }
};

const gLadder = {
  id: 'g-ladder', title: 'Ladders',
  run: async (L) => {
    await pos(L, ['D5', 'E4', 'F4'], ['E5']);
    mark(L, ['E5']);
    await L.say(['A <b>ladder</b>: chase a stone with atari after atari, zig-zag, until it hits the edge.', 'White’s E5 has two liberties.']);
    await askAt(L, ['E6'], 'Atari from above, at E6.');
    await L.bot('F5');
    await askAt(L, ['G5'], 'White ran to F5: two liberties again. Atari from the side, at G5.');
    await L.bot('F6');
    await askAt(L, ['F7'], 'Again: above, at F7.');
    await L.bot('G6');
    await L.say('See the zig-zag? Every time White runs, it has two liberties, and you take one. Here’s the rest of the ladder.');
    await L.play(['H6', 'G7', 'G8', 'H7', 'J7', 'H8', 'H9', 'J8']);
    const cap = await askAt(L, ['J9'], 'White reached the edge with one liberty. Capture the whole chain!');
    L.check(() => cap.captured.length === 8);
    await L.say(`${stones(cap.captured.length)} at once! A ladder works when nothing stands in its way.`);
    await L.quiz('A white stone stood on the ladder’s path, at G7. What happens to the ladder?', ['It still works', 'White connects to it and escapes'], 1, ['When the runner reaches a friendly stone, it gains liberties: the ladder fails. Read it before you start!']);
  }
};

const gNet = {
  id: 'g-net', title: 'Nets',
  run: async (L) => {
    await pos(L, ['D5', 'E4', 'F4', 'D6'], ['E5', 'G7']);
    mark(L, ['E5', 'G7']);
    await L.say(['White’s E5 has two liberties. A ladder would run toward G7, White’s stone: it would fail.', 'Use a <b>net</b>: don’t touch the stone, block its way out.']);
    await askAt(L, ['F6'], 'Play the net at F6.');
    await L.bot('E6');
    await askAt(L, ['E7'], 'White pushed out at E6. Block it at E7: atari.');
    await L.bot('F5');
    const cap = await askAt(L, ['G5'], 'White pushed the other way, to F5: one liberty left. Capture.');
    L.check(() => cap.captured.length === 3);
    await L.say('The net held. A net is slower than an atari, but it can’t be broken by a stone far away.');
    await L.quiz('When does a net beat a ladder?', ['When the ladder would run into the other side’s stone', 'Never'], 0, ['', 'Here the ladder failed because of G7, and the net still worked.']);
  }
};

const gConnect = {
  id: 'g-connect', title: 'Connecting and cutting',
  run: async (L) => {
    await pos(L, ['E5', 'C3'], ['D5', 'E4', 'G7']);
    mark(L, ['D5', 'E4']);
    await L.say('White’s two stones touch only at a corner. D4 is the point where they’d join: the <b>cutting point</b>.');
    await askAt(L, ['D4'], 'Cut White apart at D4.');
    await L.say('Now White has two weak stones instead of one group. Separated stones are easier to attack.');
    await pos(L, ['D5', 'E4', 'C7'], ['E5', 'G3']);
    mark(L, ['D4']);
    await L.say('Your stones have the same weakness: White’s E5 threatens to cut at D4.');
    await askAt(L, ['D4'], 'Connect at D4.');
    await L.say('Connected: one strong group, its liberties shared.');
    await L.quiz('Which is usually stronger?', ['One connected group', 'Two separate stones'], 0, ['', 'Separate stones each have fewer liberties: one group is stronger.']);
  }
};

const gEyes = {
  id: 'g-eyes', title: 'Two eyes to live',
  run: async (L) => {
    const black = ['B1', 'B2', 'C2', 'D2', 'E2', 'F2', 'F1'];
    const white = ['A1', 'A2', 'A3', 'B3', 'C3', 'D3', 'E3', 'F3', 'G3', 'G2', 'G1', 'J9'];
    await pos(L, black, white);
    mark(L, ['C1', 'D1', 'E1']);
    await L.say(['Your group is surrounded. Its only liberties are inside: C1, D1 and E1.', 'An empty point inside a group is an <b>eye</b>. With one eye, the group can be captured; with <b>two eyes</b>, never.']);
    await askAt(L, ['D1'], 'Split the space in two: play the middle, D1.');
    mark(L, ['C1', 'E1']);
    await L.say(['Two eyes: C1 and E1. White can’t play in either: a stone there would have no liberties and capture nothing.', 'Your group lives forever.']);
    L.check((m) => !m.find('C1') && !m.find('E1'));
    await pos(L, black, white, { turn: 1, side: 0 });
    await L.say('If White plays D1 first, the space can’t be split. Watch.');
    await L.bot('D1');
    mark(L, ['C1', 'E1']);
    await L.say('Now your eye space is broken: whatever you do, White can fill it and capture the group. The middle point is the <b>vital point</b>.');
    L.unmark();
    await L.quiz('How many eyes does a group need to live?', ['One', 'Two'], 1, ['One eye can be filled: the last stone in it captures. Two eyes can’t.']);
    await pos(L, ['B1', 'B2', 'C2', 'D2', 'E2', 'F2', 'F1', 'G4'], white.filter((w) => w !== 'J9'));
    await askAt(L, ['D1'], 'One more time: make your two eyes.');
  }
};

// ---------------------------------------------------------------- Intermediate

const iOpening = {
  id: 'i-opening', title: 'The 9×9 opening',
  run: async (L) => {
    await pos(L, [], []);
    await L.say(['The opening: <b>corners first, then sides, then the centre</b>.', 'In a corner, two edges help you surround points. On a side, one. In the centre, none.']);
    const CORNERS = ['C3', 'G3', 'C7', 'G7'];
    const c = await askAt(L, CORNERS, 'Take a corner: a glowing point.');
    await L.bot({ C3: 'G7', G7: 'C3', C7: 'G3', G3: 'C7' }[c.id]);
    const corner2 = await askAt(L, CORNERS.filter((p) => L.match.find(p)), 'White took the opposite corner. Take another one.');
    await L.bot(CORNERS.find((p) => L.match.find(p)));
    L.check(() => corner2.at !== undefined);
    await L.say('With the corners taken, the sides come next: a stone between your corners claims the side.');
    const sides = ['E3', 'C5', 'G5', 'E7'].filter((p) => L.match.find(p));
    await askAt(L, sides, 'Take a side point.');
    await L.bot(free(L, 'E5', ...sides));
    await L.quiz('Why do players take the corners first?', ['The edges help surround points there', 'The centre is worth nothing'], 0, ['', 'The centre counts too, but it takes the most stones to surround.']);
  }
};

const iShape = {
  id: 'i-shape', title: 'Good and bad shape',
  run: async (L) => {
    await pos(L, ['D4', 'E4', 'C7'], ['G6', 'E6']);
    mark(L, ['D4', 'E4', 'D5']);
    await L.say(['D5 would make an <b>empty triangle</b>: three stones bunched in an L. They cover few new points and share their liberties.', 'It’s the classic bad shape.']);
    await askAt(L, ['D6', 'C5', 'F5'], 'Play a stone that keeps its distance instead: a jump or a diagonal.');
    await L.bot(free(L, 'F4', 'F3'));
    await pos(L, ['D5', 'E6', 'F5', 'B3'], ['E5', 'G3']);
    mark(L, ['E4']);
    await L.say('Capturing one stone with four stones around it leaves a diamond: the <b>ponnuki</b>, the strongest shape. “A ponnuki is worth thirty points,” goes the proverb.');
    const cap = await askAt(L, ['E4'], 'Capture at E4 and make the ponnuki.');
    L.check(() => cap.captured.length === 1);
    await pos(L, ['C3', 'E3', 'G7'], ['D5', 'F5', 'B6']);
    mark(L, ['D3']);
    await L.say(['Your stones on C3 and E3 have a gap at D3: White could push in there and cut.', 'Guard it with a <b>tiger’s mouth</b>: a stone at D4 makes D3 a point where a white stone would be in atari at once.']);
    await askAt(L, ['D4'], 'Make the tiger’s mouth: D4.');
    L.check((m) => { const x = m.copy(); x.play('D3'); return chainAt(x.state.b, 9, L.point('D3')).libs.length === 1; });
    await L.quiz('Which is bad shape?', ['The empty triangle', 'The ponnuki', 'The tiger’s mouth'], 0, ['', 'The ponnuki is the strongest shape there is.', 'The tiger’s mouth is good shape: it guards a cut.']);
  }
};

const iKilling = {
  id: 'i-killing', title: 'Killing shapes',
  run: async (L) => {
    // White's group on the bottom edge with three empty points inside: the straight three
    const white = ['B1', 'B2', 'C2', 'D2', 'E2', 'F2', 'F1'];
    const black = ['A1', 'A2', 'A3', 'B3', 'C3', 'D3', 'E3', 'F3', 'G3', 'G2', 'G1', 'J9'];
    await pos(L, black, white);
    mark(L, ['C1', 'D1', 'E1']);
    await L.say(['White’s group has three empty points in a row inside: a <b>straight three</b>.', 'Whoever plays the middle decides: White makes two eyes there; you make one.']);
    await askAt(L, ['D1'], 'Kill it: play the vital point, D1.');
    await L.bot('C1');
    mark(L, ['E1']);
    const cap = await askAt(L, ['E1'], 'White took C1 (your D1 is in atari). Play E1: it captures the whole group.');
    L.check(() => cap.captured.length === 8);
    await L.say(`${stones(cap.captured.length)}! An eye space of three in a row is dead if you take its middle first.`);
    // the bulky five: a square of four and one more; the vital point is the middle of the bulk
    await pos(L, ['A1', 'A2', 'A3', 'A4', 'B4', 'C4', 'D4', 'E4', 'E3', 'F3', 'F2', 'F1', 'J9'], ['B1', 'B2', 'B3', 'C3', 'D3', 'D2', 'E2', 'E1']);
    mark(L, ['C1', 'C2', 'D1']);
    await L.say('Now three points in an L: the <b>bent three</b>. Its vital point is the corner of the L.');
    await askAt(L, ['C1'], 'Play the bent three’s vital point, C1.');
    await L.say('White can’t make two eyes any more. The big shapes have vital points too: a <b>bulky five</b> (a square of four and one more) dies to its middle point, and a <b>bent four in the corner</b> can be killed through a ko.');
    await L.quiz('Which of these lives, even if you play first?', ['A straight three', 'A straight four', 'A bent three'], 1, ['The straight three dies to its middle.', '', 'The bent three dies to its corner point.']);
  }
};

const iKoFight = {
  id: 'i-ko-fight', title: 'Ko fights',
  run: async (L) => {
    const black = ['E6', 'D5', 'E4', 'C8', 'B7', 'B6', 'H8', 'G9'];
    const white = ['F6', 'G5', 'F4', 'E5', 'D8', 'C9', 'G8', 'D3', 'C4'];
    await pos(L, black, white);
    mark(L, ['F5']);
    await L.say('A <b>ko fight</b>: both sides want the ko. You take it first.');
    await askAt(L, ['F5'], 'Take the ko at F5.');
    await L.say('White can’t retake at once. So White plays a <b>ko threat</b>: a move so big you must answer it.');
    await L.bot('C7');
    mark(L, ['C8']);
    await L.say('White’s C7 puts your C8 stone in atari.');
    await askAt(L, ['B8'], 'Answer the threat: connect at B8.');
    await L.bot('E5');
    L.check((m) => !m.find('F5'));
    await L.say('White retook the ko. Now you can’t retake at once: you need a threat of your own. White’s G8 has two liberties.');
    await askAt(L, ['F8'], 'Threaten: atari on G8, at F8.');
    await L.bot('G7');
    await askAt(L, ['F5'], 'White answered. Now retake the ko!');
    await L.bot('B2');
    await askAt(L, ['E5'], 'White ran out of threats. End the ko: connect at E5.');
    await L.say('You won the ko fight: you had more threats. Count them before you start one.');
    await L.quiz('What decides a ko fight?', ['Who has more ko threats', 'Who took the ko first'], 0, ['', 'The first take doesn’t matter if the other side has more threats.']);
  }
};

const iSente = {
  id: 'i-sente', title: 'Sente and gote',
  run: async (L) => {
    // White's D5 pokes into Black's side: an atari at E5 is sente (White must connect at D6); G5 then is gote
    await pos(L, ['C4', 'C5', 'D4', 'E4', 'F4'], ['C7', 'D7', 'E7', 'F7', 'D5']);
    mark(L, ['E5']);
    await L.say(['A move is <b>sente</b> when it threatens something the other side must answer: you keep the move.', 'A move is <b>gote</b> when it doesn’t: the other side then plays where it likes.']);
    await askAt(L, ['E5'], 'E5 puts White’s D5 in atari: sente. Play it.');
    await L.bot('D6');
    await L.say('White had to connect at D6. And it’s your turn again: that’s the point of sente.');
    await askAt(L, ['G5'], 'Now the gote move: G5 extends your border, but threatens nothing.');
    await L.bot('G6');
    await L.say('Endgame rule: play your sente moves first, and your biggest gote move after.');
    await L.quiz('You play a move and the other side doesn’t need to answer. Was it…', ['Sente', 'Gote'], 1, ['Sente means they must answer. Without a threat, it’s gote.']);
  }
};

// ---------------------------------------------------------------- Advanced

const aRaces = {
  id: 'a-races', title: 'Capturing races',
  run: async (L) => {
    await pos(L, ['D1', 'D2', 'D3', 'B3', 'C4', 'H8'], ['C1', 'C2', 'C3', 'D4', 'H2']);
    mark(L, ['C1', 'C2', 'C3', 'D1', 'D2', 'D3']);
    await L.say(['A <b>capturing race</b>: your three stones on D and White’s three on C can’t escape. Whoever captures first wins.', 'Count liberties: yours are E1, E2 and E3 (three). White’s: B1 and B2 (two).']);
    await askAt(L, ['B2'], 'You’re ahead. Take one of White’s liberties from the outside: B2.');
    await L.bot('E2');
    const cap = await askAt(L, ['B1'], 'White took one of yours. You still lead: capture at B1.');
    L.check(() => cap.captured.length === 3);
    await L.say('Three liberties against two, and your move: the race was yours. Fill the outside liberties first, and count before you start.');
    await L.quiz('Your group has 2 liberties, the other has 3, and it’s your move. Who wins the race?', ['You', 'They do'], 1, ['After your move it’s 2 against 2, and their move: they fill your last liberty first.']);
  }
};

const aTesuji = {
  id: 'a-tesuji', title: 'Tesuji: snapback, throw-in, squeeze',
  run: async (L) => {
    await pos(L, ['B1', 'B2', 'B3', 'C3', 'D3', 'E3', 'F3', 'F2', 'F1', 'H7'], ['C1', 'C2', 'D2', 'E2', 'H3', 'G4']);
    mark(L, ['D1']);
    await L.say(['A <b>tesuji</b> is a clever move that does more than it seems.', 'The <b>snapback</b>: offer a stone. If White takes it, you take more back.']);
    await askAt(L, ['D1'], 'Throw a stone in at D1. White can capture it, but look what follows.');
    await L.bot('E1');
    L.check((m) => m.last.captured.length === 1);
    mark(L, ['D1']);
    const snap = await askAt(L, ['D1'], 'White took your stone, and now has one liberty: D1. Snap back!');
    L.check(() => snap.captured.length === 5);
    await L.say([`${stones(snap.captured.length)} for one.`, 'Your first D1 was a <b>throw-in</b>: a stone played where it can be taken at once, to steal a liberty or spoil an eye.']);
    await pos(L, ['B1', 'B2', 'B3', 'C3', 'D3', 'E3', 'F3', 'F2', 'F1', 'H7'], ['C1', 'C2', 'D2', 'E2', 'H3', 'G4']);
    await L.say('A <b>squeeze</b> strings these together: throw in, let them take, atari again, until the group is so short of liberties that it can’t escape.');
    await L.quiz('In a snapback, what happens after the other side captures your stone?', ['You capture more of theirs at once', 'You lose the stone for nothing'], 0, ['', 'That’s the point of the snapback: their capture leaves them in atari.']);
  }
};

const aInvasion = {
  id: 'a-invasion', title: 'Invasion and reduction on 13×13',
  run: async (L) => {
    const black = ['D4', 'D10', 'D7', 'C9', 'G3'];
    const white = ['K4', 'K10', 'K7', 'L9', 'G10'];
    await pos(L, black, white, { size: 13 });
    await L.say(['White has a big framework on the right. You can <b>invade</b> it, playing inside to live, or <b>reduce</b> it, pressing from outside.', 'Under a star point, the 3-3 point is the classic invasion.']);
    const inv = await askAt(L, ['L3'], 'Invade at the 3-3 point, L3.');
    await L.bot('L4');
    await askAt(L, ['M4', 'K3'], 'White blocked from above. Make room to live: crawl along the edge.');
    await L.bot(free(L, 'M5', 'J3', 'K2'));
    await L.say('Your corner stones can live small. White gets outside strength, but its framework shrank.');
    mark(L, ['H7', 'H8']);
    await L.say('A <b>reduction</b> works from the outside: a stone near White’s framework, but not so deep that it’s cut off.');
    await askAt(L, ['H7', 'H8'], 'Reduce: play a glowing point.');
    await L.bot(free(L, 'J6', 'J8'));
    L.check(() => inv.at !== undefined);
    await L.quiz('Which is safer: an invasion or a reduction?', ['A reduction', 'An invasion'], 0, ['', 'An invasion must live inside the other side’s area; a reduction can always run to the centre.']);
  }
};

const aInfluence = {
  id: 'a-influence', title: 'Influence versus territory',
  run: async (L) => {
    const black = ['C3', 'D3', 'E3', 'F3', 'C4', 'G2'];
    const white = ['C2', 'D2', 'E2', 'F2', 'B3', 'H8'];
    await pos(L, black, white, { size: 9 });
    mark(L, ['C3', 'D3', 'E3', 'F3']);
    await L.say(['White took the bottom edge: <b>territory</b>, points that are sure now.', 'You have a wall facing the board: <b>influence</b>, power to make more points later.']);
    await L.say('Don’t use a wall to make a few points right next to it. Use it from a distance: play where the wall helps you build or attack.');
    await askAt(L, ['E6', 'D6', 'F6'], 'Build on your wall: a stone higher up, facing the open board.');
    await L.bot(free(L, 'H5', 'G6'));
    await L.say('Your wall and the new stone frame the middle. Territory now, or influence for later: both are fair, if you use the influence.');
    await L.quiz('A wall facing the open board is best used…', ['To build or attack at a distance', 'To add stones right next to it'], 0, ['', 'Stones right next to a wall add little: it’s already strong.']);
  }
};

const aOpenings19 = {
  id: 'a-openings19', title: 'A first look at 19×19 and joseki',
  run: async (L) => {
    await pos(L, [], [], { size: 19 });
    await L.say(['The full board: 19×19, the same rules on a bigger battlefield.', 'Corners still come first. The usual opening points are the <b>star point</b> (4-4), the <b>3-4 point</b>, and the <b>3-3 point</b>.']);
    const c = await askAt(L, ['Q16', 'R16', 'Q17', 'D4', 'C4', 'D3'], 'Take a corner: a star point or a 3-4 point.');
    const upper = c.id[0] === 'Q' || c.id[0] === 'R';
    await L.bot(upper ? 'D16' : 'Q16');
    await askAt(L, upper ? ['D4', 'Q4'] : ['D16', 'Q4'], 'White took another corner. Take one of the two left.');
    await L.say('A <b>joseki</b> is a standard sequence in a corner, fair to both sides. Here is a common one: a star point, and the 3-3 invasion under it.');
    await pos(L, ['D4', 'Q16', 'Q4'], ['D16', 'R10'], { size: 19, turn: 1 });
    await L.play(['C3', 'D3', 'C4', 'C5', 'B5', 'B6', 'B4']);
    mark(L, ['C3', 'C4', 'B4', 'B5'], ['D4', 'D7']);
    await L.say('White lives small in the corner. You have a strong wall facing the board. Fair, and still you move next.');
    await askAt(L, ['D10', 'C10', 'D9'], 'Use your wall: a stone far up the side.');
    await L.quiz('What is a joseki?', ['A standard, fair corner sequence', 'A way to capture any group'], 0, ['', 'Joseki are corner sequences both sides can accept; they don’t capture anything by themselves.']);
  }
};

export const TRACKS = [
  { id: 'basics', title: 'Basic', practice: 2, lessons: [bPlacing, bCapture, bCaptureGo, bKo, bPassing, bCounting] },
  { id: 'beginner', title: 'Beginner', practice: 4, lessons: [gAtari, gLadder, gNet, gConnect, gEyes] },
  { id: 'intermediate', title: 'Intermediate', practice: 6, lessons: [iOpening, iShape, iKilling, iKoFight, iSente] },
  { id: 'advanced', title: 'Advanced', practice: 8, lessons: [aRaces, aTesuji, aInvasion, aInfluence, aOpenings19] }
];
