import test from 'node:test';
import assert from 'node:assert/strict';
import {
  prepareComparisons,
  certify,
  compileThresholds,
  probabilityInterval,
  verifyCertificate,
  verifyMinimum,
} from '../public/probability.js';

const base = {
  n: 4,
  edges: [
    [0, 1, 1, 1],
    [0, 2, 1, 1],
    [0, 3, 1, 1],
  ],
  threshold: [1, 2],
  strict: true,
};
const withModel = (partial = {}) => ({ ...base, ...partial });

test('two rivals disprove half while the full model gives a sharper interval', () => {
  const r = certify(base);
  assert.deepEqual(r, { bound: ['1', '3'], certificate: [0, 1], proved: true });
  assert.deepEqual(probabilityInterval(base), { lower: ['0', '1'], upper: ['1', '4'] });
  assert.equal(verifyMinimum(base, r), true);
  const stats = {};
  assert.equal(verifyMinimum(base, r, stats), true);
  assert.deepEqual(stats, { scanned: 0, replayed: 2 });
  assert.deepEqual(certify(withModel({ strict: false })).certificate, [0]);
  assert.deepEqual(certify(withModel({ threshold: [1, 1], strict: false })).certificate, []);
});

test('a missing proof can leave a range, or the reverse bounds can force equality', () => {
  const empty = withModel({ edges: [] });
  assert.equal(certify(empty).proved, false);
  assert.deepEqual(probabilityInterval(empty), { lower: ['0', '1'], upper: ['1', '1'] });
  const eq = withModel({
    n: 2,
    edges: [
      [0, 1, 1, 1],
      [1, 0, 1, 1],
    ],
  });
  assert.deepEqual(probabilityInterval(eq), { lower: ['1', '2'], upper: ['1', '2'] });
  assert.equal(certify(eq).proved, false);
  assert.equal(verifyMinimum(eq, certify(eq)), true);
  assert.deepEqual(probabilityInterval({ n: 1, edges: [] }), { lower: ['1', '1'], upper: ['1', '1'] });
});

test('strict, weak and repeated queries preserve the same parent before its children', () => {
  const model = withModel({
    edges: [
      [2, 3, 1, 1],
      [1, 2, 2, 3],
      [0, 1, 3, 4],
      [0, 2, 1, 5],
      [2, 0, 1, 3],
      [1, 1, 1, 1],
    ],
  });
  const prepared = prepareComparisons(model);
  const run = compileThresholds(prepared);
  const q = { threshold: [4, 11], strict: true };
  assert.deepEqual(run(q), { proved: false, bound: ['4', '11'], certificate: [2, 1, 0] });
  for (let n = 1; n <= 20; n++)
    for (const strict of [false, true]) {
      const request = { ...prepared, threshold: [n, 20], strict };
      const result = run(request);
      assert.deepEqual(result, certify(request));
      assert.ok(verifyCertificate(request, result));
      assert.ok(verifyMinimum(request, result));
    }
  model.edges[2][2] = 1;
  assert.equal(run(q).bound[1], '11');
  assert.throws(() => {
    prepared.edges[2][2] = 1;
  }, TypeError);
  const receipt = run(q);
  receipt.certificate.length = 0;
  assert.equal(run(q).certificate.length, 3);
});

test('reverse paths bound the minimum, and the unreachable case permits zero', () => {
  const model = {
    n: 3,
    edges: [
      [2, 1, 2, 3],
      [1, 0, 1, 2],
      [0, 2, 1, 2],
    ],
  };
  assert.deepEqual(probabilityInterval(model), { lower: ['1', '6'], upper: ['6', '11'] });
  assert.deepEqual(probabilityInterval({ ...model, edges: model.edges.slice(1) }).lower, ['0', '1']);
});

test('a valid tree may be longer than necessary or miss a stronger edge', () => {
  const model = withModel({
    edges: [
      [0, 1, 2, 5],
      [0, 2, 2, 5],
      [0, 3, 2, 5],
      [0, 3, 1, 1],
    ],
  });
  const long = { certificate: [0, 1, 2], bound: ['5', '11'], proved: true };
  assert.equal(verifyCertificate(model, long), true);
  assert.equal(verifyMinimum(model, long), false);
  const incomplete = { certificate: [0], bound: ['5', '7'], proved: false };
  assert.equal(verifyCertificate(model, incomplete), true);
  assert.equal(verifyMinimum(model, incomplete), false);
  const longer = { certificate: [0, 1, 2], bound: ['1', '4'], proved: true };
  assert.ok(verifyCertificate(base, longer));
  assert.equal(verifyMinimum(base, longer), false);
  const stats = {};
  const star = withModel({ edges: model.edges.slice(0, 3) });
  assert.equal(verifyMinimum(star, long, stats), true);
  assert.equal(stats.scanned, 3);
});

test('an equally short alternative can fail the stronger prefix audit', () => {
  const m = withModel({
    edges: [
      [0, 1, 1, 1],
      [0, 2, 1, 1],
      [0, 3, 1, 2],
    ],
  });
  const alternative = { proved: true, certificate: [0, 2], bound: ['2', '5'] };
  assert.equal(certify(m).certificate.length, alternative.certificate.length);
  assert.ok(verifyCertificate(m, alternative));
  assert.equal(verifyMinimum(m, alternative), false);
});

test('tree replay rejects double counting, wrong order, malformed and tampered records', () => {
  const m = withModel({
    edges: [
      [0, 1, 1, 1],
      [1, 2, 1, 1],
      [2, 0, 1, 1],
      [0, 1, 1, 1],
    ],
  });
  const r = certify(m);
  for (const bad of [
    { proved: false },
    { bound: ['2', '6'] },
    { bound: [1, 3] },
    { bound: null },
    { certificate: [0, 0] },
    { certificate: [1, 0] },
    { certificate: [0, 3] },
    { certificate: [0, 1, 2] },
    { certificate: [-1] },
    { certificate: ['0', 1] },
    { certificate: [0, 4] },
  ]) {
    assert.equal(verifyCertificate(m, { ...r, ...bad }), false);
    assert.equal(verifyMinimum(m, { ...r, ...bad }), false);
  }
  for (const partial of [
    { edges: [[0, 1, 0, 1]] },
    { edges: [[0, 1, 2, 1]] },
    { edges: [[0, 4, 1, 2]] },
    { threshold: [2, 1] },
    { threshold: [1.1, 2] },
    { threshold: [1, Number.MAX_SAFE_INTEGER + 1] },
    { strict: 1 },
    { n: 0 },
  ]) {
    assert.throws(() => certify(withModel(partial)));
    assert.equal(verifyMinimum(withModel(partial), r), false);
  }
});

test('products beyond Number precision do not decide a strict threshold by rounding', () => {
  const b = Number.MAX_SAFE_INTEGER;
  const q = withModel({
    n: 3,
    edges: [
      [0, 1, b - 1, b],
      [1, 2, 1, b],
    ],
    strict: false,
  });
  const r = certify(q);
  // 1 + (b-1)/b + (b-1)/b² is just below 2.
  assert.equal(r.proved, false);
  assert.ok(verifyMinimum(q, r));
  assert.equal(BigInt(r.bound[0]) * 2n - BigInt(r.bound[1]), 1n);
});
