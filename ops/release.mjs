// Package the Git object tree, never the live working directory.
// The exporter fails on ambiguous paths, symlinks and non-regular objects.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const git = (...args) => execFileSync('git', args, { cwd: root, maxBuffer: 8 * 1024 * 1024 });
const tree = git(...(process.argv[2] === '--staged' ? ['write-tree'] : ['rev-parse', 'HEAD^{tree}']))
  .toString()
  .trim();
const entries = git('ls-tree', '-r', '-z', tree).toString().split('\0').filter(Boolean);
const destination = join(root, 'dist');
mkdirSync(destination, { recursive: true });
const folder = mkdtempSync(join(destination, 'lemmas-'));
const sums = [];
for (const entry of entries) {
  const info = /^(100644|100755) blob ([a-f0-9]+)\t([\w./-]+)$/.exec(entry);
  if (!info) throw Error('Unsupported object in release');
  const [, mode, oid, name] = info;
  if (
    name.split('/').some((part) => ['', '.', '..', 'data', 'node_modules', 'backups'].includes(part)) ||
    /(^|\/)\.env|\.(sqlite\w*|pem|log|key|code|db|bak)$/i.test(name)
  )
    throw Error('Review excluded path ' + name);
  const content = git('cat-file', 'blob', oid);
  const path = join(folder, name);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, content, { flag: 'wx', mode: mode === '100755' ? 0o755 : 0o644 });
  sums.push(createHash('sha256').update(content).digest('hex') + '  ' + name);
}
writeFileSync(join(folder, 'SHA256SUMS'), sums.join('\n') + '\n', { flag: 'wx' });
console.log(folder);
