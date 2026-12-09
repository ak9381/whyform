// The query hook reports only statements really run; act groups them; crossLayer is one statement.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Whyform, NEAREST, WALK, CROSS_LAYER, DRIVER_FOR, IMPACT, IMPACT_WALK } from '../../docs/js/engine.js';

const root = new URL('../../', import.meta.url);
const read = p => fs.readFileSync(new URL(p, root));
const US = 'daybreak-bar-us', WHEY = 'en:whey-protein-isolate';
const load = (extra = {}) => Whyform.load({ graphJson: read('docs/data/graph.json').toString(), wasmBytes: read('docs/vendor/relate/relate_bg.wasm'), ...extra });

test('hook: once per query, exact text and params; none set changes nothing', async () => {
  const wf = await load();
  const plain = wf.lines(US); // no hook set
  const seen = [];
  wf.onQuery = q => seen.push(q);
  assert.deepEqual(wf.lines(US), plain);
  assert.equal(seen.length, 1);
  assert.equal(seen[0].text, 'MATCH (cl:Claim {product: $p}) RETURN cl.key AS k, cl.shown AS shown');
  assert.deepEqual(seen[0].params, { p: US });
  assert.equal(seen[0].rows, Object.keys(plain).length);
  assert.ok(seen[0].ms >= 0);
  assert.equal(seen[0].action, null);
  wf.conflicts(US, 'allergy-parent', 1);
  assert.equal(seen[1].text, WALK.replace('{hops}', 1));
  assert.throws(() => wf.query('MATCH (n RETURN n'));
  assert.equal(seen.length, 3);
  assert.ok(seen[2].error, 'a refused statement is reported with its error');
  wf.onQuery = () => { throw new Error('listener bug'); };
  const err = console.error; console.error = () => {};
  try { assert.deepEqual(wf.lines(US), plain); } finally { console.error = err; }
});

test('hook passed to load sees the load statements', async () => {
  let n = 0;
  await load({ onQuery: () => { n += 1; } });
  assert.ok(n > 2);
});

test('act groups the queries inside it and returns the result', async () => {
  const wf = await load(), seen = [];
  wf.onQuery = q => seen.push(q);
  const res = wf.act('swap pea for whey', () => wf.edit(US, { swap: 'en:pea-protein', with: WHEY }));
  assert.ok(res.lines.length > 0);
  assert.ok(seen.length > 1);
  assert.ok(seen.every(q => q.action === 'swap pea for whey'));
  wf.lines(US);
  assert.equal(seen.at(-1).action, null);
  assert.throws(() => wf.act('bad', () => { throw new Error('x'); }), /x/);
  assert.equal(await wf.act('later', async () => 7), 7);
  wf.lines(US);
  assert.equal(seen.at(-1).action, null);
});

test('crossLayer: 0 rows before the swap, one statement across the layers after', async () => {
  const wf = await load(), seen = [];
  assert.equal(wf.crossLayer(US, WHEY, 'en:milk').row_count, 0);
  wf.edit(US, { swap: 'en:pea-protein', with: WHEY });
  wf.onQuery = q => seen.push(q);
  const x = wf.crossLayer(US, WHEY, 'en:milk');
  assert.equal(seen.length, 1, 'one statement, not two');
  assert.equal(seen[0].text, CROSS_LAYER);
  assert.equal(x.row_count, x.rows.length);
  assert.ok(x.claims.length >= 1);
  assert.ok(x.claims.includes(`${US}:faq.allergens`));
  assert.deepEqual(x.node_types, ['Product', 'Ingredient', 'Allergen', 'Fact', 'Claim', 'Source', 'Approval']);
  assert.deepEqual(x.rows[0].path, [WHEY, 'en:whey-protein', 'en:milk-proteins', 'en:milk']);
  assert.equal(x.rows[0].source, 'off');
  assert.equal(x.rows[0].approved_by, 'lock file');
  assert.equal(x.computed_outside, 'allergen to fact');
  assert.equal(wf.crossLayer(US, WHEY, 'en:gluten').row_count, 0);
});

test('driverFor and the exported texts', async () => {
  const wf = await load();
  wf.saveTaste(US, { voice: 0.9, density: 0.9, colour: 0.9, copy: 0.9, texture: 0.9, signal: 0.9 });
  const d = wf.design(US, 'allergy-parent');
  const slot = Object.values(d).find(s => s.driver);
  assert.ok(slot, 'some slot has a driver');
  const drv = wf.driverFor(slot.pattern, US);
  assert.equal(drv.dim, slot.driver);
  assert.equal(drv.technique, slot.driver_technique);
  assert.ok(drv.push > 0 && drv.sections >= 1);
  assert.equal(wf.driverFor('no-such-pattern', US), null);
  assert.match(DRIVER_FOR, /count\(DISTINCT s\) AS sections/);
  assert.match(NEAREST, /point\.distance/);
  assert.match(WALK, /IS_A\*0\.\.\{hops\}/);
  assert.ok(wf.query(IMPACT.Allergen + IMPACT_WALK, { id: 'en:milk', keys: ['allergens'] }).length >= 0);
});
