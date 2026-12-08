// Hash chains: dice in a room that neither player can rig (Backgammon online, Decision 9 in ai/plan_0.md).
//
// A player keeps a secret (32 random bytes, in localStorage) and logs the head of its chain, H^n(secret), when sitting down. Then it
// shows the chain backwards, one link a roll: link 1 is H^(n-1)(secret), link 2 is H^(n-2)(secret), … link n is the secret itself.
// Nobody can work out the next link from the ones shown (that would be undoing SHA-256), and its owner can't pick it either: it must
// hash to the one shown before. A roll combines a fresh link from each player, so neither knows it until both have shown theirs.
// Every page checks each link as it applies the op: H(link) is the link shown last (the head, for the first one).
//
// These are the primitives. Which op carries a link, the order they come in, and `reseed` (a new head) are Backgammon's `def.ops`.
import { sha256Hex, bytesToHex } from './sha256.js';

/** The longest chain: what verifyLink will walk, at most */
export const CHAIN_MAX = 4096;

const HEX64 = /^[0-9a-f]{64}$/;
/** A secret, a head or a link: 64 lowercase hex characters */
export const isLink = (x) => typeof x === 'string' && HEX64.test(x);

/** A fresh secret: 32 random bytes, as hex */
export function newSecret() {
  return bytesToHex(crypto.getRandomValues(new Uint8Array(32)));
}

/**
 * The chain of `n` links from `secret`: { n, head, linkAt(i) }. `head` is H^n(secret), to log; `linkAt(i)` for i = 1…n is the i-th
 * link to show, H^(n-i)(secret) (and linkAt(0) the head).
 */
export function makeChain(secret, n) {
  if (!isLink(secret)) throw new TypeError('secret: 64 hex characters');
  if (!Number.isInteger(n) || n < 1 || n > CHAIN_MAX) throw new RangeError(`n: 1 to ${CHAIN_MAX}`);
  const links = [secret]; // links[k] = H^k(secret)
  for (let k = 1; k <= n; k++) links.push(sha256Hex(links[k - 1]));
  return {
    n,
    head: links[n],
    linkAt(i) {
      if (!Number.isInteger(i) || i < 0 || i > n) throw new RangeError(`link ${i} of a chain of ${n}`);
      return links[n - i];
    }
  };
}

/** Whether `link` is link `i` of the chain whose head is `head`: H^i(link) = head. Costs i hashes */
export function verifyLink(head, link, i) {
  if (!isLink(head) || !isLink(link) || !Number.isInteger(i) || i < 1 || i > CHAIN_MAX) return false;
  let x = link;
  for (let k = 0; k < i; k++) x = sha256Hex(x);
  return x === head;
}

/** Whether `link` is the one after `prev` (the head, or the link shown last): H(link) = prev. One hash */
export function verifyNext(prev, link) {
  return isLink(prev) && isLink(link) && sha256Hex(link) === prev;
}

/** The seed of a roll, from a fresh link of each player, seat 0's first: SHA-256 of the two, as hex */
export function combine(link0, link1) {
  if (!isLink(link0) || !isLink(link1)) throw new TypeError('links: 64 hex characters');
  return sha256Hex(link0 + link1);
}

/** `count` dice (1–6, unbiased) from a roll's seed: its bytes below 252, each mod 6 */
export function dice(seed, count = 2) {
  if (!isLink(seed)) throw new TypeError('seed: 64 hex characters');
  const out = [];
  for (let h = seed; ; h = sha256Hex(h)) {
    for (let i = 0; i < 64 && out.length < count; i += 2) {
      const b = parseInt(h.slice(i, i + 2), 16);
      if (b < 252) out.push((b % 6) + 1);
    }
    if (out.length === count) return out;
  }
}

/** A 32-bit seed from a roll's seed (for mulberry32: the throw that lands the dice, the same on every page) */
export const seed32 = (seed) => parseInt(seed.slice(0, 8), 16) >>> 0;
