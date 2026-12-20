// Match local and edge receipts regardless of checkout line endings.
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';

const folder = new URL('./', import.meta.url);
const source = readdirSync(folder)
  .filter((f) => /^p.*\.mjs$/.test(f))
  .sort()
  .map((f) => readFileSync(new URL(f, folder), 'utf8').replaceAll('\r\n', '\n'))
  .join('\n');
export const engine = createHash('sha256').update(source).digest('hex');
