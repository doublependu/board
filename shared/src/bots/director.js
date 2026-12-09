// Adaptive difficulty: picks the AI strength for a game and nudges it move by move so
// the human always has a real chance, without the AI visibly throwing the game.
import { clamp, MIN_ELO, MAX_ELO } from './strength.js';
import { acplToElo, moveLoss, moveAccuracy, isInformative, pastLoss } from './skill.js';

export const TARGET_OFFSET = 0; // the in-game comeback window already tilts close games toward the human

/** The last three games all won, or all lost: the rating is off, keep recalibrating */
export const lopsided = (history = []) => history.length >= 3 && history.slice(-3).every((h) => h.score === history.at(-1).score && h.score !== 0.5);

export function streaks(history) {
  let losses = 0, wins = 0;
  for (let i = history.length - 1; i >= 0; i--) { if (history[i].score === 0) losses++; else break; }
  for (let i = history.length - 1; i >= 0; i--) { if (history[i].score === 1) wins++; else break; }
  return { losses, wins };
}

export function gameBaseElo(model) {
  let base = model.rating + TARGET_OFFSET;
  const { losses, wins } = streaks(model.history || []);
  if (losses >= 2) base -= Math.min(300, 100 * (losses - 1));
  if (wins >= 3) base += Math.min(240, 80 * (wins - 2));
  return clamp(base, MIN_ELO, MAX_ELO);
}

export class Director {
  /** The director for a player's next game: model from skill.js, skill the game's def.skill */
  static forPlayer(model, skill = null) {
    return new Director(gameBaseElo(model), model.games, skill, pastLoss(model.history));
  }

  /** skill: the game's def.skill ({ table }: its loss-to-rating table); past: the last games' graded moves (skill.js pastLoss) */
  constructor(baseElo, gamesPlayed = 0, skill = null, past = null) {
    this.table = skill?.table ?? null;
    this.reach = skill?.reach ?? Infinity; // above it the moves' loss can't tell players apart (skill.js updateAfterGame)
    this.floor = skill?.floor ?? -Infinity; // nor below it: a loss there says only "no stronger than the floor"
    this.informative = skill?.informative ?? 600; // a position whose best move scores this much or more either way is decided
    // the game's evaluation units per chess centipawn, for the thresholds below (def.skill.evalScale: Connect 5's open three is ~300,
    // a routine threat, not the clear advantage 300 cp is in chess)
    this.scale = skill?.evalScale ?? 1;
    // or the game's own curve from its scores to centipawns (def.skill.directorCp: Backgammon's equity), in place of the scale
    this.toCp = typeof skill?.directorCp === 'function' ? skill.directorCp : (e) => e / this.scale;
    this.past = { sum: past?.sum ?? 0, n: past?.n ?? 0 };
    this.start = baseElo; // the game's starting estimate, which the in-game recalibration moves away from
    this.base = baseElo;
    this.current = baseElo;
    this.gamesPlayed = gamesPlayed;
    this.accuracies = [];
    this.losses = []; // centipawn loss per informative human move
    this.losingStreak = 0; // consecutive AI moves while hopelessly lost
    this.lastElo = baseElo;
  }

  /** Called before each AI move with the latest evaluation from the AI's perspective (cp). */
  moveElo(evalForAI) {
    evalForAI = this.toCp(evalForAI);
    let target = this.base;
    if (evalForAI > 250) {
      // AI is clearly ahead: open a comeback window, gradually. Once the game is truly decided
      // (> ~10 pawns) close it again so the AI converts instead of shuffling into a stalemate.
      const room = Math.min(300, Math.max(200, this.base * 0.15));
      let ease = Math.min(1, (evalForAI - 250) / 700);
      if (evalForAI > 1000) ease *= Math.max(0, 1 - (evalForAI - 1000) / 500);
      target -= room * ease;
      // The conversion boost scales with level: against true beginners the AI stays beatable.
      if (evalForAI > 1000) target = Math.max(target, Math.min(1100, this.base + Math.max(0, Math.min(300, (this.base - 300) / 3))));
    } else if (evalForAI < -250) {
      // Human ahead: fight back a little, but never above base + 80.
      target += 80 * Math.min(1, (-evalForAI - 250) / 500);
    }
    this.current += (target - this.current) * 0.35;
    this.lastElo = clamp(Math.round(this.current), MIN_ELO, MAX_ELO);
    return this.lastElo;
  }

  /** A human move's evaluation before/after (human perspective, cp): the loss is their difference (see observeLoss) */
  observeHumanMove(cpBefore, cpAfter, opts = {}) {
    this.observeLoss(moveLoss(cpBefore, cpAfter), { ...opts, before: cpBefore });
  }

  /**
   * A human move's loss measured directly (best − chosen from one search: the brains' 'grade'); `before` is the best move's score.
   * Forced moves (one legal move) and decided positions say nothing and are left out. In the first five games, and later when the last
   * games all went one way (`lopsided`, from the player's history), the base is recalibrated from this game's moves: it moves from the
   * game's starting estimate toward the rating that the average loss of these moves and the last games' implies (the game's
   * def.skill.table), as far as this game's number of moves supports, recomputed each time so a few early moves can't run away with it.
   */
  observeLoss(loss, { before = 0, forced = false, lopsided = false } = {}) {
    if (forced || !isInformative(before, this.informative)) return;
    this.accuracies.push(moveAccuracy(before, before - loss));
    this.losses.push(clamp(loss, 0, 600));
    const trust = this.gamesPlayed < 5 ? 1 : lopsided ? 0.5 : 0;
    const n = this.losses.length;
    if (trust && n >= 8 && n % 2 === 0 && this.start < this.reach) {
      const all = (this.past.sum + this.losses.reduce((a, b) => a + b, 0)) / (this.past.n + n);
      const claim = acplToElo(all, this.table);
      const perf = (claim <= this.floor ? Math.min(this.start, this.floor) : Math.min(this.reach, claim)) + TARGET_OFFSET;
      this.base = clamp(this.start + ((perf - this.start) * trust * n) / (n + 16), MIN_ELO, MAX_ELO);
    }
  }

  meanAccuracy() {
    if (!this.accuracies.length) return null;
    return this.accuracies.reduce((a, b) => a + b, 0) / this.accuracies.length;
  }

  acpl() {
    if (!this.losses.length) return null;
    return this.losses.reduce((a, b) => a + b, 0) / this.losses.length;
  }

  /**
   * The AI resigns after four consecutive moves in a hopeless position — but only at club level
   * and above: games between beginners swing wildly, so a weak AI plays on.
   */
  shouldResign(evalForAI) {
    evalForAI = this.toCp(evalForAI);
    this.losingStreak = evalForAI <= -1000 ? this.losingStreak + 1 : 0;
    return this.base >= 1200 && this.losingStreak >= 4;
  }

  toJSON() {
    return {
      start: this.start, past: this.past, base: this.base, current: this.current, gamesPlayed: this.gamesPlayed,
      accuracies: this.accuracies.slice(), losses: this.losses.slice(), losingStreak: this.losingStreak,
    };
  }

  static fromJSON(o, fallbackElo = 1000, skill = null) {
    const d = new Director(typeof o?.base === 'number' ? o.base : fallbackElo, o?.gamesPlayed | 0, skill, o?.past);
    if (typeof o?.start === 'number') d.start = o.start;
    if (typeof o?.current === 'number') d.current = o.current;
    if (Array.isArray(o?.accuracies)) d.accuracies = o.accuracies.filter((x) => typeof x === 'number');
    if (Array.isArray(o?.losses)) d.losses = o.losses.filter((x) => typeof x === 'number');
    d.losingStreak = o?.losingStreak | 0;
    return d;
  }
}
