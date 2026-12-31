// A comparison [u,v,a,b] means p[v] >= (a/b) p[u]. All outcomes are
// disjoint. Work in exact reduced fractions, never rounded percentages.
// Keep private names inside the module closure for the single-file build.
const ratioEngine = (() => {
  const one = [1n, 1n];
  const zero = [0n, 1n];
  const indexes = new WeakMap();

  function fraction(a, b) {
    let x = a,
      y = b;
    while (y) [x, y] = [y, x % y];
    return [a / x, b / x];
  }
  const times = ([a, b], [c, d]) => fraction(a * c, b * d);
  const plus = ([a, b], [c, d]) => fraction(a * d + b * c, b * d);
  const compare = ([a, b], [c, d]) => a * d - b * c;
  const reciprocal = ([a, b]) => [b, a];
  const format = (pair) => pair.map(String);

  function weight(a, b) {
    if (!Number.isSafeInteger(a) || !Number.isSafeInteger(b) || a < 1 || b < a)
      throw RangeError('Expected a positive integer ratio no greater than one');
    return fraction(BigInt(a), BigInt(b));
  }
  function query({ threshold, strict }) {
    if (!Array.isArray(threshold) || threshold.length !== 2 || typeof strict !== 'boolean')
      throw TypeError('Specify a [numerator, denominator] threshold and boolean strictness');
    return weight(...threshold);
  }
  // Only immutable copies owned by this module qualify for index reuse.
  function graph({ n, edges }) {
    if (!Number.isSafeInteger(n) || n < 1 || n > 0xffffffff || !Array.isArray(edges))
      throw TypeError('Invalid outcome count or edge list');
    const cached = indexes.get(edges);
    if (cached && cached.n === n) return cached;
    const out = Array.from({ length: n }, () => []);
    const into = Array.from({ length: n }, () => []);
    const copy = [],
      ratios = [];
    for (let i = 0; i < edges.length; i++) {
      const edge = edges[i];
      if (!Array.isArray(edge) || edge.length !== 4)
        throw TypeError('Expected [from, to, numerator, denominator]');
      const [u, v, a, b] = edge;
      if (![u, v].every((x) => Number.isSafeInteger(x) && x >= 0 && x < n))
        throw RangeError('Unknown outcome');
      ratios.push(weight(a, b));
      copy.push(Object.freeze([u, v, a, b]));
      out[u].push(i);
      into[v].push(i);
    }
    const index = { n, edges: Object.freeze(copy), out, into, ratios };
    indexes.set(index.edges, index);
    return index;
  }

  // Binary max heap. On equal products prefer the earlier comparison.
  const first = (a, b) => {
    const sign = compare(a.value, b.value);
    return sign > 0n || (sign === 0n && a.via < b.via);
  };
  function push(heap, entry) {
    let i = heap.length;
    heap.push(entry);
    while (i > 0) {
      const p = Math.floor((i - 1) / 2);
      if (!first(entry, heap[p])) break;
      heap[i] = heap[p];
      i = p;
    }
    heap[i] = entry;
  }
  function pop(heap) {
    const head = heap[0],
      tail = heap.pop();
    if (heap.length) {
      let i = 0;
      while (2 * i + 1 < heap.length) {
        let c = 2 * i + 1;
        if (c + 1 < heap.length && first(heap[c + 1], heap[c])) c++;
        if (!first(heap[c], tail)) break;
        heap[i] = heap[c];
        i = c;
      }
      heap[i] = tail;
    }
    return head;
  }
  // Yield before expanding the vertex. No outgoing scan is needed for the
  // final vertex of a successful prefix. Old heap entries are discarded.
  function* walk(g, reverse, stats) {
    const heap = [{ vertex: 0, value: one, via: -1 }];
    const done = new Set(),
      best = new Map();
    if (stats) Object.assign(stats, { scanned: 0, pops: 0, pushes: 1, settled: 0 });
    while (heap.length) {
      const node = pop(heap);
      if (stats) stats.pops++;
      const { vertex, value } = node;
      if (done.has(vertex)) continue;
      done.add(vertex);
      if (stats) stats.settled++;
      yield node;
      for (const id of (reverse ? g.into : g.out)[vertex]) {
        if (stats) stats.scanned++;
        const v = g.edges[id][reverse ? 0 : 1];
        if (done.has(v)) continue;
        const next = times(value, g.ratios[id]);
        if (best.has(v) && compare(next, best.get(v)) <= 0n) continue;
        best.set(v, next);
        push(heap, { vertex: v, value: next, via: id });
        if (stats) stats.pushes++;
      }
    }
  }
  function meets(total, target, strict) {
    const sign = compare(reciprocal(total), target);
    return strict ? sign < 0n : sign <= 0n;
  }
  function result(total, target, strict, certificate) {
    return { proved: meets(total, target, strict), bound: format(reciprocal(total)), certificate };
  }
  function certify(model, stats) {
    const target = query(model),
      g = graph(model);
    let total = zero;
    const ids = [];
    for (const node of walk(g, false, stats)) {
      total = plus(total, node.value);
      if (node.via !== -1) ids.push(node.via);
      if (meets(total, target, model.strict)) break;
    }
    return result(total, target, model.strict, ids);
  }
  function compile(model) {
    const g = graph(model),
      totals = [],
      ids = [];
    let total = zero;
    for (const node of walk(g, false)) {
      total = plus(total, node.value);
      totals.push(total);
      if (node.via !== -1) ids.push(node.via);
    }
    return ({ threshold, strict }) => {
      const target = query({ threshold, strict });
      let lo = 0,
        hi = ids.length;
      while (lo < hi) {
        const i = Math.floor((lo + hi) / 2);
        if (meets(totals[i], target, strict)) hi = i;
        else lo = i + 1;
      }
      return result(totals[lo], target, strict, ids.slice(0, lo));
    };
  }
  function interval(model) {
    const g = graph(model);
    let forward = zero,
      backward = zero,
      count = 0;
    for (const { value } of walk(g, false)) forward = plus(forward, value);
    for (const { value } of walk(g, true)) {
      backward = plus(backward, reciprocal(value));
      count++;
    }
    return {
      lower: format(count === g.n ? reciprocal(backward) : zero),
      upper: format(reciprocal(forward)),
    };
  }

  // Independently replay a rooted tree. The optional optimality pass checks
  // a capped potential. It never calls the search or trusts its ordering.
  function verify(model, claim, optimal, stats) {
    try {
      const target = query(model),
        g = graph(model);
      const { certificate, proved, bound } = claim;
      if (
        !Array.isArray(certificate) ||
        certificate.length >= g.n ||
        !Array.isArray(bound) ||
        bound.length !== 2
      )
        return false;
      if (stats) Object.assign(stats, { scanned: 0, replayed: 0 });
      const values = new Map([[0, one]]);
      let total = one,
        smallest = one;
      for (const id of certificate) {
        if (!Number.isSafeInteger(id) || id < 0 || id >= g.edges.length) return false;
        const [u, v] = g.edges[id];
        if (!values.has(u) || values.has(v)) return false;
        const val = times(values.get(u), g.ratios[id]);
        if (stats) stats.replayed++;
        values.set(v, val);
        total = plus(total, val);
        if (compare(val, smallest) < 0n) smallest = val;
      }
      if (
        proved !== meets(total, target, model.strict) ||
        bound[0] !== String(total[1]) ||
        bound[1] !== String(total[0])
      )
        return false;
      if (!optimal || (proved && !certificate.length)) return true;
      const floor = proved ? smallest : zero;
      if (proved) {
        const prior = fraction(total[0] * floor[1] - floor[0] * total[1], total[1] * floor[1]);
        if (meets(prior, target, model.strict)) return false;
      }
      for (const [u, val] of values) {
        if (compare(val, floor) <= 0n) continue;
        for (const id of g.out[u]) {
          if (stats) stats.scanned++;
          const v = g.edges[id][1];
          if (compare(times(val, g.ratios[id]), values.get(v) ?? floor) > 0n) return false;
        }
      }
      return true;
    } catch {
      return false;
    }
  }
  return { graph, certify, compile, interval, verify };
})();

export function prepareComparisons(model) {
  const { n, edges } = ratioEngine.graph(model);
  return Object.freeze({ n, edges });
}
export function certify(model, stats) {
  return ratioEngine.certify(model, stats);
}
export function compileThresholds(model) {
  return ratioEngine.compile(model);
}
export function probabilityInterval(model) {
  return ratioEngine.interval(model);
}
// A true replay validates the cited inequalities and their computed bound.
// For proved:false, it says nothing about uncited inequalities.
export function verifyCertificate(model, claim, stats) {
  return ratioEngine.verify(model, claim, false, stats);
}
// Sufficient test for the solver's optimal prefixes. A different equally
// short proof with a weaker bound may fail. On an unsuccessful search this
// checks tightness of the full upper bound, not a universal opposite claim.
export function verifyMinimum(model, claim, stats) {
  return ratioEngine.verify(model, claim, true, stats);
}
