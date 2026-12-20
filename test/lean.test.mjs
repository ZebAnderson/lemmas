import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { lessons, leanSource } from '../lib/proofs.mjs';
import { replay, sha, version } from '../lib/lean.mjs';
import { prepare, parseAxioms } from '../lean/runner.mjs';

test('compiler supplies exactly the frozen declarations for all Lean replays', () => {
  const pin = readFileSync(new URL('../lean/lean-toolchain', import.meta.url), 'utf8').trim();
  assert.equal(pin, 'leanprover/lean4:v' + version);
  assert.ok(lessons.length >= 25);
  for (const { id, example, statement } of lessons) {
    const { theorem, source } = prepare(id, example);
    assert.equal(source, leanSource(id, example));
    assert.equal(theorem, 'Lemmas.' + id.replaceAll('-', '_'));
    assert.ok(statement.startsWith('theorem ' + theorem.slice(7) + ' '));
    assert.ok(source.includes('\n' + statement + '\n  exact '));
    assert.equal(source.split('theorem ').length, 2);
  }
  for (const body of [
    'sorry',
    'admit',
    'rfl\n#print axioms bad',
    'rfl\nimport Lean',
    'rfl\nend Lemmas',
    'z'.repeat(9000),
    4,
    null,
  ]) {
    assert.throws(() => prepare('one-plus-one', body));
  }
  assert.throws(() => prepare('no-such-lesson', 'rfl'));
});

test('axiom audit is bound to the target and rejects ambiguous output', () => {
  const name = 'Lemmas.test';
  const read = (x) => parseAxioms(name, x);
  assert.deepEqual(read("'Lemmas.test' does not depend on any axioms\n"), []);
  assert.deepEqual(read("'Lemmas.test' depends on axioms: [propext,\n Quot.sound, Classical.choice]"), [
    'propext',
    'Quot.sound',
    'Classical.choice',
  ]);
  for (const output of [
    '',
    "'Lemmas.another' does not depend on any axioms",
    "'Lemmas.test' depends on axioms: [sorryAx]",
    "'Lemmas.test' depends on axioms: [Quot.sound, Quot.sound]",
    "warning: something\n'Lemmas.test' does not depend on any axioms",
  ]) {
    assert.equal(read(output), null);
  }
});

test('offline mode cannot manufacture a successful Lean receipt', async (t) => {
  const before = process.env.LEAN_SOCKET;
  t.after(() => {
    if (before === undefined) delete process.env.LEAN_SOCKET;
    else process.env.LEAN_SOCKET = before;
  });
  delete process.env.LEAN_SOCKET;
  assert.equal((await replay('one-plus-one', 'rfl')).status, 'unavailable');
  process.env.LEAN_SOCKET = join(tmpdir(), randomUUID() + '.sock');
  assert.equal((await replay('one-plus-one', 'rfl')).status, 'unavailable');
  assert.equal((await replay('one-plus-one', 'sorry')).status, 'failed');
});

test('socket protocol accepts matching receipts only (fixture, no Lean executable)', async (t) => {
  const path =
    process.platform === 'win32'
      ? '\\\\.\\pipe\\' + randomUUID()
      : join(tmpdir(), randomUUID() + '.sock');
  const before = process.env.LEAN_SOCKET;
  const id = 'one-plus-one',
    body = 'rfl';
  const pass = { version, status: 'passed', axioms: [], sha256: sha(leanSource(id, body)) };
  let fixture = pass;
  const server = createServer(async (req, res) => {
    let data = '';
    for await (const chunk of req) data += chunk;
    assert.equal(req.url, '/replay');
    assert.equal(req.method, 'POST');
    assert.deepEqual(JSON.parse(data), { id, body });
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(fixture));
  });
  server.listen(path);
  await once(server, 'listening');
  process.env.LEAN_SOCKET = path;
  t.after(() => {
    if (before === undefined) delete process.env.LEAN_SOCKET;
    else process.env.LEAN_SOCKET = before;
    server.close();
  });
  assert.deepEqual(await replay(id, body), pass);
  for (const drift of [
    { sha256: 'wrong' },
    { version: 'latest' },
    { axioms: ['sorryAx'] },
    { axioms: null },
    { status: 'unknown' },
    { extra: 'a'.repeat(3000) },
  ]) {
    fixture = { ...pass, ...drift };
    assert.equal((await replay(id, body)).status, 'unavailable');
  }
  fixture = { ...pass, status: 'failed' };
  assert.equal((await replay(id, body)).status, 'failed');
});
