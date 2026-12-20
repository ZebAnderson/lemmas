import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, rmSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { assertReleasePath } from './release-path.mjs';
import { checkPublicFiles } from '../lib/assets.mjs';

test('release safety applies to nested and force-added files', () => {
  for (const path of [
    'cloudflare/.dev.vars.production',
    'cloudflare/.wrangler/state/a',
    'db/lemmas.sqlite-wal',
    'snapshot.sqlite3-shm',
    'ops/.env.local',
    'keys/key.p12',
    'a/.npmrc',
    'Backups/2026.bin',
    'public/../private',
    'data/sessions',
    'local/session.db-journal',
    'keys/server.key',
  ])
    assert.throws(() => assertReleasePath(path), /excluded path/);
  for (const path of [
    '.github/workflows/checks.yml',
    'cloudflare/wrangler.jsonc',
    'public/OFL.txt',
    'ops/backup.mjs',
  ])
    assert.doesNotThrow(() => assertReleasePath(path));
});

test('the static upload contains exactly the reviewed files', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'lemmas-assets-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  assert.throws(() => checkPublicFiles(dir), /Missing public assets/);
  cpSync(new URL('../public/', import.meta.url), dir, { recursive: true });
  checkPublicFiles(dir);
  const extra = join(dir, 'account.sqlite');
  writeFileSync(extra, 'fixture');
  assert.throws(() => checkPublicFiles(dir), /Unexpected public asset/);
  rmSync(extra);
  mkdirSync(join(dir, 'scratch'));
  assert.throws(() => checkPublicFiles(dir), /Unexpected public asset/);
});
