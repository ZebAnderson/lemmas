# Which comparisons must an auditor read?

[Working paper, version 3 (PDF)](Minimum-Comparison-Certificates.pdf) · [LaTeX source](Minimum-Comparison-Certificates.tex) · [Exact auditor](row-audit.mjs)

A player names one spawn location. Three other locations are at least 45%, 40%, and 30% as likely as that one. Their combined relative weight exceeds one. Those three comparisons prove that the selected location's probability is below half.

**Could two comparisons from anywhere in the database do the job?** If the target's entire outgoing list contains just these three facts, every path out has weight at most 0.45. Two facts can add at most 0.90. Checking that one complete list proves the three citations are necessary in number, even if other three-fact proofs exist.

## The research question

Each probe reveals a complete outgoing list (a row). The submitted tree of comparisons is known to be authentic. No degrees, reverse links, row lengths, or claim about the solver's choices are supplied. An unread row may contain additional unit-weight comparisons, including parallel arcs. This assumption is about what the auditor knows. The supplied facts themselves could still be wrong about the world.

| Result | What changes |
| --- | --- |
| Theorem 2 | On every genuinely minimum submission, the evidence forces a unique least set of rows. A single auditor reads exactly that set. |
| Theorem 3 | For a monotone decision on independent ordered coordinates, one-sided exact optimality fails precisely when two coordinates can realize AND at their extremes with all others fixed. |
| Theorem 4 | With at least four ordinary vertices and independent, strictly positive, attainable caps on hidden arcs, universal optimality for all public graphs and monotone label predicates is equivalent to factoring the caps into source and destination factors bounded by one. The converse for shortest proofs uses one protected extra outcome. |
| Theorem 5 | If duplicate ordered pairs are prohibited, the original auditor reads at most one extra row. The paper gives a sharp size condition for exactness. |
| Theorem 6 | To reject a longer proof of size k, even a single hidden shortcut can force k−1 probes. |

The proofs are in mathematical prose. The study is AI-assisted and has not undergone peer review or formal verification. We have not established priority. In particular, the graph search, path normalization, optimistic stopping bound, matrix identities, and OR lower bound have precedents. Section 13 discusses the closest sources. The strongest candidates for further review are the exact one-sided characterization and the link to bounded rank-one completion.

## Run an audit

From a Node ES module at the repository root, use the following example.

```js
import { auditLength } from './research/probability/row-audit.mjs';

const certificate = [[0, 1, 45, 100], [0, 2, 40, 100], [0, 3, 30, 100]];
const rows = [certificate, [], [], []];
const query = { n: 4, threshold: [1, 2], strict: true, certificate };
console.log(auditLength({ ...query, readRow: u => rows[u] }));
// { minimum: true, rows: [0] }
```

Each tuple [u,v,a,b] states p(v) ≥ (a/b) p(u). A reliable reader supplies all outgoing tuples on request. The result lists attempted probes. The reference implementation rejects malformed input and failed reads, so a false result alone is insufficient evidence of a shortcut when the reader can fail. Its exact read guarantee concerns valid inputs on acceptance in the unit-cap model. The capped and simple-graph variants have separate analysis and tests.

## Evidence and limits

- On 569,888 audits with independently evaluated shortcuts, verdicts matched and every accepted read set was both sufficient and necessary.
- Independent decision-tree search agreed with the two-coordinate criterion on 233,996 monotone functions across three finite products. Of those, 13,130 admitted an exact tree on all false inputs.
- Of 4,096 four-vertex cap tables with entries 1/2 or 1, exactly 34 admitted the required factorization. The other 4,062 yielded explicit probability counterexamples with a protected leaf.
- On 1,780 successful queries from the original synthetic workload, the auditor read 15,897 rows versus 16,618 for checking the preceding prefix with the same free size test. That saves 4.34% of probes. The controls verify stronger label properties on search prefixes. Read counts do not measure speed.

The existing interactive example uses the solver and its original sufficient checker. The length-only algorithm is a separate research implementation. All three assume exact ratios, a known finite outcome set, and a single target.

## Try the example

From the project root run `npm start` with Node 24.13 or later in the 24.x series. Open [Probability](http://127.0.0.1:31786/#/probability). The same page is included in `npm run offline`.

To make a self-contained file that opens directly in the lab, run `node ops/offline.mjs dist/Lemmas-Probability-Lab.html --probability`.

1. Start with 20 equal spots. The full model implies 1/20. The proof that the probability is below 1/2 uses just two comparisons.
2. Keep two rivals at least as likely and remove the rest of the comparisons. The range expands to [0, 1/3]. The same proof still works.
3. Keep only one rival. The strict claim becomes unresolved. Switch to “At most 50%” and it follows immediately.
4. Choose two equally likely spots and a strict half threshold. Equality disproves the claim.

The lab computes the complete interval as a separate teaching step. It does not award XP, contact an inference service, or attest to the rules of any particular game.

## Use the solver

In a Node ES module at the project root, run the following example.

```js
import {
  prepareComparisons, certify, compileThresholds,
  probabilityInterval, verifyCertificate, verifyMinimum,
} from './public/probability.js';

const graph = prepareComparisons({
  n: 20,
  edges: [[0, 1, 1, 1], [0, 2, 1, 1]],
});
const model = { ...graph, threshold: [1, 2], strict: true };
const answer = certify(model);
console.log(answer); // { proved: true, bound: ['1','3'], certificate: [0,1] }
console.log(verifyCertificate(model, answer), verifyMinimum(model, answer)); // true true
console.log(probabilityInterval(graph)); // { lower: ['0','1'], upper: ['1','3'] }

const lookup = compileThresholds(graph);
console.log(lookup({ threshold: [1, 2], strict: false }).certificate); // [0]
```

The indexed sample space consists of mutually exclusive, exhaustive outcomes numbered 0 through n−1. The target is always 0. Each [u,v,a,b] means p(v) ≥ (a/b) p(u). Use positive safe integers a ≤ b for both comparisons and thresholds. Encode equality with two opposite unit edges. Thresholds and products are evaluated with exact integer fractions. Output fractions use decimal strings for JSON portability.

| Function | Contract |
| --- | --- |
| prepareComparisons | Validate and index a fresh immutable copy in one pass. Reuse that copy to avoid repeating the input cost. |
| certify | Search to the first sufficient prefix, or exhaust the graph. The bound concerns the returned tree. A failed search returns a tight upper bound. |
| compileThresholds | Return a function for repeated queries on the same graph. It searches the stored cumulative masses and copies the selected edge indices. Recompile after editing the evidence. |
| probabilityInterval | Compute sharp endpoints by separate forward and reverse searches. Compare both endpoints to distinguish a false claim from an open question. |
| verifyCertificate | Check the arithmetic on cited edges and the local flag. An unsuccessful prefix alone cannot establish non-entailment. |
| verifyMinimum | For success, check a sufficient condition for minimum size. An alternative minimum-size witness with a weaker bound can fail this stronger test. For failure, certify tightness of the upper endpoint. |

Keep a receipt with its ordered input and query. Indices refer to that specific edge order. They do not authenticate a source or establish that its factual premises are correct. The algorithm minimizes the number of supplied inequalities. Grouped premises, noisy inputs, ratios above one, and unequal costs require other models.

## Reproduce the experiments

Run these from the repository root with Node 24. The scripts use no network requests or third-party packages.

```sh
node --test test/probability*.test.mjs
node research/probability/stress-audit.mjs
node research/probability/check-completions.mjs
node research/probability/check-decisions.mjs
node research/probability/check-caps.mjs
node research/probability/check-stars.mjs
node research/probability/evaluate.mjs --check
```

| Paper section | Independent check |
| --- | --- |
| 8 and 9 | [Boundary tests](../../test/probability-boundaries.test.mjs) cover the simple-graph size threshold and late discovery of a one-row shortcut. [Audit tests](../../test/probability-audit.test.mjs) enumerate all row subsets on small examples. |
| 10.1 | [Direct two-edge oracle](stress-audit.mjs) checks every three-edge tree in the stated family against all possible shorter stars and chains. |
| 10.2 | [Graph completions](check-completions.mjs) groups inputs by identical disclosures and compares simultaneous maxima and minima. |
| 11.1 | [Decision-tree search](check-decisions.mjs) computes minimum certificate sizes independently and checks if one adaptive tree meets all budgets. |
| 11.2 | [Cap checks](check-caps.mjs) compare factorability to two-row changes in total mass. [Star checks](check-stars.mjs) enumerate all shorter subsets on 16,248 actual corner graphs. |
| 12 | [Evaluation](evaluate.mjs) reproduces the controls and [recorded results](results.json). Run without `--check` to regenerate. |

The [original solver oracle](oracle.mjs) covers 4,082,712 boundary queries. The [latency script](latency.mjs) and [timing samples](timing.json) cover the earlier solver study. They do not benchmark this paper's independent auditor.

## Manuscript

Run `pdflatex Minimum-Comparison-Certificates.tex` twice from this directory to resolve references with a standard TeX installation. The review PDF was typeset separately from the same manuscript. Pagination can differ. The [previous version](https://github.com/ZebAnderson/lemmas/tree/846f09b97bd21ea9c754552088c5c730187b6fb4/research/probability) preserves the original solver study and its timing tables.
