import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { catalog, workedProof } from '../lib/practice.mjs';

function page(storage) {
  const events = {},
    attrs = {},
    dataset = {};
  const listen = (name, fn) => {
    events[name] = fn;
  };
  const button = {
    setAttribute: (name, v) => {
      attrs[name] = v;
    },
    addEventListener: listen,
  };
  const document = {
    documentElement: { dataset },
    getElementById: () => button,
    addEventListener: listen,
  };
  runInNewContext(readFileSync(new URL('../public/theme.js', import.meta.url), 'utf8'), {
    document,
    window: { addEventListener: listen },
    localStorage: storage,
  });
  events.DOMContentLoaded();
  return { events, attrs, dataset };
}

test('dark mode defaults before first paint, persists paper, and follows other tabs', () => {
  const saved = new Map();
  const store = { getItem: (k) => saved.get(k), setItem: (k, v) => saved.set(k, v) };
  const first = page(store);
  assert.equal(first.dataset.theme, 'dark');
  assert.equal(first.attrs['aria-label'], 'Switch to light mode');
  first.events.click();
  assert.equal(first.dataset.theme, 'paper');
  const next = page(store);
  assert.equal(next.dataset.theme, 'paper');
  assert.equal(next.attrs['aria-label'], 'Switch to dark mode');
  next.events.storage({ key: 'lemmas:appearance', newValue: 'dark' });
  assert.equal(next.dataset.theme, 'dark');
});
test('the theme switch still works without device storage', () => {
  const unavailable = () => {
    throw Error('blocked');
  };
  const { dataset, events } = page({ getItem: unavailable, setItem: unavailable });
  events.click();
  assert.equal(dataset.theme, 'paper');
  events.click();
  assert.equal(dataset.theme, 'dark');
});
test('the reconstructed Lean files still match the recorded compiler audit byte for byte', () => {
  const audit = JSON.parse(readFileSync(new URL('../validation/lean-audit.json', import.meta.url)));
  const results = new Map(audit.results.map((row) => [row.id, row]));
  for (const l of catalog) {
    const stored = results.get(l.id);
    assert.equal(stored.status, 'passed');
    assert.equal(workedProof(l.id).leanSha256, stored.sha256);
  }
});
