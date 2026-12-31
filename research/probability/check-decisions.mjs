// Run from the repository root with Node 24, no dependencies:
//   node research/probability/check-decisions.mjs
//
// Compare an extremal two-coordinate test with an independent search for
// one decision tree attaining the smallest certificate on EVERY false input.
// Enumerate every monotone Boolean function on three small products of chains.
// A probe reveals one entire coordinate. A tree must be correct on all inputs,
// but its number of probes is constrained only on inputs whose value is false.
import assert from 'node:assert/strict';

function check(levels, dimensions) {
  // A full input is a base-levels integer. A partial input uses base levels+1,
  // with digit 0 for an unqueried coordinate and digit x+1 for a known value x.
  const inputs = levels ** dimensions;
  const positions = Array.from({ length: dimensions }, (_, i) => levels ** i);
  const steps = positions.map((_, i) => (levels + 1) ** i);
  const states = Array.from({ length: (levels + 1) ** dimensions }, (_, id) => {
    const open = [];
    let low = 0;
    let high = 0;
    for (let i = 0; i < dimensions; i++) {
      const digit = Math.floor(id / steps[i]) % (levels + 1);
      if (digit === 0) {
        open.push(i);
        high += (levels - 1) * positions[i];
      } else {
        low += (digit - 1) * positions[i];
        high += (digit - 1) * positions[i];
      }
    }
    return { low, high, open, depth: dimensions - open.length, compatible: [] };
  });
  const restrictions = Array.from({ length: inputs }, (_, x) => {
    const subsets = [];
    for (let mask = 0; mask < 2 ** dimensions; mask++) {
      let id = 0;
      for (let i = 0; i < dimensions; i++) {
        const digit = Math.floor(x / positions[i]) % levels;
        if (mask & (1 << i)) id += (digit + 1) * steps[i];
      }
      states[id].compatible.push(x);
      subsets.push(states[id]);
    }
    return subsets;
  });
  const pairs = states.filter((s) => s.open.length === 2);
  const value = new Uint8Array(inputs);
  const budget = new Uint8Array(inputs);
  const memo = new Int8Array(states.length);

  // Fix every other coordinate arbitrarily, including interior values.
  // The two remaining coordinates range over the original chain endpoints.
  function hasAndCorner() {
    for (const { high, low, open } of pairs) {
      if (!value[high]) continue;
      const [i, j] = open;
      if (!value[low + (levels - 1) * positions[i]] && !value[low + (levels - 1) * positions[j]])
        return true; // The both-low corner is false by monotonicity.
    }
    return false;
  }

  // On a false input, a subset certifies false exactly when its greatest
  // completion is false. Minimize over all subsets without the corner test.
  function findBudgets() {
    for (let x = 0; x < inputs; x++) {
      if (value[x]) continue;
      let best = dimensions;
      for (const { depth, high } of restrictions[x]) {
        if (depth < best && !value[high]) best = depth;
      }
      budget[x] = best;
    }
  }

  // Exact dynamic program over decision trees. A state admits a tree if it
  // is a legal leaf, or at least one probe works for every possible answer.
  // Repeated probes are unnecessary. Depth is therefore determined by id.
  function admitsTree(id) {
    if (memo[id]) return memo[id] === 1;
    const { low, high, open, depth, compatible } = states[id];
    let possible = false;
    if (value[low]) {
      possible = true;
    } else if (!value[high]) {
      possible = compatible.every((x) => budget[x] === depth);
    } else if (compatible.every((x) => value[x] || budget[x] > depth)) {
      probe: for (const i of open) {
        for (let digit = 1; digit <= levels; digit++) {
          if (!admitsTree(id + digit * steps[i])) continue probe;
        }
        possible = true;
        break;
      }
    }
    memo[id] = possible ? 1 : -1;
    return possible;
  }

  let functions = 0;
  let optimal = 0;
  function evaluate() {
    functions++;
    findBudgets();
    memo.fill(0);
    const found = admitsTree(0);
    if (found) optimal++;
    if (found === hasAndCorner()) {
      throw Error(`Criterion disagrees on ${levels}^${dimensions}, truth table ${value.join('')}`);
    }
  }

  // Increasing integer order visits every immediate predecessor before x.
  // A true predecessor forces true. Otherwise both values are still possible.
  function enumerate(x) {
    if (x === inputs) return evaluate();
    const forced = positions.some((p) => Math.floor(x / p) % levels > 0 && value[x - p]);
    if (!forced) {
      value[x] = 0;
      enumerate(x + 1);
    }
    value[x] = 1;
    enumerate(x + 1);
  }
  enumerate(0);
  return { profiles: `${levels}^${dimensions}`, functions, optimal };
}

const results = [check(2, 4), check(3, 3), check(4, 3)];
assert.deepEqual(results, [
  { profiles: '2^4', functions: 168, optimal: 17 },
  { profiles: '3^3', functions: 980, optimal: 156 },
  { profiles: '4^3', functions: 232848, optimal: 12957 },
]);
console.table(results);
console.log('The two-coordinate criterion and decision-tree search agree on every function.');
