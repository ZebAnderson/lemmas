// Compare the factor condition with explicit two-row obstructions.
// There are 4 ordinary vertices and a separate public root. A 1 bit
// records a half cap, a 0 bit a unit cap. Products are exact dyadics.
import assert from 'node:assert/strict';

const vertices = [0, 1, 2, 3];
const pairs = vertices.flatMap((u) => vertices.filter((v) => u !== v).map((v) => [u, v]));
const bit = (mask, i) => (mask >> i) & 1;
const factorable = new Set();
// Normalize max(source)=1. Comparing two sources at a common head forces
// each source factor to be 1 or 1/2, and the same holds for each head.
for (let code = 0; code < 256; code++) {
  const exponents = pairs.map(([u, v]) => bit(code, u) + bit(code, 4 + v));
  if (exponents.every((e) => e <= 1)) factorable.add(exponents.reduce((m, e, i) => m | (e << i), 0));
}

function obstruction(code) {
  const caps = pairs.map((_, i) => (bit(code, i) ? 0.5 : 1));
  for (const [u, v] of pairs) {
    for (const seed of [0, 0.75, 1]) {
      // Only root→u of weight 1 and (if positive) root→v of weight
      // seed are public. Other free rows are fixed to their minima.
      const mass = (rows) => {
        let scores = vertices.map((w) => (w === u ? 1 : w === v ? seed : 0));
        for (let step = 0; step < 3; step++) {
          const next = scores.slice();
          for (const [i, [x, y]] of pairs.entries()) {
            if (bit(rows, x)) next[y] = Math.max(next[y], scores[x] * caps[i]);
          }
          scores = next;
        }
        return scores.reduce((a, b) => a + b, 1);
      };
      const joint = mass((1 << u) | (1 << v));
      if (joint > mass(1 << u) && joint > mass(1 << v)) return seed === 0 ? 'chain' : 'crossed';
    }
  }
  return null;
}
let failures = 0;
for (let code = 0; code < 2 ** pairs.length; code++) {
  const witness = obstruction(code);
  assert.equal(witness === null, factorable.has(code), `mismatch at cap mask ${code}`);
  if (witness) failures++;
}
console.log({ templates: 2 ** pairs.length, factorable: factorable.size, obstructions: failures });
