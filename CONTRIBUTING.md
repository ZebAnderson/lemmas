# Contributing to Lemmas

Start by playing through **One plus one** and **Build a new quotient**. Notice where the editor checks a step, where Lean is involved, and where a human needs to judge an explanation.

## First change

1. Fork the repository and create a focused branch.
2. Run `npm ci --ignore-scripts`, `npm test`, and `npm run offline` with Node 24.
3. Add a regression test that would have caught the issue. Include an invalid case for a changed checker rule.
4. Run `npm run format` and the tests again. Check both reading modes on desktop and a narrow phone viewport for visual changes.
5. Explain what changed, why it matters for a learner, and what you tested. Disclose meaningful AI assistance. Use reproducible examples without private records.

For Cloudflare changes, run `npm --prefix cloudflare ci --ignore-scripts` and `npm --prefix cloudflare test` from the repository root. The tests run locally without cloud credentials. Put new browser assets in `public/` and register them in [the shared asset list](lib/assets.mjs). Include applicable licenses.

## Improve a lesson

The curriculum lives in [lib/pcourse.mjs](lib/pcourse.mjs). Each lesson has a stable ID, natural-language goal, hints, allowed tactics, prerequisites, and a worked example. Use prerequisites to guide learning. A proof may use a named rule without using a previous exercise as a theorem.

Keep existing targets stable. A different mathematical statement needs a new identity or explicit migration. Recompile changed examples using the [Lean audit](lean/README.md). Add a marker to each layout in [public/app.js](public/app.js) if the lesson count changes. Verify every marker opens the intended exercise. Update the audit evidence only after a real run.

## Review principles

- Prefer small changes with an explicit test over a broad rewrite.
- Keep proof parsing, checking, and Lean source generation distinct. Treat proof text and downloaded records as untrusted data.
- Use transactions for credit and review decisions. Keep the author's work private until acceptance.
- Preserve offline operation, keyboard access, and the separation of private XP from public credit.
- Do not commit databases, account handles from live deployments, access codes, private keys, or generated builds. Follow [SECURITY.md](SECURITY.md) for sensitive findings.

Contributions to the repository use its MIT license. Obtain permission before submitting someone else's work.
