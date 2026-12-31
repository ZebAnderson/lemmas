// Node serves these routes directly. Workers must publish exactly the same files.
import { readdirSync, lstatSync } from 'node:fs';

export const files = Object.freeze({
  '/probability.js': 'text/javascript; charset=utf-8',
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
});

export function checkPublicFiles(dir) {
  if (!lstatSync(dir).isDirectory()) throw Error('Expected a public directory');
  const expected = new Set([
    '_headers',
    ...Object.keys(files).map((path) => path.slice(1) || 'index.html'),
  ]);
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (!entry.isFile() || !expected.delete(entry.name))
      throw Error('Unexpected public asset: ' + entry.name);
  }
  if (expected.size) throw Error('Missing public assets: ' + [...expected].join(', '));
}
