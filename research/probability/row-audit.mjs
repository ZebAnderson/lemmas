// Exact reference implementation for the unknown-adjacency experiment.
// A row query costs one unit, regardless of its length. We deliberately
// scan a Map for the best offer to keep the stopping rule easy to inspect.
const one = [1n, 1n];

function reduce(a, b) {
  let x = a,
    y = b;
  while (y) [x, y] = [y, x % y];
  return [a / x, b / x];
}

function ratio(a, b) {
  if (!Number.isSafeInteger(a) || !Number.isSafeInteger(b) || a < 1 || a > b)
    throw RangeError('Expected an integer ratio in (0,1]');
  return reduce(BigInt(a), BigInt(b));
}

const product = ([a, b], [c, d]) => reduce(a * c, b * d);
const sum = ([a, b], [c, d]) => reduce(a * d + b * c, b * d);
const larger = ([a, b], [c, d]) => a * d > b * c;

function parseEdge(n, edge) {
  if (!Array.isArray(edge) || edge.length !== 4) throw TypeError('Invalid comparison');
  const [u, v, a, b] = edge;
  if (![u, v].every((x) => Number.isSafeInteger(x) && x >= 0 && x < n))
    throw RangeError('Invalid outcome index');
  return { u, v, weight: ratio(a, b), key: [v, a, b].join(',') };
}

/**
 * The certificate contains authenticated [u,v,a,b] comparisons, parent first,
 * asserting p[v] >= (a/b) p[u]. readRow(u) supplies the complete outgoing
 * tuple array from u. Unread rows admit arbitrary additional comparisons.
 * The only trusted metadata is n. Target 0 is compared to threshold [a,b].
 * Malformed data and failed reads count as rejection. The returned rows
 * include all attempted calls. Only acceptance has a row-optimality guarantee.
 */
export function auditLength(input) {
  const rows = [];
  const reject = { minimum: false, rows };
  const accept = { minimum: true, rows };
  try {
    const { n, threshold, strict, certificate, readRow } = input;
    if (
      !Number.isSafeInteger(n) ||
      n < 1 ||
      n > 0xffffffff ||
      !Array.isArray(threshold) ||
      threshold.length !== 2 ||
      typeof strict !== 'boolean' ||
      !Array.isArray(certificate) ||
      certificate.length >= n ||
      typeof readRow !== 'function'
    )
      return reject;
    const [a, b] = ratio(...threshold);
    // A mass M proves the claim exactly when 1/M < (or <=) a/b.
    const proves = ([x, y]) => (strict ? a * x > b * y : a * x >= b * y);

    // First check sufficiency using only the cited facts. During the search
    // we also reject any observed row that contradicts an authenticated fact.
    const witness = new Map([[0, one]]);
    const citations = new Map();
    let mass = one,
      least = one;
    for (const edge of certificate) {
      if (proves(mass)) return reject; // A proper prefix already suffices.
      const { u, v, weight, key } = parseEdge(n, edge);
      if (!witness.has(u) || witness.has(v)) return reject;
      const label = product(witness.get(u), weight);
      if (larger(least, label)) least = label;
      witness.set(v, label);
      mass = sum(mass, label);
      if (!citations.has(u)) citations.set(u, new Set());
      citations.get(u).add(key);
    }
    if (!proves(mass)) return reject;
    if (certificate.length <= 1) return accept;
    // The deepest minimum-label vertex is a leaf. Removing it realizes
    // the best mass at k-1 on the trusted tree, regardless of citation order.
    // Reject every shortcut already visible for free before opening any row.
    const [m, d] = mass,
      [l, e] = least;
    if (proves([m * e - l * d, d * e])) return reject;

    // Could j = k-1 facts suffice? The citation order need not be a search
    // prefix. Independently explore the full graph from the target.
    const settled = new Set();
    const offers = new Map([[0, one]]);
    let remaining = certificate.length - 1;
    let total = one;
    while (offers.size) {
      let u, s;
      for (const [v, value] of offers) {
        if (!s || larger(value, s)) [u, s] = [v, value];
      }
      // All unseen products are <= s. Test the optimistic completion BEFORE
      // opening this row, including before the first query at s = 1.
      const upper = sum(total, [BigInt(remaining) * s[0], s[1]]);
      if (!proves(upper)) return accept;
      if (u !== 0) {
        total = sum(total, s);
        remaining--;
        if (proves(total)) return reject;
      }
      offers.delete(u);
      settled.add(u);
      rows.push(u);
      const row = readRow(u);
      if (!Array.isArray(row)) return reject;
      const required = citations.get(u);
      for (const edge of row) {
        const { u: source, v, weight, key } = parseEdge(n, edge);
        if (source !== u) return reject;
        required?.delete(key);
        if (settled.has(v)) continue;
        const value = product(s, weight);
        if (!offers.has(v) || larger(value, offers.get(v))) offers.set(v, value);
      }
      if (required?.size) return reject;
    }
    // A valid k-edge witness guarantees at least k reachable nonroot nodes.
    return reject;
  } catch {
    return reject;
  }
}
