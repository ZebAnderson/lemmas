import { execFileSync } from 'node:child_process';
import {
  readFileSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
  createReadStream,
  statfsSync,
  statSync,
  existsSync,
} from 'node:fs';
import { createHash } from 'node:crypto';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
process.umask(0o077);
const folder = resolve(process.argv[2] || '/var/backups/lemmas');
const data = resolve(process.env.DATA_DIR || '/var/lib/lemmas');
const backup = fileURLToPath(new URL('../backup.mjs', import.meta.url));
const invoke = (action, file, dir) =>
  execFileSync(process.execPath, [backup, action, file], { env: { DATA_DIR: dir }, stdio: 'inherit' });
mkdirSync(folder, { recursive: true, mode: 0o700 });
const disk = statfsSync(folder);
if (disk.bavail * disk.bsize < 3 * statSync(join(data, 'lemmas.sqlite')).size + 1024 ** 3)
  throw Error('Low free disk space. Check backup storage.');
const name = 'lemmas-' + new Date().toISOString().slice(0, 10) + '.sqlite';
const output = join(folder, name);
if (!existsSync(output)) invoke('save', output, data);
const trial = mkdtempSync(join(folder, '.verify-'));
try {
  invoke('restore', output, trial);
  invoke('verify', join(trial, 'lemmas.sqlite'), trial);
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(output)) hash.update(chunk);
  const record = hash.digest('hex') + '  ' + name + '\n';
  const path = output + '.sha256';
  if (!existsSync(path)) writeFileSync(path, record, { flag: 'wx', mode: 0o600 });
  else if (readFileSync(path, 'utf8') !== record) throw Error('Backup digest mismatch.');
  console.log('Daily restore and checksum verified', name);
} finally {
  rmSync(trial, { recursive: true, force: true });
}
