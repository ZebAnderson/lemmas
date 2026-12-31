// Independent finite oracle for the two small graph families in evaluate.mjs.
// All arithmetic here is exact small-integer arithmetic. A simple path has at
// most n-1 factors, so every path product times q^(n-1) is an integer.
import assert from 'node:assert/strict';
import {
  certify,
  verifyCertificate,
  verifyMinimum,
  compileThresholds,
  prepareComparisons,
  probabilityInterval,
} from '../../public/probability.js';

// Independent polytope check in three dimensions. At each vertex two linearly
// independent homogeneous constraints are tight, in addition to sum(p)=1.
// Their cross product spans the candidate ray; keep it iff it is feasible.
function checkVertices(graph) {
  const rows = [
    [1, 0, 0],
    [0, 1, 0],
    [0, 0, 1],
  ];
  for (const [u, v, a, b] of graph.edges) {
    const row = [0, 0, 0];
    row[u] = -a;
    row[v] = b;
    rows.push(row);
  }
  let lo = [1, 1],
    hi = [0, 1],
    found = false;
  for (let i = 0; i < rows.length; i++) {
    const [a, b, c] = rows[i];
    for (let j = 0; j < i; j++) {
      const [d, e, f] = rows[j];
      let x = b * f - c * e,
        y = c * d - a * f,
        z = a * e - b * d;
      if (x + y + z < 0) [x, y, z] = [-x, -y, -z];
      const sum = x + y + z;
      if (!sum || rows.some(([l, m, n]) => l * x + m * y + n * z < 0)) continue;
      found = true;
      if (x * lo[1] < sum * lo[0]) lo = [x, sum];
      if (x * hi[1] > sum * hi[0]) hi = [x, sum];
    }
  }
  assert.ok(found);
  const { lower, upper } = probabilityInterval(graph);
  assert.ok(Number(lower[0]) * lo[1] === Number(lower[1]) * lo[0]);
  assert.ok(Number(upper[0]) * hi[1] === Number(upper[1]) * hi[0]);
}

function pathMass(n, edges, scale) {
  const best = Array(n).fill(0);
  function visit(v, mass, seen) {
    best[v] = Math.max(best[v], mass);
    for (const [from, to, a, b] of edges) {
      if (from === v && !(seen & (1 << to))) visit(to, (mass * a) / b, seen | (1 << to));
    }
  }
  visit(0, scale, 1);
  // Normalizing these masses supplies a feasible distribution that attains
  // the upper bound. Check feasibility directly even on cycles.
  for (const [from, to, a, b] of edges) assert.ok(best[to] * b >= best[from] * a);
  return best.reduce((sum, x) => sum + x, 0);
}

// Arc digits 0..r-1 encode absent or one of the specified weights. Deleting
// one arc zeroes one digit and therefore always indexes an earlier graph.
export function sweep(n, q, numerators) {
  const arcs = [];
  for (let u = 0; u < n; u++) {
    for (let v = 0; v < n; v++) if (u !== v) arcs.push([u, v]);
  }
  const radix = numerators.length + 1;
  const graphs = radix ** arcs.length;
  const scale = q ** (n - 1);
  assert.ok(n <= 4 && graphs <= 531441 && n * scale <= 65535);
  assert.ok(numerators.every((a) => Number.isInteger(a) && 0 < a && a <= q));
  const optimum = new Uint16Array(graphs * n);
  const proofsBySize = Array(n).fill(0);
  let subsetPairs = 0,
    queries = 0,
    unresolved = 0;
  for (let code = 0; code < graphs; code++) {
    const edges = [];
    const offset = code * n;
    for (let i = 0, place = 1; i < arcs.length; i++, place *= radix) {
      const digit = Math.floor(code / place) % radix;
      if (!digit) continue;
      const [from, to] = arcs[i];
      edges.push([from, to, numerators[digit - 1], q]);
      // Every proper subset omits at least one arc. Take the best mass over
      // all one-arc deletions for each budget, reusing their exact optima.
      const smaller = (code - digit * place) * n;
      for (let k = 0; k < n; k++) {
        optimum[offset + k] = Math.max(optimum[offset + k], optimum[smaller + k]);
      }
    }
    subsetPairs += 2 ** edges.length;
    const full = pathMass(n, edges, scale);
    for (let k = edges.length; k < n; k++) optimum[offset + k] = full;
    // The n-1 edge budget must actually achieve the all-edge optimum.
    assert.equal(optimum[offset + n - 1], full);
    const graph = prepareComparisons({ n, edges });
    if (n === 3) checkVertices(graph);
    const lookup = compileThresholds(graph);
    for (let k = 0; k < n; k++) {
      const target = optimum[offset + k];
      if (k && target === optimum[offset + k - 1]) continue;
      for (const strict of [false, true]) {
        queries++;
        const model = { ...graph, threshold: [scale, target], strict };
        let needed = 0;
        while (needed < n && optimum[offset + needed] < target + Number(strict)) needed++;
        const possible = needed < n;
        const result = certify(model);
        assert.deepEqual(lookup(model), result);
        const { proved, bound, certificate } = result;
        const witness = certificate.map((index) => edges[index]);
        const achieved = pathMass(n, witness, scale);
        const expected = possible ? optimum[offset + needed] : full;
        const [num, den] = bound.map(Number);
        if (
          proved !== possible ||
          (proved && certificate.length !== needed) ||
          achieved !== expected ||
          !(
            num > 0 &&
            den > 0 &&
            Number.isSafeInteger(num * achieved) &&
            Number.isSafeInteger(den * scale) &&
            num * achieved === den * scale
          ) ||
          !verifyCertificate(model, result) ||
          !verifyMinimum(model, result)
        ) {
          throw Error(JSON.stringify({ model, result, needed, achieved, expected, scale, code }));
        }
        if (proved) proofsBySize[needed]++;
        else unresolved++;
      }
    }
  }
  return {
    n,
    q,
    numerators,
    graphs,
    subsetPairs,
    queries,
    proofsBySize,
    unresolved,
    vertexChecks: n === 3 ? graphs : 0,
  };
}
