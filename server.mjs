import { createServer } from 'node:http';
import { readFileSync, mkdirSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { hash } from './lib/practice.mjs';
import { createApi } from './lib/api.mjs';

const root = fileURLToPath(new URL('.', import.meta.url));
const files = {
  '/projects.js': 'text/javascript; charset=utf-8',
  '/theme.js': 'text/javascript; charset=utf-8',
  '/': 'text/html; charset=utf-8',
  '/style.css': 'text/css; charset=utf-8',
  '/app.js': 'text/javascript; charset=utf-8',
  '/icon.svg': 'image/svg+xml',
  '/orbit.svg': 'image/svg+xml',
  '/Regular.woff': 'font/woff',
  '/Regular_Italic.woff': 'font/woff',
  '/OFL.txt': 'text/plain; charset=utf-8',
  '/Question.ttf': 'font/ttf',
  '/Question-Italic.ttf': 'font/ttf',
  '/SourceSerif4-OFL.txt': 'text/plain; charset=utf-8',
};
// A deployment restarts this process, so each public asset can be read and
// fingerprinted once. Account data never passes through this allowlist.
const assets = new Map(
  Object.entries(files).map(([path, type]) => {
    const bytes = readFileSync(join(root, 'public', path === '/' ? 'index.html' : path.slice(1)));
    return [path, { type, bytes, etag: '"' + hash(bytes) + '"' }];
  }),
);
export function createApp(opts = {}) {
  const data = resolve(process.env.DATA_DIR || join(root, 'data'));
  if (!opts.db) mkdirSync(data, { recursive: true, mode: 0o700 });
  const db = opts.db || new DatabaseSync(join(data, 'lemmas.sqlite'));
  db.exec(
    'PRAGMA foreign_keys=ON; PRAGMA busy_timeout=4000; PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA trusted_schema=OFF',
  );
  const { handle, clean } = createApi({
    ...opts,
    db,
    assets,
    trustProxy: process.env.TRUST_PROXY === '1',
    sponsorship: process.env.SPONSORED_TASKS === '1',
  });
  clean();
  const cleanup = setInterval(clean, 86400000);
  cleanup.unref();
  const server = createServer(
    { maxHeaderSize: 16384, headersTimeout: 10000, requestTimeout: 20000, keepAliveTimeout: 5000 },
    handle,
  );
  server.on('close', () => {
    clearInterval(cleanup);
    if (!opts.db) db.close();
  });
  return server;
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.umask(0o077);
  const app = createApp(),
    host = process.env.HOST || '127.0.0.1',
    port = Number(process.env.PORT || 31786);
  app.listen(port, host, () => console.log('Lemmas listening on ' + host + ':' + port));
  for (const sig of ['SIGTERM', 'SIGINT']) process.once(sig, () => app.close());
}
