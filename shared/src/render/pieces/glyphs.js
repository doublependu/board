// Draws baked glyph outlines (shared/assets/glyphs.json, from shared/tools/bake-glyphs.mjs) into a canvas: Xiangqi's characters on
// its pieces, 楚河 漢界 on its river, Chinese titles. No font is downloaded, so a device without Chinese fonts still shows them.
// The glyph data is passed in by the game that needs it (import glyphs from '@board/shared/assets/glyphs.json'), so other games don't
// carry it.

const cache = new Map();

/** A glyph's outline as a Path2D in em units (0..1000, y down) */
export function glyphPath(glyphs, ch) {
  const key = ch;
  if (cache.has(key)) return cache.get(key);
  const d = glyphs.glyphs[ch];
  if (!d) return null;
  const p = new Path2D(d);
  cache.set(key, p);
  return p;
}

/**
 * Draws a character centred at (x, y), `size` pixels tall.
 * @param o.fill, o.stroke, o.lineWidth (in pixels), o.rotate (radians), o.shadow (an inset look: an offset darker copy first)
 */
export function drawGlyph(ctx, glyphs, ch, x, y, size, { fill = '#000', stroke = null, lineWidth = 0, rotate = 0, shadow = null } = {}) {
  const p = glyphPath(glyphs, ch);
  if (!p) {
    // a font fallback, if the glyph wasn't baked
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(rotate);
    ctx.fillStyle = fill;
    ctx.font = `700 ${size * 0.9}px serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(ch, 0, 0);
    ctx.restore();
    return;
  }
  const k = size / glyphs.em;
  const draw = (dx, dy, color) => {
    ctx.save();
    ctx.translate(x + dx, y + dy);
    ctx.rotate(rotate);
    ctx.scale(k, k);
    ctx.translate(-glyphs.em / 2, -glyphs.em / 2);
    ctx.fillStyle = color;
    ctx.fill(p);
    if (stroke && lineWidth) {
      ctx.lineWidth = lineWidth / k;
      ctx.strokeStyle = stroke;
      ctx.lineJoin = 'round';
      ctx.stroke(p);
    }
    ctx.restore();
  };
  if (shadow) draw(shadow.dx, shadow.dy, shadow.color);
  draw(0, 0, fill);
}

/** A row of characters, centred, spaced by `gap` (in sizes) */
export function drawGlyphRow(ctx, glyphs, text, x, y, size, o = {}) {
  const chars = [...text];
  const step = size * (1 + (o.gap ?? 0.15));
  const start = x - (step * (chars.length - 1)) / 2;
  chars.forEach((ch, i) => drawGlyph(ctx, glyphs, ch, start + i * step, y, size, o));
}
