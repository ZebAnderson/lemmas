import test from 'node:test';
import { strict as assert } from 'node:assert';
import { DatabaseSync } from 'node:sqlite';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { mkdtempSync, rmSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { createApp } from '../server.mjs';
import { catalog, createPractice, workedProof } from '../lib/practice.mjs';
import { verifyRecord } from '../ops/replay.mjs';
import { createCommunity } from '../lib/community.mjs';
const tool = fileURLToPath(new URL('../ops/backup.mjs', import.meta.url));
test('a full application snapshot preserves saved XP, public proofs, private history and replayability', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'lemmas-restore-'));
  const restored = join(dir, 'restore');
  const db = new DatabaseSync(join(dir, 'lemmas.sqlite'));
  const server = createApp({ db, production: false, lean: false });
  t.after(() => {
    server.close();
    db.close();
    rmSync(dir, { recursive: true, force: true });
  });
  db.prepare('INSERT INTO users(id,handle,role,created) VALUES(1,?,?,0),(2,?,?,0)').run(
    'Author',
    'member',
    'Editor',
    'steward',
  );
  const author = { id: 1, handle: 'Author' },
    editor = { id: 2, handle: 'Editor' };
  const p = createPractice(db, { lean: false });
  const c = createCommunity(db, catalog, p.bundle);
  for (const l of catalog) {
    assert.match(verifyRecord(workedProof(l.id)), /import Std/);
    const a = await p.submit(author, {
      lesson: l.id,
      nonce: randomUUID(),
      version: l.version,
      assistance: 'guided',
      proof: l.example,
    });
    assert.equal(a.earned, l.xp);
    const bundle = p.bundle(author, a.id);
    assert.match(verifyRecord(bundle), /import Std/);
    assert.throws(() => verifyRecord({ ...bundle, source: 'sorry' }));
    assert.throws(() => verifyRecord({ ...bundle, lean: 'def something := 0' }));
  }
  const { completed } = p.progress(author);
  const last = completed.at(-1);
  const { id } = c.route(author, '/api/contribute', {
    kind: 'explanation',
    lesson: last.lesson,
    attempt: last.attempt,
    title: 'An example for students',
    body: 'Review the worked example and check both factors.',
    license: true,
    assistance: 'human',
    source: 'Lemmas lesson',
  });
  c.route(editor, '/api/review', {
    id,
    decision: 'accept',
    reason: 'Test of a snapshot transaction.',
    independent: true,
  });
  const record = c.publication(id);
  assert.match(verifyRecord(record), /sum_of_multiples/);
  const snapshot = join(dir, 'proofs.sqlite');
  const backup = (data, args) =>
    execFileSync(process.execPath, [tool, ...args], {
      env: { ...process.env, DATA_DIR: data },
      stdio: 'pipe',
    });
  backup(dir, ['save', snapshot]);
  backup(restored, ['restore', snapshot]);
  const db2 = new DatabaseSync(join(restored, 'lemmas.sqlite'));
  const server2 = createApp({ db: db2, production: false, lean: false });
  try {
    const p2 = createPractice(db2, { lean: false });
    assert.deepEqual(p2.progress(author), p.progress(author));
    const copy = createCommunity(db2, catalog, p2.bundle).publication(id);
    assert.equal(verifyRecord(copy), verifyRecord(record));
    assert.equal(copy.points, 20);
    assert.equal(p2.progress(author).completed.length, 32);
  } finally {
    server2.close();
    db2.close();
  }
});
