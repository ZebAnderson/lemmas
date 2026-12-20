/** A consistent SQLite snapshot, including WAL commits. No raw copy of the live DB. */
import { DatabaseSync, backup } from 'node:sqlite';
import {
  createReadStream,
  createWriteStream,
  existsSync,
  linkSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';

process.umask(0o077);
const data = resolve(process.env.DATA_DIR || fileURLToPath(new URL('../data', import.meta.url)));
const live = join(data, 'lemmas.sqlite');
const [action = 'save', file] = process.argv.slice(2);
const must = (cond, msg) => {
  if (!cond) throw new Error(msg);
};

function inspect(path) {
  const db = new DatabaseSync(path, { readOnly: true });
  try {
    db.exec('PRAGMA trusted_schema=OFF; PRAGMA query_only=ON;');
    must(
      db.prepare('PRAGMA integrity_check').get().integrity_check === 'ok',
      'Failed SQLite integrity check',
    );
    must(!db.prepare('PRAGMA foreign_key_check').get(), 'Broken foreign keys');
    for (const table of ['users', 'attempts', 'completions', 'auth_credentials']) {
      must(
        db.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name=?").get(table),
        'Missing Lemmas table ' + table,
      );
    }
  } finally {
    db.close();
  }
}

function newPath(path) {
  for (const suffix of ['', '-wal', '-shm', '-journal']) {
    must(!existsSync(path + suffix), 'Use a fresh destination with no database or sidecars');
  }
}

async function main() {
  if (action === 'verify') {
    must(file, 'Pass a trusted snapshot filename');
    inspect(resolve(file));
    console.error('SQLite schema, integrity and foreign keys passed.');
    return;
  }
  must(
    ['export', 'save', 'restore'].includes(action),
    'Use save [file], export, verify FILE, or restore [file]',
  );
  must(action !== 'export' || !process.stdout.isTTY, 'Redirect binary output to a private file');
  const stamp = new Date().toISOString().replaceAll(/[-:.]/g, '');
  const out =
    action === 'restore'
      ? live
      : action === 'save'
        ? resolve(file || join(data, 'backups', 'lemmas-' + stamp + '.sqlite'))
        : null;
  const dir = out ? dirname(out) : data;
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  if (out) newPath(out);
  const scratch = mkdtempSync(join(dir, '.lemmas-snapshot-'));
  const staged = join(scratch, 'candidate.sqlite');
  try {
    if (action === 'restore') {
      must(file || !process.stdin.isTTY, 'Supply a trusted snapshot filename or pipe its bytes');
      await pipeline(
        file ? createReadStream(file) : process.stdin,
        createWriteStream(staged, { flags: 'wx', mode: 0o600, flush: true }),
      );
    } else {
      const db = new DatabaseSync(live, { readOnly: true });
      try {
        db.exec('PRAGMA busy_timeout=5000');
        await backup(db, staged);
      } finally {
        db.close();
      }
    }
    inspect(staged);
    if (!out) {
      await pipeline(createReadStream(staged), process.stdout);
    } else {
      // Publish atomically on the Linux host. Refuse clobbering on every platform.
      try {
        linkSync(staged, out);
      } catch (err) {
        // Some Windows sandboxes forbid hard links. Reserve the name exclusively
        // before copying a verified file. Never overwrite an existing snapshot.
        if (process.platform !== 'win32' || !['EPERM', 'ENOTSUP'].includes(err.code)) throw err;
        const dest = createWriteStream(out, { flags: 'wx', mode: 0o600, flush: true });
        let created = false;
        dest.once('open', () => {
          created = true;
        });
        try {
          await pipeline(createReadStream(staged), dest);
          inspect(out);
        } catch (copyError) {
          if (created) rmSync(out, { force: true });
          throw copyError;
        }
      }
      console.error('Checked SQLite ' + (action === 'save' ? 'snapshot' : 'restore') + ' at ' + out);
    }
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}
main().catch((error) => {
  console.error('Lemmas backup failed:', error.message);
  process.exitCode = 1;
});
