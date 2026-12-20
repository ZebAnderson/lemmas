import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

const tool = fileURLToPath(new URL('./backup.mjs', import.meta.url));

test('WAL snapshots include live writes, restore once, and reject partial files', (t) => {
  const temp = mkdtempSync(join(tmpdir(), 'lemmas-ops-'));
  const target = join(temp, 'new-volume');
  const file = join(temp, 'snapshot.sqlite');
  const db = new DatabaseSync(join(temp, 'lemmas.sqlite'));
  t.after(() => {
    db.close();
    rmSync(temp, { recursive: true, force: true });
  });
  db.exec(
    'PRAGMA journal_mode=WAL; CREATE TABLE users (id INTEGER PRIMARY KEY); CREATE TABLE attempts(id INTEGER); CREATE TABLE completions(id INTEGER); CREATE TABLE auth_credentials(id INTEGER); INSERT INTO users VALUES(1)',
  );
  function run(data, args, input, expected = 0) {
    const result = spawnSync(process.execPath, [tool, ...args], {
      input,
      env: { ...process.env, DATA_DIR: data },
    });
    assert.equal(result.status, expected, result.stderr?.toString());
    return result.stdout;
  }
  run(temp, ['save', file]);
  run(temp, ['verify', file]);
  run(temp, ['save', file], undefined, 1);
  const before = readFileSync(file);
  db.exec('INSERT INTO users VALUES(2)');
  const snapshot = run(temp, ['export']);
  run(target, ['restore'], snapshot.subarray(0, 64), 1);
  run(target, ['restore'], snapshot);
  run(target, ['restore', file], undefined, 1);
  const restored = new DatabaseSync(join(target, 'lemmas.sqlite'), { readOnly: true });
  assert.equal(restored.prepare('SELECT count(*) AS n FROM users').get().n, 2);
  restored.close();
  assert.deepEqual(readFileSync(file), before);
});
