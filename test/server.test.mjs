import test from 'node:test';
import assert from 'node:assert/strict';
import { request } from 'node:http';
import { once } from 'node:events';
import { DatabaseSync } from 'node:sqlite';
import { createHash, randomUUID } from 'node:crypto';
import { setImmediate as yieldTick } from 'node:timers/promises';
import { createApp } from '../server.mjs';
import { catalog } from '../lib/practice.mjs';
import { leanSource } from '../lib/proofs.mjs';
import { version } from '../lib/lean.mjs';

const first = catalog[0];
const hash = (text) => createHash('sha256').update(text).digest('hex');
const attempt = (overrides = {}) => ({
  lesson: first.id,
  proof: first.example,
  assistance: 'human',
  nonce: randomUUID(),
  version: first.version,
  ...overrides,
});
const password = 'Example test password 3!';
const options = {
  production: false,
  origin: 'http://localhost',
  invite: '',
  adminInvite: '',
  paused: false,
  lean: false,
};

// Every request goes through the actual HTTP parser on an ephemeral loopback
// port. No network services, persistent state or production secrets are used.
async function start(t, overrides = {}) {
  const config = { ...options, ...overrides };
  const db = new DatabaseSync(':memory:');
  const server = createApp({ ...config, db });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    db.close();
  });
  function send(
    path,
    {
      body,
      raw,
      cookie,
      token,
      origin = config.origin,
      headers = {},
      method = body === undefined && raw === undefined ? 'GET' : 'POST',
      status = 200,
    } = {},
  ) {
    const outgoing = { Host: new URL(config.origin).host };
    if (method === 'POST') {
      outgoing['Content-Type'] = 'application/json';
      if (origin && !token) outgoing.Origin = origin;
    }
    if (cookie) outgoing.Cookie = cookie;
    if (token) outgoing.Authorization = 'Bearer ' + token;
    return new Promise((resolve, reject) => {
      const req = request(
        {
          host: '127.0.0.1',
          port: server.address().port,
          agent: false,
          path,
          method,
          headers: { ...outgoing, ...headers },
          signal: AbortSignal.timeout(10_000),
        },
        (response) => {
          let text = '';
          response.setEncoding('utf8');
          response.on('data', (chunk) => {
            text += chunk;
          });
          response.on('error', reject);
          response.on('end', () => {
            try {
              assert.equal(response.statusCode, status, method + ' ' + path);
              const headers = response.headers;
              const result =
                text && headers['content-type']?.includes('application/json') ? JSON.parse(text) : text;
              if (status >= 400) {
                assert.equal(typeof result.error, 'string');
                assert.equal(result.trace, headers['x-request-id']);
              }
              resolve({ result, headers, cookie: headers['set-cookie']?.[0].split(';')[0] });
            } catch (error) {
              reject(error);
            }
          });
        },
      );
      req.on('error', reject);
      req.end(raw ?? JSON.stringify(body));
    });
  }
  const signup = (handle, invite = '') => send('/api/signup', { body: { handle, password, invite } });
  return { send, signup, db };
}

test('public assets revalidate without sending bytes and private responses never cache', async (t) => {
  const { send } = await start(t);
  for (const path of [
    '/',
    '/app.js',
    '/probability.js',
    '/projects.js',
    '/style.css',
    '/theme.js',
    '/orbit.svg',
    '/Question.ttf',
  ]) {
    const first = await send(path);
    assert.match(first.headers.etag, /^"[a-f0-9]{64}"$/);
    const headers = { 'If-None-Match': first.headers.etag };
    const hit = await send(path, { headers, status: 304 });
    assert.equal(hit.result, '');
    assert.equal(hit.headers.etag, first.headers.etag);
    const state = await send('/api/state', { headers });
    assert.equal(state.headers['cache-control'], 'no-store');
    assert.equal(state.headers.etag, undefined);
  }
});
test('health, public catalog, request guards, limits and error traces', async (t) => {
  const { send } = await start(t);
  const health = await send('/healthz');
  assert.deepEqual(health.result, {
    ok: true,
    lessons: catalog.length,
    paused: false,
    leanConfigured: false,
  });
  assert.equal(health.headers['x-content-type-options'], 'nosniff');
  assert.equal(health.headers['x-frame-options'], 'DENY');
  assert.match(health.headers['content-security-policy'], /frame-ancestors 'none'/);
  assert.equal((await send('/healthz', { method: 'HEAD' })).result, '');
  const page = await send('/');
  assert.match(page.headers['content-type'], /text\/html/);
  assert.match(page.result, /Lemmas/i);
  const { result, headers } = await send('/api/state');
  assert.equal(headers['cache-control'], 'no-store');
  assert.equal(result.user, null);
  assert.equal(result.lean, false);
  assert.equal(result.lessons.length, catalog.length);
  assert.ok(catalog.length >= 25);
  assert.equal(result.lessons[0].version, hash(first.statement));
  assert.deepEqual((await send('/api/lessons')).result.lessons, result.lessons);
  await send('/server.mjs', { status: 404 });
  await send('/api/not-found', { status: 404 });
  await send('/api/signup', { method: 'PUT', status: 405 });
  await send('/api/signup', { body: {}, origin: null, status: 403 });
  await send('/api/signup', { body: {}, origin: 'http://elsewhere.invalid', status: 403 });
  await send('/api/signup', { body: {}, headers: { 'Sec-Fetch-Site': 'cross-site' }, status: 403 });
  await send('/api/attempt', { raw: '{}', headers: { 'Content-Type': 'text/plain' }, status: 415 });
  await send('/api/attempt', { raw: '{', status: 400 });
  await send('/api/attempt', { raw: Buffer.from([0x7b, 0xff, 0x7d]), status: 400 });
  await send('/api/attempt', { body: [], status: 400 });
  await send('/api/attempt', { body: { note: 'a'.repeat(24576) }, status: 413 });
  await send('/api/attempt', { body: attempt({ lesson: 'unknown' }), status: 404 });
  await send('/api/attempt', { body: attempt({ proof: 'a'.repeat(4097) }), status: 400 });
  await send('/api/attempt', { body: attempt({ nonce: 'short' }), status: 400 });
  await send('/api/attempt', { body: attempt({ assistance: 'unspecified' }), status: 400 });
  await send('/api/key', { body: { action: 'issue' }, status: 401 });
  for (let i = 0; i < 12; i++) await send('/api/login', { body: {}, status: 400 });
  await send('/api/login', { body: {}, status: 429 });
});

test('anonymous practice is ephemeral, XP is awarded once, and exports are owner-only', async (t) => {
  const { send, signup, db } = await start(t, { verify: () => assert.fail('Lean disabled') });
  const body = attempt();
  const guest = (await send('/api/attempt', { body })).result;
  assert.equal(guest.result.ok, true);
  assert.equal(guest.replay.status, 'unavailable');
  assert.equal(guest.earned, 0);
  assert.equal(guest.id, undefined);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM attempts').get().n, 0);
  const { cookie, result: account } = await signup('Ada');
  const submit = (body, status = 200) => send('/api/attempt', { body, status, cookie });
  const failed = (await submit(attempt({ proof: 'sorry' }))).result;
  assert.equal(failed.result.ok, false);
  assert.equal(failed.earned, 0);
  await submit({ ...body, version: 'stale' }, 409);
  const original = (await submit(body)).result;
  assert.equal(original.earned, first.xp);
  assert.equal(original.replay.status, 'unavailable');
  const duplicate = (await submit(body)).result;
  assert.equal(duplicate.id, original.id);
  assert.equal(duplicate.earned, 0);
  assert.equal(duplicate.repeated, true);
  await submit({ ...body, assistance: 'guided' }, 409);
  await submit({ ...body, proof: 'sorry' }, 409);
  const retry = (await submit(attempt())).result;
  assert.notEqual(retry.id, original.id);
  assert.equal(retry.earned, 0);
  const own = (await send('/api/state', { cookie })).result;
  assert.equal(own.completed.length, 1);
  assert.equal(own.completed[0].attempt, original.id);
  assert.equal(own.history.length, 3);
  const path = '/api/bundle/' + original.id;
  const { result: bundle, headers } = await send(path, { cookie });
  assert.equal(headers['content-disposition'], 'attachment; filename="lemmas-' + original.id + '.json"');
  assert.equal(bundle.author, account.user.handle);
  assert.equal(bundle.target, first.statement);
  assert.equal(bundle.source, body.proof);
  assert.equal(bundle.digest, hash(body.proof));
  assert.equal(bundle.leanSha256, hash(leanSource(first.id, body.proof)));
  assert.equal(bundle.leanSha256, hash(bundle.lean));
  assert.equal(bundle.nonce, undefined);
  assert.equal(bundle.owner, undefined);
  assert.equal((await send('/api/bundle/' + failed.id, { cookie })).result.lean, null);
  await send(path, { status: 401 });
  const other = await signup('Grace');
  await send(path, { cookie: other.cookie, status: 404 });
  assert.deepEqual((await send('/api/state', { cookie: other.cookie })).result.history, []);
  const token = (await send('/api/key', { cookie, body: { action: 'issue' } })).result.key;
  await send(path, { token });
  const recovered = await send('/api/recover', {
    body: { handle: 'Ada', password: 'New example password 4!', recoveryCode: account.recoveryCode },
  });
  await send(path, { cookie, status: 401 });
  await send(path, { token, status: 401 });
  assert.equal((await send(path, { cookie: recovered.cookie })).result.id, original.id);
  assert.equal((await send('/api/state', { cookie: recovered.cookie })).result.tokenCreated, null);
});

test('agent keys only allow practice, force disclosure and immediately honor rotation/revocation', async (t) => {
  const { send, signup, db } = await start(t);
  const { cookie } = await signup('Sophie');
  const key = async (action) => (await send('/api/key', { cookie, body: { action } })).result.key;
  const token = await key('issue');
  assert.match(token, /^lm_[\w-]{43}$/);
  assert.equal(db.prepare('SELECT digest FROM api_keys').get().digest, hash(token));
  await send('/api/lessons', { token });
  await send('/api/lessons', { token, cookie, status: 401 });
  await send('/api/attempt', {
    token,
    body: attempt(),
    headers: { Origin: options.origin },
    status: 401,
  });
  await send('/api/attempt', { token: 'bad-key', body: attempt(), status: 401 });
  await send('/api/state', { token, status: 403 });
  await send('/api/review', { token, body: {}, status: 403 });
  await send('/api/key', { token, body: { action: 'issue' }, status: 403 });
  const { result } = await send('/api/attempt', { token, body: attempt() });
  const path = '/api/bundle/' + result.id;
  assert.equal((await send(path, { token })).result.assistance, 'agent');
  const second = await key('issue');
  assert.notEqual(second, token);
  await send(path, { token, status: 401 });
  await send(path, { token: second });
  await key('revoke');
  await send(path, { token: second, status: 401 });
  assert.equal((await send('/api/state', { cookie })).result.tokenCreated, null);
});

test('a failed Lean replay cannot grant XP, and simultaneous submissions coalesce', async (t) => {
  let verdict = { status: 'unavailable' };
  const { send, signup, db } = await start(t, {
    lean: true,
    verify: async () => {
      await yieldTick();
      return verdict;
    },
  });
  assert.equal((await send('/healthz')).result.leanConfigured, true);
  const { cookie } = await signup('Blaise');
  const body = attempt();
  const submit = (status) => send('/api/attempt', { body, cookie, status });
  await submit(503);
  const valid = {
    status: 'passed',
    version,
    axioms: [],
    sha256: hash(leanSource(first.id, body.proof)),
  };
  for (const mismatch of [
    { status: 'failed' },
    { sha256: hash('different proof') },
    { sha256: undefined },
    { version: '0.0.1' },
    { version: undefined },
    { axioms: undefined },
    { axioms: ['sorryAx'] },
    { axioms: ['propext', 'propext'] },
  ]) {
    verdict = { ...valid, ...mismatch };
    await submit(422);
  }
  assert.equal(db.prepare('SELECT COUNT(*) n FROM attempts').get().n, 0);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM completions').get().n, 0);
  verdict = valid;
  const [a, b] = await Promise.all([submit(200), submit(200)]);
  assert.equal(a.result.id, b.result.id);
  assert.equal(a.result.earned + b.result.earned, first.xp);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM attempts').get().n, 1);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM completions').get().n, 1);
  assert.deepEqual((await send('/api/bundle/' + a.result.id, { cookie })).result.replay, verdict);
});

test('community review, public profile, private dispute and withdrawal stay separate from practice', async (t) => {
  const adminInvite = randomUUID();
  const { send, signup } = await start(t, { adminInvite });
  const author = await signup('Hypatia');
  const steward = await signup('Editor', adminInvite);
  const cookie = author.cookie;
  const bio = 'I study number theory.';
  await send('/api/profile', { cookie, body: { bio } });
  await send('/api/hold', { cookie, body: { lesson: first.id } });
  const feed = async (cookie) => (await send('/api/community', { cookie })).result;
  assert.equal((await feed()).holds[0].handle, 'Hypatia');
  const draft = {
    kind: 'explanation',
    lesson: first.id,
    title: 'One more successor',
    body: 'Both expressions reduce to the same natural number.',
    source: 'My explanation',
    license: true,
    assistance: 'human',
  };
  const { id } = (await send('/api/contribute', { cookie, body: draft })).result;
  const path = '/api/publication/' + id;
  assert.equal((await feed()).holds.length, 0);
  assert.equal((await feed()).submissions.length, 0);
  assert.equal((await feed(steward.cookie)).submissions[0].status, 'pending');
  await send('/api/profile/hypatia', { status: 404 });
  await send(path, { status: 404 });
  const decision = {
    id,
    independent: true,
    decision: 'accept',
    reason: 'Correct, concise explanation.',
  };
  await send('/api/review', { cookie, body: decision, status: 403 });
  await send('/api/review', { cookie: steward.cookie, body: decision });
  await send('/api/review', { cookie: steward.cookie, body: decision, status: 409 });
  const publication = (await send(path)).result;
  const profile = (await send('/api/profile/hypatia')).result;
  assert.equal(publication.status, 'accepted');
  assert.equal(publication.body, draft.body);
  assert.equal(publication.targetHash, first.version);
  assert.equal(profile.bio, bio);
  assert.ok(profile.points > 0);
  assert.equal(profile.points, publication.points);
  assert.deepEqual((await send('/api/state', { cookie })).result.completed, []);
  const report = { id, reason: 'I would like to correct my attribution.' };
  const dispute = (await send('/api/dispute', { cookie, body: report })).result;
  assert.deepEqual((await feed()).disputes, []);
  assert.equal((await feed(steward.cookie)).disputes[0].reason, report.reason);
  await send('/api/resolve', {
    cookie: steward.cookie,
    body: {
      id: dispute.id,
      decision: 'withdraw',
      independent: true,
      reason: 'Removed at the author’s request.',
    },
  });
  const withdrawn = (await send(path)).result;
  assert.equal(withdrawn.status, 'withdrawn');
  assert.equal(withdrawn.points, 0);
  assert.equal(withdrawn.body, undefined);
  assert.deepEqual((await feed()).ranking, []);
  await send('/api/profile/Hypatia', { status: 404 });
});

test('proof attachments require an exact, owned, passing attempt and a separate review', async (t) => {
  const adminInvite = randomUUID();
  const { send, signup } = await start(t, { adminInvite });
  const { cookie } = await signup('Godel');
  const steward = await signup('Reviewer', adminInvite);
  const draft = {
    kind: 'explanation',
    lesson: first.id,
    title: 'Checking the sum',
    body: 'Compute the left hand side, then use reflexivity.',
    source: 'Own words',
    license: true,
    assistance: 'human',
  };
  const submit = (attempt, who, status) =>
    send('/api/contribute', { cookie: who, status, body: { ...draft, attempt } });
  const a = await send('/api/attempt', { cookie, body: attempt() });
  const b = await send('/api/attempt', { cookie, body: attempt({ proof: 'sorry' }) });
  await submit(a.result.id, steward.cookie, 404);
  await submit(b.result.id, cookie, 409);
  await send('/api/contribute', {
    cookie,
    body: { ...draft, lesson: catalog[1].id, attempt: a.result.id },
    status: 409,
  });
  const {
    result: { id },
  } = await submit(a.result.id, cookie, 200);
  await send('/api/publication/' + id, { status: 404 });
  await send('/api/review', {
    cookie: steward.cookie,
    body: { id, independent: true, decision: 'accept', reason: 'A useful original explanation.' },
  });
  const w = (await send('/api/community/' + first.id)).result.publications[0];
  assert.equal(w.proof.lean, leanSource(first.id, first.example));
  assert.equal(w.proof.proofSha256, hash(first.example));
  assert.equal(w.proof.replay.status, 'unavailable');
  assert.ok(!JSON.stringify(w).includes(a.result.id));
  assert.deepEqual((await send('/api/community/' + catalog[1].id)).result.publications, []);
});

test('pause blocks grading and contributions while keeping sign-in and records accessible', async (t) => {
  const { send, signup, db } = await start(t, { paused: true });
  assert.equal((await send('/healthz')).result.paused, true);
  const { cookie } = await signup('Emmy');
  assert.equal((await send('/api/state', { cookie })).result.paused, true);
  await send('/api/attempt', { cookie, body: attempt(), status: 503 });
  await send('/api/attempt', { body: attempt(), status: 503 });
  await send('/api/hold', { cookie, body: { lesson: first.id }, status: 503 });
  assert.equal(db.prepare('SELECT COUNT(*) n FROM attempts').get().n, 0);
});

test('production requires a canonical HTTPS origin and enforces host, cookies and invites', async (t) => {
  const origin = 'https://lemmas.example';
  const production = { ...options, production: true, origin };
  assert.throws(() => createApp({ ...production, origin: 'http://lemmas.example' }), /ORIGIN/);
  assert.throws(() => createApp({ ...production, origin: origin + '/' }), /ORIGIN/);
  assert.throws(() => createApp({ ...production, invite: 'short' }), /entropy/);
  const invite = randomUUID();
  const { send, signup } = await start(t, { ...production, invite });
  await send('/api/state', { headers: { Host: 'other.example' }, status: 421 });
  await send('/api/signup', { body: { handle: 'Marie', password }, status: 403 });
  const { headers, cookie } = await signup('Marie', invite);
  assert.match(headers['strict-transport-security'], /max-age=31536000/);
  assert.match(headers['set-cookie'][0], /^__Host-lemmas=.*HttpOnly.*SameSite=Lax.*Secure/);
  await send('/api/profile', {
    cookie,
    body: { bio: 'Changed' },
    origin: 'https://other.example',
    status: 403,
  });
  const state = (await send('/api/state', { cookie })).result;
  assert.equal(state.requiresInvite, true);
  assert.equal(state.user.bio, '');
});
