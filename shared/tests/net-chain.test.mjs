// Synchronous SHA-256 (net/sha256.js) and the hash chains of Backgammon's online dice (net/chain.js, Decision 9).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { sha256, sha256Hex, sha256Text, hexToBytes, bytesToHex } from '../src/net/sha256.js';
import { makeChain, verifyLink, verifyNext, combine, dice, seed32, newSecret, isLink, CHAIN_MAX } from '../src/net/chain.js';
import { mulberry32 } from '../src/rng.js';

const node = (bytes) => createHash('sha256').update(bytes).digest('hex');
const SECRET_A = 'a'.repeat(64);
const SECRET_B = '0123456789abcdef'.repeat(4);

test('SHA-256: the published vectors, and node:crypto for every length around the block edges', () => {
  assert.equal(sha256Text(''), 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
  assert.equal(sha256Text('abc'), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  assert.equal(sha256Text('abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq'), '248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1');
  assert.equal(sha256Text('héllo ✓'), node(Buffer.from('héllo ✓', 'utf8')));
  const rng = mulberry32(5);
  for (let len = 0; len <= 300; len++) {
    const bytes = Uint8Array.from({ length: len }, () => Math.floor(rng() * 256));
    assert.equal(sha256(bytes), node(bytes), `length ${len}`);
  }
  assert.equal(bytesToHex(hexToBytes(SECRET_B)), SECRET_B);
  assert.equal(sha256Hex(SECRET_B), node(Buffer.from(SECRET_B, 'hex')));
});

test('a chain: the head is H^n(secret), and link i hashes to the head in i steps, and to link i-1 in one', () => {
  const n = 40;
  const chain = makeChain(SECRET_A, n);
  let h = SECRET_A;
  for (let k = 0; k < n; k++) h = sha256Hex(h);
  assert.equal(chain.head, h);
  assert.equal(chain.linkAt(0), chain.head);
  assert.equal(chain.linkAt(n), SECRET_A);
  let prev = chain.head;
  for (let i = 1; i <= n; i++) {
    const link = chain.linkAt(i);
    assert.ok(isLink(link));
    assert.ok(verifyNext(prev, link), `link ${i} after link ${i - 1}`);
    assert.ok(verifyLink(chain.head, link, i), `link ${i} against the head`);
    assert.equal(verifyLink(chain.head, link, i + 1), false);
    // Nothing shown so far is the next one: an old link, or the head, again
    assert.equal(verifyNext(link, prev), false);
    assert.equal(verifyNext(link, link), false);
    prev = link;
  }
  // The same secret, the same chain, whatever its length.
  assert.equal(makeChain(SECRET_A, 10).linkAt(3), makeChain(SECRET_A, 20).linkAt(13));
});

test('what is not a chain or a link is refused', () => {
  assert.throws(() => makeChain('abc', 5), TypeError);
  assert.throws(() => makeChain(SECRET_A.toUpperCase(), 5), TypeError);
  assert.throws(() => makeChain(SECRET_A, 0), RangeError);
  assert.throws(() => makeChain(SECRET_A, CHAIN_MAX + 1), RangeError);
  assert.throws(() => makeChain(SECRET_A, 3).linkAt(4), RangeError);
  const chain = makeChain(SECRET_A, 3);
  for (const [head, link, i] of [[chain.head, chain.linkAt(1), 0], [chain.head, chain.linkAt(1), CHAIN_MAX + 1], [chain.head, chain.linkAt(1), 1.5],
    [chain.head, chain.linkAt(1).toUpperCase(), 1], [chain.head, 5, 1], [null, chain.linkAt(1), 1], [chain.head, `${chain.linkAt(1)}0`, 1]]) {
    assert.equal(verifyLink(head, link, i), false);
  }
  assert.equal(verifyNext(chain.head, null), false);
  assert.equal(verifyNext(undefined, chain.linkAt(1)), false);
  assert.throws(() => combine(chain.linkAt(1), 'x'), TypeError);
  assert.throws(() => dice('x'), TypeError);
  assert.ok(isLink(newSecret()));
  assert.notEqual(newSecret(), newSecret());
});

test('a roll needs both links: each one changes it, and the order is fixed (seat 0 first)', () => {
  const a = makeChain(SECRET_A, 5), b = makeChain(SECRET_B, 5);
  const seed = combine(a.linkAt(1), b.linkAt(1));
  assert.ok(isLink(seed));
  assert.equal(combine(a.linkAt(1), b.linkAt(1)), seed);
  assert.notEqual(combine(b.linkAt(1), a.linkAt(1)), seed);
  assert.notEqual(combine(a.linkAt(2), b.linkAt(1)), seed);
  assert.notEqual(combine(a.linkAt(1), b.linkAt(2)), seed);
  assert.equal(seed32(seed), parseInt(seed.slice(0, 8), 16));
  assert.ok(Number.isInteger(seed32(seed)) && seed32(seed) >= 0);
});

test('dice from a seed: 1 to 6, the same on every page, and fair', () => {
  const counts = [0, 0, 0, 0, 0, 0];
  let seed = sha256Text('dice');
  const N = 6000;
  for (let i = 0; i < N / 2; i++) {
    const roll = dice(seed);
    assert.equal(roll.length, 2);
    assert.deepEqual(dice(seed), roll);
    for (const d of roll) { assert.ok(Number.isInteger(d) && d >= 1 && d <= 6); counts[d - 1]++; }
    seed = sha256Hex(seed);
  }
  // Each face 1000 times or so: 5 standard deviations (about 29 each) either way
  for (const c of counts) assert.ok(Math.abs(c - N / 6) < 150, JSON.stringify(counts));
  assert.equal(dice(seed, 4).length, 4);
  // Bytes from 252 up are passed over: a seed of 0xff bytes then 0x00 gives 1s.
  assert.deepEqual(dice('ff'.repeat(30) + '0006'), [1, 1]);
});

test('two players roll a game: every page checks each link; a reseed voids the old chain', () => {
  const chains = [makeChain(SECRET_A, 30), makeChain(SECRET_B, 30)];
  // What every page keeps: the link each player showed last (their head, to begin with)
  const page = { last: chains.map((c) => c.head), used: [0, 0] };
  const show = (c, link) => {
    if (!verifyNext(page.last[c], link)) return false;
    page.last[c] = link;
    return true;
  };
  const rolls = [];
  for (let r = 0; r < 10; r++) {
    const links = [0, 1].map((c) => chains[c].linkAt(++page.used[c]));
    assert.ok(show(0, links[0]) && show(1, links[1]));
    rolls.push(dice(combine(links[0], links[1])));
  }
  assert.equal(rolls.length, 10);
  // A link shown again, or one made up, is refused.
  assert.equal(show(0, chains[0].linkAt(page.used[0])), false);
  assert.equal(show(1, sha256Text('made up')), false);
  // Player 1 lost the secret (another device): a new chain, a new head. The old chain's next link is void.
  const fresh = makeChain('5'.repeat(64), 30);
  page.last[1] = fresh.head;
  assert.equal(show(1, chains[1].linkAt(page.used[1] + 1)), false);
  assert.ok(show(1, fresh.linkAt(1)));
});
