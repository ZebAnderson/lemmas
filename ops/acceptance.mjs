// A disposable in-memory instance. The production database and invitations are never opened.
import { DatabaseSync } from 'node:sqlite';
import { createApp } from '../server.mjs';
import { runOne, verifyVersion } from '../lean/runner.mjs';
import { hash } from '../lib/practice.mjs';
import { verifyReceipt } from '../lib/receipts.mjs';
import { verifyRecord } from './replay.mjs';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { request } from 'node:http';
import assert from 'node:assert/strict';
const direct = process.argv[2] === '--audit';
if (!direct && !process.env.LEAN_SOCKET)
  throw Error('Provide a live Lean socket or use --audit /absolute/path/to/lean.');
if (direct) await verifyVersion();
const db = new DatabaseSync(':memory:');
const origin = 'https://pilot.example.org',
  invite = randomUUID(),
  admin = randomUUID();
const server = createApp({
  production: true,
  origin,
  paused: false,
  db,
  lean: true,
  invite: 'sha256:' + hash(invite),
  adminInvite: 'sha256:' + hash(admin),
  verify: direct ? runOne : undefined,
});
server.listen(0, '127.0.0.1');
await once(server, 'listening');
function api(path, body, cookie) {
  return new Promise((resolve, reject) => {
    const headers = { Host: new URL(origin).host, Origin: origin, 'Content-Type': 'application/json' };
    if (cookie) headers.Cookie = cookie;
    const req = request(
      {
        host: '127.0.0.1',
        port: server.address().port,
        path,
        method: body ? 'POST' : 'GET',
        headers,
        signal: AbortSignal.timeout(20000),
        agent: false,
      },
      (res) => {
        let data = '';
        res.setEncoding('utf8');
        res.on('error', reject);
        res.on('data', (part) => (data += part));
        res.on('end', () => {
          try {
            const result = JSON.parse(data);
            assert.equal(res.statusCode, 200, path + ' ' + (result.error || ''));
            const token = res.headers['set-cookie']?.[0];
            if (token) assert.match(token, /; Secure/i);
            resolve({ result, session: token?.split(';')[0] });
          } catch (e) {
            reject(e);
          }
        });
      },
    );
    req.on('error', reject);
    req.end(body && JSON.stringify(body));
  });
}
try {
  const signup = (handle, code) => api('/api/signup', { handle, invite: code, password: randomUUID() });
  const author = (await signup('ProofAuthor', invite)).session;
  const reviewer = (await signup('ProofReviewer', admin)).session;
  const lessons = (await api('/api/state', undefined, author)).result.lessons;
  assert.equal(lessons.length, 32);
  let xp = 0,
    last;
  for (const lesson of lessons) {
    const body = {
      lesson: lesson.id,
      proof: lesson.example,
      nonce: randomUUID(),
      assistance: 'guided',
      version: lesson.version,
    };
    const { result } = await api('/api/attempt', body, author);
    assert.equal(result.earned, lesson.xp);
    assert.equal(result.replay.status, 'passed');
    const record = (await api('/api/bundle/' + result.id, undefined, author)).result;
    assert.equal(hash(verifyRecord(record)), result.replay.sha256);
    xp += result.earned;
    last = { lesson, body, attempt: result.id };
  }
  assert.equal(xp, 755);
  assert.equal((await api('/api/attempt', last.body, author)).result.earned, 0);
  const proposal = await api(
    '/api/contribute',
    {
      kind: 'explanation',
      lesson: last.lesson.id,
      attempt: last.attempt,
      title: 'An example for students',
      body: 'Review the worked example and check both factors.',
      license: true,
      assistance: 'human',
      source: 'Lemmas lesson',
    },
    author,
  );
  const id = proposal.result.id;
  await api(
    '/api/review',
    { id, decision: 'accept', independent: true, reason: 'Test of a reviewed explanation.' },
    reviewer,
  );
  const receipt = (await api('/api/receipt/' + id)).result;
  const checkpoint = (await api('/api/checkpoint/' + receipt.day)).result;
  assert.equal(verifyReceipt(receipt, checkpoint.root), checkpoint.root);
  assert.equal(receipt.record.proof.replay.status, 'passed');
  assert.equal(hash(verifyRecord(receipt.record)), receipt.record.proof.replay.sha256);
  assert.equal(db.prepare('select count(*) as n from completions').get().n, 32);
  console.log(
    JSON.stringify({
      transport: direct ? 'direct compiler' : 'worker socket',
      lessons: lessons.length,
      xp,
      proofDownloads: lessons.length,
      duplicateCredit: 0,
      review: 'accepted',
      receipt: 'verified against local checkpoint',
      integrity: db.prepare('PRAGMA integrity_check').get().integrity_check,
    }),
  );
} finally {
  await new Promise((resolve) => server.close(resolve));
  db.close();
}
