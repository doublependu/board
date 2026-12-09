// The neural evaluation (plan 0's stretch goal, in the TD-Gammon style): a small network trained by self-play (tools/train.mjs) that
// reads a position and gives the chances for the side that has just played (the other side rolls next): p (it wins), and the chances
// of a gammon won and a gammon lost (as shares of all games). One hidden layer of sigmoid units over Tesauro's board encoding: for each
// of the 24 points and each side, four units (1, 2, 3 checkers, and how many more), the bar and the borne-off checkers.
//
// The weights ship int8-quantized, one scale per layer (weights.js, about 11 KB), and are decoded once.
import { W } from '../rules.js';

export const INPUTS = 198;
export const OUTPUTS = 3;

/** The network's inputs for `me` (who has just played), into `x` (Float32Array(INPUTS)) */
export function encode(pos, me, x) {
  const mo = me * W, oo = (me ^ 1) * W;
  let k = 0;
  for (const o of [mo, oo]) {
    for (let i = 0; i < 24; i++) {
      const c = pos[o + i];
      x[k] = c >= 1 ? 1 : 0;
      x[k + 1] = c >= 2 ? 1 : 0;
      x[k + 2] = c >= 3 ? 1 : 0;
      x[k + 3] = c > 3 ? (c - 3) / 2 : 0;
      k += 4;
    }
  }
  x[k++] = pos[mo + 24] / 2;
  x[k++] = pos[oo + 24] / 2;
  x[k++] = pos[mo + 25] / 15;
  x[k++] = pos[oo + 25] / 15;
  x[k++] = 1; // the hidden layer's bias input
  x[k++] = 0;
  return x;
}

const sig = (z) => 1 / (1 + Math.exp(-z));

export class Net {
  /** hidden units; w1: Float32Array(hidden × INPUTS), w2: Float32Array(OUTPUTS × (hidden + 1)) (the last of each row a bias) */
  constructor(hidden, w1, w2) {
    this.hidden = hidden;
    this.w1 = w1;
    this.w2 = w2;
    this.x = new Float32Array(INPUTS);
    this.h = new Float32Array(hidden);
    this.y = new Float32Array(OUTPUTS);
  }

  static random(hidden, rng) {
    const w1 = new Float32Array(hidden * INPUTS), w2 = new Float32Array(OUTPUTS * (hidden + 1));
    for (let i = 0; i < w1.length; i++) w1[i] = (rng() * 2 - 1) * 0.1;
    for (let i = 0; i < w2.length; i++) w2[i] = (rng() * 2 - 1) * 0.1;
    return new Net(hidden, w1, w2);
  }

  /** The outputs for the inputs already in this.x: [p, gammon won, gammon lost], into this.y */
  forward() {
    const { hidden: H, w1, w2, x, h, y } = this;
    for (let j = 0; j < H; j++) {
      let z = 0;
      const o = j * INPUTS;
      for (let i = 0; i < INPUTS; i++) z += w1[o + i] * x[i];
      h[j] = sig(z);
    }
    for (let k = 0; k < OUTPUTS; k++) {
      const o = k * (H + 1);
      let z = w2[o + H];
      for (let j = 0; j < H; j++) z += w2[o + j] * h[j];
      y[k] = sig(z);
    }
    return y;
  }

  /** The chances for `me`, who has just played (the other side rolls next): { p, gw, gl } as the hand-written evaluation gives them */
  probs(pos, me) {
    encode(pos, me, this.x);
    const y = this.forward();
    const p = y[0];
    // the network's gammon outputs are shares of all games: as shares of the wins and of the losses
    return { p, gw: p > 1e-6 ? Math.min(1, y[1] / p) : 0, gl: p < 1 - 1e-6 ? Math.min(1, y[2] / (1 - p)) : 0 };
  }

  /** The equity for `me`, who has just played: p − (1 − p) + gammons won − gammons lost */
  equity(pos, me) {
    encode(pos, me, this.x);
    const y = this.forward();
    return 2 * y[0] - 1 + y[1] - y[2];
  }

  /** Int8 weights, one scale per layer, as base64: what weights.js ships */
  pack() {
    const q = (a) => {
      let m = 0;
      for (const v of a) m = Math.max(m, Math.abs(v));
      const scale = m / 127 || 1;
      const b = new Int8Array(a.length);
      for (let i = 0; i < a.length; i++) b[i] = Math.round(a[i] / scale);
      return { scale, b };
    };
    const a = q(this.w1), b = q(this.w2);
    const bytes = new Uint8Array(a.b.length + b.b.length);
    bytes.set(new Uint8Array(a.b.buffer), 0);
    bytes.set(new Uint8Array(b.b.buffer), a.b.length);
    let s = '';
    for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
    return { hidden: this.hidden, s1: a.scale, s2: b.scale, data: btoa(s) };
  }

  static unpack({ hidden, s1, s2, data }) {
    const raw = atob(data);
    const bytes = new Int8Array(raw.length);
    for (let i = 0; i < raw.length; i++) bytes[i] = (raw.charCodeAt(i) << 24) >> 24;
    const n1 = hidden * INPUTS;
    const w1 = new Float32Array(n1), w2 = new Float32Array(OUTPUTS * (hidden + 1));
    for (let i = 0; i < n1; i++) w1[i] = bytes[i] * s1;
    for (let i = 0; i < w2.length; i++) w2[i] = bytes[n1 + i] * s2;
    return new Net(hidden, w1, w2);
  }
}
