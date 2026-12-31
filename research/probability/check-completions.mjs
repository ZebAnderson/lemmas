// Independent finite test of the simultaneous completion theorem.
// No solver or auditor imports. All numbers are small exact binary fractions.
import assert from 'node:assert/strict';

// Exclude loops and edges into the root. Removing them preserves all products.
// Each base-3 digit gives the maximum weight of one ordered pair, as a
// multiple of half its cap. A free citation forbids a zero digit there.
const vertices = [0, 1, 2, 3];
const pairs = vertices.flatMap((u) => vertices.filter((v) => v !== u && v !== 0).map((v) => [u, v]));
const count = 3 ** pairs.length;
const bit = (u) => 1 << u;
const digit = (id, i) => Math.floor(id / 3 ** i) % 3;
const parts = Array.from({ length: count }, (_, id) => {
  const row = [0, 0, 0, 0];
  pairs.forEach(([u], i) => (row[u] += digit(id, i) * 3 ** i));
  return row;
});

function experiment(source, destination, free) {
  const cap = pairs.map(([u, v]) => source[u] * destination[v]);
  const labels = parts.map((_, id) => {
    const w = pairs.map((_, i) => (digit(id, i) * cap[i]) / 2);
    let d = [1, 0, 0, 0];
    // Enumerate walks of at most three edges by synchronous relaxation.
    for (let step = 0; step < 3; step++) {
      const next = d.slice();
      for (const [i, [u, v]] of pairs.entries()) next[v] = Math.max(next[v], d[u] * w[i]);
      d = next;
    }
    return d;
  });
  const required = free
    ? [pairs.findIndex(([u, v]) => u === 0 && v === 1), pairs.findIndex(([u, v]) => u === 1 && v === 2)]
    : [];
  const base = required.reduce((total, i) => total + 3 ** i, 0);
  const legal = parts.map((_, i) => i).filter((id) => required.every((i) => digit(id, i)));
  let transcripts = 0,
    checks = 0;
  for (let mask = 0; mask < 16; mask++) {
    const seen = vertices.filter((u) => mask & bit(u));
    const hidden = vertices.filter((u) => !(mask & bit(u)));
    const groups = new Map();
    // Group by exactly what the auditor can see. Measure maxima across all
    // compatible graphs without using the predicted bound to prune any.
    for (const id of legal) {
      let key = base;
      for (const u of seen) key += parts[id][u] - parts[base][u];
      if (!groups.has(key)) groups.set(key, { high: [1, 0, 0, 0], low: [1, 1, 1, 1], ids: [] });
      const group = groups.get(key);
      group.ids.push(id);
      for (const v of vertices) {
        group.low[v] = Math.min(group.low[v], labels[id][v]);
        group.high[v] = Math.max(group.high[v], labels[id][v]);
      }
    }
    transcripts += groups.size;
    for (const [key, { low, high, ids }] of groups) {
      assert.deepEqual(labels[key], low);
      const score = (id) => Math.max(0, ...hidden.map((u) => source[u] * labels[id][u]));
      const peak = score(key);
      assert.deepEqual(
        high,
        vertices.map((v) => Math.max(low[v], peak * destination[v])),
      );
      for (const id of ids) {
        checks++;
        assert.equal(score(id), peak);
        // Saturating any maximizing row must attain all maxima AT ONCE
        // while leaving every other row (even the unobserved ones) fixed.
        for (const u of hidden) {
          if (source[u] * labels[id][u] !== peak) continue;
          const changed = id - parts[id][u] + parts[count - 1][u];
          assert.deepEqual(labels[changed], high);
        }
      }
    }
  }
  return { graphs: legal.length, transcripts, graphMasks: checks };
}
for (const free of [false, true]) {
  for (const [name, s, t] of [
    ['unit', [1, 1, 1, 1], [1, 1, 1, 1]],
    ['separable', [1, 0.5, 1, 0.25], [1, 1, 0.5, 0.5]],
  ])
    console.log({ name, free, ...experiment(s, t, free) });
}
