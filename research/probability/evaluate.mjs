// Run from the repository root with Node 24. No dependencies or network requests.
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import {
  certify,
  prepareComparisons,
  verifyCertificate,
  verifyMinimum,
} from '../../public/probability.js';
import { sweep } from './oracle.mjs';
import { auditLength } from './row-audit.mjs';

const seed = 0x1e77a5;
const replicates = 128;
const denominators = [2, 8, 32];
const controls = {
  orderedDeletionEdges: 0,
  cutoffRows: 0,
  lengthRows: 0,
  lengthEntries: 0,
  fewerRows: 0,
  zeroRows: 0,
  cutoffRowsWithSizeCheck: 0,
  fewerAfterSizeCheck: 0,
  precedingRows: 0,
  fewerThanPreceding: 0,
  sharedRows: 0,
  perThreshold: Object.fromEntries(
    denominators.map((d) => [d, { cases: 0, zero: 0, cutoff: 0, preceding: 0, length: 0, improved: 0 }]),
  ),
};

// xorshift32 with one stream, in the loop order below, for graph generation
// and deletion order. Draw a fresh order per graph, shared across thresholds.
let state = seed;
function draw(limit) {
  state ^= state << 13;
  state ^= state >>> 17;
  state ^= state << 5;
  return Math.floor(((state >>> 0) / 2 ** 32) * limit);
}
function shuffle(values) {
  for (let i = values.length - 1; i > 0; --i) {
    const j = draw(i + 1);
    [values[i], values[j]] = [values[j], values[i]];
  }
  return values;
}

function sample(n, degree) {
  const cycle = shuffle(Array.from({ length: n }, (_, i) => i));
  const edges = [];
  for (const [i, u] of cycle.entries()) {
    const targets = new Set([cycle[(i + 1) % n]]);
    while (targets.size < degree) {
      const v = draw(n);
      if (u !== v) targets.add(v);
    }
    for (const v of targets) edges.push([u, v, draw(4) + 1, 4]);
  }
  return prepareComparisons({ n, edges: shuffle(edges) });
}

function checkBound(result, scale, mass) {
  const [a, b] = result.bound.map(BigInt);
  assert.ok(a > 0n && b > 0n && a * mass === b * scale);
}

// Strictly below 1/n is impossible (the uniform distribution is feasible).
// The exhausted search gives one full tree with which to start reverse deletion.
function fullTree(graph) {
  const { n, edges } = graph;
  const model = { ...graph, strict: true, threshold: [1, n] };
  const stats = {};
  const result = certify(model, stats);
  assert.equal(result.proved, false);
  assert.equal(result.certificate.length, n - 1);
  assert.equal(stats.scanned, edges.length);
  assert.ok(verifyMinimum(model, result));
  const scale = 4n ** BigInt(n - 1);
  const weight = [scale];
  const children = Array.from({ length: n }, () => []);
  for (const index of result.certificate) {
    const [u, v, a, b] = edges[index];
    assert.equal(weight[v], undefined);
    weight[v] = (weight[u] * BigInt(a)) / BigInt(b);
    children[u].push(v);
  }
  for (const [u, v, a, b] of edges) assert.ok(weight[v] * BigInt(b) >= weight[u] * BigInt(a));
  const total = weight.reduce((s, w) => s + w, 0n);
  checkBound(result, scale, total);
  const order = shuffle(Array.from({ length: n - 1 }, (_, i) => i + 1));
  const lastFirst = result.certificate.map((index) => edges[index][1]).reverse();
  const outgoing = Array.from({ length: n }, () => []);
  for (const edge of edges) outgoing[edge[0]].push(edge);
  return { children, weight, scale, total, order, lastFirst, outgoing, stats };
}

// For these strict queries, predict every necessary row from the full model
// using the mandatory-row criterion. Only the harness sees the full model.
function checkRows(tree, model, result, target, cutoffRows) {
  const { n, edges, threshold, strict } = model;
  const certificate = result.certificate.map((i) => edges[i]);
  const calls = [];
  const audit = auditLength({
    n,
    threshold,
    strict,
    certificate,
    readRow(u) {
      calls.push(u);
      return tree.outgoing[u];
    },
  });
  assert.ok(audit.minimum);
  assert.deepEqual(audit.rows, calls);
  const top = certificate.slice(0, -1).map(([, v]) => tree.weight[v]);
  const required = [];
  for (const [u, s] of tree.weight.entries()) {
    let mass = tree.scale;
    for (const a of top) mass += a > s ? a : s;
    if (mass > target) required.push(u);
  }
  assert.deepEqual(
    calls.sort((a, b) => a - b),
    required,
  );
  assert.ok(calls.length <= cutoffRows);
  controls.cutoffRows += cutoffRows;
  controls.lengthRows += calls.length;
  controls.fewerRows += Number(calls.length < cutoffRows);
  controls.zeroRows += Number(calls.length === 0);
  // For a strict 1/d query even j unit edges fail when 1+j <= d.
  const withSizeCheck = tree.scale * BigInt(certificate.length) <= target ? 0 : cutoffRows;
  assert.equal(calls.length === 0, certificate.length <= threshold[1]);
  controls.cutoffRowsWithSizeCheck += withSizeCheck;
  controls.fewerAfterSizeCheck += Number(calls.length < withSizeCheck);
  // Stronger baseline on canonical witnesses. Certify the preceding (k-1)
  // prefix, rather than all k. Labels clipped from below at a_j dominate
  // every path when all arcs from higher sources respect the inequalities.
  let preceding = 0;
  if (withSizeCheck) {
    const floor = top.at(-1);
    const q = Array(n).fill(floor);
    q[0] = tree.scale;
    for (const [i, label] of top.entries()) q[certificate[i][1]] = label;
    for (const [u, value] of q.entries()) {
      if (value <= floor) continue;
      preceding++;
      for (const [, v, a, b] of tree.outgoing[u]) assert.ok(q[v] * BigInt(b) >= value * BigInt(a));
    }
    assert.ok(top.reduce((m, x) => m + x, tree.scale) <= target);
  }
  assert.ok(calls.length <= preceding && preceding <= withSizeCheck);
  controls.precedingRows += preceding;
  controls.fewerThanPreceding += Number(calls.length < preceding);
  const bin = controls.perThreshold[threshold[1]];
  bin.cases++;
  bin.zero += Number(calls.length === 0);
  bin.cutoff += withSizeCheck;
  bin.preceding += preceding;
  bin.length += calls.length;
  bin.improved += Number(calls.length < preceding);
  for (const u of calls) controls.lengthEntries += tree.outgoing[u].length;
  return calls;
}

// Delete a tree edge, together with everything it disconnects, whenever the
// remaining mass still meets the strict query. Each rejected deletion stays
// infeasible as the tree shrinks. This comparator is inclusion-minimal.
function reverseDelete(tree, target, order = tree.order) {
  const { weight, children } = tree;
  let remaining = tree.total,
    size = order.length,
    visits = 0;
  const active = Array(weight.length).fill(true);
  function collect(v, branch) {
    visits++;
    if (!active[v]) return 0n;
    branch.push(v);
    let sum = weight[v];
    for (const child of children[v]) sum += collect(child, branch);
    return sum;
  }
  for (const v of order) {
    if (!active[v]) continue;
    const branch = [];
    const mass = collect(v, branch);
    if (remaining - mass > target) {
      remaining -= mass;
      size -= branch.length;
      for (const u of branch) active[u] = false;
    }
  }
  assert.ok(remaining > target);
  for (const v of order) {
    if (active[v] && children[v].every((c) => !active[c])) assert.ok(remaining - weight[v] <= target);
  }
  return { size, visits };
}

// Every counter is a sum across the indicated group, except maxExcess.
// A single model-index pass is shared across all queries for each graph.
function counts() {
  return {
    cases: 0,
    inputEdges: 0,
    fullTreeEdges: 0,
    fullScanned: 0,
    replayEdges: 0,
    settled: 0,
    scanned: 0,
    pops: 0,
    pushes: 0,
    minimumExtraScanned: 0,
  };
}

function study(n, degree) {
  const rows = denominators.map((d) => ({
    d,
    proved: counts(),
    unresolved: counts(),
    reverseOnProved: { edges: 0, branchVisits: 0, longer: 0, maxExcess: 0 },
  }));
  for (let trial = 0; trial < replicates; trial++) {
    const graph = sample(n, degree);
    const tree = fullTree(graph);
    const union = new Set();
    let largest = 0;
    for (const row of rows) {
      const model = { ...graph, threshold: [1, row.d], strict: true };
      const stats = {},
        replay = {},
        minimum = {};
      const result = certify(model, stats);
      const target = tree.scale * BigInt(row.d);
      assert.equal(result.proved, tree.total > target);
      const k = result.certificate.length;
      assert.ok(verifyCertificate(model, result, replay));
      assert.ok(verifyMinimum(model, result, minimum));
      assert.equal(replay.replayed, k);
      assert.equal(minimum.replayed, k);
      assert.equal(replay.scanned, 0);
      assert.equal(stats.scanned, result.proved ? k * degree : graph.edges.length);
      const group = result.proved ? row.proved : row.unresolved;
      group.cases++;
      group.inputEdges += graph.edges.length;
      group.fullTreeEdges += n - 1;
      group.fullScanned += tree.stats.scanned;
      group.replayEdges += k;
      for (const name of ['settled', 'scanned', 'pops', 'pushes']) {
        assert.ok(Number.isSafeInteger(stats[name]));
        group[name] += stats[name];
      }
      assert.ok(Number.isSafeInteger(minimum.scanned));
      group.minimumExtraScanned += minimum.scanned;
      if (!result.proved) {
        checkBound(result, tree.scale, tree.total);
        continue;
      }
      const baseline = reverseDelete(tree, target);
      assert.ok(baseline.size >= k);
      // A matched control uses the very same tree and no extra random draws.
      // Removing last-settled leaves first should recover the optimal length.
      const ordered = reverseDelete(tree, target, tree.lastFirst);
      assert.equal(ordered.size, k);
      controls.orderedDeletionEdges += ordered.size;
      const read = checkRows(tree, model, result, target, minimum.scanned / degree);
      largest = Math.max(largest, read.length);
      for (const u of read) union.add(u);
      const rev = row.reverseOnProved;
      rev.edges += baseline.size;
      rev.branchVisits += baseline.visits;
      rev.longer += Number(baseline.size > k);
      rev.maxExcess = Math.max(rev.maxExcess, baseline.size - k);
    }
    assert.equal(union.size, largest);
    controls.sharedRows += union.size;
  }
  return { n, degree, indexPassEdges: n * degree * replicates, rows };
}

function aggregate(groups) {
  const sum = {
    indexPassEdges: 0,
    proved: counts(),
    unresolved: counts(),
    reverseOnProved: { edges: 0, branchVisits: 0, longer: 0, maxExcess: 0 },
  };
  for (const group of groups) {
    sum.indexPassEdges += group.indexPassEdges;
    for (const row of group.rows) {
      for (const key of ['proved', 'unresolved', 'reverseOnProved']) {
        for (const [field, value] of Object.entries(row[key])) {
          sum[key][field] =
            field === 'maxExcess' ? Math.max(sum[key][field], value) : sum[key][field] + value;
        }
      }
    }
  }
  return sum;
}
const exhaustive = [sweep(3, 6, [2, 3, 4, 6]), sweep(4, 2, [1, 2])];
const groups = [32, 128, 512].flatMap((n) => [2, 8].map((degree) => study(n, degree)));
const results = {
  exhaustive,
  synthetic: {
    seed,
    replicates,
    denominators,
    totals: aggregate(groups),
    controls,
    groups,
  },
};
const path = new URL('./results.json', import.meta.url);
const json = JSON.stringify(results, null, 2) + '\n';
const { cases, replayEdges } = results.synthetic.totals.proved;
console.log(`Reverse settlement order matched on ${cases} proofs (${replayEdges} edges).`);
console.log(controls);
if (process.argv.includes('--check')) {
  assert.deepEqual(results, JSON.parse(readFileSync(path, 'utf8')));
  console.log('All results reproduced.');
} else {
  writeFileSync(path, json);
  console.log('Wrote research/probability/results.json');
}
