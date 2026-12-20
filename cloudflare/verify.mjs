import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { Miniflare } from 'miniflare';
import { replayInContainer, idleMs } from './compiler.mjs';
import { catalog, hash } from '../lib/practice.mjs';
import { version } from '../lib/lean.mjs';
import { leanSource } from '../lib/proofs.mjs';
import { verifyReceipt } from '../lib/receipts.mjs';

const config = JSON.parse(readFileSync('wrangler.jsonc', 'utf8'));
const origin = 'https://atlas.example.org';
const invite = randomUUID(),
  admin = randomUUID(),
  password = randomUUID();
const dir = mkdtempSync(join(tmpdir(), 'lemmas-edge-'));
const real = process.argv.includes('--real');
let calls = 0,
  mode = 'pass';
function runtime() {
  const contents =
    readFileSync('../dist/cloudflare/worker.js', 'utf8') +
    '\nexport class Mock extends DurableObject {fetch(req){return this.env.REPLAY.fetch(req)}}';
  const sqlite = { type: 'durable-object', storage: 'sqlite' };
  const binding = (exportName) => ({ type: 'durable-object', worker: 'lemmas', exportName });
  return new Miniflare({
    cf: false,
    resourcePersistencePath: dir,
    workers: [
      {
        config: {
          name: 'lemmas',
          compatibilityDate: config.compatibility_date,
          compatibilityFlags: config.compatibility_flags,
          manifest: {
            mainModule: 'worker.mjs',
            modulesRoot: process.cwd(),
            modules: { 'worker.mjs': { type: 'esm', contents } },
          },
          exports: { Atlas: sqlite, Mock: sqlite },
          env: {
            ATLAS: binding('Atlas'),
            COMPILER: binding('Mock'),
            ORIGIN: { type: 'text', value: origin },
            INVITE: { type: 'text', value: 'sha256:' + hash(invite) },
            ADMIN_INVITE: { type: 'text', value: 'sha256:' + hash(admin) },
            REPLAY: { type: 'fetcher', handler: replay },
          },
        },
      },
    ],
  });
}
async function replay(req) {
  calls++;
  assert.equal(req.headers.get('cookie'), null);
  assert.equal(req.headers.get('authorization'), null);
  const input = await req.json();
  assert.deepEqual(Object.keys(input).sort(), ['body', 'id']);
  if (mode === 'offline') return new Response(null, { status: 503 });
  if (real && mode === 'pass') {
    const container = {
      running: false,
      images: { lean: 'image' },
      start(options) {
        assert.equal(options.instance, 'basic');
        assert.equal(options.enableInternet, false);
        assert.equal(options.image, this.images.lean);
        this.running = true;
      },
      setInactivityTimeout(ms) {
        assert.equal(ms, idleMs);
      },
      getTcpPort(port) {
        assert.equal(port, 8080);
        return { fetch: (_url, init) => fetch('http://127.0.0.1:18080/replay', init) };
      },
    };
    return replayInContainer(
      container,
      new Request(req.url, { method: 'POST', body: JSON.stringify(input) }),
    );
  }
  const digest = hash(leanSource(input.id, input.body));
  return Response.json({
    version,
    status: 'passed',
    sha256: mode === 'pass' ? digest : 'wrong',
    axioms: [],
  });
}

let mf;
async function api(path, body, cookie, expected = 200, headers = {}) {
  const res = await mf.dispatchFetch(origin + path, {
    method: body ? 'POST' : 'GET',
    headers: {
      ...(headers.Authorization ? {} : { origin }),
      'Content-Type': 'application/json',
      ...(cookie ? { Cookie: cookie } : {}),
      ...headers,
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const raw = await res.text();
  assert.equal(res.status, expected, path + ' ' + (res.status === expected ? '' : raw.slice(0, 380)));
  const token = res.headers.get('set-cookie');
  if (token) assert.match(token, /^__Host-lemmas=.*HttpOnly; SameSite=Lax;.*Secure/);
  assert.equal(res.headers.get('cache-control'), 'no-store');
  return { ...JSON.parse(raw), session: token?.split(';')[0] };
}
try {
  mf = runtime();
  const health = await api('/healthz');
  assert.equal(health.leanConfigured, true);
  assert.equal(health.lessons, 32);
  assert.equal((await mf.dispatchFetch(origin + '/replay')).status, 404);
  const signup = (handle, code, status) =>
    api('/api/signup', { handle, invite: code, password }, null, status);
  const author = await signup('ProofAuthor', invite);
  const reviewer = await signup('Reviewer', admin);
  assert.equal(reviewer.user.role, 'steward');
  await signup('ProofAuthor', invite, 409);
  await signup('OtherSteward', admin, 403);
  const { lessons } = await api('/api/state', null, author.session);
  assert.deepEqual(
    lessons.map((l) => l.engine),
    catalog.map((l) => l.engine),
  );
  await api('/api/profile', { bio: 'No' }, author.session, 403, {
    Origin: 'https://elsewhere.example.org',
  });
  await api('/api/profile', { bio: 'x'.repeat(25000) }, author.session, 413);
  assert.equal(calls, 0);
  const submit = (l) => ({
    lesson: l.id,
    proof: l.example,
    version: l.version,
    assistance: 'guided',
    nonce: randomUUID(),
  });
  const attempt = (data, status) => api('/api/attempt', data, author.session, status);
  const first = submit(lessons[0]);
  for (mode of ['offline', 'mismatch']) await attempt(first, 503);
  assert.equal((await api('/api/state', null, author.session)).completed.length, 0);
  mode = 'pass';
  let xp = 0,
    last;
  for (const lesson of lessons) {
    const work = submit(lesson);
    const result = await attempt(work);
    assert.equal(result.earned, lesson.xp);
    xp += result.earned;
    const bundle = await api('/api/bundle/' + result.id, null, author.session);
    assert.equal(bundle.replay.status, 'passed');
    assert.equal(bundle.replay.sha256, hash(bundle.lean));
    last = { lesson, id: result.id, work };
  }
  assert.equal(xp, 755);
  assert.equal((await attempt(last.work)).earned, 0);
  assert.equal((await attempt(submit(last.lesson))).earned, 0);
  assert.equal(calls, 34);
  const { id } = await api(
    '/api/contribute',
    {
      kind: 'explanation',
      lesson: last.lesson.id,
      attempt: last.id,
      title: 'Test explanation',
      body: 'Check why this common factor divides the sum of both terms.',
      license: true,
      assistance: 'human',
      source: 'Lemmas lesson',
    },
    author.session,
  );
  await api(
    '/api/review',
    { id, decision: 'accept', independent: true, reason: 'Checked the published proof.' },
    reviewer.session,
  );
  const receipt = await api('/api/receipt/' + id);
  const checkpoint = await api('/api/checkpoint/' + receipt.day);
  assert.equal(verifyReceipt(receipt, checkpoint.root), checkpoint.root);
  const key = (await api('/api/key', { action: 'issue' }, author.session)).key;
  await api('/api/community', null, null, 403, { Authorization: 'Bearer ' + key });
  const atlas = await mf.getDurableObjectNamespace('ATLAS');
  await atlas.get(atlas.idFromName('atlas-v1')).maintain();
  // Force a fresh isolate with only durable state surviving.
  await mf.dispose();
  mf = runtime();
  assert.equal((await api('/api/state', null, author.session)).completed.length, 32);
  assert.equal((await attempt(submit(lessons[0]))).earned, 0);
  assert.equal(calls, 34);
  await api('/api/bundle/' + last.id, null, null, 200, { Authorization: 'Bearer ' + key });
  const handle = 'ProofAuthor';
  await api('/api/login', { handle, password });
  await api('/api/recover', { handle, password: randomUUID(), recoveryCode: author.recoveryCode });
  assert.equal((await api('/api/state', null, author.session)).user, null);
  await api('/api/bundle/' + last.id, null, null, 401, { Authorization: 'Bearer ' + key });
  console.log(
    'Edge acceptance passed: 32 lessons, 755 XP, replay failure, cache, review, receipt, restart, recovery, and revocation. Compiler: ' +
      (real ? 'Lean container' : 'test double'),
  );
} finally {
  await mf?.dispose();
  rmSync(dir, { recursive: true, force: true });
}
