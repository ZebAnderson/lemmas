import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const derive = promisify(scrypt);
const kdf = { N: 2 ** 15, r: 8, p: 3, maxmem: 48 * 1024 * 1024 };
const lifetime = 14 * 24 * 60 * 60;
const endpoints = new Set(['/api/signup', '/api/login', '/api/logout', '/api/recover', '/api/profile']);
const digest = (value) => createHash('sha256').update(value, 'utf8').digest();
function invitationDigest(value) {
  if (!value.startsWith('sha256:')) return digest(value);
  if (!/^sha256:[a-f0-9]{64}$/.test(value)) throw new Error('Invalid invitation digest.');
  return Buffer.from(value.slice(7), 'hex');
}
const newCode = () => 'lemma-' + randomBytes(24).toString('base64url');
const fail = (status, message) => {
  throw Object.assign(new Error(message), { status });
};
const invalidLogin = () => fail(401, 'Incorrect handle or password.');
const invalidRecovery = () => fail(401, 'Incorrect handle or recovery code.');

// Limit peak scrypt memory even when many valid-looking requests arrive together.
// The caller also rate limits requests and checks the Origin before dispatch.
let deriving = 0;
async function passwordHash(password, salt) {
  if (deriving >= 2) fail(503, 'Sign-in is busy. Try again in a moment.');
  deriving++;
  try {
    return await derive(password, salt, 32, kdf);
  } finally {
    deriving--;
  }
}

function credentials(body) {
  const handle = typeof body.handle === 'string' ? body.handle.trim() : '';
  if (!/^[A-Za-z0-9][A-Za-z0-9_-]{2,23}$/.test(handle)) {
    fail(400, 'Use 3–24 letters, numbers, underscores or hyphens. Start with a letter or number.');
  }
  const password = body.password;
  if (
    typeof password !== 'string' ||
    password.length > 256 ||
    !password.isWellFormed() ||
    [...password].length < 12 ||
    [...password].length > 128 ||
    !password.trim()
  ) {
    fail(400, 'Use a password of 12–128 characters.');
  }
  return { handle, password };
}

// No transaction spans an await. That keeps expensive work outside the write lock.
function atomic(db, action) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const value = action();
    db.exec('COMMIT');
    return value;
  } catch (error) {
    if (db.isTransaction) db.exec('ROLLBACK');
    throw error;
  }
}

export function createAuth(db, { secure = true, adminInvite = '', invite = '' } = {}) {
  for (const secret of [adminInvite, invite]) {
    if (
      typeof secret !== 'string' ||
      secret.trim() !== secret ||
      secret.length > 512 ||
      !secret.isWellFormed()
    ) {
      throw new Error('Invalid invitation configuration.');
    }
  }
  const stewardDigest = invitationDigest(adminInvite),
    memberDigest = invitationDigest(invite);
  if (adminInvite && timingSafeEqual(memberDigest, stewardDigest))
    throw new Error('The two invite secrets must differ.');
  const cookieName = secure ? '__Host-lemmas' : 'lemmas_dev';
  const dummySalt = randomBytes(16);
  const dummyHash = randomBytes(32);

  db.exec('PRAGMA foreign_keys = ON');
  atomic(db, () =>
    db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      handle TEXT COLLATE NOCASE NOT NULL UNIQUE,
      role TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('member','steward')),
      bio TEXT NOT NULL DEFAULT '',
      created INTEGER NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS auth_credentials (
      user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      salt BLOB NOT NULL CHECK(length(salt)=16),
      scrypt_v1 BLOB NOT NULL CHECK(length(scrypt_v1)=32),
      recovery_hash BLOB NOT NULL CHECK(length(recovery_hash)=32)
    ) STRICT;
    CREATE TABLE IF NOT EXISTS auth_sessions (
      token_hash BLOB PRIMARY KEY CHECK(length(token_hash)=32),
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      expires INTEGER NOT NULL
    ) STRICT;
    CREATE INDEX IF NOT EXISTS auth_by_user ON auth_sessions(user_id,expires);
    CREATE INDEX IF NOT EXISTS auth_by_expiry ON auth_sessions(expires);
    CREATE TABLE IF NOT EXISTS auth_bootstrap (
      singleton INTEGER PRIMARY KEY CHECK(singleton=1),
      claimed INTEGER NOT NULL
    ) STRICT;
    INSERT OR IGNORE INTO auth_bootstrap SELECT 1,created FROM users WHERE role='steward' LIMIT 1;
  `),
  );

  const byId = db.prepare('SELECT id,handle,role,bio FROM users WHERE id=?');
  const account = db.prepare(`SELECT u.id,c.salt,c.scrypt_v1,c.recovery_hash FROM users u
    JOIN auth_credentials c ON c.user_id=u.id WHERE u.handle=?`);
  const lookup = db.prepare(`SELECT u.id,u.handle,u.role,u.bio FROM users u
    JOIN auth_sessions s ON s.user_id=u.id WHERE s.token_hash=? AND s.expires>?`);
  const claimed = db.prepare('SELECT 1 FROM auth_bootstrap');
  const revoke = db.prepare('DELETE FROM auth_sessions WHERE token_hash=?');

  function cookieHash(req) {
    const cookies = req.headers?.cookie;
    if (typeof cookies !== 'string') return null;
    const prefix = cookieName + '=';
    const parts = cookies
      .split(';')
      .map((s) => s.trim())
      .filter((s) => s.startsWith(prefix));
    if (parts.length !== 1) return null;
    const value = parts[0].slice(prefix.length);
    return /^[A-Za-z0-9_-]{43}$/.test(value) ? digest(value) : null;
  }

  function user(req) {
    const hash = cookieHash(req);
    const row = hash && lookup.get(hash, Date.now());
    return row ? { ...row } : null;
  }

  function cookie(res, token) {
    res.setHeader(
      'Set-Cookie',
      cookieName +
        '=' +
        token +
        '; Path=/; HttpOnly; SameSite=Lax; Max-Age=' +
        (token ? lifetime : 0) +
        (secure ? '; Secure' : ''),
    );
  }

  function signIn(req, res, resolveUserId, recoveryCode) {
    const token = randomBytes(32).toString('base64url');
    const current = atomic(db, () => {
      const id = resolveUserId();
      const previous = cookieHash(req);
      if (previous) revoke.run(previous);
      const now = Date.now();
      db.prepare('DELETE FROM auth_sessions WHERE expires<=?').run(now);
      db.prepare(
        `DELETE FROM auth_sessions WHERE rowid IN (
        SELECT rowid FROM auth_sessions WHERE user_id=? ORDER BY expires DESC,rowid DESC LIMIT -1 OFFSET 7
      )`,
      ).run(id);
      db.prepare('INSERT INTO auth_sessions(token_hash,user_id,expires) VALUES (?,?,?)').run(
        digest(token),
        id,
        now + lifetime * 1000,
      );
      return { ...byId.get(id) };
    });
    cookie(res, token);
    return recoveryCode ? { user: current, recoveryCode } : { user: current };
  }

  async function route(req, res, path, body) {
    if (req.method !== 'POST' || !endpoints.has(path)) return null;
    res.setHeader('Cache-Control', 'no-store');
    if (path === '/api/logout') {
      const previous = cookieHash(req);
      if (previous) revoke.run(previous);
      cookie(res, '');
      return { user: null };
    }
    if (!body || typeof body !== 'object' || Array.isArray(body)) fail(400, 'Expected a JSON object.');
    if (path === '/api/profile') {
      const current = user(req);
      if (!current) fail(401, 'Sign in to edit your profile.');
      const bio = body.bio;
      if (
        typeof bio !== 'string' ||
        !bio.isWellFormed() ||
        bio.length > 560 ||
        [...bio].length > 280 ||
        /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/u.test(bio)
      ) {
        fail(400, 'Write a bio of up to 280 characters without control characters.');
      }
      db.prepare('UPDATE users SET bio=? WHERE id=?').run(bio.trim(), current.id);
      return { user: { ...byId.get(current.id) } };
    }

    const { handle, password } = credentials(body);
    if (path === '/api/signup') {
      const supplied = body.invite === undefined ? '' : body.invite;
      if (typeof supplied !== 'string' || !supplied.isWellFormed() || supplied.length > 512) {
        fail(400, 'Invalid invitation.');
      }
      const codeDigest = digest(supplied.trim());
      const steward = Boolean(adminInvite) && timingSafeEqual(codeDigest, stewardDigest);
      if (!steward && !timingSafeEqual(codeDigest, memberDigest))
        fail(403, 'A valid invitation is required.');
      const salt = randomBytes(16);
      const hash = await passwordHash(password, salt);
      const code = newCode();
      return signIn(
        req,
        res,
        () => {
          if (steward && claimed.get()) fail(403, 'The steward invitation has already been used.');
          const result = db
            .prepare(
              `INSERT INTO users(handle,role,created) VALUES (?,?,?)
          ON CONFLICT(handle) DO NOTHING`,
            )
            .run(handle, steward ? 'steward' : 'member', Date.now());
          if (!result.changes) fail(409, 'That handle is taken.');
          const id = result.lastInsertRowid;
          db.prepare(
            'INSERT INTO auth_credentials(user_id,salt,scrypt_v1,recovery_hash) VALUES (?,?,?,?)',
          ).run(id, salt, hash, digest(code));
          if (steward) db.prepare('INSERT INTO auth_bootstrap VALUES (1,?)').run(Date.now());
          return id;
        },
        code,
      );
    }

    const record = account.get(handle);
    if (path === '/api/login') {
      // Match unknown and incorrect logins in both response and KDF work.
      const hash = await passwordHash(password, record?.salt ?? dummySalt);
      if (!timingSafeEqual(hash, record?.scrypt_v1 ?? dummyHash) || !record) invalidLogin();
      return signIn(req, res, () => {
        // A concurrent password recovery must invalidate in-flight logins too.
        const latest = account.get(handle);
        if (latest?.id !== record.id || !timingSafeEqual(hash, latest.scrypt_v1)) invalidLogin();
        return record.id;
      });
    }

    const suppliedCode = typeof body.recoveryCode === 'string' ? body.recoveryCode.trim() : '';
    if (!/^lemma-[A-Za-z0-9_-]{32}$/.test(suppliedCode)) invalidRecovery();
    const suppliedHash = digest(suppliedCode);
    if (!timingSafeEqual(suppliedHash, record?.recovery_hash ?? dummyHash) || !record) invalidRecovery();
    const salt = randomBytes(16);
    const hash = await passwordHash(password, salt);
    const code = newCode();
    return signIn(
      req,
      res,
      () => {
        const result = db
          .prepare(
            `UPDATE auth_credentials SET salt=?,scrypt_v1=?,recovery_hash=?
        WHERE user_id=? AND recovery_hash=?`,
          )
          .run(salt, hash, digest(code), record.id, suppliedHash);
        if (!result.changes) invalidRecovery();
        db.prepare('DELETE FROM auth_sessions WHERE user_id=?').run(record.id);
        // The server installs the optional agent-key table after auth startup.
        // Revoke automation access in this same transaction, before issuing a new session.
        if (db.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='api_keys'").get()) {
          db.prepare('DELETE FROM api_keys WHERE owner=?').run(record.id);
        }
        return record.id;
      },
      code,
    );
  }
  return { user, route };
}
