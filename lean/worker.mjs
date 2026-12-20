// The app uses a Unix socket or the private Cloudflare Container binding.
import { createServer } from 'node:http';
import { chmodSync, lstatSync, unlinkSync } from 'node:fs';
import { lessons } from '../lib/proofs.mjs';
import { replay, validRequest } from '../lib/lean.mjs';
import { runOne, verifyVersion } from './runner.mjs';

const socket = '/run/lemmas-lean/replay.sock';
const mode = process.argv[2];

function reply(res, code, payload) {
  res.writeHead(code, { 'Content-Type': 'application/json', Connection: 'close' });
  res.end(JSON.stringify(payload));
}

let busy = false;
async function handler(req, res) {
  const length = Number(req.headers['content-length']);
  if (
    req.method !== 'POST' ||
    req.url !== '/replay' ||
    req.headers['content-type'] !== 'application/json' ||
    !Number.isSafeInteger(length) ||
    length < 1 ||
    length > 50_000
  ) {
    return reply(res, 400, {});
  }
  if (busy) return reply(res, 503, {});
  let input;
  try {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    input = JSON.parse(Buffer.concat(chunks).toString());
    if (!validRequest(input?.id, input?.body) || Object.keys(input).length !== 2) {
      return reply(res, 400, {});
    }
  } catch {
    return reply(res, 400, {});
  }
  if (busy) return reply(res, 503, {});
  busy = true;
  try {
    reply(res, 200, await runOne(input.id, input.body));
  } catch {
    reply(res, 503, {});
  } finally {
    busy = false;
  }
}

async function start() {
  await verifyVersion();
  const container = mode === '--container';
  const previous = !container && lstatSync(socket, { throwIfNoEntry: false });
  if (previous) {
    if (!previous.isSocket()) throw new Error('Invalid socket path');
    unlinkSync(socket);
  }
  process.umask(0o077);
  const server = createServer(
    {
      requestTimeout: 4000,
      headersTimeout: 3000,
      connectionsCheckingInterval: 1000,
      keepAliveTimeout: 1,
      maxHeaderSize: container ? 8192 : 2048,
    },
    handler,
  );
  server.maxConnections = 8;
  server.maxRequestsPerSocket = 1;
  server.on('clientError', (_, conn) => conn.destroy());
  if (container) return server.listen(8080, '0.0.0.0');
  server.listen(socket, () =>
    chmodSync(socket, process.env.LEMMAS_SHARED_SOCKET === '1' ? 0o660 : 0o600),
  );
}

if (mode === '--audit' || mode === '--audit-service') {
  await verifyVersion();
  if (mode === '--audit-service') process.env.LEAN_SOCKET = socket;
  let failed = 0;
  for (const { id, example } of lessons) {
    const result = mode === '--audit' ? await runOne(id, example, true) : await replay(id, example);
    console.log(id, result.status, result.sha256 ?? result.reason);
    if (result.status !== 'passed') failed++;
  }
  if (failed || lessons.length === 0) throw new Error('Lean replay gate did not pass');
  console.log(lessons.length + ' examples accepted by Lean');
} else if (mode === undefined || mode === '--container') {
  await start();
} else throw new Error('Unknown worker mode');
