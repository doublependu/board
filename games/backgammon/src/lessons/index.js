// Backgammon lessons: four tracks for the lesson engine (shared/src/tutorial/engine.js). You play White: your points are numbered 1–24
// from your home board (bottom right, 1–6) round to Black's home board (top right, 19–24); Black's own numbers run the other way (its
// n-point is your 25 − n). Setups give each side's checkers in its own numbers (25: the bar); what isn't on the board is borne off.
// The dice are scripted: a setup's `dice` are yours to play now, and its `rolls` are the dice of the rolls after it, in order.
//
// Plays are named the way players write them ('24/13', '8/5 6/5', '6/4* 6/2*') and looked up among the legal plays when asked, so a
// lesson that names a play that isn't legal fails at once. tests/lessons.test.mjs plays every lesson, every choice, through the rules.
import { describePlay } from '../rules.js';

const START = { w: { 24: 2, 13: 5, 8: 3, 6: 5 }, b: { 24: 2, 13: 5, 8: 3, 6: 5 } };
const start = (more) => ({ ...START, turn: 0, ...more });

const canon = (t) => t.trim().split(/\s+/).sort().join(' ');
const nameOf = (m) => describePlay(m.steps.map((s) => [s.from, s.to, s.hit, s.die]));

/** The ids of legal plays written as players write them */
function plays(L, ...texts) {
  const legal = L.match.legal().filter((m) => m.kind === 'play');
  return texts.map((t) => {
    const m = legal.find((x) => canon(nameOf(x)) === canon(t));
    if (!m) throw new Error(`no legal play "${t}" here (legal: ${legal.map(nameOf).join(', ')})`);
    return m.id;
  });
}
const play = (L, t) => plays(L, t)[0];
/** The legal plays that hit */
const hitting = (L) => L.match.legal().filter((m) => m.kind === 'play' && m.steps.some((s) => s.hit)).map((m) => m.id);
/** Glow some points and draw arrows, after clearing the old marks */
function mark(L, glow, ...pairs) {
  L.unmark();
  if (glow.length) L.glow(glow.map((n) => L.point(n)));
  for (const [a, b] of pairs) L.arrow(L.point(a), L.point(b));
}
const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
/** A setup with the doubling cube on whatever the settings say (the cube lessons need it), and an optional match score */
const withCube = (setup, match = null) => ({ options: { cube: true, match, setup } });

// ---------------------------------------------------------------- Basic moves

const bBoard = {
  id: 'b-board', title: 'The board and the race',
  run: async (L) => {
    await L.setup(start({ dice: [3, 1], rolls: [[6, 4]] }));
    mark(L, range(1, 6));
    await L.say(['Hi, I’m Pip! Let’s learn backgammon.', 'You play <b>White</b>. These six points, bottom right, are your <b>home board</b>: points 1 to 6.']);
    mark(L, [24, 13, 8, 6]);
    await L.say('Your 15 checkers start on 24, 13, 8 and 6. They all travel the same way, toward your home: from high numbers to low. Get all 15 home, then <b>bear them off</b>. The first to bear off all 15 wins.');
    mark(L, [8, 6, 5], [8, 5], [6, 5]);
    await L.say('To start, you rolled <b>3 and 1</b>. Each number moves one checker: 8 down three points to 5, and 6 down one to 5. Two of your checkers on a point make it yours: Black can’t land there.');
    await L.ask({ moves: plays(L, '8/5 6/5'), say: 'Tap the checker on 8, then the ring on 5. Then the checker on 6, then 5.', wrong: 'Make the 5-point: 8 to 5 and 6 to 5.' });
    L.unmark();
    await L.bot('roll');
    await L.bot(play(L, '24/14'));
    await L.say('Black rolled 6 and 4 and ran a back checker toward its home, the other way round. You take turns: roll, then move.');
  }
};

const bMoving = {
  id: 'b-moving', title: 'Moving by the dice',
  run: async (L) => {
    await L.setup(start({ dice: [6, 5], rolls: [[2, 1], [4, 2]] }));
    mark(L, [24, 18, 13], [24, 18], [18, 13]);
    await L.say(['Each die moves one checker that many points: two checkers, or <b>one checker twice</b>.', 'With 6 and 5, run a back checker all the way: 24 to 18 with the 6, then on to 13 with the 5. Players call it the lover’s leap.']);
    await L.ask({ moves: plays(L, '24/13'), say: 'Move a checker from 24 to 13: tap it, then the ring on 13 (or 18, then 13).', wrong: 'Run the back checker from 24 to 13.' });
    L.unmark();
    await L.bot('roll');
    await L.bot(play(L, '13/11 6/5'));
    await L.say('Black played its 2 and 1. Your turn: roll the dice. Tap them in the gap on your side of the board, or press Roll.');
    await L.ask({ moves: ['roll'], say: 'Roll the dice.' });
    mark(L, [8, 6, 4], [8, 4], [6, 4]);
    await L.ask({ moves: plays(L, '8/4 6/4'), say: '4 and 2: make your 4-point, 8 to 4 and 6 to 4.', wrong: 'Make the 4-point: 8 to 4 and 6 to 4.' });
    L.unmark();
  }
};

const bBlots = {
  id: 'b-blots', title: 'Points, blots and hits',
  run: async (L) => {
    await L.setup({ w: { 24: 2, 13: 5, 8: 3, 6: 5 }, b: { 24: 2, 15: 2, 14: 1, 13: 2, 8: 3, 6: 5 }, turn: 0, dice: [3, 2] });
    mark(L, [10], [13, 10]);
    await L.say('Black has two checkers on your 10-point: a <b>point</b>. You can’t land there, so your 3 can’t take a checker from 13 to 10.');
    mark(L, [11], [13, 11]);
    await L.say('One checker alone is a <b>blot</b>. Land on it and you <b>hit</b> it: it goes to the bar, in the middle, and must start again.');
    await L.ask({ moves: hitting(L), say: 'Hit the blot on 11 with your 2, then play the 3 anywhere you like.', wrong: 'Hit Black’s blot on 11: a checker from 13 with the 2.' });
    L.unmark();
    await L.say('Black’s checker is on the bar, and it can’t move anything else until it comes back in. Your own blots can be hit the same way: keep them few.');
  }
};

const bBar = {
  id: 'b-bar', title: 'The bar: coming back in',
  run: async (L) => {
    await L.setup({ w: { 25: 1, 24: 2, 13: 5, 8: 3, 6: 4 }, b: { 24: 2, 13: 5, 8: 3, 6: 3, 4: 2 }, turn: 0, dice: [5, 2] });
    mark(L, range(19, 24));
    await L.say('Your checker on the bar comes back in through <b>Black’s home board</b>: these six points, your 19 to 24. A 5 enters on your 20, a 2 on your 23. While it’s on the bar, nothing else may move.');
    mark(L, ['bar', 20, 23]);
    await L.ask({ any: true, say: 'Bring it in: tap the bar, then a ring. Then play the other number.' });
    L.unmark();
    await L.setup({ w: { 25: 1, 24: 2, 13: 5, 8: 3, 6: 4 }, b: { 24: 2, 13: 4, 8: 2, 6: 3, 4: 2, 3: 2 }, turn: 0, rolls: [[6, 4]] });
    mark(L, [19, 21, 22]);
    await L.say('Here Black holds three points in its home board. Roll, and see what happens.');
    await L.ask({ moves: ['roll'], say: 'Roll the dice.' });
    await L.say('6 and 4: your 19 and 21 are both Black’s. You can’t come in, so you can’t move at all, and the turn passes. The more points a home board holds, the harder it is to enter.');
  }
};

const bDoubles = {
  id: 'b-doubles', title: 'Doubles',
  run: async (L) => {
    await L.setup(start({ dice: [3, 3], rolls: [[6, 6]] }));
    mark(L, [8, 6, 5, 3], [8, 5], [6, 3]);
    await L.say('A <b>double</b> is played four times: 3-3 gives four 3s. Here, two checkers from 8 to 5 and two from 6 to 3 make two new points at once.');
    await L.ask({ moves: plays(L, '8/5(2) 6/3(2)'), say: 'Play 8 to 5 twice and 6 to 3 twice.', wrong: 'Make your 5 and 3 points: two from 8 to 5, two from 6 to 3.' });
    L.unmark();
    await L.bot('roll');
    await L.bot(play(L, '24/18(2) 13/7(2)'));
    await L.say('Black rolled 6-6, the best roll at the start: four 6s, two points made in one go.');
  }
};

const bBearOff = {
  id: 'b-bearoff', title: 'Bearing off',
  run: async (L) => {
    await L.setup({ w: { 6: 3, 5: 3, 4: 3, 3: 2, 2: 2 }, b: { 6: 5, 5: 4, 4: 3, 3: 3 }, turn: 0, dice: [6, 3] });
    mark(L, ['off', 6, 3]);
    await L.say('All your checkers are home, so you may <b>bear off</b>: a 6 takes a checker off the 6-point, a 3 one off the 3-point. Off they go into the tray, on the right.');
    await L.ask({ moves: plays(L, '6/off 3/off'), say: 'Bear off from 6 and from 3: tap a checker, then the tray.', wrong: 'Use each number to bear a checker off: 6 and 3.' });
    L.unmark();
    await L.setup({ w: { 3: 2, 2: 2, 1: 1 }, b: { 6: 5, 5: 4, 4: 3, 3: 3 }, turn: 0, dice: [6, 5] });
    mark(L, [3]);
    await L.say('A number higher than your highest checker bears off from the highest point you have. With 6 and 5 here, two come off the 3-point.');
    await L.ask({ moves: plays(L, '3/off(2)'), say: 'Bear off two from the 3-point.', wrong: 'Both numbers bear off from 3, your highest point.' });
    L.unmark();
  }
};

// ---------------------------------------------------------------- Beginner

const gOpenings = {
  id: 'g-openings', title: 'Good first moves',
  run: async (L) => {
    await L.setup(start({ dice: [6, 1] }));
    mark(L, [13, 8, 7], [13, 7], [8, 7]);
    await L.say('The first moves are well known. The best start is to make points in front of Black’s back checkers. With <b>6-1</b>, make your 7-point (the <b>bar point</b>): 13 to 7 and 8 to 7.');
    await L.ask({ moves: plays(L, '13/7 8/7'), say: 'Make the bar point: 13 to 7 and 8 to 7.', wrong: 'With 6-1: 13 to 7 and 8 to 7.' });
    L.unmark();
    await L.setup(start({ dice: [4, 2] }));
    mark(L, [8, 6, 4], [8, 4], [6, 4]);
    await L.say('<b>4-2</b> makes the 4-point (8 to 4, 6 to 4), and <b>3-1</b> the 5-point, the best point of all.');
    await L.ask({ moves: plays(L, '8/4 6/4'), say: 'Make the 4-point.', wrong: '8 to 4 and 6 to 4.' });
    L.unmark();
    await L.say('The others (6-5: 24/13; 6-4, 5-4, 2-1…) bring checkers down or split the back ones. With practice they become second nature.');
  }
};

const gShots = {
  id: 'g-shots', title: 'Counting shots',
  run: async (L) => {
    await L.setup({ w: { 24: 2, 13: 4, 9: 1, 8: 3, 6: 5 }, b: START.b, turn: 0, dice: [4, 1] });
    mark(L, [9, 1]);
    await L.say(['Your blot on 9 is 8 points in front of Black’s checkers on your 1-point.', 'A blot 8 away is hit only by a 6-2, 5-3, 4-4 or 2-2: 6 rolls of 36. A blot 6 away is hit by any roll with a 6, and 5-1, 4-2, 3-3, 2-2: 17 rolls.']);
    await L.quiz('How many rolls hit a blot 6 points away?', ['11', '17', '24'], 1, ['11 is just the rolls with a 6: add 5-1, 4-2 (two ways each), 3-3 and 2-2.', null, 'Fewer than that: 11 with a 6, and 6 more by combinations.']);
    mark(L, [9, 6, 5], [9, 5], [6, 5]);
    await L.say('Better still: leave no blot at all. 4-1 here makes your 5-point with the blot.');
    await L.ask({ moves: plays(L, '9/5 6/5'), say: 'Make the 5-point: 9 to 5 and 6 to 5.', wrong: 'Cover up: 9 to 5 and 6 to 5 make a point and leave no blot.' });
    L.unmark();
  }
};

const gPrime = {
  id: 'g-prime', title: 'Building a prime',
  run: async (L) => {
    await L.setup({ w: { 24: 2, 13: 3, 11: 1, 10: 1, 8: 2, 6: 4, 5: 2 }, b: START.b, turn: 0, dice: [4, 3] });
    mark(L, [8, 6, 5]);
    await L.say('Points in a row make a wall. Black’s back checkers on your 1-point must jump it: six points in a row, a <b>prime</b>, can’t be jumped at all.');
    mark(L, [11, 10, 7], [11, 7], [10, 7]);
    await L.ask({ moves: plays(L, '11/7 10/7'), say: 'Your checkers on 11 and 10 are builders. Make the 7-point: 11 to 7, 10 to 7.', wrong: 'Bring both builders to 7: 11 to 7 and 10 to 7.' });
    mark(L, [8, 7, 6, 5]);
    await L.quiz('How many points in a row make a full prime?', ['4', '5', '6'], 2, ['Four is a good start, but a 5 or a 6 jumps it.', 'Five is strong, but a 6 still jumps over it.']);
    L.unmark();
    await L.say('Builders are checkers a few points behind where you want a point: the more you have, the more rolls make the point.');
  }
};

const gRace = {
  id: 'g-race', title: 'The race and the pip count',
  run: async (L) => {
    await L.setup({ w: { 6: 4, 5: 4, 4: 3, 3: 2, 2: 2 }, b: { 6: 3, 5: 3, 4: 3, 3: 3, 2: 3 }, turn: 0, dice: [5, 4] });
    mark(L, range(2, 6));
    await L.say(['When the checkers have passed each other, it’s a <b>race</b>. To see who leads, count <b>pips</b>: each checker’s point number, added up. The plates show both counts.', 'You have 66, Black 60. A roll is worth about 8 pips, and you roll first.']);
    await L.quiz('Who leads this race?', ['White', 'Black', 'Even'], 1, ['Rolling first is worth about 4 pips: not enough to make up 6.', null, 'Close, but Black’s 6 pips are more than the half roll you gain by rolling first.']);
    mark(L, [5, 4], [5, 'off'], [4, 'off']);
    await L.ask({ moves: plays(L, '5/off 4/off'), say: 'In a race, bear off as many as you can: 5 off and 4 off.', wrong: 'Take two checkers off: 5 and 4.' });
    L.unmark();
    await L.say('Count often: the pip count tells you whether to race, to hold back, and when to double.');
  }
};

const gCube = {
  id: 'g-cube', title: 'The doubling cube',
  run: async (L) => {
    const S = { w: { 6: 2, 5: 3, 4: 3, 3: 3, 2: 2, 1: 2 }, b: { 6: 3, 5: 3, 4: 3, 3: 3, 2: 3 }, turn: 0, rolls: [[4, 3]] };
    await L.setup(S, withCube(S));
    mark(L, ['cube']);
    await L.say(['The big cube on the bar is the <b>doubling cube</b>. A game starts worth 1 point.', 'Before you roll, you may <b>double</b>: offer to play on for 2. Black then takes (and owns the cube) or drops and loses 1 point.']);
    await L.say('You lead this race, 54 pips to 60, and roll first: a good time to double.');
    await L.ask({ moves: ['double'], say: 'Press Double (or tap the cube).', wrong: 'Double now: you’re well ahead.' });
    await L.bot('take');
    await L.say('Black took: the game is worth 2, and the cube is Black’s. Only Black may double next, to 4.');
    await L.quiz('Black should take a double if it still wins at least…', ['1 game in 2', '1 game in 4', '1 game in 10'], 1, ['Taking wins more than dropping well before that: dropping costs 1 point for sure.', null, 'Too few: taking then loses more than the 1 point a drop costs.']);
    L.unmark();
  }
};

// ---------------------------------------------------------------- Intermediate

const iPrime = {
  id: 'i-prime', title: 'Trapped behind a prime',
  run: async (L) => {
    await L.setup({ w: { 13: 3, 10: 1, 9: 1, 8: 2, 7: 2, 6: 2, 5: 2, 4: 2 }, b: { 24: 1, 13: 5, 8: 3, 6: 5, 5: 1 }, turn: 0, dice: [4, 1] });
    mark(L, [8, 7, 6, 5, 4, 1]);
    await L.say('Five points in a row, 8 to 4, and a Black checker behind them on your 1-point. Only a 6 could get it past… landing on 7, which is yours.');
    mark(L, [13, 10, 9], [13, 9], [10, 9]);
    await L.ask({ moves: plays(L, '13/9 10/9'), say: 'Make it six: 13 to 9 and 10 to 9.', wrong: 'Make your 9-point: 13 to 9 and 10 to 9. Then the wall is six long.' });
    mark(L, range(4, 9).concat([1]));
    await L.quiz('Can Black’s checker on your 1-point get out now?', ['Yes, with a 6', 'No: nothing jumps six points'], 1, ['A 6 lands on your 7-point, and it’s yours.']);
    await L.say('A full prime holds it as long as you keep it. Walk the wall home, point by point, and it can’t ever escape until you open it.');
    L.unmark();
  }
};

const iAnchor = {
  id: 'i-anchor', title: 'Anchors',
  run: async (L) => {
    await L.setup({ w: { 24: 1, 23: 1, 13: 5, 8: 3, 6: 5 }, b: { 13: 3, 9: 2, 8: 3, 6: 3, 5: 2, 4: 2 }, turn: 0, dice: [6, 1] });
    mark(L, [24, 23]);
    await L.say('Your two back checkers are split, each a blot in Black’s home board, and Black has builders aimed at them. A hit there costs a lot.');
    mark(L, [24, 23], [24, 23]);
    await L.say('Two together make an <b>anchor</b>: a point in Black’s home board that can’t be hit and that Black can never close.');
    await L.ask({ moves: plays(L, '24/23 13/7'), say: 'Anchor with the 1 (24 to 23), and bring a checker down with the 6 (13 to 7).', wrong: 'Make the anchor first: 24 to 23 with the 1. Then 13 to 7.' });
    L.unmark();
  }
};

const iBlitz = {
  id: 'i-blitz', title: 'The blitz',
  run: async (L) => {
    await L.setup({ w: { 24: 2, 13: 4, 8: 3, 6: 6 }, b: { 21: 1, 23: 1, 13: 5, 8: 3, 6: 5 }, turn: 0, dice: [4, 2], rolls: [[6, 6]] });
    mark(L, [4, 2]);
    await L.say('Black has two blots in your home board. Hitting both at once, a <b>double hit</b>, puts two on the bar, and every point you hold in your home board makes coming in harder.');
    mark(L, [6, 4, 2], [6, 4], [6, 2]);
    await L.ask({ moves: plays(L, '6/4* 6/2*'), say: 'Hit both: 6 to 4 and 6 to 2.', wrong: 'Hit twice: from 6 to 4 and from 6 to 2.' });
    L.unmark();
    await L.bot('roll');
    await L.say('Black rolled 6-6, and your 6-point is closed: neither checker comes in, so Black can’t move. Keep attacking: hit, make points, close the board.');
  }
};

const iBearSafe = {
  id: 'i-bearsafe', title: 'Bearing off against contact',
  run: async (L) => {
    await L.setup({ w: { 6: 2, 5: 2, 4: 3, 3: 2, 2: 2 }, b: { 24: 2, 6: 5, 5: 4, 4: 4 }, turn: 0, dice: [6, 2] });
    mark(L, [1]);
    await L.say('Black still has two checkers on your 1-point, waiting for a shot. Bearing off now, a blot can be hit and sent all the way back.');
    mark(L, [6, 4], [6, 'off'], [6, 4]);
    await L.ask({ moves: plays(L, '6/off 6/4'), say: 'Clear the 6-point safely: one off with the 6, the other to 4 with the 2.', wrong: 'Bearing off from 6 and 2 leaves two blots. Clear the 6-point instead: 6 off and 6 to 4.' });
    L.unmark();
    await L.say('Clear your points from the back (the highest first) and keep even numbers on each: that leaves the fewest shots.');
  }
};

const iTake = {
  id: 'i-take', title: 'Take or drop?',
  run: async (L) => {
    const S = { w: { 6: 4, 5: 4, 4: 3, 3: 2, 2: 2 }, b: { 6: 3, 5: 3, 4: 3, 3: 3, 2: 3 }, turn: 1 };
    await L.setup(S, withCube(S));
    mark(L, ['cube']);
    await L.say('Black leads this race 60 pips to 66 and rolls first: it doubles.');
    await L.bot('double');
    await L.say(['Take, and the game is worth 2 with you owning the cube. Drop, and you lose 1 now.', 'Taking pays if you win at least <b>1 game in 4</b>. Here you win about 1 in 3.']);
    await L.ask({ moves: ['take'], say: 'Take the double.', wrong: 'You win often enough: take.' });
    L.unmark();
  }
};

// ---------------------------------------------------------------- Advanced

const aGammon = {
  id: 'a-gammon', title: 'Gammons change the cube',
  run: async (L) => {
    const S = { w: { 25: 2, 24: 1, 13: 4, 6: 4, 5: 4 }, b: { 13: 2, 8: 3, 6: 2, 5: 2, 4: 2, 3: 2, 2: 2 }, turn: 1 };
    await L.setup(S, withCube(S));
    mark(L, range(19, 23).concat(['bar']));
    await L.say('Two of your checkers are on the bar against a board with five points closed. Black doubles.');
    await L.say(['Lose this game and you may well lose a <b>gammon</b>: twice the cube, 4 points if you take.', 'Dropping costs 1. When gammons are likely, drop even if you might still win now and then.']);
    await L.bot('double');
    await L.ask({ moves: ['drop'], say: 'Drop: give up the game for 1 point.', wrong: 'Taking risks 4 points (a gammon on a cube of 2): drop.' });
    L.unmark();
  }
};

const aTooGood = {
  id: 'a-toogood', title: 'Too good to double',
  run: async (L) => {
    const S = { w: { 13: 2, 6: 3, 5: 2, 4: 2, 3: 2, 2: 2, 1: 2 }, b: { 25: 3, 13: 4, 8: 4, 6: 4 }, turn: 0, rolls: [[6, 5]] };
    await L.setup(S, withCube(S));
    mark(L, range(1, 6));
    await L.say(['Your home board is closed and three Black checkers are on the bar: they can’t come in until you open it.', 'Double now and Black drops: you win 1 point. Play on, and you win a gammon (2) most of the time.']);
    await L.ask({ moves: ['roll'], say: 'Too good to double: roll instead.', wrong: 'Black would just drop. Play on for the gammon: roll.' });
    mark(L, [13, 2]);
    await L.ask({ moves: plays(L, '13/2'), say: 'Bring a checker home: 13 to 2.', wrong: 'Keep the board closed: bring the checker from 13 to 2.' });
    L.unmark();
    await L.say('Double when you’re ahead but the other side can still take. When a drop would cost you a likely gammon, you’re <b>too good</b>: play on.');
  }
};

const aRunning = {
  id: 'a-running', title: 'When to run',
  run: async (L) => {
    await L.setup({ w: { 24: 2, 13: 2, 6: 5, 5: 3, 4: 3 }, b: { 24: 2, 22: 2, 13: 5, 8: 3, 6: 3 }, turn: 0, dice: [6, 5] });
    mark(L, [24]);
    await L.say(['Count the pips: you 131, Black 199. You’re far ahead in the race.', 'Ahead, the race is your friend: get your back checkers out and run home. Behind, stay back and wait for a shot.']);
    mark(L, [24, 18, 13], [24, 18], [18, 13]);
    await L.ask({ moves: plays(L, '24/13'), say: 'Run a back checker: 24 to 13.', wrong: 'You lead by 68 pips: run a back checker, 24 to 13.' });
    L.unmark();
    await L.say('The other back checker follows next turn if it can. Each checker you free is one less Black can attack.');
  }
};

const aMatch = {
  id: 'a-match', title: 'Match play and the Crawford rule',
  run: async (L) => {
    const S = start({ rolls: [[4, 2]] });
    await L.setup(S, withCube(S, { to: 5, score: [4, 2], crawford: true }));
    mark(L, ['cube']);
    await L.say(['A match is played to a number of points: here to 5. You lead 4–2.', 'When a player gets one point from winning, the next game is the <b>Crawford game</b>: nobody may double in it. So there’s no Double button now.']);
    await L.ask({ moves: ['roll'], say: 'Roll.' });
    await L.ask({ moves: plays(L, '8/4 6/4'), say: 'Make your 4-point: 8 to 4 and 6 to 4.', wrong: '8 to 4 and 6 to 4.' });
    await L.quiz('After the Crawford game, Black still trails. Should it double at once?', ['Yes: you’ll win the match with any win, so the cube costs Black nothing', 'No: Black should wait for a good position'], 0, [null, 'Any game you win ends the match, whatever the cube. So Black doubles at once, to win twice as much when it wins.']);
    L.unmark();
    await L.say('In a match, what a game is worth depends on the score: the cube and gammons count for more or less than in single games.');
  }
};

export const TRACKS = [
  { id: 'basics', title: 'Basic moves', practice: 2, lessons: [bBoard, bMoving, bBlots, bBar, bDoubles, bBearOff] },
  { id: 'beginner', title: 'Beginner', practice: 4, lessons: [gOpenings, gShots, gPrime, gRace, gCube] },
  { id: 'intermediate', title: 'Intermediate', practice: 6, lessons: [iPrime, iAnchor, iBlitz, iBearSafe, iTake] },
  { id: 'advanced', title: 'Advanced', practice: 8, lessons: [aGammon, aTooGood, aRunning, aMatch] }
];
