// A small opening book: the Central Cannon (and the Screen Horses, Same Direction Cannons and Opposite Cannons against it), the
// Elephant opening, the Horse opening and the Immortal Pointing the Way (a soldier forward), as move-list prefixes → replies. Each line
// is also played mirrored (files a ↔ i), so the bot doesn't always open on the same wing.
const LINES = {
  '': ['h2e2', 'h2e2', 'h2e2', 'g0e2', 'h0g2', 'g3g4'],
  // Central Cannon
  'h2e2': ['h9g7', 'h9g7', 'b9c7', 'h7e7', 'b7e7'],
  // ... Screen Horses
  'h2e2 h9g7': ['h0g2', 'h0g2', 'b0c2'],
  'h2e2 h9g7 h0g2': ['i9h9', 'b9c7'],
  'h2e2 h9g7 h0g2 i9h9': ['i0h0'],
  'h2e2 h9g7 h0g2 i9h9 i0h0': ['b9c7', 'b9c7', 'g6g5'],
  'h2e2 h9g7 h0g2 i9h9 i0h0 b9c7': ['h0h6', 'g3g4', 'b0c2'],
  'h2e2 h9g7 h0g2 i9h9 i0h0 b9c7 h0h6': ['a9b9', 'b7a7'],
  'h2e2 h9g7 h0g2 i9h9 i0h0 b9c7 g3g4': ['g6g5', 'c6c5'],
  'h2e2 h9g7 h0g2 b9c7': ['i0h0'],
  'h2e2 h9g7 h0g2 b9c7 i0h0': ['a9b9', 'i9h9'],
  // ... Same Direction Cannons (both cannons from the h-file)
  'h2e2 h7e7': ['h0g2'],
  'h2e2 h7e7 h0g2': ['h9g7'],
  'h2e2 h7e7 h0g2 h9g7': ['i0h0'],
  'h2e2 h7e7 h0g2 h9g7 i0h0': ['i9h9', 'i9i8'],
  // ... Opposite Cannons
  'h2e2 b7e7': ['h0g2'],
  'h2e2 b7e7 h0g2': ['b9c7'],
  'h2e2 b7e7 h0g2 b9c7': ['i0h0'],
  // ... with the left horse first
  'h2e2 b9c7': ['h0g2'],
  'h2e2 b9c7 h0g2': ['a9b9', 'h9g7'],
  // Elephant opening
  'g0e2': ['h9g7', 'b9c7', 'c6c5', 'g6g5', 'h7d7'],
  'g0e2 h9g7': ['h0g2', 'g3g4'],
  'g0e2 c6c5': ['h0g2', 'b0c2'],
  'g0e2 g6g5': ['h0g2', 'b0c2'],
  // Horse opening
  'h0g2': ['g6g5', 'c6c5', 'h9g7'],
  'h0g2 g6g5': ['g3g4', 'i0h0'],
  'h0g2 c6c5': ['g3g4', 'b0c2'],
  // Immortal Pointing the Way
  'g3g4': ['g6g5', 'c6c5', 'b7c7'],
  'g3g4 c6c5': ['h2e2', 'b0c2'],
  'g3g4 g6g5': ['h0g2', 'b0c2']
};

const MIRROR = { a: 'i', b: 'h', c: 'g', d: 'f', e: 'e', f: 'd', g: 'c', h: 'b', i: 'a' };
const mirror = (id) => id.replace(/[a-i]/g, (f) => MIRROR[f]);
const mirrorLine = (line) => (line ? line.split(' ').map(mirror).join(' ') : '');

export const BOOK = {};
for (const [line, replies] of Object.entries(LINES)) {
  (BOOK[line] ??= []).push(...replies);
  const m = mirrorLine(line);
  if (m !== line) (BOOK[m] ??= []).push(...replies.map(mirror));
  else if (line === '') BOOK[''].push(...replies.filter((r) => mirror(r) !== r).map(mirror));
}

/** A book move for a request, or null (never in a lesson's set-up position) */
export function bookMove(req, rng) {
  if (req.options && req.options.setup) return null;
  const list = BOOK[(req.moves ?? []).join(' ')];
  if (!list) return null;
  return list[Math.floor(rng() * list.length)];
}
