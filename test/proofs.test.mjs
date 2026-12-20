import test from 'node:test';
import assert from 'node:assert/strict';
import { check, leanSource, lessons } from '../lib/proofs.mjs';
import { parseExpression, contextOf, show, instance } from '../lib/pmath.mjs';

function passes(id, body) {
  const result = check(id, body);
  assert.equal(result.ok, true, id + ': ' + result.message + '\n' + body);
  assert.deepEqual(result.goals, []);
  return result;
}
function fails(id, body) {
  const result = check(id, body);
  assert.equal(result.ok, false, id + ': unexpected acceptance of ' + String(body));
  assert.ok(result.message && result.line >= 1);
  assert.equal(result.used.length, 0);
  assert.throws(() => leanSource(id, body));
  return result;
}

test('32 immutable challenges are sorted topologically, with typed targets and complete metadata', () => {
  const seen = new Set();
  assert.ok(Object.isFrozen(lessons));
  assert.equal(lessons.length, 32);
  assert.equal(lessons[0].id, 'one-plus-one');
  for (const topic of ['Arithmetic', 'Logic', 'Parity', 'Divisibility']) {
    assert.equal(lessons.filter((lesson) => lesson.topic === topic).length, 8);
  }
  for (const t of lessons) {
    assert.ok(Object.isFrozen(t) && Object.isFrozen(t.requires));
    assert.ok(t.requires.every((id) => seen.has(id)));
    assert.ok(!seen.has(t.id));
    seen.add(t.id);
    assert.ok(t.minutes > 0 && Number.isInteger(t.xp) && t.xp > 0);
    assert.ok(t.description && t.title && t.why && t.hints.length >= 2);
    assert.ok(['Beginner', 'Intermediate', 'Advanced'].includes(t.level));
    const ast = parseExpression(t.goal);
    assert.doesNotThrow(() => contextOf(ast));
    assert.deepEqual(parseExpression(show(ast)), ast);
    assert.ok(t.statement.endsWith(' : ' + t.goal + ' := by'));
    assert.ok(t.example.split('\n').every((step) => t.tools.includes(step)));
  }
});

test('each example closes precisely its target and exports a single, deterministic Lean declaration', () => {
  for (const t of lessons) {
    passes(t.id, t.example);
    const windows = t.example.replaceAll('\n', '\r\n');
    passes(t.id, windows);
    const source = leanSource(t.id, t.example);
    assert.equal(source, leanSource(t.id, windows));
    assert.ok(source.startsWith('import Std\n\nnamespace Lemmas\n\n' + t.statement + '\n  exact '));
    assert.ok(source.endsWith('\n\nend Lemmas\n'));
    assert.equal(source.split('theorem ').length, 2);
    assert.doesNotMatch(
      source,
      /\bsorry\b|\badmit\b|\baxiom\b|unsafe|\?_|\bimport\b.+\bimport\b|#|set_option/,
    );
    const parts = t.example.split('\n');
    for (let n = 0; n < parts.length; n++) fails(t.id, parts.slice(0, n).join('\n'));
    fails(t.id, t.example + '\nrfl');
    fails(t.id, t.example + '\n-- a hidden instruction');
    fails(t.id, 'sorry');
  }
});

test('alternate proofs need not resemble the lesson example', () => {
  passes('one-plus-one', 'decide');
  passes('one-plus-one', 'symm\n\n  exact rfl\n');
  passes('zero-on-the-left', 'exact Nat.zero_add n');
  passes('zero-on-the-left', 'rw [Nat.add_comm]');
  passes('swap-addends', 'symm\nexact Nat.add_comm b a');
  passes('swap-inside-a-sum', 'exact Nat.add_left_comm a b c');
  passes('swap-inside-a-sum', 'rw [<- Nat.add_assoc a b c]\nrw [Nat.add_comm a b]\nrw [Nat.add_assoc]');
  passes('double-a-number', 'rw [Nat.mul_comm]\nrw [Nat.mul_two]');
  passes('distribute-and-swap', 'rw [Nat.mul_add]\nrw [Nat.add_comm (d * a) (d * b)]');
  passes('both-directions', 'intro fromp\nintro fromq\nconstructor\nassumption\nassumption');
  passes('apply-a-rule', 'intro rule\nexact rule');
  passes('eight-is-even', 'refine ⟨1 + (1 + 1) + 1, ?_⟩\ndecide');
  passes('even-plus-even', 'refine ⟨b + a, ?_⟩\nomega');
  passes('even-plus-odd', 'refine ⟨a + b, ?_⟩\nomega');
  passes('common-factor', 'refine ⟨a + b, ?_⟩\nsymm\nexact Nat.mul_add d a b');
  passes(
    'sum-of-multiples',
    [
      'intro ha',
      'obtain ⟨p, hp⟩ := ha',
      'intro hb',
      'obtain ⟨q, hq⟩ := hb',
      'refine ⟨q + p, ?_⟩',
      'rw [Nat.add_comm q p]',
      'rw [hq]',
      'rw [hp]',
      'rw [← Nat.mul_add]',
    ].join('\n'),
  );
});

test('the certificate depends on checked facts, never the local spelling of declarations', () => {
  const a = 'intro someone\nexact someone',
    b = 'intro alice\nexact alice';
  assert.equal(leanSource('use-a-premise', a), leanSource('use-a-premise', b));
  assert.doesNotMatch(leanSource('use-a-premise', a), /someone/);
  const task = lessons.find((t) => t.id === 'swap-inside-a-sum');
  assert.deepEqual(passes(task.id, task.example).used, ['Nat.add_assoc', 'Nat.add_comm']);
  assert.deepEqual(passes(task.id, 'omega').used, []);
});

test('diagnostics preserve remaining goals, including branches and local hypotheses', () => {
  assert.deepEqual(fails('one-plus-one', '').goals, ['1 + 1 = 2']);
  const split = fails('pair-the-facts', 'intro h\nintro g\nconstructor');
  assert.deepEqual(split.goals, ['h : P, g : Q ⊢ P', 'h : P, g : Q ⊢ Q']);
  const wrong = fails('pair-the-facts', 'intro h\nintro g\nconstructor\nexact g');
  assert.equal(wrong.line, 4);
  assert.deepEqual(wrong.goals, split.goals);
  assert.deepEqual(
    fails('pair-the-facts', 'intro h\nintro g\nconstructor\nexact h').goals,
    split.goals.slice(1),
  );
  assert.deepEqual(fails('even-plus-even', 'refine ⟨a + b, ?_⟩').goals, ['2 * a + 2 * b = 2 * (a + b)']);
  assert.match(fails('eight-is-even', 'refine ⟨3, ?_⟩\nrfl').message, /8.*6.*witness/);
  assert.match(fails('eight-is-even', 'decide').message, /witness/);
});

test('wrong equations, witnesses, names, branches and inference directions fail closed', () => {
  for (const [id, body] of [
    ['zero-on-the-left', 'rfl'],
    ['zero-on-the-left', 'decide'],
    ['add-zero', 'rw [← Nat.mul_zero]'],
    ['add-zero', 'rw [← Nat.zero_mul]'],
    ['swap-addends', 'exact Nat.add_comm a a'],
    ['swap-addends', 'exact Nat.mul_comm a b'],
    ['swap-addends', 'rw [Nat.add_comm a]'],
    ['swap-addends', 'rw [Nat.add_comm x b]'],
    ['swap-addends', 'rw [Nat.add_comm a b, Nat.add_comm]'],
    ['use-a-premise', 'intro h\nexact h.1'],
    ['use-a-premise', 'intro h\napply h'],
    ['first-of-two', 'intro h\nexact h.2'],
    ['choose-a-side', 'intro h\nleft\nexact h'],
    ['pair-the-facts', 'intro h\nintro h\nconstructor\nexact h\nexact h'],
    ['reverse-a-pair', 'intro h\nconstructor\nexact h.2\nexact h.2'],
    ['chain-two-rules', 'intro h\nintro g\nintro p\napply h\nexact p'],
    ['both-directions', 'intro h\nintro g\nconstructor\nexact h\nexact h'],
    ['eight-is-even', 'refine ⟨3, ?_⟩\nrfl'],
    ['eight-is-even', 'refine ⟨3, ?_⟩\ndecide'],
    ['eight-is-even', 'refine ⟨k, ?_⟩\nomega'],
    ['eight-is-even', 'refine ⟨P, ?_⟩\nomega'],
    ['eight-is-even', 'refine ⟨999 * 999, ?_⟩\nrfl'],
    ['even-plus-even', 'refine ⟨a + a, ?_⟩\nomega'],
    ['even-times-anything', 'refine ⟨a * b, ?_⟩\nomega'],
    ['odd-plus-odd', 'refine ⟨a + b, ?_⟩\nomega'],
    ['three-divides-twelve', 'refine ⟨5, ?_⟩\nomega'],
    ['sum-of-multiples', 'intro h\nintro g\nobtain ⟨a, hx⟩ := h'],
    ['multiply-a-multiple', 'intro h\nobtain ⟨x, hx⟩ := h\nrefine ⟨hx, ?_⟩\nrfl'],
  ])
    fails(id, body);
});

test('all trusted Nat rule orientations hold at small boundary values', () => {
  const sets = [
    ['add_zero', 'zero_add', 'mul_zero', 'zero_mul', 'one_mul', 'mul_one', 'two_mul', 'mul_two'],
    ['add_comm', 'mul_comm'],
    ['add_assoc', 'mul_assoc', 'add_left_comm', 'mul_left_comm', 'mul_add', 'add_mul'],
  ];
  function value(t) {
    if (typeof t === 'string') return BigInt(t);
    assert.ok(t[0] === '+' || t[0] === '*');
    return t[0] === '+' ? value(t[1]) + value(t[2]) : value(t[1]) * value(t[2]);
  }
  for (let i = 0; i < sets.length; i++) {
    for (const name of sets[i]) {
      for (const a of ['0', '1', '17'])
        for (const b of ['0', '1', '7'])
          for (const c of ['0', '1', '5']) {
            const [op, left, right] = instance('Nat.' + name, [a, b, c].slice(0, i + 1));
            assert.equal(op, '=');
            assert.equal(value(left), value(right), name);
          }
    }
  }
});

test('the checker rejects declarations, comments, trailing data, malformed tokens and unbounded work', () => {
  for (const id of ['unknown', 'constructor', '__proto__', 'toString', '', {}, null]) fails(id, 'rfl');
  for (const body of [
    undefined,
    null,
    false,
    [],
    {},
    'rfl\u0000',
    'rfl\n#check True',
    'by rfl',
    'sorry',
    'run_tac pure ()',
    'exact (by decide)',
    'exact False.elim',
    'rw [Nat.not_a_rule]',
    'rfl -- trailing',
    '\u200brfl',
    'rfl\u202E',
    'rfl\r',
    'rfl; sorry',
    'import Mathlib',
    'axiom shortcut : 1 + 1 = 2',
    'rfl\nend Lemmas',
    'native_decide',
    'simp',
    'constructor.name',
    ' '.repeat(4097) + 'rfl',
    'symm\n'.repeat(48) + 'rfl',
    ' '.repeat(161) + 'rfl',
    'rw [← Nat.add_zero]\n'.repeat(46) + 'rfl',
  ]) {
    // A rewrite automatically ends this particular closed goal, so
    // additional lines must still be rejected.
    fails('one-plus-one', body);
  }
  fails('eight-is-even', 'refine ⟨' + '('.repeat(32) + '4' + ')'.repeat(32) + ', ?_⟩\nrfl');
  fails('swap-addends', 'rw [← Nat.add_zero]\n'.repeat(48));
  fails('sum-of-multiples', 'intro sorry\nintro admit');
  assert.match(fails('swap-addends', 'rw [← Nat.add_zero a]\n'.repeat(47) + 'omega').message, /large/);
});
