import test from 'node:test';
import assert from 'node:assert/strict';
import { sweep } from '../research/probability/oracle.mjs';
import { verifyCertificate, verifyMinimum } from '../public/probability.js';

test('all three-outcome graphs with absent, half or unit arcs agree with both exact oracles', () => {
  const result = sweep(3, 2, [1, 2]);
  assert.equal(result.graphs, 3 ** 6);
  assert.equal(result.vertexChecks, result.graphs);
  assert.equal(result.subsetPairs, 5 ** 6);
  // At each nonzero reachable size, a non-strict equality at that size
  // and a strict comparison at the preceding size give matching proofs.
  // Every graph also has the empty proof and one strict endpoint failure.
  assert.deepEqual(result.proofsBySize, [729, 1296, 1080]);
  assert.equal(result.unresolved, result.graphs);
  assert.equal(result.queries, 3834);
});

test('the optimality check distinguishes sharp, suboptimal and incomplete trees on three outcomes', () => {
  const arcs = [
    [0, 1],
    [0, 2],
    [1, 0],
    [1, 2],
    [2, 0],
    [2, 1],
  ];
  for (let code = 0; code < 3 ** arcs.length; code++) {
    const edges = [];
    for (const [i, [u, v]] of arcs.entries()) {
      const a = Math.floor(code / 3 ** i) % 3;
      if (a) edges.push([u, v, a, 2]);
    }
    // Enumerate all ordered rooted trees, including those search would skip.
    const trees = [];
    function extend(certificate, masses) {
      trees.push({ certificate, mass: masses.reduce((x, y) => x + y) });
      for (const [id, [u, v, a]] of edges.entries()) {
        if (!masses[u] || masses[v]) continue;
        const child = masses.slice();
        child[v] = (masses[u] * a) / 2;
        extend([...certificate, id], child);
      }
    }
    extend([], [4, 0, 0]);
    const maxMass = Math.max(...trees.map((t) => t.mass));
    for (const { certificate, mass } of trees) {
      const budgetMax = Math.max(
        ...trees.filter((t) => t.certificate.length <= certificate.length).map((t) => t.mass),
      );
      const factor = mass % 4 === 0 ? 4 : mass % 2 === 0 ? 2 : 1;
      const bound = [String(4 / factor), String(mass / factor)];
      // At its own threshold this tree proves <= but fails to prove <.
      // The stronger check needs a budget optimum or the full tight bound.
      for (const strict of [false, true]) {
        const model = { n: 3, edges, threshold: [4, mass], strict };
        const claim = { certificate, proved: !strict, bound };
        assert.ok(verifyCertificate(model, claim));
        assert.equal(verifyMinimum(model, claim), mass === (strict ? maxMass : budgetMax));
      }
    }
  }
});
