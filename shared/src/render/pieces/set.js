// Which piece view stands on which point, and how to undo each move: chess's ViewBoard, for any game whose pieces are views (discs).
// A move's effect on the board is a change:
//   { moves: [[from, to]], removes: [point], adds: [{ point, piece }], changes: [{ point, piece }] }
// apply(change) updates the mapping at once (the clip then animates the views it returns); undo() reverts it, for the rewind.
export class PieceSet {
  /**
   * @param o.create (piece, point) => view: a new view for a piece (added to the scene by the caller's create)
   * @param o.place (view, point) => void: snaps a view to a point
   * @param o.restyle (view, piece) => void: a piece changed in place (a man crowned)
   */
  constructor({ create, place, restyle }) {
    this.create = create;
    this.placeFn = place;
    this.restyle = restyle;
    this.byPoint = new Map();
    this.views = [];
    this.history = [];
  }

  clear() {
    for (const v of this.views) v.dispose();
    this.views = [];
    this.byPoint.clear();
    this.history = [];
  }

  add(piece, point) {
    const v = this.create(piece, point);
    v.piece = piece;
    v.point = point;
    this.views.push(v);
    return v;
  }

  /** Every piece afresh: [{ point, piece }] */
  reset(pieces) {
    this.clear();
    for (const { point, piece } of pieces) {
      const v = this.add(piece, point);
      this.byPoint.set(point, v);
      this.placeFn(v, point);
    }
  }

  at(point) { return this.byPoint.get(point) ?? null; }

  apply(change) {
    const inv = { movers: [], removed: [], added: [], changed: [] };
    for (const p of change.removes ?? []) {
      const v = this.byPoint.get(p);
      if (v) { this.byPoint.delete(p); v.alive = false; inv.removed.push(v); }
    }
    const moving = (change.moves ?? []).map(([from, to]) => {
      const v = this.byPoint.get(from);
      if (!v) throw new Error(`no piece on ${from}`);
      this.byPoint.delete(from);
      return [v, from, to];
    });
    for (const [v, , to] of moving) { this.byPoint.set(to, v); v.point = to; inv.movers.push(v); }
    for (const { point, piece } of change.adds ?? []) {
      const v = this.add(piece, point);
      v.root.visible = false;
      this.byPoint.set(point, v);
      inv.added.push(v);
    }
    for (const { point, piece } of change.changes ?? []) {
      const v = this.byPoint.get(point);
      if (!v) continue;
      inv.changed.push({ view: v, before: v.piece, after: piece });
      v.piece = piece;
    }
    this.history.push({ change, inv });
    return inv;
  }

  undo() {
    const h = this.history.pop();
    if (!h) return null;
    const { change, inv } = h;
    for (const { view, before } of inv.changed) { view.piece = before; this.restyle?.(view, before); }
    for (const v of inv.added) { this.byPoint.delete(v.point); this.discard(v); }
    const moves = change.moves ?? [];
    for (let i = moves.length - 1; i >= 0; i--) {
      const [from, to] = moves[i];
      const v = this.byPoint.get(to);
      if (!v) continue;
      this.byPoint.delete(to);
      this.byPoint.set(from, v);
      v.point = from;
    }
    (change.removes ?? []).forEach((p, i) => {
      const v = inv.removed[i];
      if (v) { v.alive = true; v.point = p; this.byPoint.set(p, v); }
    });
    return h;
  }

  peek() { return this.history.at(-1) ?? null; }

  discard(view) {
    const i = this.views.indexOf(view);
    if (i >= 0) this.views.splice(i, 1);
    view.dispose();
  }

  /** Snaps every view to its point (guards against any drift), and hides the ones off the board */
  syncAll() {
    const on = new Map([...this.byPoint].map(([p, v]) => [v, p]));
    for (const v of this.views) {
      if (on.has(v)) {
        v.alive = true;
        v.point = on.get(v);
        this.placeFn(v, v.point);
        this.restyle?.(v, v.piece, true);
        v.root.visible = true;
      } else {
        v.alive = false;
        v.root.visible = false;
      }
    }
  }
}
