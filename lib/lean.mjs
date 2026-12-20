// Optional second check. The app transmits only an exercise ID and the bounded
// practice language. The worker independently derives the target and Lean file.
import { request } from 'node:http';
import { createHash } from 'node:crypto';
import { leanSource } from './proofs.mjs';

export const version = '4.36.0';
export const sha = (source) => createHash('sha256').update(source).digest('hex');
export const allowedAxioms = Object.freeze(['propext', 'Classical.choice', 'Quot.sound']);
export const validAxioms = (xs) =>
  Array.isArray(xs) &&
  xs.length <= allowedAxioms.length &&
  xs.every((x) => allowedAxioms.includes(x)) &&
  new Set(xs).size === xs.length;
export const validRequest = (id, body) =>
  typeof id === 'string' &&
  /^[a-z0-9-]{1,80}$/.test(id) &&
  typeof body === 'string' &&
  Buffer.byteLength(body) <= 8192;
const missing = (reason) => ({ status: 'unavailable', reason, version });

function askWorker(socketPath, json) {
  return new Promise((resolve, reject) => {
    const req = request(
      {
        socketPath,
        path: '/replay',
        method: 'POST',
        agent: false,
        headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(json) },
        signal: AbortSignal.timeout(12_000),
      },
      (res) => {
        res.on('error', reject);
        if (res.statusCode !== 200 || res.headers['content-type'] !== 'application/json') {
          res.destroy();
          reject(new Error('Worker unavailable'));
          return;
        }
        let raw = '';
        res.setEncoding('utf8');
        res.on('data', (chunk) => {
          raw += chunk;
          if (raw.length > 2048) res.destroy(new Error('Oversized receipt'));
        });
        res.on('end', () => {
          try {
            resolve(JSON.parse(raw));
          } catch (error) {
            reject(error);
          }
        });
      },
    );
    req.on('error', reject);
    req.end(json);
  });
}

export async function replay(id, body) {
  const path = process.env.LEAN_SOCKET;
  if (!path) return missing('disabled');
  if (!validRequest(id, body)) return { status: 'failed', reason: 'input', version };
  let sha256;
  try {
    sha256 = sha(leanSource(id, body));
  } catch {
    return { status: 'failed', reason: 'input', version };
  }
  try {
    const receipt = await askWorker(path, JSON.stringify({ id, body }));
    if (receipt?.version !== version || receipt.sha256 !== sha256) return missing('mismatch');
    if (receipt.status === 'failed') return { status: 'failed', reason: 'rejected', version, sha256 };
    if (receipt.status !== 'passed' || !validAxioms(receipt.axioms)) return missing('invalid-receipt');
    return { status: 'passed', version, sha256, axioms: receipt.axioms };
  } catch {
    return missing('offline-or-busy');
  }
}
