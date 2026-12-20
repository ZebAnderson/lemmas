// Reproduce a practice result locally with the reviewed version of the checker.
// No downloaded script is executed. The Lean source is reconstructed, not trusted.
import { readFileSync, statSync, writeFileSync } from 'node:fs';
import { strict as assert } from 'node:assert';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { catalog, hash } from '../lib/practice.mjs';
import { check, leanSource } from '../lib/proofs.mjs';
export function verifyRecord(record) {
  const privatePractice = record.format === 'lemmas-practice/1';
  const l = catalog.find((l) => l.id === record.lesson);
  assert(l, 'Missing or unknown lesson.');
  const a = privatePractice ? record : record.proof;
  assert(a, 'This publication has no proof attachment.');
  const body = privatePractice ? a.source : a.proofBody;
  const digest = privatePractice ? a.digest : a.proofSha256;
  const engine = privatePractice ? a.engine : a.ruleSet;
  assert.equal(l.engine, engine, 'Use the checker revision identified by the artifact.');
  assert.equal(privatePractice ? a.version : record.targetHash, l.version, 'Different target version.');
  assert.equal(privatePractice ? a.target : record.statement, l.statement, 'Different theorem.');
  assert.equal(typeof body, 'string');
  assert.equal(digest, hash(body), 'Proof bytes differ.');
  const result = check(l.id, body);
  assert.equal(result.ok, true, 'Practice proof did not pass.');
  if (privatePractice) assert.deepEqual(result, a.result, 'Unexpected checker result.');
  else assert.deepEqual(result.used, a.used, 'Rule list differs.');
  const src = leanSource(l.id, body);
  assert.equal(src, a.lean, 'Lean source differs from the reconstructed artifact.');
  assert.equal(hash(src), a.leanSha256, 'Lean source digest differs.');
  return src;
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [path, out] = process.argv.slice(2);
  if (!path || statSync(path).size > 250000)
    throw Error('Supply one Lemmas JSON artifact (maximum 250 KB).');
  const src = verifyRecord(JSON.parse(readFileSync(path, 'utf8')));
  if (out) writeFileSync(out, src, { flag: 'wx' });
  console.log('Practice check passed. Reconstructed Lean SHA-256', hash(src));
  console.log(
    'No Lean process was run. Identity, publication, and the original receipt need separate confirmation.',
  );
}
