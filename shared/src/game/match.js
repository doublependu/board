// A match: one game's history, played by the game's rules. The rules are pure functions over plain state (see API.md):
//
//   rules.create(options, seed) → state
//   rules.turn(state) → 0 | 1                       the side to move
//   rules.legal(state) → [move]                     every legal move; each has a unique `id` (a short string)
//   rules.play(state, move) → { state, rec }        the next state, and the record the view animates (rec.change, …)
//   rules.result(state, history) → null | { winner: 0 | 1 | null, reason }
//                                                   history: the states so far (repetition rules), oldest first
//
// A match keeps every state, so undo is a pop and the history is there for repetition. Moves are stored by id: a save, a room
// op and a bot request are all just the ids played since `create(options, seed)`.
export class Match {
  constructor(rules, { options = {}, seed = 1, moves = [] } = {}) {
    this.rules = rules;
    this.options = options;
    this.seed = seed >>> 0;
    this.states = [rules.create(options, this.seed)];
    this.records = [];
    this.ids = [];
    this.ended = null; // { winner, reason } for a resignation or an agreed draw
    this._legal = null;
    for (const id of moves) this.play(id);
  }

  static from(rules, { options, seed, moves }) { return new Match(rules, { options, seed, moves }); }

  get state() { return this.states[this.states.length - 1]; }
  get ply() { return this.ids.length; }
  get turn() { return this.rules.turn(this.state); }
  get last() { return this.records[this.records.length - 1] ?? null; }

  legal() {
    if (this.over) return [];
    if (!this._legal) this._legal = this.rules.legal(this.state);
    return this._legal;
  }

  find(id) { return this.legal().find((m) => m.id === id) ?? null; }

  /** Plays a move by id (or a move object); throws on an illegal move */
  play(idOrMove) {
    const id = typeof idOrMove === 'string' ? idOrMove : idOrMove.id;
    const move = this.find(id);
    if (!move) throw new Error(`illegal move ${id} at ply ${this.ply}`);
    const { state, rec } = this.rules.play(this.state, move);
    rec.id = id;
    rec.ply = this.ply;
    rec.side = this.turn;
    rec.move = move;
    this.states.push(state);
    this.records.push(rec);
    this.ids.push(id);
    this._legal = null;
    this._result = undefined;
    return rec;
  }

  undo() {
    if (!this.ids.length) return null;
    this.states.pop();
    this.ids.pop();
    const rec = this.records.pop();
    this.ended = null;
    this._legal = null;
    this._result = undefined;
    return rec;
  }

  get result() {
    if (this.ended) return this.ended;
    if (this._result === undefined) this._result = this.rules.result(this.state, this.states) ?? null;
    return this._result;
  }

  get over() { return !!this.result; }

  resign(side) { this.ended = { winner: side ^ 1, reason: 'resign', by: side }; this._legal = null; }
  agree() { this.ended = { winner: null, reason: 'agreed' }; this._legal = null; }
  /** A game decided outside the rules (a timeout in a room, Go's agreed score) */
  decide(result) { this.ended = result; this._legal = null; }

  copy() {
    const m = new Match(this.rules, { options: this.options, seed: this.seed, moves: this.ids });
    m.ended = this.ended;
    return m;
  }

  toJSON() { return { options: this.options, seed: this.seed, moves: this.ids.slice(), ended: this.ended }; }
}

/** How to get from one move list to another: undo `back` moves, then play `forward` */
export function rewindPath(current, target) {
  let k = 0;
  while (k < current.length && k < target.length && current[k] === target[k]) k++;
  return { common: k, back: current.length - k, forward: target.slice(k) };
}
