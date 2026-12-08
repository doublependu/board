// npm run bake:glyphs: the Chinese characters the games draw (Xiangqi's 14 piece characters, 楚河 漢界 for its river, the Chinese
// titles), as outlines in shared/assets/glyphs.json, which is committed. So no font is downloaded, and a phone or PC without Chinese
// fonts still shows them: src/render/pieces/glyphs.js draws them into a canvas.
//
// The font: Noto Serif CJK TC Bold (SIL Open Font License 1.1, github.com/notofonts/noto-cjk), from the system's fonts-noto-cjk
// package, or any OpenType file or collection given as FONT=/path/to/font. A collection (.ttc) is split here, since opentype.js reads one
// font at a time.
//
// The format: { font, license, em: 1000, glyphs: { '帥': 'M12 34L56 78Q…Z…', … } }, the path in em units with y down, integers.
import opentype from 'opentype.js';
import { readFileSync, writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';

const FONT = process.env.FONT ?? '/usr/share/fonts/opentype/noto/NotoSerifCJK-Bold.ttc';
const WANT = process.env.FONT_NAME ?? 'TC';
const CHARS = [...'帥仕相俥傌炮兵將士象車馬砲卒楚河漢界五子棋象棋圍'];

/** One font out of a TrueType/OpenType collection, as a standalone file */
function fromCollection(buf, index) {
  const at = buf.readUInt32BE(12 + index * 4);
  const numTables = buf.readUInt16BE(at + 4);
  const records = [];
  for (let i = 0; i < numTables; i++) {
    const r = at + 12 + i * 16;
    records.push({ tag: buf.slice(r, r + 4), sum: buf.readUInt32BE(r + 4), off: buf.readUInt32BE(r + 8), len: buf.readUInt32BE(r + 12) });
  }
  let size = 12 + numTables * 16;
  for (const r of records) size += (r.len + 3) & ~3;
  const out = Buffer.alloc(size);
  buf.copy(out, 0, at, at + 12);
  let data = 12 + numTables * 16;
  records.forEach((r, i) => {
    const h = 12 + i * 16;
    r.tag.copy(out, h);
    out.writeUInt32BE(r.sum, h + 4);
    out.writeUInt32BE(data, h + 8);
    out.writeUInt32BE(r.len, h + 12);
    buf.copy(out, data, r.off, r.off + r.len);
    data += (r.len + 3) & ~3;
  });
  return out;
}

function load() {
  const buf = readFileSync(FONT);
  const parse = (b) => opentype.parse(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
  if (buf.slice(0, 4).toString() !== 'ttcf') return parse(buf);
  const count = buf.readUInt32BE(8);
  for (let i = 0; i < count; i++) {
    const font = parse(fromCollection(buf, i));
    const name = font.names.fullName?.en ?? font.names.unicode?.fullName?.en ?? font.names.windows?.fullName?.en ?? '';
    if (name.includes(` ${WANT} `) || name.endsWith(` ${WANT}`) || name.includes(`${WANT} Bold`)) return font;
  }
  return parse(fromCollection(buf, 0));
}

const font = load();
const fullName = font.names.fullName?.en ?? font.names.unicode?.fullName?.en ?? font.names.windows?.fullName?.en ?? 'unknown';
const glyphs = {};
const r = (v) => Math.round(v);
for (const ch of CHARS) {
  if (glyphs[ch]) continue;
  // 1000 units to the em, baseline at 880 so the em box is 0..1000 with y down
  const path = font.getPath(ch, 0, 880, 1000);
  let d = '';
  for (const c of path.commands) {
    if (c.type === 'M') d += `M${r(c.x)} ${r(c.y)}`;
    else if (c.type === 'L') d += `L${r(c.x)} ${r(c.y)}`;
    else if (c.type === 'Q') d += `Q${r(c.x1)} ${r(c.y1)} ${r(c.x)} ${r(c.y)}`;
    else if (c.type === 'C') d += `C${r(c.x1)} ${r(c.y1)} ${r(c.x2)} ${r(c.y2)} ${r(c.x)} ${r(c.y)}`;
    else if (c.type === 'Z') d += 'Z';
  }
  if (!d) throw new Error(`${fullName} has no outline for ${ch}`);
  glyphs[ch] = d;
}
const json = JSON.stringify({ font: fullName, license: 'SIL Open Font License 1.1', em: 1000, glyphs });
writeFileSync(new URL('../assets/glyphs.json', import.meta.url), json + '\n');
console.log(`glyphs.json: ${Object.keys(glyphs).length} characters from ${fullName}, ${(json.length / 1024).toFixed(1)} KB, ${(gzipSync(json).length / 1024).toFixed(1)} KB gzip`);
