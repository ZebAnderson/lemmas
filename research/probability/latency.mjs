// Descriptive microbenchmark, not a service latency test. Redirect stdout to
// a fresh JSON file. A timed batch mixes graphs in round-robin order.
import { cpus } from 'node:os';
import { strict as assert } from 'node:assert';
import {
  prepareComparisons,
  certify,
  compileThresholds,
  verifyCertificate,
  verifyMinimum,
} from '../../public/probability.js';

const seed = 48271,
  n = 512,
  degree = 8,
  graphs = 16,
  rounds = 15;
let state = seed;
function draw(limit) {
  state = (Math.imul(1664525, state) + 1013904223) >>> 0;
  return Math.floor((limit * state) / 2 ** 32);
}
function instance() {
  const edges = [];
  for (let i = 0; i < n; i++) {
    const next = new Set([(i + 1) % n]);
    while (next.size < degree) {
      const j = draw(n);
      if (j !== i) next.add(j);
    }
    for (const j of next) edges.push([i, j, 1 + draw(4), 4]);
  }
  const raw = { n, edges };
  const index = prepareComparisons(raw);
  const lookup = compileThresholds(index);
  const [num, den] = lookup({ threshold: [1, n], strict: true }).bound.map(BigInt);
  const tasks = [2, 8, 32].map((d) => {
    const q = { threshold: [1, d], strict: true },
      model = { ...index, ...q },
      r = lookup(q);
    assert.deepEqual(r, certify(model));
    assert.ok(r.proved && verifyMinimum(model, r));
    return { model, q, r, rawModel: { ...raw, ...q } };
  });
  return { raw, index, tasks, lookup, num, den };
}
const batch = Array.from({ length: graphs }, instance);
const samples = {};
let checksum = 0;
const jobs = [
  ['prepare', 2, (x) => prepareComparisons(x.raw).edges.length],
  ['compilePrepared', 2, (x) => Number(typeof compileThresholds(x.index) === 'function')],
  ['queryRaw', 2, (_, t) => certify(t.rawModel).certificate.length],
  ['queryPrepared', 16, (_, t) => certify(t.model).certificate.length],
  // Boolean only. A fixed graph needs just its sharp endpoint to decide the
  // query when no explanation is requested. All benchmark queries are strict.
  [
    'endpointOnly',
    512,
    (x, t) => Number(x.num * BigInt(t.q.threshold[1]) < x.den * BigInt(t.q.threshold[0])),
  ],
  ['queryCompiled', 512, (x, t) => x.lookup(t.q).certificate.length],
  ['replay', 64, (_, t) => Number(verifyCertificate(t.model, t.r))],
  ['audit', 32, (_, t) => Number(verifyMinimum(t.model, t.r))],
];
function measure(job, save) {
  const [key, repetitions, fn] = job;
  const count = repetitions * graphs * 3;
  const start = process.hrtime.bigint();
  for (let i = 0; i < count; i++) {
    const x = batch[i % graphs];
    checksum += fn(x, x.tasks[i % 3]);
  }
  const elapsed = Number(process.hrtime.bigint() - start) / 1000;
  if (save) (samples[key] ??= []).push(elapsed / count);
}
for (let i = -3; i < rounds; i++) {
  for (let j = 0; j < jobs.length; j++) measure(jobs[(i + j + jobs.length) % jobs.length], i >= 0);
}
const medians = {};
for (const [key, values] of Object.entries(samples)) {
  medians[key] = values.toSorted((a, b) => a - b)[Math.floor(rounds / 2)];
}
console.log(
  JSON.stringify(
    {
      node: process.version,
      platform: process.platform,
      arch: process.arch,
      cpu: cpus()[0].model,
      seed,
      n,
      degree,
      graphs,
      rounds,
      units: 'microseconds per operation, batch means',
      checksum,
      medians,
      samples,
    },
    null,
    2,
  ),
);
