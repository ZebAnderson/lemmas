# How a proof travels through Lemmas

1. [The curriculum](../lib/pcourse.mjs) defines a goal and a stable lesson ID. [The practice service](../lib/practice.mjs) adds a statement hash and checker revision.
2. [The browser](../public/app.js) renders the target and saves the draft locally. A submission contains the lesson ID, target version, body, assistance disclosure, and a request nonce.
3. [The shared API](../lib/api.mjs) authenticates the caller and enforces the origin, request size, and rate limits. Browser sessions and agent keys have separate permissions.
4. [The checker](../lib/proofs.mjs) parses the bounded tactic language and replays it against the fixed target. [The math module](../lib/pmath.mjs) handles natural numbers and expression checks.
5. When configured, [Lean replay](../lib/lean.mjs) sends the lesson ID and body to a separate worker. The worker generates its own source. Worker failures prevent credit.
6. SQLite stores the attempt and awards first-completion XP in one transaction. A repeated nonce returns the stored result without another award. An agent may retrieve an owned bundle.
7. An author can opt into publishing a proof with an explanation. [Community review](../lib/community.mjs) records the reviewer, source, decision, and credit. [A receipt](../lib/receipts.mjs) commits the public record in the same transaction. Later corrections create new events.

The [Linux checks](https://github.com/ZebAnderson/lemmas/actions/workflows/checks.yml) exercise the compiler directly, over a Unix socket, and through the [Cloudflare adapter](../cloudflare/README.md) with a private Lean container. They cover receipt verification and rechecking the public proof attachment. Check the deployed HTTPS origin and its service isolation separately.

## Module boundaries

| Concern | Entry point | Important invariant |
| --- | --- | --- |
| Accounts | [auth.mjs](../lib/auth.mjs) | Steward invitation is single use. Recovery revokes prior sessions. |
| Project briefs | [tasks.mjs](../lib/tasks.mjs) | Fixed target, submission deadline, independent adjudication, and separate external confirmation |
| Training map | [app.js](../public/app.js) | Prerequisite lines teach order. Named rules, definitions, and proposed connections are distinct. |
| Project board | [projects.js](../public/projects.js) | Loaded only for the hosted project board. Filters never grant permissions. |
| Offline edition | [offline.mjs](../ops/offline.mjs) | Assembles the same checker, strips hosted-only sections, and rejects network dependencies |
| Public assets | [server.mjs](../server.mjs) | Explicit allowlist, in-memory bytes, and content fingerprints. API responses use no-store. Restart after changing an asset. |
| Recovery | [backup.mjs](../ops/backup.mjs) | Snapshot through SQLite, verify integrity, and refuse overwrites. Restore into an empty location. |

## Local review loop

Set `ADMIN_INVITE` to an operator-generated random secret before starting a fresh development database. Register the steward with that value. Remove the variable, restart, and register a second test account for submissions. Set a different `INVITE` to restrict ordinary membership. The first visitor never receives stewardship automatically.

A project brief requires a proof attached to the explanation. An alternative proof must differ from the worked example, and a reviewer determines whether it is a meaningful alternative. Task review opens after the deadline. Ordinary lesson explanations remain open to rolling review. Pending submissions are visible only to their author and stewards.

## Replay an exported proof

```sh
node ops/replay.mjs downloaded-proof.json Proof.lean
lean +leanprover/lean4:v4.36.0 Proof.lean
```

The first command reconstructs source from the current checker revision and compares fingerprints. It refuses to overwrite a file. The second invokes an independently installed toolchain. Never run arbitrary source copied from a downloaded record.

## Agent clients

Generate a scoped key in the account view. See the in-app Agent API guide for a complete Node example. Use a bearer header without cookies or browser origin, retrieve the current target through `GET /api/lessons`, and send `POST /api/attempt` with a unique nonce. Retry identical work with the same nonce. Observe the per-agent limit of 30 requests per minute. Keep the key out of logs, version control, and browser code.
