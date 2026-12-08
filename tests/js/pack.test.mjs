// The claim pack (data/packs/food.claims.json) binds to the browser engine, and template lines render as in Python.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { CLAIMS, fill } from '../../docs/js/claims.js';

const read = p => fs.readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8');
const pack = JSON.parse(read('data/packs/food.claims.json'));

test('every code line in the pack has a browser render with the same facts, and every render is in the pack', () => {
  const code = pack.claims.filter(c => c.render === 'code');
  for (const c of code) assert.deepEqual(CLAIMS[c.id]?.slice(0, 2), [c.surface, c.uses], c.id);
  assert.deepEqual(Object.keys(CLAIMS), code.map(c => c.id));
});

test('template lines render as the Python engine does (tests/golden/expected.json)', () => {
  const cases = JSON.parse(read('tests/golden/expected.json')).templates;
  assert.ok(cases.length >= 9);
  for (const { spec, facts, out } of cases) assert.equal(fill(spec, facts), out, JSON.stringify([spec, facts]));
});

test('the Sources line names the source behind the recipe in both demo products', () => {
  const g = JSON.parse(read('docs/data/graph.json'));
  const lines = g.nodes.filter(([l, p]) => l[0] === 'Claim' && p.key === 'trust.sources').map(([, p]) => p.text);
  assert.deepEqual(lines, Array(2).fill('Ingredient facts come from Open Food Facts ingredients taxonomy (ODbL 1.0, ebb4273).'));
});
