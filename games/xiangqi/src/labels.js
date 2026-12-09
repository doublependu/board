// What's on the pieces' tops: the Chinese characters (drawn from the baked glyph outlines, so no font is needed), Western symbols (a
// letter and a little diagram of how the piece moves, for learners), or both. Drawn once per kind into a canvas and shared as a
// texture. Red pieces are inked in red, Black's in black, inside an engraved ring.
import { CanvasTexture } from 'three';
import glyphs from '@board/shared/assets/glyphs.json';
import { drawGlyph } from '@board/shared/render/pieces/glyphs.js';
import { GENERAL, ADVISOR, ELEPHANT, HORSE, CHARIOT, CANNON, SOLDIER } from './core.js';
import { CHARS } from './rules.js';

export const INK = ['#b01e28', '#1d1916'];
const INSET = ['rgba(90, 10, 14, 0.45)', 'rgba(0, 0, 0, 0.4)'];
/** The Western letters (WXF): King, Advisor, Elephant, Horse, Rook (chariot), Cannon, Pawn (soldier) */
export const LETTER = ['', 'K', 'A', 'E', 'H', 'R', 'C', 'P'];
export { glyphs };

/**
 * How a piece moves, drawn in a band round the label's middle (0.27–0.41 of its width out), so the letter or character in the middle
 * never covers it: dots where it lands one or two points away (an elephant's eye as a small ring), arrows for the chariot's and
 * cannon's runs (the cannon's with the ring of the screen it jumps), the soldier's forward arrow with faint sideways ones
 */
const AXES = [0, 90, 180, 270], DIAGONALS = [45, 135, 225, 315];
const KNIGHT = [[1, 2], [2, 1], [2, -1], [1, -2], [-1, -2], [-2, -1], [-2, 1], [-1, 2]].map(([x, y]) => (Math.atan2(y, x) * 180) / Math.PI);

function diagram(g, type, side, up, S, alpha) {
  const c = S / 2;
  g.save();
  g.globalAlpha = alpha;
  g.fillStyle = INK[side];
  g.strokeStyle = INK[side];
  g.lineCap = 'round';
  g.lineJoin = 'round';
  // angles in degrees, counter-clockwise from the right; radii in label widths
  const at = (deg, r) => [c + Math.cos((deg * Math.PI) / 180) * r * S, c - Math.sin((deg * Math.PI) / 180) * r * S];
  const dot = (deg, r, size = 0.034) => { const [x, y] = at(deg, r); g.beginPath(); g.arc(x, y, size * S, 0, Math.PI * 2); g.fill(); };
  const ring = (deg, r) => { const [x, y] = at(deg, r); g.lineWidth = S * 0.014; g.beginPath(); g.arc(x, y, S * 0.026, 0, Math.PI * 2); g.stroke(); };
  const arrow = (deg, r0, r1, w = 0.024) => {
    const [x0, y0] = at(deg, r0), [x1, y1] = at(deg, r1);
    g.lineWidth = w * S;
    g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke();
    const a = Math.atan2(y1 - y0, x1 - x0), hl = S * 0.06;
    g.beginPath();
    g.moveTo(x1 + Math.cos(a) * S * 0.01, y1 + Math.sin(a) * S * 0.01);
    g.lineTo(x1 - hl * Math.cos(a - 0.55), y1 - hl * Math.sin(a - 0.55));
    g.lineTo(x1 - hl * Math.cos(a + 0.55), y1 - hl * Math.sin(a + 0.55));
    g.closePath(); g.fill();
  };
  if (type === GENERAL) for (const d of AXES) dot(d, 0.33);
  else if (type === ADVISOR) for (const d of DIAGONALS) dot(d, 0.34);
  else if (type === ELEPHANT) for (const d of DIAGONALS) { ring(d, 0.28); dot(d, 0.38); }
  else if (type === HORSE) for (const d of KNIGHT) dot(d, 0.36, 0.03);
  else if (type === CHARIOT) for (const d of AXES) arrow(d, 0.27, 0.4);
  else if (type === CANNON) for (const d of AXES) { ring(d, 0.28); arrow(d, 0.32, 0.41, 0.02); }
  else if (type === SOLDIER) {
    const fwd = up ? 90 : 270;
    arrow(fwd, 0.27, 0.41);
    g.globalAlpha = alpha * 0.5;
    arrow(0, 0.28, 0.38, 0.018);
    arrow(180, 0.28, 0.38, 0.018);
  }
  g.restore();
}

const cache = new Map();

/**
 * The label texture for a piece. style: 'chinese' | 'western' | 'both'; up: whether the piece's forward is the top of the label (it
 * matters for the soldier's arrow only)
 */
export function labelTexture(side, type, style = 'chinese', up = true, size = 256) {
  const key = `${side}${type}${style}${type === SOLDIER && style !== 'chinese' ? +up : ''}:${size}`;
  if (cache.has(key)) return cache.get(key);
  const S = size;
  const cv = document.createElement('canvas');
  cv.width = cv.height = S;
  const g = cv.getContext('2d');
  const c = S / 2;
  // the engraved ring
  g.strokeStyle = INK[side];
  g.lineWidth = S * 0.028;
  g.beginPath(); g.arc(c, c, S * 0.455, 0, Math.PI * 2); g.stroke();
  if (style === 'chinese') {
    // a fine inner ring (where the other styles draw the moves)
    g.globalAlpha = 0.35;
    g.lineWidth = S * 0.012;
    g.beginPath(); g.arc(c, c, S * 0.405, 0, Math.PI * 2); g.stroke();
    g.globalAlpha = 1;
  }
  if (style === 'western') {
    diagram(g, type, side, up, S, 0.9);
    g.fillStyle = INK[side];
    g.font = `700 ${Math.round(S * 0.36)}px Georgia, 'Times New Roman', serif`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(LETTER[type], c, c + S * 0.014);
  } else {
    if (style === 'both') diagram(g, type, side, up, S, 0.8);
    const ch = CHARS[side][type];
    const sz = S * (style === 'both' ? 0.42 : 0.62);
    drawGlyph(g, glyphs, ch, c, c, sz, { fill: INK[side], shadow: { dx: S * 0.008, dy: S * 0.01, color: INSET[side] } });
  }
  const tex = new CanvasTexture(cv);
  tex.colorSpace = 'srgb';
  tex.anisotropy = 4;
  cache.set(key, tex);
  return tex;
}
