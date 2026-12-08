// The Checkers bot: the shared alpha-beta brain with this game's engine, a small opening book and the mistake filter.
import { createAlphaBetaBrain } from '@board/shared/bots/brain.js';
import { Match } from '@board/shared/game/match.js';
import { createEngine, positionFrom } from './engine.js';
import { generate, apply, idOf } from '../rules.js';
import rules from '../rules.js';
import { checkersParams } from '../skill.js';

// Common openings (the "go as you please" moves most played), as move-list prefixes → replies
const BOOK = {
  '': ['11-15', '11-15', '11-15', '9-14', '11-16', '10-15', '9-13', '12-16'],
  '11-15': ['23-19', '23-19', '22-18', '22-17', '24-20', '23-18'],
  '9-14': ['22-18', '23-19', '22-17', '24-20'],
  '11-16': ['22-18', '24-19', '23-19', '22-17'],
  '10-15': ['21-17', '22-18', '23-19', '22-17'],
  '9-13': ['22-18', '23-19', '24-20', '21-17'],
  '12-16': ['24-20', '21-17', '22-18'],
  '11-15 23-19': ['8-11', '9-14', '10-14', '9-13'],
  '11-15 22-18': ['15x22'],
  '11-15 22-17': ['8-11', '9-13', '15-19'],
  '11-15 24-20': ['8-11', '15-18', '15-19'],
  '9-14 22-18': ['5-9', '11-16', '10-15'],
  '9-14 23-19': ['5-9', '11-16', '14-18'],
  '11-15 23-19 8-11': ['22-17', '22-18', '27-23'],
  '11-15 23-19 9-14': ['22-17', '27-23'],
  '11-15 22-18 15x22': ['25x18']
};

function book(req, rng) {
  const key = (req.moves ?? []).join(' ');
  const list = BOOK[key];
  if (!list || (req.options && req.options.setup)) return null;
  return list[Math.floor(rng() * list.length)];
}

/** The largest number of men the opponent can take at once after a move */
function biggestShot(pos, m) {
  const [a, b, k] = apply(pos.b0, pos.b1, pos.k, pos.side, m);
  const replies = generate(a, b, k, pos.side ^ 1);
  let most = 0;
  for (const r of replies) most = Math.max(most, r.caps.length);
  return most;
}

/** Above the lowest levels, no move that gives up two or more men to a shot in plain sight, unless every move does */
function filter(pos, scored, params) {
  if (params.elo < 700 || scored.length < 2) return scored;
  const safe = scored.filter((s) => s.move.caps.length >= 2 || biggestShot(pos, s.move) < 2);
  return safe.length ? safe : scored;
}

export function createBrain() {
  const engine = createEngine();
  return createAlphaBetaBrain({
    engine,
    position: (req) => {
      const m = new Match(rules, { options: req.options || {}, seed: req.seed ?? 1, moves: req.moves || [] });
      return positionFrom(m.state, m.states.slice(0, -1));
    },
    id: (pos, m) => idOf(m),
    book,
    filter,
    params: checkersParams,
    nullMove: false
  });
}
