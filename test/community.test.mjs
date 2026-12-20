import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { createCommunity } from '../lib/community.mjs';

const lessons = [
  { id: 'add-one', statement: 'theorem add_one : 1 + 1 = 2 := by' },
  { id: 'add-two', statement: 'theorem add_two : 2 + 2 = 4 := by' },
];
const author = { id: 1, handle: 'Marie', role: 'member' };
const steward = { id: 2, handle: 'Pierre', role: 'steward' };
const reader = { id: 3, handle: 'Lisa', role: 'member' };
const editor = { id: 4, handle: 'Chien', role: 'steward' };
const explanation = {
  kind: 'explanation',
  lesson: 'add-one',
  title: 'Compute both sides',
  body: 'One plus one simplifies to the same natural number as the right side.',
  source: 'My own example',
  assistance: 'human',
  license: true,
};
const proposal = {
  ...explanation,
  kind: 'proposal',
  lesson: '',
  prerequisites: ['add-one', 'add-two'],
  title: 'A claim about even squares',
  body: 'Which squares are even? Parity exercises would benefit from a general lemma.',
};
const approve = {
  independent: true,
  decision: 'accept',
  reason: 'Clear steps with accurate attribution.',
};
const complaint = { reason: 'Please review the attribution of this text.' };
const withdraw = {
  independent: true,
  decision: 'withdraw',
  reason: 'Attribution needs to be corrected.',
};
const status = (code, fn) => assert.throws(fn, { status: code });
const wire = (x) => JSON.parse(JSON.stringify(x));

function setup(t) {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  db.exec(
    `CREATE TABLE users (id INTEGER PRIMARY KEY,handle TEXT,role TEXT,bio TEXT,created INTEGER) STRICT`,
  );
  for (const u of [author, steward, reader, editor]) {
    db.prepare('INSERT INTO users VALUES (?,?,?,?,?)').run(u.id, u.handle, u.role, 'A brief bio', 100);
  }
  return { db, ...createCommunity(db, lessons) };
}

test('nonexclusive holds survive restart, never block others and expire after 48 hours', (t) => {
  const { db, route, feed } = setup(t);
  const start = Date.now();
  const first = route(author, '/api/hold', explanation);
  assert.ok(first.expires >= start + 172800000 && first.expires <= Date.now() + 172800000);
  assert.equal(route(author, '/api/hold', explanation).expires, first.expires);
  route(reader, '/api/hold', explanation);
  assert.equal(createCommunity(db, lessons).feed(null).holds.length, 2);
  route(reader, '/api/contribute', explanation);
  assert.deepEqual(
    feed().holds.map((h) => h.handle),
    ['Marie'],
  );
  db.prepare('UPDATE community_holds SET expires=?').run(Date.now() - 1);
  assert.equal(feed(null).holds.length, 0);
  assert.deepEqual(feed().requests, [
    { lesson: 'add-one', points: 20 },
    { lesson: 'add-two', points: 20 },
  ]);
});

test('submitted and declined work, reasons and contributor bios remain private', (t) => {
  const { route, feed, profile, publication } = setup(t);
  const { id } = route(author, '/api/contribute', explanation);
  assert.equal(feed(author).submissions[0].status, 'pending');
  assert.equal(feed(steward).submissions[0].id, id);
  assert.equal(feed(reader).submissions.length, 0);
  assert.equal(feed(null).publications.length, 0);
  status(404, () => profile(author.handle));
  status(404, () => publication(id));
  status(404, () => route(reader, '/api/dispute', { id, ...complaint }));
  status(403, () => route({ ...reader, role: 'steward' }, '/api/review', { id, ...approve }));
  status(400, () => route(steward, '/api/review', { id, ...approve, independent: false }));
  status(400, () => route(steward, '/api/review', { id, ...approve, reason: 'Short' }));
  route(steward, '/api/review', {
    id,
    ...approve,
    decision: 'decline',
    reason: 'Private note for author.',
  });
  assert.equal(feed(author).submissions[0].status, 'declined');
  assert.equal(feed(author).submissions[0].reason, 'Private note for author.');
  assert.doesNotMatch(JSON.stringify(feed(reader)), /Private note|Marie|Compute both sides/);
  status(404, () => profile('Marie'));
  status(404, () => publication(id));
  status(409, () => route(steward, '/api/review', { id, ...approve }));
  status(409, () => route(author, '/api/contribute', explanation));
  route(author, '/api/contribute', { ...explanation, title: 'A clearer revision' });
});

test('only independent reviewers can accept. Each explanation earns exactly one award', (t) => {
  const { db, route, feed, publication, profile } = setup(t);
  const { id } = route(author, '/api/contribute', {
    ...explanation,
    status: 'accepted',
    points: 999,
    author: 3,
  });
  assert.equal(feed(author).submissions[0].points, 0);
  status(409, () => route(author, '/api/contribute', { ...explanation, title: 'Same target' }));
  route(steward, '/api/review', { id, ...approve });
  const published = publication(String(id));
  assert.equal(published.handle, 'Marie');
  assert.equal(published.status, 'accepted');
  assert.equal(published.assistance, 'human');
  assert.equal(published.license, 'CC BY 4.0');
  assert.equal(published.reason, approve.reason);
  assert.equal(published.reviewer, 'Pierre');
  assert.equal(published.statement, lessons[0].statement);
  assert.match(published.digest, /^[0-9a-f]{64}$/);
  assert.match(published.targetHash, /^[0-9a-f]{64}$/);
  assert.equal(published.points, 20);
  assert.equal(profile('MARIE').points, 20);
  assert.equal(profile('MARIE').bio, 'A brief bio');
  assert.deepEqual(wire(feed().ranking), [{ handle: 'Marie', points: 20 }]);
  status(409, () => route(editor, '/api/review', { id, ...approve }));
  status(409, () => route(author, '/api/contribute', { ...explanation, title: 'Duplication' }));
  assert.equal(db.prepare('SELECT count(*) n FROM community_credit').get().n, 1);
  const guest = route(steward, '/api/contribute', {
    ...explanation,
    body: 'Another explanation that takes a different approach.',
  });
  status(403, () => route(steward, '/api/review', { id: guest.id, ...approve }));
  route(editor, '/api/review', { id: guest.id, ...approve });
  assert.equal(feed().publications.length, 2);
});

test('proposals remain proposals after editorial approval. Prerequisites never imply proof credit', (t) => {
  const { route, feed, publication, profile } = setup(t);
  const { id } = route(reader, '/api/contribute', { ...proposal, assistance: 'agent' });
  route(steward, '/api/review', { id, ...approve });
  const published = publication(id);
  assert.equal(published.kind, 'proposal');
  assert.equal(published.points, 0);
  assert.equal(published.assistance, 'agent');
  assert.equal(published.statement, '');
  assert.equal(published.targetHash, '');
  assert.deepEqual(published.prerequisites, proposal.prerequisites);
  assert.deepEqual(feed().ranking, []);
  assert.equal(profile(reader.handle).points, 0);
  assert.equal(profile(reader.handle).publications.length, 1);
});

test('private disputes produce public, reasoned corrections and immutable offsetting credit', (t) => {
  const { db, route, feed, publication, profile } = setup(t);
  const { id } = route(author, '/api/contribute', explanation);
  route(steward, '/api/review', { id, ...approve });
  const first = route(reader, '/api/dispute', { id, ...complaint });
  assert.equal(feed(reader).disputes[0].status, 'open');
  assert.equal(feed(steward).disputes[0].submissionId, id);
  assert.equal(feed().disputes.length, 0);
  assert.equal(feed(author).disputes.length, 0);
  status(409, () => route(reader, '/api/dispute', { id, ...complaint }));
  status(403, () => route(reader, '/api/resolve', { id: first.id, ...withdraw }));
  status(400, () => route(steward, '/api/resolve', { id: first.id, ...withdraw, independent: false }));
  route(steward, '/api/resolve', {
    id: first.id,
    ...withdraw,
    decision: 'uphold',
    reason: 'All sources are fully cited.',
  });
  assert.equal(publication(id).corrections[0].decision, 'uphold');
  assert.doesNotMatch(JSON.stringify(publication(id)), /Please review/);
  assert.equal(publication(id).points, 20);
  const second = route(editor, '/api/dispute', { id, ...complaint });
  status(403, () => route(editor, '/api/resolve', { id: second.id, ...withdraw }));
  route(steward, '/api/resolve', { id: second.id, ...withdraw });
  assert.equal(feed(steward).disputes[0].status, 'withdraw');
  assert.equal(feed().publications.length, 0);
  assert.equal(feed().ranking.length, 0);
  assert.equal(feed(author).submissions[0].status, 'withdrawn');
  assert.equal(feed(author).submissions[0].points, 0);
  assert.equal(publication(id).status, 'withdrawn');
  assert.equal(publication(id).corrections[0].reason, withdraw.reason);
  assert.equal(publication(id).body, undefined);
  assert.equal(publication(id).corrections.length, 2);
  status(404, () => profile('Marie'));
  status(409, () => route(steward, '/api/resolve', { id: second.id, ...withdraw }));
  assert.deepEqual(
    wire(db.prepare('SELECT id,delta,correction FROM community_credit ORDER BY id').all()),
    [
      { id: 1, delta: 20, correction: null },
      { id: 2, delta: -20, correction: 1 },
    ],
  );
  assert.equal(db.prepare('SELECT count(*) n FROM community_review').get().n, 1);
  assert.equal(db.prepare('SELECT count(*) n FROM community_resolution').get().n, 2);
  const revised = route(author, '/api/contribute', { ...explanation, source: 'New attribution' });
  route(steward, '/api/review', { id: revised.id, ...approve });
  assert.equal(profile('Marie').points, 20);
});

test('malformed input and attempts to bypass licensing or submit arbitrary targets are rejected', (t) => {
  const { db, route } = setup(t);
  assert.equal(route(null, '/api/no-such-endpoint', null), null);
  status(401, () => route(null, '/api/hold', explanation));
  status(401, () => route({ id: 999 }, '/api/hold', explanation));
  status(400, () => route(author, '/api/hold', { lesson: 'missing' }));
  status(400, () => route(author, '/api/contribute', []));
  for (const bad of [
    { license: 'yes' },
    { assistance: 'unknown' },
    { title: 'x' },
    { title: 'bad\u202evalue' },
    { body: 'x'.repeat(4001) },
    { source: '' },
    { kind: 'proof' },
    { lesson: 'another' },
    { prerequisites: ['add-one'] },
    { ...proposal, prerequisites: ['missing'] },
    { ...proposal, prerequisites: ['add-one', 'add-one'] },
    { ...proposal, lesson: 'add-one' },
  ]) {
    status(400, () => route(author, '/api/contribute', { ...explanation, ...bad }));
  }
  status(400, () => route(steward, '/api/review', { ...approve, id: '1+1' }));
  assert.equal(db.prepare('SELECT count(*) n FROM community_work').get().n, 0);
});

test('changed targets are held for revision and a failed award rolls back the whole decision', (t) => {
  const { db, route, feed } = setup(t);
  const { id } = route(author, '/api/contribute', explanation);
  const changed = createCommunity(db, [{ id: lessons[0].id, statement: 'changed' }]);
  status(409, () => changed.route(steward, '/api/review', { id, ...approve }));
  db.exec(`CREATE TRIGGER test_failure BEFORE INSERT ON community_credit
    BEGIN SELECT RAISE(ABORT, 'test award failure'); END;`);
  assert.throws(() => route(steward, '/api/review', { id, ...approve }), /test award failure/);
  assert.equal(feed(steward).submissions[0].status, 'pending');
  assert.equal(feed().publications.length, 0);
  db.exec('DROP TRIGGER test_failure');
  route(steward, '/api/review', { id, ...approve });
  assert.equal(feed().publications[0].points, 20);
});
