// Run with node research/probability/stress-audit.mjs. No dependencies.
// The submitted three-edge proof can be any rooted tree on four vertices.
// It need not be the strongest proof or a prefix of any optimal traversal.
import assert from 'node:assert/strict';
import { auditLength } from './row-audit.mjs';

const n = 4;
const unit = 64;
const all = (1 << n) - 1;
const extras = [];
for (let u = 0; u < n; u++) for (let v = 1; v < n; v++) if (u !== v) extras.push([u, v, 3, 4]);

// Independent two-edge oracle. Such a witness is a two-leaf star or
// a chain. Other shapes reach at most one new vertex. Matrix entries
// are weights in quarters, with missing arcs zero and parallel arcs
// reduced to their strongest value. Mass is measured in 64ths throughout.
function bestTwo(edges, fill = 0) {
  const w = Array(n * n).fill(0);
  for (const [u, v, a, b] of edges) {
    assert.equal(b, 4);
    w[n * u + v] = Math.max(a, w[n * u + v]);
  }
  for (let u = 0; u < n; u++) {
    if ((fill >> u) & 1) w.fill(4, n * u, n * (u + 1));
  }
  let best = 0;
  for (let x = 1; x < n; x++) {
    for (let y = 1; y < n; y++) {
      if (x === y) continue;
      const star = 16 * (w[x] + w[y]);
      const chain = 16 * w[x] + 4 * w[x] * w[n * x + y];
      best = Math.max(best, star, chain);
    }
  }
  return unit + best;
}

// Each of three nonroot vertices chooses a parent from the four vertices.
// Skip cycles and emit one parent-first order for each rooted tree.
function* rootedTrees() {
  for (let code = 0; code < 4 ** 3; code++) {
    const parent = [0, code % 4, (code >> 2) % 4, (code >> 4) % 4];
    const reached = new Set([0]);
    const tree = [];
    for (let i = 0; i < 3; i++) {
      for (let v = 1; v < n; v++) {
        if (reached.has(v) || !reached.has(parent[v])) continue;
        reached.add(v);
        tree.push([parent[v], v]);
      }
    }
    if (tree.length === 3) yield tree;
  }
}

const totals = {
  trees: 0,
  weightedTrees: 0,
  inputs: 0,
  queries: 0,
  strict: 0,
  weak: 0,
  accepted: 0,
  rejected: 0,
  acceptedByRows: [0, 0, 0],
};

function check(certificate, mass, extra) {
  const graph = certificate.concat(extra);
  const rows = Array.from({ length: n }, (_, u) => graph.filter((e) => e[0] === u));
  const two = bestTwo(graph);
  const oneRow = rows.map((_, u) => bestTwo(graph, 1 << u));
  totals.inputs++;
  // Always test weak equality at the submitted mass and the immediately
  // lower strict boundary on this grid. Add both relations at the best
  // two-edge mass when it is smaller. Never repeat the same query.
  const queries = [
    [false, mass],
    [true, mass - 1],
  ];
  if (two < mass) {
    if (two !== mass - 1) queries.push([true, two]);
    queries.push([false, two]);
  }
  for (const [strict, cutoff] of queries) {
    const passes = (score) => (strict ? score > cutoff : score >= cutoff);
    assert.ok(passes(mass));
    let seen = 0;
    const result = auditLength({
      n,
      certificate,
      strict,
      threshold: [unit, cutoff],
      readRow(u) {
        assert.ok(Number.isInteger(u) && u >= 0 && u < n);
        assert.equal((seen >> u) & 1, 0);
        seen |= 1 << u;
        return rows[u];
      },
    });
    totals.queries++;
    totals[strict ? 'strict' : 'weak']++;
    assert.equal(result.minimum, !passes(two));
    assert.equal(
      result.rows.reduce((mask, u) => mask + (1 << u), 0),
      seen,
    );
    if (result.minimum) {
      // A row is indispensable if filling that row alone creates a shortcut.
      const required = oneRow.reduce((mask, value, u) => mask | (Number(passes(value)) << u), 0);
      assert.equal(seen, required);
      // Even filling every unread row at once must leave no shortcut.
      assert.ok(!passes(bestTwo(graph, all ^ seen)));
      assert.ok(result.rows.length <= 2);
      totals.accepted++;
      totals.acceptedByRows[result.rows.length]++;
    } else {
      // The rejection must be justified solely by facts actually disclosed.
      const disclosed = extra.filter(([u]) => (seen >> u) & 1);
      assert.ok(passes(bestTwo(certificate.concat(disclosed))));
      totals.rejected++;
    }
  }
}

for (const tree of rootedTrees()) {
  totals.trees++;
  for (let code = 0; code < 3 ** 3; code++) {
    const certificate = tree.map(([u, v]) => [u, v, [1, 2, 4][Math.floor(code / 3 ** (v - 1)) % 3], 4]);
    totals.weightedTrees++;
    const labels = [unit];
    for (const [u, v, a, b] of certificate) labels[v] = (labels[u] * a) / b;
    const mass = labels.reduce((sum, x) => sum + x);
    for (let mask = 0; mask < 1 << extras.length; mask++) {
      check(
        certificate,
        mass,
        extras.filter((_, i) => (mask >> i) & 1),
      );
    }
  }
}
assert.equal(totals.trees, 16);
assert.equal(totals.inputs, 16 * 27 * 512);
assert.equal(totals.queries, totals.accepted + totals.rejected);
console.log(JSON.stringify(totals, null, 2));
