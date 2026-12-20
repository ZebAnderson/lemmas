// A tiny expression language; all syntax constructed here is data.
// Leaves are identifiers or canonical decimal strings. An internal node
// is [operator, left, right]; for ∃, left is the variable it binds.
const rank = new Map([
  ['∃', 0],
  ['↔', 1],
  ['→', 2],
  ['∨', 3],
  ['∧', 4],
  ['=', 5],
  ['∣', 5],
  ['+', 6],
  ['*', 7],
]);
const rightAssociative = new Set(['→', '∧', '∨', '↔']);
export const numeral = (x) => typeof x === 'string' && /^[0-9]+$/.test(x);
export const natName = (x) => typeof x === 'string' && /^[a-z][0-9]{0,2}$/.test(x);
export const is = (x, op) => Array.isArray(x) && x[0] === op;
export class Fault extends Error {}
export function demand(condition, problem) {
  if (!condition) throw new Fault(problem);
}
export function same(a, b) {
  return (
    a === b ||
    (Array.isArray(a) && Array.isArray(b) && a[0] === b[0] && same(a[1], b[1]) && same(a[2], b[2]))
  );
}
export function weight(t) {
  return typeof t === 'string' ? 1 : 1 + weight(t[1]) + weight(t[2]);
}
export function show(t, parent = -1) {
  if (typeof t === 'string') return t;
  const [op, a, b] = t,
    prec = rank.get(op);
  const right = rightAssociative.has(op);
  const expr =
    op === '∃'
      ? '∃ ' + a + ' : Nat, ' + show(b)
      : show(a, prec + Number(right)) + ' ' + op + ' ' + show(b, prec + Number(!right));
  return parent > prec ? '(' + expr + ')' : expr;
}
export function parseExpression(source) {
  const tokens = source.match(/[A-Za-z][A-Za-z0-9]*|[0-9]+|[^ \t]/gu) ?? [];
  demand(tokens.length > 0 && tokens.length <= 96, 'Use an expression with 1–96 symbols.');
  let cursor = 0;
  function parse(minimum, depth) {
    demand(depth < 24, 'Please use less nesting.');
    const token = tokens[cursor++];
    let lhs;
    if (token === '(') {
      lhs = parse(0, depth + 1);
      demand(tokens[cursor++] === ')', 'A closing parenthesis is missing.');
    } else if (token === '∃') {
      const variable = tokens[cursor++];
      demand(
        natName(variable) &&
          tokens[cursor++] === ':' &&
          tokens[cursor++] === 'Nat' &&
          tokens[cursor++] === ',',
        'Expected ∃ k : Nat, …',
      );
      lhs = ['∃', variable, parse(0, depth + 1)];
    } else if (numeral(token)) {
      demand(/^(0|[1-9][0-9]{0,2})$/.test(token), 'Use numbers from 0 to 999, without leading zeros.');
      lhs = token;
    } else {
      demand(
        natName(token) || ['P', 'Q', 'R'].includes(token),
        'Expected a number, a variable or a parenthesized expression.',
      );
      lhs = token;
    }
    for (;;) {
      const op = tokens[cursor],
        priority = rank.get(op);
      if (!priority || priority < minimum) return lhs;
      cursor++;
      lhs = [op, lhs, parse(priority + Number(!rightAssociative.has(op)), depth + 1)];
    }
  }
  const expr = parse(0, 0);
  demand(cursor === tokens.length, 'Finish the expression with +, * or a matching parenthesis.');
  return expr;
}
// Check the sort and scope of all leaves. A map is used instead of
// looking up user-chosen identifiers on a JavaScript object.
export function validate(t, sort, names) {
  if (typeof t === 'string') {
    if (numeral(t)) demand(sort === 'Nat', 'A number is not a proposition.');
    else demand(names.get(t) === sort, 'No ' + sort + ' variable named ' + t + ' is in scope.');
  } else if (sort === 'Nat') {
    demand(['+', '*'].includes(t[0]), 'Only + and * are allowed inside a natural number expression.');
    validate(t[1], 'Nat', names);
    validate(t[2], 'Nat', names);
  } else if (is(t, '∃')) {
    demand(!names.has(t[1]), 'The bound variable must be fresh.');
    validate(t[2], 'Prop', new Map(names).set(t[1], 'Nat'));
  } else {
    demand(['=', '∣', '∧', '∨', '→', '↔'].includes(t[0]), 'A proposition is required.');
    const field = ['=', '∣'].includes(t[0]) ? 'Nat' : 'Prop';
    validate(t[1], field, names);
    validate(t[2], field, names);
  }
}
export function contextOf(goal) {
  const names = new Map();
  function visit(t, bound) {
    if (typeof t === 'string') {
      if (!numeral(t) && !bound.includes(t)) names.set(t, natName(t) ? 'Nat' : 'Prop');
    } else if (is(t, '∃')) visit(t[2], [...bound, t[1]]);
    else {
      visit(t[1], bound);
      visit(t[2], bound);
    }
  }
  visit(goal, []);
  validate(goal, 'Prop', names);
  return names;
}
export function replace(t, before, after) {
  if (same(t, before)) return after;
  if (typeof t === 'string') return t;
  demand(t[0] !== '∃', 'Introduce a witness before rewriting.');
  return [t[0], replace(t[1], before, after), replace(t[2], before, after)];
}
// Deliberately conservative fragment of definitional equality. Nat.add
// and Nat.mul recurse on the right, so 0 + n is not reduced for unknown n.
export function reduce(t) {
  if (typeof t === 'string') return t;
  const [op, l, r] = t,
    a = reduce(l),
    b = reduce(r);
  if (op === '+' || op === '*') {
    if (b === '0') return op === '+' ? a : '0';
    if (numeral(a) && numeral(b)) {
      const value = op === '+' ? BigInt(a) + BigInt(b) : BigInt(a) * BigInt(b);
      demand(value <= 65535n, 'Use smaller intermediate numbers (up to 65,535).');
      return String(value);
    }
  }
  return [op, a, b];
}
export const definitionallySame = (a, b) => same(reduce(a), reduce(b));
export const reflexive = (goal) => is(goal, '=') && definitionallySame(goal[1], goal[2]);

// Equality in the semiring of affine forms over ℕ. Ground terms are
// evaluated with BigInt. A product of two nonconstant forms is rejected.
export function linearEqual(a, b) {
  function affine(t) {
    if (typeof t === 'string') return new Map([numeral(t) ? ['', BigInt(t)] : [t, 1n]]);
    let left = affine(t[1]),
      right = affine(t[2]);
    if (t[0] === '*') {
      if (left.size !== 1 || !left.has('')) [left, right] = [right, left];
      demand(
        left.size === 1 && left.has(''),
        'omega needs a constant on one side of each product. Try a multiplication rule.',
      );
      for (const [name, n] of right) right.set(name, n * left.get(''));
      return right;
    }
    demand(t[0] === '+', 'Use omega only for linear equalities.');
    for (const [name, n] of right) left.set(name, (left.get(name) ?? 0n) + n);
    return left;
  }
  const l = affine(a),
    r = affine(b);
  for (const key of new Set([...l.keys(), ...r.keys()])) {
    if ((l.get(key) ?? 0n) !== (r.get(key) ?? 0n)) return false;
  }
  return true;
}

// The orientation, parameter order and type of each lemma are fixed.
// These declarations are part of the trusted base of the practice checker.
const axioms = new Map(
  Object.entries({
    add_zero: 'a + 0 = a',
    zero_add: '0 + a = a',
    mul_zero: 'a * 0 = 0',
    zero_mul: '0 * a = 0',
    one_mul: '1 * a = a',
    mul_one: 'a * 1 = a',
    add_comm: 'a + b = b + a',
    mul_comm: 'a * b = b * a',
    add_assoc: 'a + b + c = a + (b + c)',
    mul_assoc: 'a * b * c = a * (b * c)',
    add_left_comm: 'a + (b + c) = b + (a + c)',
    mul_left_comm: 'a * (b * c) = b * (a * c)',
    mul_add: 'a * (b + c) = a * b + a * c',
    add_mul: '(a + b) * c = a * c + b * c',
    two_mul: '2 * a = a + a',
    mul_two: 'a * 2 = a + a',
  }).map(([name, expr]) => {
    const target = parseExpression(expr);
    return ['Nat.' + name, { target, parameters: [...contextOf(target).keys()].sort() }];
  }),
);
function match(t, template, captures) {
  if (natName(template)) {
    if (captures.has(template)) return same(t, captures.get(template));
    captures.set(template, t);
    return true;
  }
  if (numeral(template)) return t === template;
  return is(t, template[0]) && match(t[1], template[1], captures) && match(t[2], template[2], captures);
}
function substitute(pattern, captures) {
  if (typeof pattern === 'string') return captures.get(pattern) ?? pattern;
  return [pattern[0], substitute(pattern[1], captures), substitute(pattern[2], captures)];
}
export function instance(name, args) {
  demand(axioms.has(name), 'Use one of the supported Nat rules, or a local equality.');
  const { target, parameters } = axioms.get(name);
  demand(
    args.length === parameters.length,
    name + ' expects ' + parameters.length + ' arguments. Leave all arguments off to infer them in rw.',
  );
  return substitute(target, new Map(parameters.map((p, i) => [p, args[i]])));
}
export function infer(name, goal, reverse) {
  demand(axioms.has(name), 'Select a Nat rule from the lesson or use a local equality.');
  const { target, parameters } = axioms.get(name),
    pattern = target[reverse ? 2 : 1];
  function find(t) {
    const captures = new Map();
    if (match(t, pattern, captures)) return parameters.map((p) => captures.get(p));
    if (Array.isArray(t)) return find(t[1]) ?? find(t[2]);
  }
  const args = find(goal[1]) ?? find(goal[2]);
  demand(
    args,
    'No expression matches ' + show(pattern) + '. Check the grouping or try the reverse direction.',
  );
  demand(
    args.every((t) => t !== undefined),
    'The reverse direction needs an explicit argument such as rw [← ' + name + ' 1].',
  );
  return args;
}
