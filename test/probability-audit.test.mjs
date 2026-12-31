import test from 'node:test';
import assert from 'node:assert/strict';
import { auditLength } from '../research/probability/row-audit.mjs';

// No call to the solver or its prefix theorem. Relax every selected edge for
// |F| passes. A best simple path uses each denominator at most once, so this
// common scale keeps all improving products integral, even at exact ties.
function proves({ n, threshold: [a, b], strict }, edges) {
  const scale = edges.reduce((p, e) => p * BigInt(e[3]), 1n);
  const labels = Array(n).fill(0n);
  labels[0] = scale;
  for (let i = 0; i < edges.length; i++) {
    for (const [u, v, x, y] of edges) {
      const value = (labels[u] * BigInt(x)) / BigInt(y);
      if (value > labels[v]) labels[v] = value;
    }
  }
  const margin = BigInt(a) * labels.reduce((s, v) => s + v) - BigInt(b) * scale;
  return strict ? margin > 0n : margin >= 0n;
}

// Enumerate all subsets of size 0 through k-1, including disconnected sets,
// cycles and parallel comparisons. A single feasible shortcut suffices.
function shorter(query, edges) {
  const subset = [];
  function visit(start) {
    if (subset.length >= query.certificate.length) return false;
    if (proves(query, subset)) return true;
    if (subset.length === query.certificate.length - 1) return false;
    for (let i = start; i < edges.length; i++) {
      subset.push(edges[i]);
      if (visit(i + 1)) return true;
      subset.pop();
    }
    return false;
  }
  return visit(0);
}

function check(query, extras = []) {
  const { n, certificate } = query;
  assert.ok(proves(query, certificate), 'fixture must already prove its claim');
  const calls = [];
  const readRow = (u) => {
    calls.push(u);
    return [...certificate, ...extras].filter(([from]) => from === u);
  };
  const { minimum, rows } = auditLength({ ...query, readRow });
  assert.deepEqual(rows, calls);
  if (shorter(query, certificate)) assert.deepEqual(calls, [], 'a known shortcut costs no probes');
  assert.equal(new Set(calls).size, calls.length);
  assert.ok(calls.every((i) => Number.isInteger(i) && i >= 0 && i < n));

  // For any revealed rows, all unknown rows may also contain unit arcs
  // to every other vertex. This completion dominates every alternative.
  const actual = calls.reduce((mask, u) => mask | (1 << u), 0);
  let optimum = Infinity;
  for (let mask = 0; mask < 2 ** n; mask++) {
    const known = [...certificate, ...extras.filter(([u]) => mask & (1 << u))];
    if (!minimum && mask === actual)
      assert.ok(shorter(query, known), 'rejection must follow from disclosed comparisons alone');
    let cost = 0;
    for (let u = 0; u < n; u++) {
      if (mask & (1 << u)) cost++;
      else for (let v = 0; v < n; v++) if (u !== v) known.push([u, v, 1, 1]);
    }
    const decisive = !shorter(query, known);
    if (decisive) {
      optimum = Math.min(optimum, cost);
      assert.equal(actual & mask, actual, 'every row queried on acceptance must be necessary');
    }
    if (mask === actual) assert.equal(minimum, decisive, 'claimed rows must certify the decision');
  }
  assert.equal(minimum, Number.isFinite(optimum));
  if (minimum) assert.equal(calls.length, optimum);
  return minimum ? rows.toSorted((a, b) => a - b) : false;
}

test('a known shortcut can omit a citation in the middle', () => {
  const certificate = [
    [0, 1, 1, 2],
    [0, 2, 1, 4],
    [1, 3, 1, 1],
  ];
  // The first two comparisons give mass 1.75. First and last give 2.
  assert.equal(check({ n: 4, certificate, threshold: [1, 2], strict: false }), false);
});

test('trusted comparisons can certify minimum length without opening any row', () => {
  const one = [0, 1, 1, 1];
  assert.deepEqual(check({ n: 2, certificate: [], threshold: [1, 1], strict: false }), []);
  assert.deepEqual(check({ n: 2, certificate: [one], threshold: [1, 2], strict: false }), []);
  // A stronger two-edge star exists. The submitted tree is still shortest.
  assert.deepEqual(
    check({ n: 4, certificate: [one, [0, 2, 1, 2]], threshold: [1, 2], strict: true }, [[0, 3, 1, 1]]),
    [],
  );
});

test('a minimum tree can have a weaker bound than another tree of the same size', () => {
  const query = {
    n: 4,
    certificate: [
      [0, 1, 1, 2],
      [0, 2, 1, 2],
      [0, 3, 1, 4],
    ],
    threshold: [1, 2],
    strict: true,
  };
  const extras = [[0, 3, 1, 2]];
  assert.deepEqual(check(query, extras), [0]);
  assert.equal(check({ ...query, strict: false }, extras), false);
});

test('a row outside the submitted tree becomes necessary exactly at the weak cutoff', () => {
  const query = {
    n: 5,
    certificate: [
      [0, 1, 3, 5],
      [0, 2, 3, 5],
      [0, 3, 3, 5],
    ],
    threshold: [2, 5],
    strict: true,
  };
  // A hidden unit arc from vertex 4 could give total mass 1 + 3/4 + 3/4.
  const extras = [[0, 4, 3, 4]];
  assert.deepEqual(check(query, extras), [0]);
  assert.deepEqual(check({ ...query, strict: false }, extras), [0, 4]);
  assert.equal(check({ ...query, strict: false }, [...extras, [4, 2, 1, 1]]), false);
});

test('tied offers can require both rows, including empty ones', () => {
  const query = {
    n: 5,
    certificate: [
      [0, 1, 3, 4],
      [0, 2, 3, 4],
      [0, 3, 1, 2],
      [0, 4, 1, 2],
    ],
    threshold: [1, 3],
    strict: true,
  };
  assert.deepEqual(check(query), [0, 1, 2]);
  assert.equal(check(query, [[2, 3, 1, 1]]), false);
  assert.equal(check({ ...query, strict: false }), false);
});

const chain = {
  n: 4,
  certificate: [
    [0, 1, 1, 2],
    [1, 2, 1, 1],
    [2, 3, 1, 1],
  ],
  threshold: [1, 2],
  strict: true,
};
test('enumerate every row subset with competing shortcuts, cycles and equal products', () => {
  for (let i = 0; i <= 4; i++)
    for (let j = 0; j <= 4; j++) {
      const extras = [
        [1, 0, 1, 1],
        [3, 1, 1, 1],
      ];
      if (i) extras.push([0, 2, i, 4]);
      if (j) extras.push([0, 3, j, 4]);
      check(chain, extras);
      check({ ...chain, threshold: [2, 5], strict: false }, extras);
    }
});

test('a difference of 1/b² can change the audit at a weak threshold', () => {
  const b = Number.MAX_SAFE_INTEGER;
  const certificate = [
    [0, 1, b - 1, b],
    [1, 2, 1, b],
    [2, 3, 1, 1],
  ];
  // Two comparisons give mass 2 - 1/b². One more is needed for a weak half.
  const query = { ...chain, certificate, strict: false };
  assert.deepEqual(check(query), [0, 1]);
  assert.equal(check(query, [[0, 2, 1, b]]), false);
});

test('failed reads and rows contradicting trusted citations cannot certify length', () => {
  for (const readRow of [
    () => {
      throw Error('unavailable');
    },
    () => [],
    () => [[0, 1, 2, 4]],
    () => [
      [0, 1, 1, 2],
      [1, 2, 1, 1],
    ],
    () => [
      [0, 1, 1, 2],
      [0, 2, 2, 1],
    ],
  ])
    assert.deepEqual(auditLength({ ...chain, readRow }), { minimum: false, rows: [0] });
});
