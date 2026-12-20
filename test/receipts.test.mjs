import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { createCommunity } from '../lib/community.mjs';
import { verifyReceipt } from '../lib/receipts.mjs';

test('receipts bind public text and attribution, and preserve prior snapshots after withdrawal', (t) => {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  t.mock.method(Date, 'now', () => Date.UTC(2026, 9, 1, 14));
  db.exec(`CREATE TABLE users (id INTEGER PRIMARY KEY,handle TEXT,role TEXT,bio TEXT,created INTEGER);
 INSERT INTO users VALUES (1,'Ada','member','',0),(2,'Jo','steward','',0),(3,'Kim','member','',0);`);
  const create = () => createCommunity(db, [{ id: 'one', statement: 'theorem one : 1 = 1 := by' }]);
  const { route, receipt, checkpoint } = create();
  const user = { id: 1 },
    editor = { id: 2 },
    reader = { id: 3 };
  assert.throws(() => checkpoint('2026-10-01'), { status: 404 });
  for (let i = 1; i <= 5; i++) {
    const { id } = route(user, '/api/contribute', {
      kind: 'proposal',
      assistance: 'human',
      license: true,
      title: 'Question ' + i,
      body: 'An unverified route with assumptions that require review.',
      source: 'Original proposal',
    });
    assert.throws(() => receipt(id), { status: 404 });
    route(editor, '/api/review', {
      id,
      independent: true,
      decision: 'accept',
      reason: 'Useful question for our readers.',
    });
  }
  const anchor = checkpoint('2026-10-01');
  assert.equal(anchor.count, 5);
  assert.equal(anchor.anchored, false);
  assert.equal(anchor.closed, false);
  for (let i = 1; i <= 5; i++) {
    const copy = JSON.parse(JSON.stringify(receipt(i)));
    assert.equal(verifyReceipt(copy, anchor.root), anchor.root);
    copy.record.handle = 'someoneElse';
    assert.throws(() => verifyReceipt(copy));
  }
  const saved = receipt(5);
  assert.throws(() => verifyReceipt(saved, '0'.repeat(64)));
  const report = route(reader, '/api/dispute', {
    id: 5,
    reason: 'Confidential observation for review.',
  });
  assert.doesNotMatch(JSON.stringify(receipt(5)), /Confidential/);
  Date.now.mock.mockImplementation(() => Date.UTC(2026, 9, 2, 1));
  route(editor, '/api/resolve', {
    id: report.id,
    independent: true,
    decision: 'withdraw',
    reason: 'Withdrawn following editorial review.',
  });
  const updated = create().receipt(5);
  assert.equal(updated.record.status, 'withdrawn');
  assert.doesNotMatch(JSON.stringify(updated), /Ada|Confidential|Question 5/);
  assert.equal(checkpoint('2026-10-01').closed, true);
  assert.equal(verifyReceipt(saved, checkpoint('2026-10-01').root), anchor.root);
  assert.notEqual(verifyReceipt(updated), anchor.root);
});
