/** Run from inside the app container or from a trusted client against https://your-domain. */
import { request as http } from 'node:http';
import { request as https } from 'node:https';
import { randomUUID } from 'node:crypto';
import assert from 'node:assert/strict';

const external = process.argv[2];
const origin = new URL(external || process.env.ORIGIN || 'http://127.0.0.1:31786');
const local = origin.protocol === 'http:' && ['127.0.0.1', 'localhost'].includes(origin.hostname);
assert.ok(local || origin.protocol === 'https:', 'Use an https origin or local development server');
const endpoint = external || local ? origin : new URL('http://127.0.0.1:' + (process.env.PORT || 3000));
function call(path, body, requestOrigin = origin.origin, expected = 200) {
  return new Promise((resolve, reject) => {
    const headers = { host: origin.host };
    if (body) Object.assign(headers, { Origin: requestOrigin, 'Content-Type': 'application/json' });
    const req = (endpoint.protocol === 'https:' ? https : http)(
      new URL(path, endpoint),
      {
        method: body ? 'POST' : 'GET',
        headers,
        signal: AbortSignal.timeout(45000),
      },
      (res) => {
        let text = '';
        res.setEncoding('utf8');
        res.on('error', reject);
        res.on('data', (chunk) => {
          text += chunk;
        });
        res.on('end', () => {
          try {
            assert.equal(res.statusCode, expected, path + ' HTTP ' + res.statusCode);
            resolve(path === '/' ? text : JSON.parse(text));
          } catch (error) {
            reject(error);
          }
        });
      },
    );
    req.on('error', reject);
    req.end(body && JSON.stringify(body));
  });
}
const status = await call('/healthz');
assert.ok(status.ok && status.lessons >= 25);
assert.match(await call('/'), /lemmas/i);
const board = await call('/api/state');
assert.equal(board.user, null);
assert.equal(board.lessons.length, status.lessons);
const first = board.lessons.find((l) => l.id === 'one-plus-one');
assert.ok(first?.version);
const attempt = (proof) => ({
  lesson: first.id,
  version: first.version,
  nonce: randomUUID(),
  proof,
  assistance: 'guided',
});
await call('/api/attempt', attempt('rfl'), 'https://invalid.example', 403);
if (status.paused) {
  await call('/api/attempt', attempt('rfl'), origin.origin, 503);
} else {
  const pass = await call('/api/attempt', attempt('rfl'));
  assert.equal(pass.result.ok, true);
  assert.equal(pass.earned, 0);
  if (status.leanConfigured) assert.equal(pass.replay.status, 'passed');
  const fail = await call('/api/attempt', attempt('sorry'));
  assert.equal(fail.result.ok, false);
}
console.log('Guest checks passed for', origin.host, JSON.stringify(status));
