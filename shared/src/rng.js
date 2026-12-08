// Seeded randomness, the same on every page and in Node: bot choices, shard throws, dice, lesson set-ups.

/** A generator of numbers in [0, 1) from a 32-bit seed */
export function mulberry32(a) {
  a >>>= 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A 32-bit hash of a string (FNV-1a with a final mix) */
export function hash32(s) {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  return h >>> 0;
}

/** Mixes numbers into one seed */
export function mix(...parts) {
  let h = 0x9e3779b9;
  for (const p of parts) {
    h = Math.imul(h ^ (typeof p === 'string' ? hash32(p) : p >>> 0), 0x85ebca6b);
    h ^= h >>> 15;
  }
  return h >>> 0;
}

/** A fresh random seed (crypto when there is one) */
export function randomSeed() {
  try {
    return crypto.getRandomValues(new Uint32Array(1))[0] >>> 0;
  } catch {
    return (Math.random() * 4294967296) >>> 0;
  }
}

/** The seed of game `n` at a room's table: the same on every page, so pieces shatter alike for everybody */
export function seedOf(n) {
  return Math.imul(n ^ 0x5bd1e995, 0x9e3779b1) >>> 0;
}

export const pick = (rng, list) => list[Math.floor(rng() * list.length)];
