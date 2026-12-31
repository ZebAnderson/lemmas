// Test the cap obstruction with actual shortest-proof decisions. A known
// five-edge star includes four ordinary outcomes and one protected outcome.
// The latter can only be reached from the root. The two free rows can be
// empty or contain all their capped arcs to the other ordinary outcomes.
import assert from 'node:assert/strict';

const ordinary = [1, 2, 3, 4];
const pairs = ordinary.flatMap((u) => ordinary.filter((v) => v !== u).map((v) => [u, v]));
const unit = 64;
const protectedWeight = 8;
const scale = unit * 16;

// Independent brute-force classification. After normalizing the largest
// source factor to 1, source factors are 1 or 1/2 by comparison at a common
// target. Each target factor is then also 1 or 1/2.
const products = new Set();
for (let code = 0; code < 256; code++) {
  const factors = Array.from({ length: 8 }, (_, i) => (code & (1 << i) ? 1 : 2));
  const entries = pairs.map(([u, v]) => factors[u - 1] * factors[v + 3]);
  if (!entries.includes(1)) products.add(entries.map((x) => (x === 2 ? 1 : 0)).join(''));
}

// All star numerators below are in units of 1/64. The intended shorter
// tree omits the protected outcome and reaches each ordinary one at peak.
function construct(cap) {
  for (const [u, v] of pairs) {
    for (const w of ordinary) {
      if (w === u || w === v || cap[u][v] * cap[v][w] <= cap[u][w]) continue;
      // The only possible violation is 1 * 1 > 1/2. Opening u alone
      // improves v, while v alone cannot raise w. Both can reach 64.
      const star = Array(5).fill(unit);
      star[v] -= 2;
      star[w] -= 1;
      return { type: 'chain', u, v, star, peak: Array(5).fill(unit) };
    }
  }
  for (const [u, v] of pairs) {
    const [p, q] = ordinary.filter((w) => w !== u && w !== v);
    // The only cap ratios are 1/2, 1 and 2. Try a ratio strictly
    // between the two target ratios so each row wins one target.
    for (const [a, b] of [
      [48, 64],
      [64, 64],
      [64, 48],
    ]) {
      const gap = (w) => a * cap[u][w] - b * cap[v][w];
      if (gap(p) * gap(q) >= 0) continue;
      assert.ok(a * cap[u][v] <= b && b * cap[v][u] <= a);
      const peak = [unit];
      peak[u] = a;
      peak[v] = b;
      for (const w of [p, q]) peak[w] = Math.max(a * cap[u][w], b * cap[v][w]);
      const star = peak.slice();
      star[p]--;
      star[q]--;
      return { type: 'crossed', u, v, star, peak };
    }
  }
  return null;
}

// No use of a greedy search, prefix formula, or completion theorem.
// Exhaust every subset of at most four comparisons. Repeated relaxation
// computes its exact products. An improving path is simple and contains
// one star arc and at most three additional factors of 1 or 1/2.
let subsets = 0;
function bestShorter(edges) {
  let best = 0;
  const chosen = [];
  const labels = Array(6);
  function visit(start) {
    subsets++;
    labels.fill(0);
    labels[0] = scale;
    for (let pass = 0; pass < chosen.length; pass++) {
      for (const [u, v, a, b] of chosen) {
        const candidate = (labels[u] * a) / b;
        assert.ok(Number.isSafeInteger(candidate));
        if (candidate > labels[v]) labels[v] = candidate;
      }
    }
    best = Math.max(
      best,
      labels.reduce((x, y) => x + y, 0),
    );
    if (chosen.length === 4) return;
    for (let i = start; i < edges.length; i++) {
      chosen.push(edges[i]);
      visit(i + 1);
      chosen.pop();
    }
  }
  visit(0);
  return best;
}

function testStar(cap, { u, v, star, peak }) {
  const cited = [...ordinary.map((w) => [0, w, star[w], unit]), [0, 5, protectedWeight, unit]];
  const row = (x) => ordinary.filter((w) => x !== w).map((w) => [x, w, 2 * cap[x][w], 2]);
  assert.ok(star.every((a) => Number.isInteger(a) && a > protectedWeight && a <= unit));
  // Weak query p_0 <= numerator / denominator. The cited proof must
  // succeed in every completion. Only the joint corner can shorten it.
  const numerator = unit;
  const denominator = peak.reduce((x, y) => x + y, 0);
  assert.ok(star.reduce((x, y) => x + y, protectedWeight) >= denominator);
  for (let mask = 0; mask < 4; mask++) {
    const edges = [...cited, ...(mask & 1 ? row(u) : []), ...(mask & 2 ? row(v) : [])];
    const margin = bestShorter(edges) * numerator - scale * denominator;
    assert.equal(margin >= 0, mask === 3);
    if (mask === 3) assert.equal(margin, 0);
  }
}

const count = { chain: 0, crossed: 0 };
for (let code = 0; code < 2 ** pairs.length; code++) {
  const cap = Array.from({ length: 5 }, () => Array(5).fill(0));
  const bits = pairs.map(([u, v], i) => {
    const bit = (code >> i) & 1;
    cap[u][v] = bit ? 0.5 : 1;
    return bit;
  });
  const witness = construct(cap);
  assert.equal(witness === null, products.has(bits.join('')), `cap mask ${code}`);
  if (!witness) continue;
  testStar(cap, witness);
  count[witness.type]++;
}
const stars = count.chain + count.crossed;
assert.equal(products.size, 34);
assert.equal(stars, 4062);
assert.ok(count.chain > 0 && count.crossed > 0);
console.log({
  templates: 4096,
  factorable: products.size,
  stars,
  ...count,
  corners: 4 * stars,
  subsets,
});
