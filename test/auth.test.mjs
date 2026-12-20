import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { createHash, randomBytes } from 'node:crypto';
import { createAuth } from '../lib/auth.mjs';

const credentials = { handle: 'Ada_L-01', password: 'Woven proof with λ, 132.' };
const replacement = 'Another unique phrase 447';

function setup(t, options = {}) {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  let service = createAuth(db, options);
  const read = (cookie) => service.user({ headers: { cookie } });
  async function post(endpoint, body = {}, cookie) {
    const headers = {};
    const result = await service.route(
      { method: 'POST', headers: { cookie } },
      {
        setHeader(name, value) {
          headers[name] = value;
        },
      },
      '/api/' + endpoint,
      body,
    );
    return { result, headers, cookie: headers['Set-Cookie']?.split(';')[0] };
  }
  return {
    read,
    post,
    db,
    service,
    restart: () => {
      service = createAuth(db, options);
    },
  };
}

test('member session is secure by default, hashed, persistent, revocable and expiring', async (t) => {
  const { post, read, db, restart } = setup(t);
  const { result, headers, cookie } = await post('signup', { ...credentials, role: 'steward' });
  assert.deepEqual(result.user, { id: 1, handle: credentials.handle, role: 'member', bio: '' });
  assert.match(result.recoveryCode, /^lemma-[A-Za-z0-9_-]{32}$/);
  assert.equal(headers['Cache-Control'], 'no-store');
  assert.match(cookie, /^__Host-lemmas=[A-Za-z0-9_-]{43}$/);
  for (const flag of ['Path=/', 'HttpOnly', 'SameSite=Lax', 'Secure', 'Max-Age=1209600']) {
    assert.ok(headers['Set-Cookie'].split('; ').includes(flag));
  }
  assert.deepEqual(
    db
      .prepare('PRAGMA table_info(users)')
      .all()
      .map((row) => row.name),
    ['id', 'handle', 'role', 'bio', 'created'],
  );
  const stored = db.prepare('SELECT salt,scrypt_v1,recovery_hash FROM auth_credentials').get();
  assert.equal(stored.salt.length, 16);
  assert.equal(stored.scrypt_v1.length, 32);
  assert.equal(stored.recovery_hash.length, 32);
  const { token_hash } = db.prepare('SELECT token_hash FROM auth_sessions').get();
  assert.notEqual(Buffer.from(token_hash).toString('base64url'), cookie.split('=')[1]);
  restart();
  assert.deepEqual(read('theme=light; ' + cookie + '; lang=en'), result.user);
  assert.equal(read(cookie + '; ' + cookie), null);
  assert.equal(read('x' + cookie), null);
  assert.equal(read(cookie + '1'), null);
  assert.equal(read(undefined), null);
  const next = await post('login', { ...credentials, handle: 'ada_l-01' }, cookie);
  assert.deepEqual(next.result, { user: result.user });
  assert.notEqual(next.cookie, cookie);
  assert.equal(read(cookie), null);
  const out = await post('logout', {}, next.cookie);
  assert.equal(read(next.cookie), null);
  assert.match(out.headers['Set-Cookie'], /Max-Age=0/);
  assert.deepEqual(out.result, { user: null });
  const another = await post('login', credentials);
  db.exec('UPDATE auth_sessions SET expires=0');
  assert.equal(read(another.cookie), null);
});

test('invitation gates, persistent single-use steward bootstrap and duplicate handles', async (t) => {
  const options = { adminInvite: 'steward-test-code', invite: 'member-test-code' };
  const { post, db, restart } = setup(t, options);
  await assert.rejects(post('signup', credentials), { status: 403 });
  await assert.rejects(post('signup', { ...credentials, invite: 'invalid' }), { status: 403 });
  const regular = await post('signup', { ...credentials, invite: options.invite });
  assert.equal(regular.result.user.role, 'member');
  await assert.rejects(
    post('signup', { ...credentials, handle: 'ADA_L-01', invite: options.adminInvite }),
    { status: 409 },
  );
  assert.equal(db.isTransaction, false);
  const admin = await post('signup', {
    ...credentials,
    handle: 'Operator',
    invite: options.adminInvite,
  });
  assert.equal(admin.result.user.role, 'steward');
  restart();
  await assert.rejects(
    post('signup', { ...credentials, handle: 'newadmin', invite: options.adminInvite }),
    { status: 403 },
  );
  assert.equal(db.prepare('SELECT COUNT(*) n FROM users').get().n, 2);
  assert.throws(() => createAuth(db, { invite: 'same', adminInvite: 'same' }), /differ/);
});

test('dashboard config contains only digests, which cannot be used as invites', async (t) => {
  const code = () => randomBytes(32).toString('hex');
  const hash = (value) => 'sha256:' + createHash('sha256').update(value).digest('hex');
  const owner = code(),
    member = code();
  const { post, db } = setup(t, { adminInvite: hash(owner), invite: hash(member) });
  for (const invite of [hash(owner), hash(member), hash(owner).slice(7), '']) {
    await assert.rejects(post('signup', { ...credentials, invite }), { status: 403 });
  }
  assert.equal((await post('signup', { ...credentials, invite: member })).result.user.role, 'member');
  assert.equal(
    (await post('signup', { ...credentials, handle: 'Owner', invite: owner })).result.user.role,
    'steward',
  );
  assert.throws(() => createAuth(db, { invite: owner, adminInvite: hash(owner) }), /differ/);
  assert.throws(() => createAuth(db, { invite: 'sha256:bad' }), /Invalid invitation/);
});

test('a shared bootstrap secret cannot create concurrent stewards', async (t) => {
  const { post, db } = setup(t, { adminInvite: 'admin-code' });
  const outcomes = await Promise.allSettled(
    ['one', 'two'].map((handle) => post('signup', { ...credentials, handle, invite: 'admin-code' })),
  );
  assert.equal(outcomes.filter((row) => row.status === 'fulfilled').length, 1);
  assert.equal(outcomes.find((row) => row.status === 'rejected').reason.status, 403);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM users WHERE role='steward'").get().n, 1);
});

test('a recovery code can be redeemed once and rotates all active credentials', async (t) => {
  const { post, read } = setup(t);
  const first = await post('signup', credentials);
  const second = await post('login', credentials);
  const recovery = { ...credentials, password: replacement, recoveryCode: first.result.recoveryCode };
  await assert.rejects(post('recover', { ...recovery, recoveryCode: 'lemma-' + 'x'.repeat(32) }), {
    status: 401,
  });
  const outcomes = await Promise.allSettled([post('recover', recovery), post('recover', recovery)]);
  assert.equal(outcomes.filter((row) => row.status === 'fulfilled').length, 1);
  assert.equal(outcomes.find((row) => row.status === 'rejected').reason.status, 401);
  const recovered = outcomes.find((row) => row.status === 'fulfilled').value;
  assert.notEqual(first.result.recoveryCode, recovered.result.recoveryCode);
  assert.equal(read(first.cookie), null);
  assert.equal(read(second.cookie), null);
  assert.deepEqual(read(recovered.cookie), first.result.user);
  await assert.rejects(post('recover', recovery), { status: 401 });
  await assert.rejects(post('login', credentials), {
    status: 401,
    message: 'Incorrect handle or password.',
  });
  await assert.rejects(post('login', { ...credentials, handle: 'unknown' }), {
    status: 401,
    message: 'Incorrect handle or password.',
  });
  assert.deepEqual(
    (await post('login', { ...credentials, password: replacement })).result.user,
    first.result.user,
  );
});

test('validation, profile authorization and unmatched paths', async (t) => {
  const { post, read, service } = setup(t, { secure: false });
  assert.equal((await post('other')).result, null);
  assert.equal(await service.route({ method: 'GET' }, {}, '/api/signup', {}), null);
  for (const handle of ['hi', 'foo bar', 'x'.repeat(25), '_start', 'a\u0000b', 'λtest', 123]) {
    await assert.rejects(post('signup', { ...credentials, handle }), { status: 400 });
  }
  for (const password of [
    '12345678901',
    ' '.repeat(12),
    '😀'.repeat(129),
    'x'.repeat(12) + '\ud800',
    [],
  ]) {
    await assert.rejects(post('signup', { ...credentials, password }), { status: 400 });
  }
  await assert.rejects(post('profile', { bio: 'hi' }), { status: 401 });
  const { headers, cookie } = await post('signup', credentials);
  assert.doesNotMatch(headers['Set-Cookie'], /Secure|__Host-/);
  for (const bio of [null, 'a'.repeat(281), 'a\u202eb', 'a\u0000b']) {
    await assert.rejects(post('profile', { bio }, cookie), { status: 400 });
  }
  const profile = await post('profile', { id: 77, role: 'steward', bio: '  Loves π  ' }, cookie);
  assert.deepEqual(profile.result.user, {
    id: 1,
    handle: credentials.handle,
    role: 'member',
    bio: 'Loves π',
  });
  assert.deepEqual(read(cookie), profile.result.user);
});
