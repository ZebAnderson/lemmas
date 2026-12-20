# Publication receipts

A reader should be able to keep a public explanation and check whether the same version appeared in a recorded batch. Lemmas publishes a daily Merkle root for this purpose. There is no blockchain client in this release.

## Verify a receipt

Open a published entry, expand **Publication receipt**, and download the JSON file. For the final daily batch, download it after the day has ended in UTC.

```sh
node ops/verify-receipt.mjs lemmas-receipt-1.json
node ops/verify-receipt.mjs lemmas-receipt-1.json "$INDEPENDENT_ROOT"
```

The first check recomputes the included root. For the second, supply a previously witnessed root from a source independent of the current database. A server can rewrite a local history and recompute its own roots. A matching receipt alone cannot establish priority, authorship, truth, or publication time.

## Format v1

- `GET /api/receipt/<publication number>` returns the latest public snapshot, event, UTC date, zero-based index, sibling hashes, count, and root. Private drafts, pending submissions, disputes, and sponsor references are excluded.
- `GET /api/checkpoint/YYYY-MM-DD` returns a summary for a nonempty date. The current day is provisional. The `anchored` field remains false.
- Within each UTC date, events are ordered by the monotonically allocated SQLite log ID. SHA-256 inputs are UTF-8 encodings of the JSON arrays in [receipts.mjs](../lib/receipts.mjs). Preserve the object key order of the exported JSON. Each level pairs hashes left to right and promotes an unmatched last hash. The top commitment includes the format, day, and count.
- Publication, review corrections, and withdrawal create separate records. A withdrawal exposes a tombstone. A reader who saved an earlier snapshot may still verify it. Importing older data uses the migration day.

## Possible external witness

After the UTC day closes, an operator could timestamp just the daily root through an independent public log or blockchain. Retain the external proof, network identifier, and confirmation information separately. Verify that evidence independently before making any timestamp claim. Never put contributor text, handles, problem drafts, account identifiers, payment details, or per-person fingerprints on a public ledger.
