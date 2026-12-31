// Unit tests for pure template output. No browser session or live service.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { catalog } from '../lib/practice.mjs';
import * as probability from '../public/probability.js';

const root = fileURLToPath(new URL('../', import.meta.url));
function fixture() {
  const store = new Map();
  function selector(k) {
    if (!store.has(k))
      store.set(k, {
        innerHTML: '',
        textContent: '',
        classList: { toggle() {} },
        addEventListener() {},
        querySelector() {
          return null;
        },
        replaceChildren() {},
        focus() {},
        scrollIntoView() {},
      });
    return store.get(k);
  }
  const context = vm.createContext({
    document: { querySelector: selector, querySelectorAll: () => [], addEventListener() {} },
    window: { addEventListener() {}, scrollTo() {} },
    location: { hash: '#/', origin: 'https://lemmas.example' },
    crypto,
    setTimeout,
    clearTimeout,
    localStorage: {
      getItem() {
        return null;
      },
      setItem() {},
      removeItem() {},
    },
    catalog,
  });
  return { context, selector };
}
test('the practice edition builds offline with all exercises and no API dependency', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'lemmas-site-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const output = join(dir, 'offline.html');
  execFileSync(process.execPath, ['ops/offline.mjs', output], { cwd: root });
  const html = readFileSync(output, 'utf8');
  assert.doesNotMatch(html, /(?:src|href)="(?:\/|https?:)|fetch\(/);
  const js = html.split('<script>')[1].split('</script>')[0];
  const { context, selector } = fixture();
  const api = vm.runInContext(
    js.replace(/\}\)\(\);\s*$/, 'return {api,proof,mapPage,board,xp};})();'),
    context,
  );
  assert.equal((selector('#rows').innerHTML.match(/class="row"/g) || []).length, catalog.length);
  assert.equal((await api.api('attempt', { lesson: catalog[0].id, proof: 'sorry' })).result.ok, false);
  for (const l of catalog) {
    api.proof(l);
    assert.match(selector('main').innerHTML, /Proof editor/);
    assert.doesNotMatch(selector('main').innerHTML, /href="#\/contribute/);
    const success = await api.api('attempt', { lesson: l.id, proof: l.example });
    assert.equal(success.earned, l.xp);
    assert.match(success.lean, /import Std/);
    api.mapPage(l);
    assert.match(selector('main').innerHTML, /Proof map/);
    assert.equal((await api.api('attempt', { lesson: l.id, proof: l.example })).earned, 0);
  }
  assert.equal(api.xp(), 755);
  api.board();
  assert.match(selector('main').innerHTML, /Every lesson solved/);
  assert.match(js, /Save Lean file/);
});
test('the signed-in renderer maintains lesson order across new response objects and escapes community content', async () => {
  const { context, selector } = fixture();
  const js = readFileSync(join(root, 'public/app.js'), 'utf8').replace(
    /\nrouter\(\);\s*\/\/ @hosted:end\s*$/,
    '',
  );
  const view = vm.runInContext(
    js +
      `
  S={lessons:catalog,completed:[],history:[],user:{id:1,handle:'guest'}};
  C={publications:[],ranking:[],submissions:[],disputes:[],holds:[]};
  api=async path=>path==='state'?JSON.parse(JSON.stringify(S)):{id:'first',earned:10,replay:{status:'unavailable'},result:{ok:true}};
  ({board,proof,grade,detailsOf,contribution,resultPage,queue,me,guide,privacy,library,apiGuide,draftOwner});`,
    context,
  );
  assert.equal(view.draftOwner(), 'member-1');
  for (const fn of ['board', 'queue', 'me', 'guide', 'privacy', 'library', 'apiGuide']) view[fn]();
  for (const l of catalog) {
    view.proof(l);
    view.resultPage(l);
    view.contribution(l);
  }
  const rendered = view.detailsOf({
    body: '<img src=x>',
    source: '<script>',
    assistance: 'human',
    proof: { lean: '</pre>', replay: { status: 'unavailable' } },
  });
  assert.doesNotMatch(rendered, /<img|<script/);
  assert.match(rendered, /&lt;img/);
  for (const i of [0, 11, 31]) {
    const l = catalog[i];
    await view.grade(
      { dataset: { id: l.id }, elements: { proof: { value: l.example } }, isConnected: true },
      { proof: l.example },
    );
    const expected = catalog[i + 1] ? '#/proof/' + catalog[i + 1].id : '#/contribute';
    assert.ok(selector('#outcome').innerHTML.includes(expected));
  }
});

test('the atlas links every lesson and renders only real prerequisite edges', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'lemmas-atlas-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const output = join(dir, 'offline.html');
  execFileSync(process.execPath, ['ops/offline.mjs', output], { cwd: root });
  const html = readFileSync(output, 'utf8');
  assert.equal((html.match(/url\(data:font\/woff/g) || []).length, 2);
  assert.ok(!html.includes('url(/'));
  const { context, selector } = fixture();
  const js = html.split('<script>')[1].split('</script>')[0];
  const a = vm.runInContext(
    js.replace(/\}\)\(\);\s*$/, 'return {board,graph,grade,proof,router};})();'),
    context,
  );
  const main = selector('main');
  for (const l of catalog) {
    assert.equal(main.innerHTML.split('data-star="' + l.id + '"').length, 2);
    assert.ok(main.innerHTML.includes('href="#/proof/' + l.id + '"'));
    const plot = a.graph(l);
    assert.equal(
      (plot.match(/class="edge /g) || []).length,
      catalog.reduce((n, l) => n + l.requires.length, 0),
    );
    assert.equal((plot.match(/class="pin focusPin"/g) || []).length, 1);
    assert.ok(plot.includes('href="#/map/' + l.id + '" class="pin focusPin"'));
  }
  const first = catalog[0];
  a.proof(first);
  const form = {
    dataset: { id: first.id },
    elements: { proof: { value: first.example } },
    isConnected: true,
  };
  await a.grade(form, { proof: first.example, assistance: 'human' });
  const result = selector('#outcome').innerHTML;
  assert.match(result, /Practice proof checked/);
  assert.match(result, /Lean has not checked this attempt/);
  assert.doesNotMatch(result, /Proof checked in Lean|href="\/api/);
  assert.ok(result.includes('Inspect the check') && result.includes(first.statement));
  a.board();
  assert.ok(main.innerHTML.includes('class="pin solved" data-star="one-plus-one"'));
  assert.match(main.innerHTML, /href="#\/probability"/);
  context.location.hash = '#/guide';
  a.router();
  assert.match(main.innerHTML, /href="#\/probability"/);
  context.location.hash = '#/probability';
  a.router();
  assert.match(main.innerHTML, /Here or <em>elsewhere\?<\/em>/);
  assert.match(main.innerHTML, /P\(A\) ≤ 1\/3/);
  assert.match(main.innerHTML, /150% across three spots/);
  assert.match(main.innerHTML, /1\/20 \(5%\)/);
  assert.match(main.innerHTML, /<h2>Proved<\/h2>/);
  assert.doesNotMatch(main.innerHTML, /XP|Lean/);
  context.location.hash = '#/horizon';
  a.router();
  assert.match(main.innerHTML, /111 steps/);
  assert.match(main.innerHTML, /9,232/);
  assert.match(main.innerHTML, /general problem remains open/);
});
test('the spawn lab distinguishes a short proof, a false claim and an open range for every preset', () => {
  const { context } = fixture();
  const js = readFileSync(join(root, 'public/app.js'), 'utf8').replace(
    /\nrouter\(\);\s*\/\/ @hosted:end\s*$/,
    '',
  );
  const { spawnModel, spawnAnswer } = vm.runInContext(js + '\n({spawnModel,spawnAnswer});', context);
  for (let n = 2; n <= 20; n++) {
    for (const rule of ['equal', 'partial', 'chain', 'none']) {
      for (let k = 1; k <= (rule === 'partial' ? n - 1 : 1); k++) {
        // The most mass A can have is the reciprocal of this factor.
        const factor = { equal: n, partial: k + 1, chain: (n + 1) / 2, none: 1 }[rule];
        for (const [claim, d, strict] of [
          [0, 2, true],
          [1, 2, false],
          [2, 4, true],
          [3, 10, true],
        ]) {
          const model = spawnModel(n, rule, k, claim);
          const html = spawnAnswer(model, probability);
          const proved = strict ? factor > d : factor >= d;
          const verdict = proved ? 'Proved' : rule === 'equal' ? 'Disproved' : 'Unresolved';
          const ratio = rule === 'chain' ? 2 : 1;
          const edges = proved ? (d - 1) * ratio + Number(strict) : (factor - 1) * ratio;
          assert.ok(html.includes('<h2>' + verdict + '</h2>'), JSON.stringify({ rule, n, k, claim }));
          assert.equal((html.match(/class="linked"/g) || []).length, edges);
          assert.equal((html.match(/<li>P\(/g) || []).length, edges);
          assert.doesNotMatch(html, /NaN|Infinity|undefined/);
        }
      }
    }
  }
  assert.throws(() => spawnModel(1, 'equal', 1, 0));
  assert.throws(() => spawnModel(5, 'other', 2, 0));
  assert.throws(() => spawnModel(5, 'partial', 5, 0));
  assert.throws(() => spawnModel(5, 'partial', 1, 4));
  for (const check of ['verifyCertificate', 'verifyMinimum']) {
    assert.throws(
      () => spawnAnswer(spawnModel(20, 'equal', 2, 0), { ...probability, [check]: () => false }),
      /failed verification/,
    );
  }
});
test('Collatz explorer computes exact integer steps and bounds its input', () => {
  const { context } = fixture();
  const js = readFileSync(join(root, 'public/app.js'), 'utf8').replace(
    /\nrouter\(\);\s*\/\/ @hosted:end\s*$/,
    '',
  );
  const a = vm.runInContext(js + '\n({trajectory,tracePlot});', context);
  assert.deepEqual(Array.from(a.trajectory('6')), [6n, 3n, 10n, 5n, 16n, 8n, 4n, 2n, 1n]);
  assert.equal(a.trajectory(27).length, 112);
  for (const n of [1, 2, 3, 7, 27, 97, 871, 999999]) {
    const path = a.trajectory(n);
    assert.equal(path.at(-1), 1n);
    assert.doesNotMatch(a.tracePlot(n), /NaN|Infinity/);
    for (let i = 1; i < path.length; i++) {
      const k = path[i - 1];
      assert.equal(path[i], k % 2n === 0n ? k / 2n : 3n * k + 1n);
    }
  }
  for (const n of [0, -1, 1.5, '1e6', '0x7', '05', '1234567', '<x>', NaN])
    assert.throws(() => a.trajectory(n));
});
