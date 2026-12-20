import { isIP } from 'node:net';
import { randomBytes, randomUUID } from 'node:crypto';
import { createAuth } from './auth.mjs';
import { createCommunity } from './community.mjs';
import { createPractice, catalog, hash, workedProof } from './practice.mjs';
import { lessons, check } from './proofs.mjs';

const failure = (status, message) => {
  throw Object.assign(new Error(message), { status });
};
const reply = (res, data, status = 200) => {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(data));
};
async function readBody(req) {
  if (req.headers['content-type']?.split(';')[0].trim().toLowerCase() !== 'application/json')
    failure(415, 'Send JSON.');
  const parts = [];
  let size = 0;
  for await (const part of req) {
    size += part.length;
    if (size > 24576) failure(413, 'This request is too large.');
    parts.push(part);
  }
  try {
    const body = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(parts)));
    if (body && typeof body === 'object' && !Array.isArray(body)) return body;
  } catch {}
  failure(400, 'Expected a JSON object.');
}
export function createApi(opts) {
  const { db, assets = new Map(), trustProxy = false } = opts;
  const production = opts.production ?? process.env.NODE_ENV === 'production';
  const origin = opts.origin || process.env.ORIGIN || '';
  if (production && (!/^https:\/\//.test(origin) || new URL(origin).origin !== origin))
    throw Error('Set ORIGIN to the exact public https origin with no trailing slash.');
  const invite = opts.invite ?? process.env.INVITE ?? '';
  const adminInvite = opts.adminInvite ?? process.env.ADMIN_INVITE ?? '';
  if (production && [invite, adminInvite].some((v) => v && v.length < 32))
    throw Error('Use high entropy invite codes.');
  if (
    !lessons.length ||
    new Set(lessons.map((l) => l.id)).size !== lessons.length ||
    lessons.some((l) => !check(l.id, l.example).ok)
  )
    throw Error('Curriculum self-test failed');
  const paused = opts.paused ?? process.env.PAUSED === '1';
  const lean = opts.lean ?? Boolean(process.env.LEAN_SOCKET);
  const auth = createAuth(db, { secure: production, invite, adminInvite });
  const practice = createPractice(db, { paused, lean, verify: opts.verify });
  const community = createCommunity(db, catalog, practice.bundle, {
    lean,
    sponsorship: opts.sponsorship ?? false,
  });
  db.exec(
    `CREATE TABLE IF NOT EXISTS api_keys(owner INTEGER PRIMARY KEY REFERENCES users(id), digest TEXT UNIQUE NOT NULL, created INTEGER NOT NULL) STRICT;`,
  );
  function clean() {
    db.prepare('DELETE FROM auth_sessions WHERE expires<=?').run(Date.now());
    db.prepare("DELETE FROM attempts WHERE created<? AND json_extract(result,'$.ok')=0").run(
      Date.now() - 90 * 86400000,
    );
  }
  const rates = new Map();
  function throttle(key, max, period = 60000) {
    const now = Date.now();
    let bucket = rates.get(key);
    if (!bucket || bucket.until <= now) {
      if (rates.size >= 10000) {
        for (const [k, b] of rates) if (b.until <= now) rates.delete(k);
        if (rates.size >= 10000) failure(429, 'Server busy. Try again shortly.');
      }
      bucket = { count: 0, until: now + period };
      rates.set(key, bucket);
    }
    if (++bucket.count > max) failure(429, 'Too many requests. Please try again in a minute.');
  }
  async function handle(req, res) {
    const trace = randomUUID();
    res.setHeader('X-Request-ID', trace);
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=()');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'none'; img-src 'self'; font-src 'self'; style-src 'self'; script-src 'self'; connect-src 'self'; frame-ancestors 'none'; form-action 'self'; base-uri 'none'; object-src 'none'",
    );
    if (production) res.setHeader('Strict-Transport-Security', 'max-age=31536000');
    try {
      if (!req.url.startsWith('/') || req.url.startsWith('//')) failure(400, 'Invalid request.');
      const path = new URL(req.url, 'http://localhost').pathname;
      const method = req.method,
        read = method === 'GET' || method === 'HEAD';
      if (read && path === '/healthz') {
        db.prepare('SELECT 1 FROM users LIMIT 1').get();
        return reply(res, { ok: true, lessons: catalog.length, paused, leanConfigured: lean });
      }
      const expected = origin || 'http://' + req.headers.host;
      if (
        (production && req.headers.host !== new URL(expected).host) ||
        (!production && !origin && !/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(req.headers.host))
      )
        failure(421, 'Unknown host.');
      const real = req.headers['x-real-ip'];
      const ip = trustProxy && typeof real === 'string' && isIP(real) ? real : req.socket.remoteAddress;
      throttle('all:' + ip, 400);
      if (read && assets.has(path)) {
        const { bytes, type, etag } = assets.get(path);
        res.setHeader('Cache-Control', 'public, no-cache');
        res.setHeader('ETag', etag);
        if (req.headers['if-none-match'] === etag) {
          res.writeHead(304);
          return res.end();
        }
        res.writeHead(200, { 'Content-Type': type, 'Content-Length': bytes.length });
        return res.end(method === 'HEAD' ? undefined : bytes);
      }
      if (!path.startsWith('/api/')) failure(404, 'Page not found.');
      const agent = Boolean(req.headers.authorization);
      let user;
      if (agent) {
        if (
          req.headers.cookie ||
          req.headers.origin ||
          !/^Bearer lm_[\w-]{43}$/.test(req.headers.authorization)
        )
          failure(401, 'Use an agent key without browser credentials.');
        if (path !== '/api/attempt' && !path.startsWith('/api/bundle/') && path !== '/api/lessons')
          failure(403, 'This key is for practice only.');
        user = db
          .prepare('SELECT u.id,u.handle FROM users u JOIN api_keys k ON u.id=k.owner WHERE k.digest=?')
          .get(hash(req.headers.authorization.slice(7)));
        if (!user) failure(401, 'Invalid key.');
        throttle('agent:' + user.id, 30);
      } else user = auth.user(req);
      if (read) {
        if (path === '/api/state') {
          const token = user && db.prepare('SELECT created FROM api_keys WHERE owner=?').get(user.id);
          return reply(res, {
            user,
            requiresInvite: !!invite,
            paused,
            lean,
            tokenCreated: token?.created || null,
            lessons: catalog,
            ...practice.progress(user),
          });
        }
        if (path === '/api/lessons') return reply(res, { lessons: catalog });
        if (/^\/api\/example\/[a-z0-9-]{1,80}$/.test(path)) {
          const item = workedProof(path.split('/').pop());
          if (!item) failure(404, 'No such lesson.');
          res.setHeader('Content-Disposition', 'attachment; filename="lemmas-' + item.lesson + '.json"');
          return reply(res, item);
        }
        if (/^\/api\/receipt\/\d{1,12}$/.test(path)) {
          const id = Number(path.split('/').pop());
          const receipt = community.receipt(id);
          res.setHeader('Content-Disposition', 'attachment; filename="lemmas-receipt-' + id + '.json"');
          return reply(res, receipt);
        }
        if (/^\/api\/checkpoint\/\d{4}-\d{2}-\d{2}$/.test(path))
          return reply(res, community.checkpoint(path.split('/').pop()));
        if (path === '/api/library')
          return reply(res, {
            items: community.search(new URL(req.url, 'http://localhost').searchParams.get('q')),
          });
        if (/^\/api\/routes\/[a-z0-9-]{1,80}$/.test(path))
          return reply(res, { items: community.routesFor(path.split('/').pop()) });
        if (path === '/api/community') return reply(res, community.feed(user));
        if (/^\/api\/community\/[a-z0-9-]{1,80}$/.test(path))
          return reply(res, community.feed(user, path.split('/').pop()));
        if (/^\/api\/profile\/[\w-]{3,24}$/.test(path))
          return reply(res, community.profile(path.split('/').pop()));
        if (/^\/api\/publication\/\d{1,12}$/.test(path))
          return reply(res, community.publication(Number(path.split('/').pop())));
        if (/^\/api\/bundle\/[a-f0-9-]{36}$/.test(path)) {
          const id = path.split('/').pop(),
            bundle = practice.bundle(user, id);
          res.setHeader('Content-Disposition', 'attachment; filename="lemmas-' + id + '.json"');
          return reply(res, bundle);
        }
        failure(404, 'Not found.');
      }
      if (method !== 'POST') failure(405, 'Use POST.');
      if (
        !agent &&
        (req.headers.origin !== expected ||
          (req.headers['sec-fetch-site'] && req.headers['sec-fetch-site'] !== 'same-origin'))
      )
        failure(403, 'Please reload Lemmas and try again.');
      throttle('post:' + ip, 90);
      const body = await readBody(req);
      if (['/api/login', '/api/signup', '/api/recover'].includes(path)) {
        throttle('auth:' + ip, 12);
        if (path === '/api/signup') throttle('signup:' + ip, 8, 3600000);
      }
      const result = await auth.route(req, res, path, body);
      if (result) return reply(res, result);
      if (path === '/api/attempt') {
        throttle('proof:' + ip, user ? 48 : 24);
        if (agent) body.assistance = 'agent';
        return reply(res, await practice.submit(user, body));
      }
      if (!user) failure(401, 'Please sign in first.');
      if (path === '/api/key') {
        if (body.action === 'revoke') {
          db.prepare('DELETE FROM api_keys WHERE owner=?').run(user.id);
          return reply(res, { ok: true });
        }
        if (body.action !== 'issue') failure(400, 'Unknown key action.');
        const key = 'lm_' + randomBytes(32).toString('base64url');
        db.prepare('INSERT OR REPLACE INTO api_keys VALUES (?,?,?)').run(user.id, hash(key), Date.now());
        return reply(res, { key });
      }
      if (paused) failure(503, 'Contribution changes are temporarily paused.');
      throttle('community:' + user.id, user.role === 'steward' ? 60 : 15);
      const out = community.route(user, path, body);
      if (!out) failure(404, 'Not found.');
      reply(res, out);
    } catch (e) {
      const safe = Number.isInteger(e.status) && e.status >= 400 && e.status < 600;
      if (!safe)
        console.error(JSON.stringify({ trace, event: 'request_failed', code: e.code || e.name }));
      if (!res.headersSent)
        reply(
          res,
          { error: safe ? e.message : 'Something went wrong. Please try again.', trace },
          safe ? e.status : 500,
        );
      else res.end();
    }
  }
  return { handle, clean };
}
