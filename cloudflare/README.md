# Run Lemmas on Cloudflare

This edition needs one Workers Paid account and a hostname on that account. The browser, API, SQLite database, and Lean compiler all run on Cloudflare. GitHub holds the public source and runs disposable tests. No application data goes to GitHub.

## What runs where

| Request | Destination | Persistent data |
| --- | --- | --- |
| Pages, fonts, and artwork | Workers Static Assets from `public/` | Public files only |
| `/api/*` and `/healthz` | Worker → named Atlas Durable Object | Accounts, sessions, lessons attempted, reviews, credits, receipts |
| Locally valid proof with no cached result | Atlas → private Compiler Durable Object → Lean 4 container | A successful report keyed by compiler version and exact generated Lean source digest |
| Daily maintenance at 05:17 UTC | Cron → Atlas | Expires sessions, failed attempts older than 90 days, and cached reports older than 30 days |

The Node and Workers editions share the API, database schema, transactions, and verification rules. A deployment bundles the same checker fingerprint as the local edition. The SQLite adapter uses synchronous transactions so an account recovery, review, or credit award can commit as a unit. Expensive password hashing and compiler calls happen outside those transactions.

Only one named object may start the compiler. It runs a single job at a time with internet access disabled, one basic instance, and a 60-second inactivity timeout. A cold start can delay a first check. A busy or unreachable checker yields a retryable error. A matching positive result can be reused for the same generated source. The API validates the digest, version, and allowed axioms again before granting credit. Failed checks never enter the cache.

## Test without a Cloudflare account

Use Node 24.13 or newer in the 24.x series. From the repository root run

```sh
npm ci --ignore-scripts
npm test
npm --prefix cloudflare ci --ignore-scripts
npm --prefix cloudflare test
```

The last command bundles the Worker without publishing it and runs the production API under workerd with SQLite. Its compiler double simulates an outage and a wrong digest. It exercises all lessons, account recovery, key revocation, publication, and a restart against temporary storage. The [Linux job](../.github/workflows/checks.yml) repeats it with the actual container under the pilot resource limits. Run that job before deployment. The local binding in this test does not exercise Cloudflare's remote container scheduler.

## Deploy

1. Use an account with [Workers Paid](https://developers.cloudflare.com/workers/platform/pricing/). Confirm the Worker and container application names in [wrangler.jsonc](wrangler.jsonc) are available. Use a separate account or new resource names for a staging environment.
2. In Workers & Pages, import only the intended repository. Set the Workers Builds root to the repository root, Node to 24, and production to a reviewed branch. Disable preview builds. Use `npm --prefix cloudflare ci --ignore-scripts && npm --prefix cloudflare test` for the build and `npm --prefix cloudflare run deploy` for deployment. The deploy command builds the Dockerfile and provisions the SQLite classes. A local deployment requires Docker and an authenticated Wrangler installation.
3. In Worker settings, set `ORIGIN` to the exact HTTPS origin, with no final slash. The API rejects other origins. Keep the public workers.dev and preview URLs disabled. Store private configuration as Worker secrets. Never put values in a commit, build logs, or the static directory.
4. Set `ADMIN_INVITE` to a secret generated from 32 random bytes or its `sha256:` digest. Only the first successful claim can become steward. Use a different random `INVITE` for a private cohort. Omitting `INVITE` permits public membership. Omit `ADMIN_INVITE` to disable new steward claims. Save the steward recovery code privately and remove the bootstrap secret after claiming it.
5. Add the hostname as a [Worker Custom Domain](https://developers.cloudflare.com/workers/configuration/routing/custom-domains/). Confirm HTTPS and certificate issuance. From the repository root run `node ops/smoke.mjs https://your-hostname`. Confirm guest rejection, valid Lean replay, authenticated progress, publication, and an independent review on a disposable deployment before opening registration. Setting `PAUSED=1` suspends grading and contribution changes. It does not disable account actions.

## Check the public pilot after a release

Once Cloudflare shows the intended version serving traffic, a maintainer can run [Check the live site](https://github.com/ZebAnderson/lemmas/actions/workflows/live.yml) on `main`. It checks response headers, reads the guest catalog, confirms a cross-origin submission is refused, and verifies that a valid proof and an invalid proof earn no guest credit. Grading must be open and Lean replay must be enabled. A cached positive replay can satisfy this check. To exercise the compiler after a change, also try a new valid proof in the browser.

The workflow uses no deployment credentials, creates no accounts, and never runs on a push or pull request. For a separate installation, run `node ops/smoke.mjs https://your-hostname --require-lean` from a trusted client.

## Recovery and scale

Keep the Worker name, class names, migration history, and object key `atlas-v1` stable. Deploy additive migrations. A Worker version rollback does not revert the database. Cloudflare provides [30-day point-in-time recovery](https://developers.cloudflare.com/durable-objects/api/sqlite-storage-api/) for SQLite-backed objects. It is tied to the namespace. Deleting the namespace or account is outside that recovery plan.

For an incident, stop all incoming writes and scheduled work first. Record the current database bookmark and the UTC cutoff. Use the provider's point-in-time restore procedure for the affected Atlas object. Check the recovered accounts, accepted work, and publication roots against saved receipts before re-enabling traffic. Revoke sessions and API keys invalidated since the cutoff. Keep restore access out of the public API. Rehearse on a disposable namespace. A separate archival copy requires its own retention and access policy.

A single Atlas object keeps the pilot's ledger consistent. Monitor request latency, database growth, rejected checks, and CPU time. Split high-volume practice history from the editorial ledger before scaling beyond one writer. Use the [storage comparison](https://developers.cloudflare.com/workers/platform/storage-options/) when choosing read replicas or an archive.

## Cost model

[Static assets](https://developers.cloudflare.com/workers/static-assets/billing-and-limitations/) are free to serve. The [Workers plan](https://developers.cloudflare.com/workers/platform/pricing/) has an account-wide monthly minimum. [SQLite-backed storage and object execution](https://developers.cloudflare.com/durable-objects/platform/pricing/) and [container RAM, active CPU, disk, and network](https://developers.cloudflare.com/containers/pricing/) have separate allowances and metered rates. These limits are shared with other projects in the same account. One compiler and sleep-on-idle reduce usage but do not cap the bill. Configure billing notifications and check the first bill against actual traffic.
