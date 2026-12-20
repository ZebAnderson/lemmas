/**
 * A portable commitment to the public editorial record. Only public snapshots
 * go into the tree. No private reports, session IDs, holds or award references.
 * A locally recomputed root establishes consistency. A time claim requires an
 * independent witness publishing the same root outside this application.
 */
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';

const format = 'lemmas-public-log/1';
const digest = (value) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const dateOf = (time) => new Date(time).toISOString().slice(0, 10);
const pair = (left, right) => digest([format, 'pair', left, right]);
const leaf = (event, record) => digest([format, 'entry', event, record]);
const commitment = (day, count, top) => digest([format, 'day', day, count, top]);
const isHash = (value) => typeof value === 'string' && /^[0-9a-f]{64}$/.test(value);

function tree(day, hashes, at) {
  const count = hashes.length,
    path = [];
  let index = at;
  while (hashes.length > 1) {
    if (index !== undefined) {
      const sibling = index % 2 ? index - 1 : index + 1;
      if (sibling < hashes.length) path.push(hashes[sibling]);
      index = Math.floor(index / 2);
    }
    const next = [];
    for (let i = 0; i < hashes.length; i += 2) {
      next.push(i + 1 < hashes.length ? pair(hashes[i], hashes[i + 1]) : hashes[i]);
    }
    hashes = next;
  }
  return { root: commitment(day, count, hashes[0]), count, path };
}

// Verify only data. Never execute a downloaded Lean file or fetch an anchor.
export function verifyReceipt(receipt, expectedRoot) {
  const { day, count, index, event, record, path, root } = receipt;
  assert.equal(receipt.format, format);
  assert.ok(isHash(root) && Array.isArray(path) && path.length <= 53);
  assert.ok(Number.isSafeInteger(count) && count > 0);
  assert.ok(Number.isSafeInteger(index) && index >= 0 && index < count);
  assert.equal(dateOf(event.recorded), day);
  assert.equal(event.work, record.id);
  let hash = leaf(event, record),
    used = 0;
  for (
    let pos = index, width = count;
    width > 1;
    pos = Math.floor(pos / 2), width = Math.ceil(width / 2)
  ) {
    if (pos % 2 === 0 && pos + 1 >= width) continue;
    const sibling = path[used++];
    assert.ok(isHash(sibling), 'Missing sibling hash');
    hash = pos % 2 ? pair(sibling, hash) : pair(hash, sibling);
  }
  assert.equal(used, path.length);
  assert.equal(commitment(day, count, hash), root, 'Receipt and checkpoint differ');
  if (expectedRoot !== undefined) assert.equal(root, expectedRoot, 'The supplied root differs');
  return root;
}

export function createReceipts(db, publication) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS publication_log (
      id INTEGER PRIMARY KEY, work INTEGER NOT NULL REFERENCES community_review(work),
      recorded INTEGER NOT NULL, day TEXT NOT NULL, kind TEXT NOT NULL, hash TEXT NOT NULL
    ) STRICT;
    CREATE INDEX IF NOT EXISTS log_for_day ON publication_log(day,id);
    CREATE INDEX IF NOT EXISTS log_for_work ON publication_log(work,id);
  `);
  const rows = db.prepare('SELECT id,hash FROM publication_log WHERE day=? ORDER BY id');
  const recent = db.prepare('SELECT * FROM publication_log WHERE work=? ORDER BY id DESC LIMIT 1');
  const insert = db.prepare(
    'INSERT INTO publication_log(work,recorded,day,kind,hash) VALUES (?,?,?,?,?)',
  );
  const missing = () => {
    throw Object.assign(Error('No published checkpoint for this record.'), { status: 404 });
  };

  function append(work, kind, recorded) {
    const event = { work, kind, recorded };
    insert.run(work, recorded, dateOf(recorded), kind, leaf(event, publication(work)));
  }

  // Import an older deployment at migration time. Do not claim a historical timestamp.
  const existing = db
    .prepare(
      `SELECT id FROM community_status w WHERE status IN ('accepted','withdrawn')
      AND NOT EXISTS(SELECT 1 FROM publication_log l WHERE l.work=w.id) ORDER BY id`,
    )
    .all();
  for (const { id } of existing) append(id, 'import', Date.now());

  function checkpoint(day) {
    const batch = rows.all(day);
    if (!batch.length) missing();
    const { root, count } = tree(
      day,
      batch.map((r) => r.hash),
    );
    return { format, day, count, root, closed: day < dateOf(Date.now()), anchored: false };
  }

  function receipt(work) {
    const row = recent.get(work);
    if (!row) missing();
    const { day, kind, recorded } = row;
    const batch = rows.all(day);
    const index = batch.findIndex((r) => r.id === row.id);
    const event = { work, kind, recorded };
    const record = publication(work);
    const value = {
      format,
      day,
      event,
      record,
      index,
      ...tree(
        day,
        batch.map((r) => r.hash),
        index,
      ),
    };
    verifyReceipt(value);
    return value;
  }
  return { append, checkpoint, receipt };
}
