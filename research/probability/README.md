# Minimum comparison certificates for probability thresholds

Pick a spawn point before a game starts. Two other spots are each at least as likely. Those two facts imply a chance of at most 1/3, even when the total number of spots is unknown. With just one such comparison, 1/2 is still possible.

[Read the working paper (PDF)](Minimum-Comparison-Certificates.pdf) · [LaTeX source](Minimum-Comparison-Certificates.tex)

Version 2 treats the shortest proof as an application of established results. Appendix A investigates a separate question. Given a valid proof, which additional lists of comparisons must an independent auditor inspect to know that no shorter proof exists?

All results are conditional on the supplied premises. This is a working paper with mathematical proofs, pending peer review and formal verification. AI assistance was used for the paper, software, evaluation, and review.

## What prior work covers

- **Probability bounds.** [Shier (2006), Section 7](https://doi.org/10.1007/0-387-32942-0_5) gives both normalized path formulas for positive probabilities. Reversing the arcs and taking reciprocal weights translates his convention. Our model also allows zero probabilities. A positive lower bound requires a path from every outcome to the target, hence at least one outgoing comparison per other outcome.
- **One order for all budgets.** Put a length of −log w on each arc. The proof of Theorem 4 in [Boyd (1988)](https://repository.rice.edu/bitstreams/2ab8736e-df25-4a64-8352-059f37189840/download) compares the ordered path lengths individually. Exponentiating their negatives reverses those inequalities. Any k arcs reach at most k new outcomes, and the first k settled parent arcs attain the k largest products. This is a specialization of the greedy argument. See also [Szeszlér, Theorem 16](https://doi.org/10.1007/s10107-019-01427-7).
- **The original cutoff audit.** In log coordinates the potential of Theorem 5 caps distances at −log c. Compare [Orlin and Ahuja, Section 3.2](https://doi.org/10.1007/BF01586040) and [certifying shortest paths](https://doi.org/10.1016/j.cosrev.2010.09.009). Summing the largest k−1 nonroot entries and adding the root gives the bound S−c.
- **Why the deletion order matters.** Random deletion used 43,168 citations versus 31,671 for the solver. Deleting from the same full tree in reverse settlement order reproduced the minimum length on all 1,780 successful queries. The 26.6% reduction applies only to the randomized baseline. It gives no evidence of a speed advantage.

## A separate question about verifying length

[Appendix A's auditor](row-audit.mjs) checks an arbitrary submitted tree, including a shortest tree with a weaker bound than the best one at its budget. The auditor gets authentic comparisons up front. A query reveals all comparisons with a particular source. Until that list is read, it may contain arbitrary additional arcs, including parallel arcs of weight one. The auditor has no degree information, reverse index, or edge count.

To rule out k−1 citations, give every remaining slot the best product still available. If that optimistic total falls short, stop. For every row opened on acceptance, one could otherwise add unit arcs there to produce a shorter proof while preserving every observation. This establishes necessity **for accepting a genuinely minimum tree in this access model**. It leaves open the costs of rejection, individual edge access, and computation.

Related ideas include [threshold aggregation](https://doi.org/10.1016/S0022-0000(03)00026-6) and [instance-optimal shortest-path search](https://doi.org/10.1137/1.9781611978315.16). [Požar, Section 3](https://arxiv.org/abs/2608.26952) illustrates why observability matters. We have not established priority for this precise characterization.

In the same 1,780 synthetic cases, the original checker read 17,513 outgoing lists. Giving it the elementary size check first reduces this to 17,042. The length auditor read 15,897 (6.7% fewer), saving reads in 234 cases. Both can settle 1,230 with no additional list reads using size alone. The graph generator's fixed degrees are hidden from the auditor. These are access counts. The separate timing experiment does not measure this auditor.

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

The commands below run from the repository root with Node 24. No network access, test data downloads, or third-party packages are needed for the solver or evaluation.

```sh
node --test test/probability.test.mjs test/probability-exhaustive.test.mjs test/probability-audit.test.mjs
node research/probability/evaluate.mjs --check
node research/probability/latency.mjs
```

- [oracle.mjs](oracle.mjs) enumerates simple paths and solves each edge budget by reusing exact optima over all one-edge deletions. It also checks both probability endpoints against a vertex enumeration on three outcomes. Subset-pair counts are combinatorial coverage. The oracle reuses subproblems.
- [probability-audit.test.mjs](../../test/probability-audit.test.mjs) enumerates subsets of rows on small examples. It fills unread rows with all unit arcs, then tests shorter proofs directly. The separate controls in [results.json](results.json) record the ordered deletion and row experiments.
- [evaluate.mjs](evaluate.mjs) checks Tables 1–3 against [results.json](results.json). Without `--check` it regenerates that file. The shared-prefix scan count uses the 1/32 rows, including failures. In the JSON, “unresolved” means the upper solver could not prove the claim. Some of those cases are disproved by the lower endpoint.
- [latency.mjs](latency.mjs) prints fresh timing samples. [timing.json](timing.json) records the unrounded run used for Table 4. Timings depend on hardware, JIT compilation, and system load. The fixed-query endpoint baseline returns a Boolean only.
- [public/probability.js](../../public/probability.js) contains the solver and replay logic. The full project tests also cover every preset of the interactive example.

## Manuscript

The paper is a single LaTeX source with an inline bibliography. Run `pdflatex Minimum-Comparison-Certificates.tex` twice from this directory with a standard TeX installation to resolve citations. The supplied review PDF was typeset separately from the same manuscript. Pagination can differ.
