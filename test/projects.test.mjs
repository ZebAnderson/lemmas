import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { createCommunity } from '../lib/community.mjs';
import { catalog, workedProof } from '../lib/practice.mjs';
import { taskStatus } from '../public/projects.js';

const [l] = catalog;
const [author, owner, reviewer, judge, reader] = ['Alice', 'Bruno', 'Carina', 'Devon', 'Elise'].map(
  (handle, index) => ({
    id: index + 1,
    handle,
    role: [0, 4].includes(index) ? 'member' : 'steward',
  }),
);
function setup(t, options = {}) {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  db.exec(
    'CREATE TABLE users(id INTEGER PRIMARY KEY,handle TEXT,role TEXT,bio TEXT,created INTEGER) STRICT',
  );
  for (const u of [author, owner, reviewer, judge, reader])
    db.prepare("INSERT INTO users VALUES (?,?,?,'',0)").run(u.id, u.handle, u.role);
  // Simulated receipts exercise the editorial workflow only. The verifier
  // boundary has its own tests and a separate compiler acceptance run.
  const proof = workedProof(l.id);
  const attempt = randomUUID();
  const getBundle = (actor, key) => {
    assert.equal(actor.id, author.id);
    assert.equal(key, attempt);
    return {
      ...proof,
      assistance: 'human',
      replay: { status: options.lean ? 'passed' : 'unavailable' },
    };
  };
  const api = createCommunity(db, catalog, getBundle, options);
  const due = Date.now() + 3600000;
  const close = () => t.mock.method(Date, 'now', () => due + 10);
  const brief = {
    independent: true,
    lesson: l.id,
    version: l.version,
    kind: 'explanation',
    title: 'Explain reflexivity',
    source: 'Curriculum',
    rubric: 'Compare two ways of simplifying the natural numbers in the goal.',
    due,
  };
  const entry = {
    kind: 'explanation',
    lesson: l.id,
    attempt,
    license: true,
    source: 'Own work',
    assistance: 'human',
    title: 'Arithmetic and reflexivity',
    body: 'One more than one computes to the same number on both sides of this equality.',
  };
  const approve = {
    independent: true,
    decision: 'accept',
    reason: 'The explanation correctly describes this exercise.',
  };
  return { ...api, brief, entry, approve, close, db };
}
const reject = (status, fn) => assert.throws(fn, { status });

test('task authority is server-side, terms freeze and sponsor mode needs both gates', (t) => {
  const { route, brief, feed } = setup(t, { sponsorship: true });
  reject(403, () => route({ ...author, role: 'steward' }, '/api/task', brief));
  reject(400, () => route(owner, '/api/task', { ...brief, independent: false }));
  reject(409, () => route(owner, '/api/task', { ...brief, version: 'stale' }));
  reject(403, () => route(owner, '/api/task', { ...brief, cents: 50, sponsor: 'Example' }));
  route(owner, '/api/task', brief);
  reject(409, () => route(owner, '/api/task', brief));
  assert.equal(feed().tasks.length, 1);
  assert.equal(feed().tasks[0].open, true);
  assert.equal(feed().sponsorship, false);
});
test('missing evidence rolls back the submission, and review waits until close', (t) => {
  const { route, brief, entry, approve, feed, search, close, publication } = setup(t);
  const task = route(owner, '/api/task', brief).id;
  reject(409, () => route(author, '/api/contribute', { ...entry, attempt: '', task }));
  assert.equal(feed(author).submissions.length, 0);
  const { id } = route(author, '/api/contribute', { ...entry, task });
  reject(409, () => route(author, '/api/contribute', { ...entry, task, title: 'Copy' }));
  assert.equal(feed(reader).submissions.length, 0);
  assert.equal(search('reflexivity').length, 0);
  reject(409, () => route(reviewer, '/api/review', { ...approve, id }));
  close();
  assert.equal(feed().tasks[0].open, false);
  route(reviewer, '/api/review', { ...approve, id });
  assert.equal(search('REFLEXIVITY')[0].id, id);
  assert.equal(publication(id).task.id, task);
  assert.equal(publication(id).proof.replay.status, 'unavailable');
  assert.equal(feed().ranking[0].points, 20);
});
test('a worked example cannot satisfy an alternative proof task', (t) => {
  const { route, brief, entry } = setup(t);
  const task = route(owner, '/api/task', { ...brief, kind: 'alternative' }).id;
  reject(409, () => route(author, '/api/contribute', { ...entry, task }));
});
test('funding, editorial review, independent award and external payment are distinct', (t) => {
  const { route, brief, entry, approve, feed, close } = setup(t, { lean: true, sponsorship: true });
  const task = route(owner, '/api/task', { ...brief, cents: 2000, sponsor: 'Example project' }).id;
  const state = () => feed().tasks[0];
  const post = (u, kind, work) =>
    route(u, '/api/task-event', {
      independent: true,
      task,
      kind,
      work,
      evidence: 'private-reference-' + kind,
    });
  assert.equal(taskStatus(state()), 'Awaiting funding');
  reject(409, () => route(author, '/api/contribute', { ...entry, task }));
  reject(403, () => post(reader, 'fund'));
  post(owner, 'fund');
  assert.equal(taskStatus(state()), 'Funded · open');
  const { id } = route(author, '/api/contribute', { ...entry, task });
  reject(409, () => post(judge, 'award', id));
  close();
  reject(409, () => post(judge, 'award', id));
  route(reviewer, '/api/review', { ...approve, id });
  reject(403, () => post(owner, 'confirm', id));
  reject(403, () => post(reviewer, 'award', id));
  reject(403, () => post(owner, 'award', id));
  post(judge, 'award', id);
  assert.equal(taskStatus(state()), 'Awarded · payment pending');
  reject(403, () => post(judge, 'confirm', id));
  post(owner, 'confirm', id);
  assert.equal(taskStatus(state()), 'External payment recorded');
  reject(409, () => post(owner, 'confirm', id));
  assert.doesNotMatch(JSON.stringify(feed()), /private-reference/);
});
test('a dispute blocks the award and withdrawal removes the entry from search', (t) => {
  const { route, brief, entry, approve, feed, search, close } = setup(t, {
    lean: true,
    sponsorship: true,
  });
  const task = route(owner, '/api/task', { ...brief, cents: 1000, sponsor: 'Example project' }).id;
  const base = { independent: true, task, evidence: 'external-record' };
  route(owner, '/api/task-event', { ...base, kind: 'fund' });
  const { id } = route(author, '/api/contribute', { ...entry, task });
  close();
  route(reviewer, '/api/review', { ...approve, id });
  const report = route(reader, '/api/dispute', { id, reason: 'Attribution is missing.' });
  const award = () => route(judge, '/api/task-event', { ...base, kind: 'award', work: id });
  reject(409, award);
  route(judge, '/api/resolve', {
    id: report.id,
    decision: 'withdraw',
    independent: true,
    reason: 'The source was omitted.',
  });
  reject(409, award);
  assert.equal(search('arithmetic').length, 0);
  assert.equal(feed().ranking.length, 0);
});
test('only published proposals appear as open connections', (t) => {
  const { route, entry, approve, routesFor } = setup(t);
  const { id } = route(author, '/api/contribute', {
    ...entry,
    kind: 'proposal',
    lesson: '',
    attempt: '',
    prerequisites: [l.id, catalog[1].id],
  });
  assert.equal(routesFor(l.id).length, 0);
  route(reviewer, '/api/review', { ...approve, id });
  assert.deepEqual(routesFor(l.id)[0].prerequisites, [l.id, catalog[1].id]);
  assert.equal(routesFor(catalog[2].id).length, 0);
});
