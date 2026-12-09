// The Xiangqi bot: the shared alpha-beta brain with this game's engine, the opening book and the mistake filter. A move that would
// lose by the rules' repetition verdict (a third perpetual check or chase) is never chosen while there is another.
import { createAlphaBetaBrain } from '@board/shared/bots/brain.js';
import { Match } from '@board/shared/game/match.js';
import { createEngine, positionFrom, plain, VALUE } from './engine.js';
import { bookMove } from './book.js';
import { generate, isLegal, nameOf } from '../core.js';
import rules from '../rules.js';
import { xiangqiParams } from '../skill.js';

const idOf = (m) => nameOf((m >> 7) & 127) + nameOf(m & 127);

/** The most the other side wins at once after move m: a capture, less the capturer when it can be taken back (a rough exchange) */
export function hangs(pos, m) {
  const b = pos.b, side = pos.side;
  const from = (m >> 7) & 127, to = m & 127;
  const piece = b[from], cap = b[to];
  b[to] = piece; b[from] = 0;
  let worst = 0;
  const opp = side ^ 1;
  for (const r of generate(b, opp, [], true)) {
    if (!isLegal(b, opp, r)) continue;
    const q = r & 127, rf = r >> 7, victim = b[q], attacker = b[rf];
    let gain = VALUE[victim & 7];
    if (gain <= worst) continue;
    // can we take back on q?
    b[q] = attacker; b[rf] = 0;
    let back = false;
    for (const s of generate(b, side, [], true)) if ((s & 127) === q && isLegal(b, side, s)) { back = true; break; }
    b[rf] = attacker; b[q] = victim;
    if (back) gain -= VALUE[attacker & 7];
    if (gain > worst) worst = gain;
  }
  b[from] = piece; b[to] = cap;
  return worst - VALUE[cap & 7];
}

/** Above the lowest levels, no move that hangs a horse, cannon or chariot in plain sight, unless every move does */
function filter(pos, scored, params) {
  if (params.elo < 700 || scored.length < 2) return scored;
  const limit = params.elo < 1100 ? 500 : 300;
  const safe = scored.filter((s) => hangs(pos, plain(s.move)) < limit);
  return safe.length ? safe : scored;
}

export function createBrain() {
  const engine = createEngine();
  let lastMatch = null;
  const brain = createAlphaBetaBrain({
    engine,
    position: (req) => {
      const m = new Match(rules, { options: req.options || {}, seed: req.seed ?? 1, moves: req.moves || [] });
      lastMatch = m;
      const pos = positionFrom(m.state, m.states.slice(0, -1));
      pos.exclude = req.exclude ? new Set(req.exclude) : null;
      return pos;
    },
    id: (pos, m) => idOf(m),
    book: bookMove,
    filter,
    params: xiangqiParams,
    nullMove: false
  });
  /** The moves that lose at once by the repetition rules, as search moves (plain integers) */
  const losing = () => {
    const m = lastMatch;
    if (!m || m.ply < 8) return [];
    const seen = new Map();
    for (const st of m.states) seen.set(st.key, (seen.get(st.key) ?? 0) + 1);
    const out = [];
    for (const mv of m.legal()) {
      const { state } = rules.play(m.state, mv);
      if ((seen.get(state.key) ?? 0) < 2) continue; // not a third time
      const r = rules.result(state, [...m.states, state]);
      if (r && r.winner === (m.turn ^ 1) && (r.reason === 'perpetual-check' || r.reason === 'perpetual-chase')) out.push((mv.from << 7) | mv.to);
    }
    return out;
  };
  for (const kind of ['choose', 'analyze']) { // hint asks analyze
    const inner = brain[kind];
    brain[kind] = (req) => {
      let r = inner(req);
      const id = kind === 'choose' ? r.id : r.best;
      if (!id || req.exclude) return r;
      const bad = losing();
      const chosen = bad.find((x) => idOf(x) === id);
      if (chosen !== undefined && bad.length < lastMatch.legal().length) {
        r = inner({ ...req, exclude: bad });
      }
      return r;
    };
  }
  brain.handle = (type, payload) => {
    if (type === 'choose') return brain.choose(payload);
    if (type === 'analyze') return brain.analyze(payload);
    if (type === 'hint') return brain.hint(payload);
    if (type === 'grade') return brain.grade(payload);
    throw new Error('unknown request ' + type);
  };
  return brain;
}
