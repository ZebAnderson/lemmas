/**
 * Lemmas practice checker, v1.
 *
 * This is a small, total tactic language. It never invokes Lean, loads
 * user code, or substitutes source text into an export. The elaborator
 * builds a proof tree; the checker replays each rule from the frozen
 * statement and checks that no children are missing. The result can be
 * exported as a standalone Lean 4 proof for separate verification.
 *
 * Trusted assumptions: the fixed natural number rules in pmath.mjs,
 * standard equality, propositional logic, divisibility by witness, and
 * exact natural-number and affine arithmetic. Acceptance here is a
 * practice result only. It says nothing about novelty or authorship.
 */
import { course } from './pcourse.mjs';
import {
  Fault,
  demand,
  parseExpression,
  validate,
  contextOf,
  natName,
  numeral,
  is,
  same,
  show,
  weight,
  replace,
  reduce,
  reflexive,
  definitionallySame,
  linearEqual,
  instance,
  infer,
} from './pmath.mjs';

const targets = new Map();
export const lessons = Object.freeze(
  course.map((row) => {
    const { id, goal } = row;
    demand(/^[a-z]+(?:-[a-z0-9]+)+$/.test(id) && !targets.has(id), 'Bad lesson identifier ' + id);
    const target = parseExpression(goal),
      names = contextOf(target);
    const binders = ['Nat', 'Prop']
      .map((type) => {
        const vars = [...names].filter((pair) => pair[1] === type).map((pair) => pair[0]);
        return vars.length ? ' (' + vars.join(' ') + ' : ' + type + ')' : '';
      })
      .join('');
    // Preserve intentional grouping such as (a + b) + c in the display.
    demand(same(parseExpression(show(target)), target), 'Unstable statement rendering ' + id);
    const statement = 'theorem ' + id.replaceAll('-', '_') + binders + ' : ' + goal + ' := by';
    targets.set(id, { target, names, statement });
    return Object.freeze({
      ...row,
      requires: Object.freeze([...row.requires]),
      tools: Object.freeze([...row.tools]),
      hints: Object.freeze([...row.hints]),
      statement,
    });
  }),
);

const MAX_GOAL = 256;
const MAX_WORK = 4096;
const MAX_SOURCE = 24576;
const MAX_LINES = 48;
const MAX_SYMBOLS = 4096;
const MAX_STEP = 160;
const local = /^[a-z][a-z0-9]{0,11}$/;
const reserved = new Set(
  (
    'by in have do as if then else let end fun forall from match with return ' +
    'where true false or and theorem axiom abbrev macro notation import def exact sorry admit ' +
    'set_option example mutable unsafe partial structure class opaque protected namespace ' +
    'section variable universe inductive open include export deriving syntax prefix infix ' +
    'instance rfl constructor intro left right symm assume apply refine decide omega rw'
  ).split(' '),
);

function goalText({ names, target }) {
  const known = [...names]
    .filter(([, type]) => type !== 'Nat' && type !== 'Prop')
    .map(([name, type]) => name + ' : ' + show(type));
  return known.length ? known.join(', ') + ' ⊢ ' + show(target) : show(target);
}
function newName(names, name, type) {
  demand(
    local.test(name) && !reserved.has(name) && (type !== 'Nat' || natName(name)),
    'Choose a fresh lowercase name such as ' + (type === 'Nat' ? 'x.' : 'h or hp.'),
  );
  demand(!names.has(name), name + ' is in use. Choose a different name.');
  return new Map(names).set(name, type);
}
function hypothesis(names, path) {
  const [name, ...projections] = path.split('.');
  let type = names.get(name);
  demand(
    local.test(name) && type && !['Nat', 'Prop'].includes(type),
    'No hypothesis named ' + name + ' is in scope. Introduce an assumption with intro first.',
  );
  for (const step of projections) {
    demand(
      (step === '1' || step === '2') && is(type, '∧'),
      'Use .1 or .2 to select a side of a conjunction.',
    );
    type = type[Number(step)];
  }
  return type;
}
function witnessGoal(target, expr) {
  if (is(target, '∣')) return ['=', target[2], ['*', target[1], expr]];
  demand(is(target, '∃'), 'A witness is useful for ∃ or ∣. This goal needs a different tactic.');
  return replace(target[2], target[1], expr);
}
function ruleType({ name, args }, names, used) {
  if (!name.startsWith('Nat.')) {
    demand(!args.length, 'Local equalities take no arguments.');
    return hypothesis(names, name);
  }
  for (const arg of args) validate(arg, 'Nat', names);
  const type = instance(name, args);
  used?.add(name);
  return type;
}
// Local names are accepted and displayed in diagnostics, then replaced
// with generated names in every position of the replay term.
function rename(names, t) {
  if (typeof t === 'string') return names.get(t) ?? t;
  return [t[0], rename(names, t[1]), rename(names, t[2])];
}
function alias(aliases, path) {
  const [head, ...tail] = path.split('.');
  demand(aliases.has(head), 'Reference to an unknown hypothesis.');
  return [aliases.get(head), ...tail].join('.');
}
function ruleText(rule, aliases) {
  if (!rule.name.startsWith('Nat.')) return alias(aliases, rule.name);
  return '(' + rule.name + rule.args.map((t) => ' (' + show(rename(aliases, t)) + ')').join('') + ')';
}
function equation(target) {
  if (is(target, '=')) return;
  if (is(target, '∃') || is(target, '∣'))
    throw new Fault('Choose a witness first. Use refine ⟨…, ?_⟩ to turn this goal into an equality.');
  if (is(target, '→'))
    throw new Fault('Introduce the premise with intro h before proving the conclusion.');
  if (is(target, '∧') || is(target, '↔')) throw new Fault('Use constructor to get two smaller goals.');
  if (is(target, '∨')) throw new Fault('Choose left or right to prove one side of the disjunction.');
  throw new Fault('This goal asks for a proposition. Supply evidence with exact, assumption or apply.');
}
function checkReduction(t, closed) {
  equation(t);
  if (closed)
    demand(
      contextOf(t).size === 0,
      'decide here requires a closed equality. A variable still appears in the goal.',
    );
  const left = reduce(t[1]),
    right = reduce(t[2]);
  if (same(left, right)) return;
  if (numeral(left) && numeral(right))
    throw new Fault(
      'The left side computes to ' +
        left +
        ' and the right to ' +
        right +
        '. Check the witness you chose.',
    );
  throw new Fault('The two sides do not reduce to the same expression. Rewrite a term first.');
}

/**
 * A primitive instruction maps one typed goal to a fixed list of
 * premises. No final success flag or untrusted goal can enter a proof.
 * The renderer only receives nodes that passed all rule checks.
 */
function derive(action, { target: t, names, aliases }, used) {
  const one = (target, context = names, mapping = aliases) => ({
    target,
    names: context,
    aliases: mapping,
  });
  const step = (children, render) => ({ children, render });
  const done = (term) => step([], () => term);
  const fresh = () => 'lemHyp' + aliases.size;
  switch (action.op) {
    case 'rfl':
      checkReduction(t, false);
      return done('rfl');
    case 'decide':
      checkReduction(t, true);
      return done('(by decide)');
    case 'omega':
      equation(t);
      demand(
        linearEqual(t[1], t[2]),
        'The constants or coefficients differ. Check the expression you chose.',
      );
      return done('(by omega)');
    case 'intro': {
      demand(is(t, '→'), 'intro needs an implication (→). Look at the outermost symbol of the goal.');
      const context = newName(names, action.name, t[1]),
        binder = fresh();
      const mapping = new Map(aliases).set(action.name, binder);
      return step([one(t[2], context, mapping)], ([p]) => '(fun ' + binder + ' => ' + p + ')');
    }
    case 'exact': {
      const type = ruleType(action.rule, names, used);
      demand(
        definitionallySame(type, t),
        'This proves ' + show(type) + ' but the current goal is ' + show(t) + '.',
      );
      return done(ruleText(action.rule, aliases));
    }
    case 'apply': {
      const type = hypothesis(names, action.name);
      demand(
        is(type, '→') && definitionallySame(type[2], t),
        'Apply an implication whose conclusion matches the current goal.',
      );
      return step([one(type[1])], ([p]) => '(' + alias(aliases, action.name) + ' ' + p + ')');
    }
    case 'constructor': {
      demand(
        is(t, '∧') || is(t, '↔'),
        'constructor splits ∧ or ↔ into two goals. For ∃, choose a witness with refine.',
      );
      const parts = is(t, '∧')
        ? [one(t[1]), one(t[2])]
        : [one(['→', t[1], t[2]]), one(['→', t[2], t[1]])];
      return step(parts, ([p, q]) => '⟨' + p + ', ' + q + '⟩');
    }
    case 'left':
    case 'right': {
      demand(is(t, '∨'), 'Choose a side only when the goal is a disjunction (∨).');
      const left = action.op === 'left';
      return step([one(t[left ? 1 : 2])], ([p]) => '(' + (left ? 'Or.inl' : 'Or.inr') + ' ' + p + ')');
    }
    case 'symm':
      equation(t);
      return step([one(['=', t[2], t[1]])], ([p]) => '(Eq.symm ' + p + ')');
    case 'witness': {
      validate(action.term, 'Nat', names);
      const sub = witnessGoal(t, action.term);
      return step([one(sub)], ([p]) => '⟨' + show(rename(aliases, action.term)) + ', ' + p + '⟩');
    }
    case 'obtain': {
      const type = hypothesis(names, action.name);
      const extended = newName(names, action.x, 'Nat');
      const context = newName(extended, action.h, witnessGoal(type, action.x));
      const x = 'lemNat' + aliases.size,
        h = fresh();
      const scope = new Map(aliases).set(action.x, x).set(action.h, h);
      return step(
        [one(t, context, scope)],
        ([p]) =>
          '(Exists.elim ' + alias(aliases, action.name) + ' (fun ' + x + ' ' + h + ' => ' + p + '))',
      );
    }
    case 'rw': {
      equation(t);
      const type = ruleType(action.rule, names, used);
      demand(is(type, '='), 'Use an equality when rewriting.');
      const [, a, b] = type;
      const [before, after] = action.reverse ? [b, a] : [a, b];
      const changed = replace(t, before, after);
      demand(
        !same(t, changed),
        'No matching ' + show(before) + ' to rewrite. Check the direction and parentheses.',
      );
      return step([one(changed)], ([p]) => {
        const ctx = show(rename(aliases, replace(t, before, 'lemHole')));
        const proof = ruleText(action.rule, aliases);
        const direction = action.reverse ? '(Eq.symm ' + proof + ')' : proof;
        return '(Eq.mpr (congrArg (fun (lemHole : Nat) => ' + ctx + ') ' + direction + ') ' + p + ')';
      });
    }
    default:
      throw new Fault('Unknown tactic. Use one of the lesson tools.');
  }
}

function parseRule(input, state, mode, reverse = false) {
  const tokens = input.trim().split(/[ \t]+/);
  const name = tokens.shift();
  demand(
    /^(?:Nat\.[a-z_]+|[a-z][a-z0-9]*(?:\.[12])*)$/.test(name),
    'Choose a single Nat rule or equality by name.',
  );
  let group = '',
    depth = 0,
    args = [];
  for (const part of tokens) {
    group += ' ' + part;
    for (const c of part) {
      if (c === '(') depth++;
      if (c === ')') depth--;
      demand(depth >= 0, 'There is an extra closing parenthesis.');
    }
    if (depth === 0) {
      args.push(parseExpression(group));
      group = '';
    }
  }
  demand(!group, 'Add a closing parenthesis to the argument.');
  if (!args.length && mode === 'rw' && name.startsWith('Nat.')) {
    equation(state.target);
    args = infer(name, state.target, reverse);
  }
  return { name, args };
}
function parseStep(line, state) {
  if (['rfl', 'omega', 'decide', 'constructor', 'left', 'right', 'symm'].includes(line))
    return { op: line };
  if (line === 'assumption') {
    for (const [key, type] of state.names) {
      if (type !== 'Nat' && type !== 'Prop' && definitionallySame(type, state.target))
        return { op: 'exact', rule: { name: key, args: [] } };
    }
    throw new Fault(
      'No assumption matches the goal exactly. Try selecting a part with exact h.1 or applying an implication.',
    );
  }
  let m = /^(intro|apply)[ \t]+([a-z][a-z0-9]*(?:\.[12])*)$/.exec(line);
  if (m) return { op: m[1], name: m[2] };
  m = /^exact[ \t]+(.+)$/.exec(line);
  if (m) return m[1] === 'rfl' ? { op: 'rfl' } : { op: 'exact', rule: parseRule(m[1], state, 'exact') };
  m = /^rw[ \t]*\[[ \t]*(?:(←|<-)[ \t]*)?([A-Za-z][^\][,]*)\]$/.exec(line);
  if (m) return { op: 'rw', reverse: Boolean(m[1]), rule: parseRule(m[2], state, 'rw', Boolean(m[1])) };
  m = /^refine[ \t]+⟨[ \t]*([^,]+),[ \t]*\?_[ \t]*⟩$/.exec(line);
  if (m) return { op: 'witness', term: parseExpression(m[1]) };
  m =
    /^obtain[ \t]+⟨[ \t]*([a-z][a-z0-9]*)[ \t]*,[ \t]*([a-z][a-z0-9]*)[ \t]*⟩[ \t]*:=[ \t]*([a-z][a-z0-9]*)$/.exec(
      line,
    );
  if (m) return { op: 'obtain', x: m[1], h: m[2], name: m[3] };
  if (line.startsWith('rw'))
    throw new Fault('Use one rewrite per line, for example rw [Nat.add_comm] or rw [← Nat.add_assoc].');
  if (line.startsWith('refine'))
    throw new Fault('Provide a natural number witness, for example refine ⟨3, ?_⟩.');
  if (line === 'by' || line.startsWith('by '))
    throw new Fault('The statement already ends with by. Enter just the tactic lines.');
  throw new Fault(
    'This tactic is outside the practice subset. Use one tool per line, without comments, placeholders or declarations.',
  );
}
function replay(node, state, used) {
  const { children, render } = derive(node.action, state, used);
  demand(children.length === node.parts.length, 'The proof is incomplete.');
  return render(children.map((sub, i) => replay(node.parts[i], sub, used)));
}
function run(id, body, exportSource) {
  const task = targets.get(id);
  let line = 1,
    pending = [],
    work = 0;
  try {
    demand(task, 'Unknown lesson. Reopen a task from the board.');
    demand(
      typeof body === 'string' && body.length <= MAX_SYMBOLS,
      'Enter a proof body of at most 4,096 characters.',
    );
    const lines = body.replaceAll('\r\n', '\n').split('\n');
    demand(lines.length <= MAX_LINES, 'Keep the proof within 48 lines.');
    const root = { target: task.target, names: task.names, aliases: new Map() };
    const tree = {};
    pending.push({ state: root, node: tree });
    function advance(action) {
      const { state, node } = pending[0];
      const { children } = derive(action, state);
      for (const child of children) {
        const size = weight(child.target);
        work += size;
        demand(
          size <= MAX_GOAL && work <= MAX_WORK,
          'This proof grew too large. Use a shorter rewrite path.',
        );
      }
      node.action = action;
      node.parts = children.map(() => ({}));
      pending.shift();
      pending.unshift(...children.map((state, i) => ({ state, node: node.parts[i] })));
    }
    for (let i = 0; i < lines.length; i++) {
      line = i + 1;
      const raw = lines[i];
      demand(raw.length <= MAX_STEP, 'Keep each step within 160 characters.');
      demand(
        !/[^\t\x20-\x7e←⟨⟩]/u.test(raw),
        'Unexpected character. Use plain tactic text and the symbols from the tools.',
      );
      const step = raw.trim();
      if (!step) continue;
      demand(pending.length, 'The previous step already solved every goal. Remove this line.');
      const instruction = parseStep(step, pending[0].state);
      advance(instruction);
      // Lean's rw tries reflexivity on the rewritten goal.
      if (instruction.op === 'rw' && reflexive(pending[0].state.target)) advance({ op: 'rfl' });
    }
    if (pending.length) {
      const count = pending.length;
      return {
        ok: false,
        message: body.trim()
          ? count + (count === 1 ? ' goal remains.' : ' goals remain.')
          : 'Choose a tactic from the tools or type one below the statement.',
        line: lines.length,
        goals: pending.map((item) => goalText(item.state)),
        used: [],
      };
    }
    const used = new Set(),
      term = replay(tree, root, used);
    const source =
      'import Std\n\nnamespace Lemmas\n\n' + task.statement + '\n  exact ' + term + '\n\nend Lemmas\n';
    demand(source.length <= MAX_SOURCE, 'This replay is too large. Try a shorter proof.');
    if (exportSource) return source;
    return {
      ok: true,
      message: 'All goals closed by the practice checker.',
      goals: [],
      used: [...used],
    };
  } catch (e) {
    if (!(e instanceof Fault) || exportSource) throw e;
    return {
      ok: false,
      message: e.message,
      line,
      goals: pending.map((item) => goalText(item.state)),
      used: [],
    };
  }
}
export const check = (id, proofBody) => run(id, proofBody, false);
export function leanSource(id, body) {
  const result = run(id, body, true);
  if (typeof result !== 'string') throw new Fault(result.message);
  return result;
}
