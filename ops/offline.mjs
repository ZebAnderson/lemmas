/**
 * Build the network-free practice edition from the same browser views,
 * curriculum and restricted checker. Mark server-only sections explicitly.
 */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { Script } from 'node:vm';
import { catalog } from '../lib/practice.mjs';

const read = (file) =>
  readFileSync(new URL('../' + file, import.meta.url), 'utf8').replaceAll('\r\n', '\n');
const asset = (name, mime) =>
  'data:' +
  mime +
  ';base64,' +
  readFileSync(new URL('../public/' + name, import.meta.url)).toString('base64');
const sources = ['pcourse', 'pmath', 'proofs']
  .map((name) =>
    read('lib/' + name + '.mjs')
      .replace(/^import \{[^}]*\} from ['"]\.\/[\w.]+[.]mjs['"];/gm, '')
      .replace(/^export /gm, ''),
  )
  .join('\n');

const shared = read('public/app.js')
  .replace(/^\/\/ @hosted:start[\s\S]*?^\/\/ @hosted:end/gm, '')
  .replace('const offline = false;', 'const offline = true;');
if (
  shared.includes('@hosted:') ||
  shared.includes('fetch(') ||
  !shared.includes('const offline = true;')
) {
  throw Error('Check the boundaries of hosted-only code.');
}
const probability = read('public/probability.js').replace(/^export /gm, '');
const startInLab = process.argv.slice(3).includes('--probability');
const script = `'use strict';
(()=>{
${startInLab ? "if (!location.hash) location.hash='/probability';" : ''}
const lessonData=${JSON.stringify(catalog)};
const probabilityEngine=(()=>{
${probability}
return {prepareComparisons,certify,verifyCertificate,verifyMinimum,probabilityInterval}
})();
const kernel=(()=>{
${sources}
return {check,leanSource}
})();
${shared}
${read('ops/offline-ui.js')}
})();`;
new Script(script);
if (/<\/script/i.test(script)) throw Error('Unexpected embedded tag');

const licenses = ['LICENSE', 'public/SourceSerif4-OFL.txt', 'public/OFL.txt']
  .map(read)
  .join('\n')
  .replaceAll('*/', '* /');
const styles = read('public/style.css').replace(/url\(["']?\/([\w.-]+)["']?\)/g, (_, file) => {
  const mime = { svg: 'image/svg+xml', woff: 'font/woff', ttf: 'font/ttf' }[file.split('.').at(-1)];
  if (!mime) throw Error('Unexpected stylesheet asset ' + file);
  return 'url(' + asset(file, mime) + ')';
});
const html = read('public/index.html')
  .replaceAll('/icon.svg', asset('icon.svg', 'image/svg+xml'))
  .replace(
    '<script src="/theme.js"></script>',
    () => '<script data-appearance>' + read('public/theme.js') + '</script>',
  )
  .replace(
    /<link rel="stylesheet" href="\/style.css"\s*\/?>/,
    () => '<style>/* ' + licenses + ' */\n' + styles + '</style>',
  )
  .replace('<script type="module" src="/app.js"></script>', '')
  .replace(
    /<footer[\s\S]*?<\/footer>/,
    '<footer class="wrap"><span>Lemmas · Offline practice</span><a href="#/guide">How it works</a></footer>',
  )
  .replace('</body>', () => '<script>' + script + '</script></body>');
if (/(?:src|href)="(?:\/|https?:)|fetch\(/.test(html))
  throw Error('External dependency in the offline build.');
const out = process.argv[2] || 'Lemmas-Practice.html';
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, html);
