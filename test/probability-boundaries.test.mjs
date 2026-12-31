import test from 'node:test';
import assert from 'node:assert/strict';
import { auditLength } from '../research/probability/row-audit.mjs';

function audit(query, extra = []) {
  const graph = query.certificate.concat(extra);
  const calls = [];
  const report = auditLength({
    ...query,
    readRow(u) {
      calls.push(u);
      return graph.filter(([source]) => source === u);
    },
  });
  assert.deepEqual(report.rows, calls);
  assert.equal(new Set(calls).size, calls.length);
  return report;
}

test('a single hidden shortcut can be in the last of k−1 necessary rows', () => {
  for (const k of [3, 4, 7, 16, 64]) {
    const hubs = Array.from({ length: k - 2 }, (_, i) => [0, i + 1, 1, 1]);
    const candidates = [0, ...hubs.map(([, v]) => v)];
    const certificate = [...hubs, [0, k - 1, 1, 2], [0, k, 1, 2]];
    const query = { n: k + 1, threshold: [2, 2 * k - 1], strict: true, certificate };
    // The best k−1 citations total k−1/2 including the root, exactly the
    // strict boundary. All k citations together give mass k.
    const original = audit(query);
    assert.equal(original.minimum, true);
    assert.deepEqual(
      original.rows.toSorted((a, b) => a - b),
      candidates,
    );
    for (const [i, u] of original.rows.entries()) {
      const hidden = [u, k - 1, 1, 1];
      const changed = audit(query, [hidden]);
      assert.equal(changed.minimum, false);
      // Until that row is opened the two inputs are indistinguishable.
      // The traversal can keep going afterward to finish settling ties.
      assert.deepEqual(changed.rows.slice(0, i + 1), original.rows.slice(0, i + 1));
      // An exact algorithm can query u first, try this witness, then
      // fall back to a full audit if the shortcut is absent. The public
      // hubs plus this one arc form a tree of k−1 unit edges.
      const shorter = [...hubs, hidden];
      const reached = new Set([0]);
      for (const [from, to, a, b] of shorter) {
        assert.ok(reached.has(from) && !reached.has(to) && a === b);
        reached.add(to);
      }
      assert.equal(shorter.length, k - 1);
      assert.ok(2 * reached.size > 2 * k - 1);
      if (i === k - 2) assert.equal(changed.rows.length, k - 1);
    }
  }
});

// A weak 1/k query needs k−1 unit arcs to succeed with fewer than k
// citations. Keep fixed arcs and fill every vacant slot of an unread
// simple row with a unit arc. Count the vertices reachable by unit arcs.
function unitShortcut(n, certificate, mask) {
  const fixed = Array.from({ length: n }, () => new Map());
  for (const [u, v, a, b] of certificate) fixed[u].set(v, a === b);
  const reached = new Set([0]);
  for (const u of reached) {
    for (let v = 1; v < n; v++) {
      if (u !== v && (fixed[u].get(v) ?? !((mask >> u) & 1))) reached.add(v);
    }
    if (reached.size >= certificate.length) return true;
  }
  return false;
}

test('the simple-graph boundary k+delta is sharp, including 2k for stars', () => {
  for (let k = 2; k <= 6; k++) {
    for (let delta = 1; delta <= k; delta++) {
      // The last of delta root children starts a chain of k−delta unit arcs.
      const certificate = Array.from({ length: k }, (_, i) =>
        i < delta ? [0, i + 1, k - 1, k] : [i, i + 1, 1, 1],
      );
      for (let n = k + 1; n <= k + delta; n++) {
        const query = { n, threshold: [1, k], strict: false, certificate };
        assert.deepEqual(audit(query), { minimum: true, rows: [0] });
        const free = (1 << n) - (1 << (delta + 1));
        for (let mask = 0; mask < 1 << n; mask++) {
          const rootKnown = (mask & 1) !== 0;
          const allFreeKnown = (mask & free) === free;
          assert.equal(
            !unitShortcut(n, certificate, mask),
            rootKnown || (n < k + delta && allFreeKnown),
          );
        }
      }
    }
  }
});

// Independent small-instance oracle. Build the strongest compatible
// simple graph, then enumerate rooted trees up to k−1 edges. A reachable
// set has a best-path tree using no more edges. The fixtures use only
// multiples of 1/4, so all arithmetic here is exact at these depths.
function simpleShortcut(query, extra, mask) {
  const {
    n,
    certificate,
    strict,
    threshold: [a, b],
  } = query;
  const w = Array.from({ length: n }, () => Array(n).fill(0));
  for (const [u, v, x, y] of certificate) w[u][v] = x / y;
  for (const [u, v, x, y] of extra) {
    assert.equal(w[u][v], 0);
    if ((mask >> u) & 1) w[u][v] = x / y;
  }
  for (let u = 0; u < n; u++) {
    if ((mask >> u) & 1) continue;
    for (let v = 1; v < n; v++) if (v !== u && !w[u][v]) w[u][v] = 1;
  }
  const labels = Array(n).fill(0);
  labels[0] = 1;
  function search(mass, left) {
    if (strict ? a * mass > b : a * mass >= b) return true;
    if (!left) return false;
    for (let u = 0; u < n; u++) {
      if (!labels[u]) continue;
      for (let v = 1; v < n; v++) {
        if (labels[v] || !w[u][v]) continue;
        labels[v] = labels[u] * w[u][v];
        if (search(mass + labels[v], left - 1)) return true;
        labels[v] = 0;
      }
    }
    return false;
  }
  return search(1, certificate.length - 1);
}

test('with at least 2k vertices all necessary rows survive the simple-graph restriction', () => {
  const fixtures = [
    {
      n: 6,
      threshold: [2, 5],
      strict: false,
      certificate: [
        [0, 1, 1, 2],
        [1, 2, 1, 1],
        [2, 3, 1, 1],
      ],
      extra: [
        [0, 4, 3, 4],
        [4, 1, 1, 4],
        [5, 2, 1, 1],
      ],
      required: [0, 4],
    },
    {
      n: 8,
      threshold: [1, 3],
      strict: true,
      certificate: [
        [0, 1, 3, 4],
        [0, 2, 3, 4],
        [0, 3, 1, 2],
        [0, 4, 1, 2],
      ],
      extra: [
        [0, 5, 1, 4],
        [0, 6, 1, 4],
        [0, 7, 1, 4],
        [1, 3, 1, 2],
      ],
      required: [0, 1, 2],
    },
    {
      n: 9,
      threshold: [1, 3],
      strict: true,
      certificate: [
        [0, 1, 3, 4],
        [1, 2, 1, 1],
        [1, 3, 1, 2],
        [1, 4, 1, 2],
      ],
      extra: [
        [1, 5, 1, 4],
        [2, 1, 1, 1],
        [3, 6, 1, 1],
      ],
      required: [0, 1, 2],
    },
  ];
  for (const { extra, required, ...query } of fixtures) {
    const { minimum, rows } = audit(query, extra);
    assert.ok(minimum);
    assert.deepEqual(
      rows.toSorted((a, b) => a - b),
      required,
    );
    const needed = required.reduce((mask, u) => mask | (1 << u), 0);
    for (let mask = 0; mask < 1 << query.n; mask++) {
      assert.equal(!simpleShortcut(query, extra, mask), (mask & needed) === needed);
    }
  }
});
