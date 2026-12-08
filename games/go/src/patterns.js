// The 3×3 playout patterns (MoGo's, as Michi lists them): hane, cut and edge shapes around the last moves. A pattern is matched on
// the 8 neighbours of an empty point; it applies to both colours, and in every rotation and reflection. The table is indexed by the
// neighbourhood's code: 2 bits per neighbour (0 empty, 1 black, 2 white, 3 off the board), in the order NW N NE W E SW S SE.
//
// In the pattern strings: X and O are the two colours (either way round), '.' empty, ' ' off the board, '?' anything, 'x' anything
// but X, 'o' anything but O. The centre is the point to play, always empty.
const SOURCE = [
  ['XOX', '...', '???'], // hane: enclosing hane
  ['XO.', '...', '?.?'], // hane: non-cutting hane
  ['XO?', 'X..', 'x.?'], // hane: magari
  ['.O.', 'X..', '...'], // katatsuke or diagonal attachment
  ['XO?', 'O.o', '?o?'], // cut1: unprotected cut
  ['XO?', 'O.X', '???'], // cut1: peeped cut
  ['?X?', 'O.O', 'ooo'], // cut2
  ['OX?', 'o.O', '???'], // cut keima
  ['X.?', 'O.?', '   '], // side: chase
  ['OX?', 'X.O', '   '], // side: block side cut
  ['?X?', 'x.O', '   '], // side: block side connection
  ['?XO', 'x.x', '   '], // side: sagari
  ['?OX', 'X.O', '   '] // side: cut
];

const rot90 = (p) => [p[2][0] + p[1][0] + p[0][0], p[2][1] + p[1][1] + p[0][1], p[2][2] + p[1][2] + p[0][2]];
const vflip = (p) => [p[2], p[1], p[0]];
const hflip = (p) => p.map((l) => [...l].reverse().join(''));
const swap = (p) => p.map((l) => l.replace(/X/g, 'Z').replace(/x/g, 'z').replace(/O/g, 'X').replace(/o/g, 'x').replace(/Z/g, 'O').replace(/z/g, 'o'));

const VALUE = { '.': 0, X: 1, O: 2, ' ': 3 };
const CHOICES = { '?': '.XO ', x: '.O ', o: '.X ' };

function expand(s, i = 0, out = []) {
  if (i === s.length) { out.push(s); return out; }
  const alt = CHOICES[s[i]];
  if (!alt) return expand(s, i + 1, out);
  for (const c of alt) expand(s.slice(0, i) + c + s.slice(i + 1), i + 1, out);
  return out;
}

/** table[code] = 1 when a pattern matches that neighbourhood */
export const PATTERNS = (() => {
  const t = new Uint8Array(1 << 16);
  for (const src of SOURCE) {
    const forms = [];
    for (const a of [src, rot90(src)]) for (const b of [a, vflip(a)]) for (const c of [b, hflip(b)]) for (const d of [c, swap(c)]) forms.push(d);
    for (const f of forms) {
      const flat = f.join('');
      // the 8 neighbours, without the centre (index 4), in reading order
      const ring = flat.slice(0, 4) + flat.slice(5);
      for (const s of expand(ring)) {
        let code = 0;
        for (let k = 0; k < 8; k++) code |= VALUE[s[k]] << (2 * k);
        t[code] = 1;
      }
    }
  }
  return t;
})();
