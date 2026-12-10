import { test } from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs';
import { Whyform } from '../../docs/js/engine.js';
import { closure, pairs, flatAnswer, median, fork, WHY_WALK, LANES, NEEDS } from '../../docs/js/whyscreen.js';
const root = new URL('../../', import.meta.url), read = p => fs.readFileSync(new URL(p, root));

test('closure: every ancestor pair, a cycle does not hang, and the flat answer reads it', () => {
  const c = closure([['a', 'b'], ['b', 'c'], ['a', 'c'], ['x', 'y'], ['y', 'x']]);
  assert.deepEqual([...c.get('a')].sort(), ['b', 'c']); assert.deepEqual([...c.get('x')], ['y']);
  assert.equal(pairs(c), 5);
  assert.deepEqual(flatAnswer(c, [['c', 'milk'], ['a', 'nuts'], ['y', 'fish']], 'a'), ['milk', 'nuts']);
  assert.deepEqual(flatAnswer(c, [['c', 'milk']], 'nope'), []);
  assert.equal(median([3, 1, 2]), 2); assert.equal(median([]), 0);
});
test('the flat table gets milk too on the real graph', () => {
  const g = JSON.parse(read('docs/data/graph.json')), ends = ([, a, b]) => [a.split('|')[1], b.split('|')[1]];
  const isa = g.rels.filter(([t]) => t === 'IS_A').map(ends), c = closure(isa);
  assert.deepEqual(flatAnswer(c, g.rels.filter(([t]) => t === 'CARRIES').map(ends), 'en:whey-protein-isolate'), ['en:milk']);
  assert.ok(pairs(c) > isa.length); // the flat table keeps more rows than the graph keeps edges
  assert.equal(LANES.length, 3); assert.deepEqual(NEEDS, ['account', 'key', 'backend']); // the owner's list: no bill, no count
});
test('the strip: two words, a node per hop, a bar per line, and the sign is the comparison', () => {
  const row = { path: ['en:whey-protein-isolate', 'en:whey-protein', 'en:milk-proteins', 'en:milk'], allergen: 'en:milk', lines: 8 };
  const svg = fork(row, true, 'Daybreak <bar>'), shown = [...svg.matchAll(/<text[^>]*>([^<]*)<\/text>/g)].map(m => m[1]);
  assert.deepEqual(shown, ['whey', 'milk', '=']);
  assert.equal(svg.match(/r="9"/g).length, 3); assert.equal(svg.match(/<rect x="760"/g).length, 8);
  assert.ok(svg.includes('Daybreak &lt;bar&gt;') && svg.includes('<title>whey protein</title>'));
  assert.ok(fork(row, false).includes('>≠<') && !fork(row, false).includes('>=<')); // never drawn as equal when it is not
});
test('the walk: one read-only statement returns the path to milk, the recalls and what reads the fact', async () => {
  const wf = await Whyform.load({ graphJson: read('docs/data/graph.json').toString(), wasmBytes: read('docs/vendor/relate/relate_bg.wasm') });
  const rows = wf.query(WHY_WALK, { ing: 'en:whey-protein-isolate', pid: 'daybreak-bar-us' });
  assert.equal(rows.length, 1);
  assert.deepEqual(rows[0].path, ['en:whey-protein-isolate', 'en:whey-protein', 'en:milk-proteins', 'en:milk']);
  assert.equal(rows[0].allergen, 'en:milk'); assert.ok(rows[0].recalls > 0 && rows[0].lines > 0 && rows[0].slots > 0);
  assert.doesNotMatch(WHY_WALK, /\b(CREATE|SET|DELETE|MERGE|REMOVE)\b/);
});
