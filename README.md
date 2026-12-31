![Lemmas. How do we know? The proof atlas.](docs/atlas.svg)

# Lemmas

You know that **1 + 1 = 2**. Can you prove it?

[Open Lemmas](https://lemmas.io/) or [run it locally](#run-locally). In the first lesson, choose `rfl` and select **Check proof**. Both sides reduce to the same natural number. That one step is enough. Select **Inspect the check** to see the exact statement, your proof, and which checker ran.

Each of the 32 stars opens a lesson. Follow a path through arithmetic, logic, parity, and divisibility. By the last lesson you can prove that a common divisor of two numbers also divides their sum. Then explain one of the steps to the next person.

**How much evidence rules out a 50/50 chance?** Open **Probability** in either the local or offline edition. Change the spawn rules, inspect a shortest proof, and compare its bound with the full range of possible probabilities. [Read the working paper (PDF)](research/probability/Minimum-Comparison-Certificates.pdf) or [reproduce the experiments](research/probability/README.md).

[Contribute](CONTRIBUTING.md) · [Architecture](docs/architecture.md) · [Verification](lean/README.md) · [Public receipts](docs/receipts.md) · [Cloudflare](cloudflare/README.md) · [Self-hosting](docs/hosting.md) · [MIT license](LICENSE)

## Run locally

Use Node.js 24.13 or newer in the 24.x series. The application uses built-in Node modules, including SQLite. It has no runtime npm dependencies.

```sh
git clone https://github.com/ZebAnderson/lemmas.git
cd lemmas
npm start
```

Open [localhost](http://127.0.0.1:31786). Choose the sun or moon in the masthead to switch reading modes. A new local database lives under `data/`. Keep this development server on loopback.

| Command | Result |
| --- | --- |
| `npm test` | Run the checker, API, identity, review, receipt, browser-template, and recovery tests |
| `npm run offline` | Build a single independent practice file at `dist/index.html` |
| `npm ci --ignore-scripts` | Install the pinned development formatter |
| `npm run format:check` | Check formatting without changing files |
| `npm run release` | Export the committed source and a checksum manifest to a new directory |

## What counts as a proof?

The editor accepts a small language of tactics. The practice checker reconstructs each step against a fixed target. The optional [Lean worker](lean/README.md) independently reconstructs and compiles the corresponding source with Lean 4.36.0 and Std. A configured worker must succeed before a correct attempt earns credit.

| Label | What happened |
| --- | --- |
| Practice proof checked | The restricted practice rules accepted the proof. |
| Proof checked in Lean | The configured worker returned a matching Lean replay receipt. |
| Reviewed explanation | A second person reviewed a contribution for clarity, attribution, and usefulness. |
| Unverified proposal | A question was published for discussion. Its conclusion remains open. |

The [recorded compiler audit](validation/lean-audit.json) covers the 32 bundled examples. The test suite compares their generated source against the recorded hashes. A fresh compiler run is a separate step. Full Mathlib targets, arbitrary Lean uploads, and independent kernel comparison remain outside this release.

## Two ways to use Lemmas

**Practice anywhere.** Open the offline file in a modern browser. Work through all 32 lessons, earn up to 755 local XP, explore the proof map, and export Lean files. Try the Collatz explorer to see why checking a million cases still leaves a universal statement open. Progress belongs to that browser and origin.

**Run a community.** Start the server for accounts, recoverable sign-in, saved attempts, project tasks, proposals, editorial review, public profiles, disputes, and downloadable records. A scoped agent key can practice and retrieve its own account’s proof bundles. It cannot review or publish.

Personal XP counts a first completion once. Reviewed explanations earn 20 public points per eligible assignment. Public receipts let readers compare a saved record with a daily fingerprint. Sponsor recordkeeping is disabled by default. No wallet, token, custody, or transfer code is included.

## Project status

Lemmas is a learning pilot. Operators can open registration or require an invitation. The curriculum and review workflows are runnable today. A public research competition needs a maintainer, partner tasks, independent verification review, and operational safeguards. See the [release scope](docs/scope.md) for the current boundary.

## License and attribution

Original code, curriculum, and illustrations are available under the [MIT license](LICENSE). The bundled Cormorant Garamond and Source Serif 4 font files retain their [Cormorant](public/OFL.txt) and [Source Serif](public/SourceSerif4-OFL.txt) SIL Open Font Licenses. Contributor publications in a running instance have their own explicit CC BY 4.0 consent. Private attempts carry no public license.
