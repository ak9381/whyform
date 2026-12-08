// The browser engine (docs/js/engine.js on Relate WASM) must reproduce the Python engine exactly.
// Golden files: python tests/golden/make_golden.py. Run: node --test tests/js/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Whyform, OWN } from '../../docs/js/engine.js';
import { pyRoundN } from '../../docs/js/pricing.js';
import { loadCatalogue, touched, facts, lines, apply, cause, allergenPath } from '../../docs/js/catalogue.js';

const root = new URL('../../', import.meta.url);
const read = p => fs.readFileSync(new URL(p, root));
const graphJson = read('tests/golden/graph.json').toString();
const wasmBytes = read('docs/vendor/relate/relate_bg.wasm');
const expected = JSON.parse(read('tests/golden/expected.json'));
const PID = 'daybreak-bar';
const load = () => Whyform.load({ graphJson, wasmBytes });

function run(wf, pid, step) {
  try {
    if (step.edit) return wf.edit(pid, step.edit);
    if (step.approve) return wf.approve(pid, ...step.approve);
    return wf.saveTaste(pid, step.taste);
  } catch (e) {
    return { error: e.message };
  }
}

for (const [name, exp] of Object.entries(expected.scenarios)) {
  test(`parity: ${name}`, async () => {
    const wf = await load();
    assert.deepEqual(exp.steps.map(s => run(wf, exp.pid, s)), exp.results);
    assert.deepEqual(wf.lines(exp.pid), exp.lines);
    assert.deepEqual(wf.facts(exp.pid), exp.facts);
    for (const [viewer, plan] of Object.entries(exp.plans)) assert.deepEqual(wf.pagePlan(exp.pid, viewer), plan, viewer);
  });
}

test('parity: market, design_at, decode_at, conflicts', async () => {
  const wf = await load();
  for (const [pid, m] of Object.entries(expected.market)) assert.equal(wf.marketOf(pid), m);
  for (const d of expected.design_at) assert.deepEqual(wf.designAt(d.pid, d.viewer, d.x, d.y), d.out, `${d.pid} ${d.viewer} ${d.x},${d.y}`);
  for (const d of expected.decode_at) assert.deepEqual(wf.decodeAt(d.x, d.y, d.market), d.out, `${d.market} ${d.x},${d.y}`);
  for (const d of expected.conflicts) assert.deepEqual(wf.conflicts(d.pid, d.viewer, d.hops), d.out, `${d.pid} ${d.viewer} ${d.hops}`);
  const plan = wf.pagePlan(PID, 'student'); // a cached plan gives the same answer as none
  assert.deepEqual(wf.designAt(PID, 'student', -0.8, 0, plan), expected.design_at[0].out);
});

test('parity: catalogue', async () => {
  const wf = await load();
  const fixture = JSON.parse(read('tests/fixtures/catalogue-min.json'));
  const name = Object.fromEntries(fixture.map(p => ['off:' + p.code, p.name]));
  assert.equal(loadCatalogue(wf, { products: fixture.map(p => [p.code, p.name, p.recipe]) }, expected.catalogue.parts), fixture.length);
  for (const exp of expected.catalogue.changes) {
    assert.deepEqual(apply(wf, exp.change), exp.undo);
    const hit = touched(wf, exp.change);
    assert.deepEqual(hit, exp.touched);
    const f = facts(wf, hit);
    assert.deepEqual(f, exp.facts);
    assert.deepEqual(Object.fromEntries(hit.map(p => [p, lines(f[p], name[p])])), exp.lines);
    assert.deepEqual(Object.fromEntries(hit.map(p => [p, cause(wf, exp.change, p)])), exp.cause);
    apply(wf, exp.undo);
  }
  // the studio's "Cause:" line: nearest allergen ancestor, same rule as facts()
  assert.deepEqual(allergenPath(wf, 'en:whey-protein-isolate'),
    { path: ['en:whey-protein-isolate', 'en:whey-protein', 'en:milk-proteins'], allergens: 'en:milk' });
  assert.equal(allergenPath(wf, 'en:pea-protein'), null);
  // the studio button's count is the data it loads
  const data = JSON.parse(read('docs/data/catalogue.json'));
  assert.ok(read('docs/studio.html').toString().includes(`on ${data.n.toLocaleString('en-US')} real bars`));
});

test('pyRoundN matches Python round(x, n)', () => {
  // Python: round(0.125, 2) == 0.12, round(0.375, 2) == 0.38, round(1.005, 2) == 1.0, round(2.675, 2) == 2.67, round(37/3, 2) == 12.33
  assert.deepEqual([pyRoundN(0.125, 2), pyRoundN(0.375, 2), pyRoundN(1.005, 2), pyRoundN(2.675, 2), pyRoundN(37 / 3, 2)],
    [0.12, 0.38, 1, 2.67, 12.33]);
});

test('browser-only reads', async () => {
  const wf = await load();
  assert.deepEqual(wf.viewers().map(v => v.id), Object.keys(expected.scenarios.start.plans));
  assert.deepEqual(wf.tastePairs().map(p => p.dim), ['voice', 'density', 'colour', 'copy', 'texture', 'signal']);
  assert.equal(wf.tastePairs()[1].poles[1].technique, 'maximal-density');
  const recipe = wf.recipe(PID);
  assert.equal(recipe[0].name, 'oat flakes');
  assert.equal(recipe.find(r => r.kind === 'part').children.length, 4);
  assert.ok(wf.searchIngredients('ghee').some(r => r.id === 'en:ghee'));
  assert.deepEqual(wf.path(PID, 'faq.allergens', { swap: 'en:coconut-oil', with: 'en:ghee' }),
    ['recipe', 'en:ghee', 'en:butterfat', 'en:milkfat', 'en:dairy', 'faq.allergens']);
  const n = wf.neighbourhood(PID, 7);
  assert.ok(n.nodes.length < 300);
  const keys = new Set(n.nodes.map(x => x.key));
  assert.ok(n.edges.every(e => keys.has(e.from) && keys.has(e.to)));
  assert.ok(keys.has('Ingredient|en:tree-nut') && keys.has('Product|daybreak-bar~rival') && keys.has('Concern|allergy'));
  assert.ok(wf.neighbourhood(PID, 0).nodes.length < n.nodes.length);
  assert.equal(wf.claims(PID).length, 19);
  const models = wf.models();
  assert.deepEqual(models.map(m => [m.id, m.market]), [['whyform-latent-in', 'in'], ['whyform-latent-us', 'us']]);
  assert.ok(models.every(m => m.kind && m.trained_on && m.explained.length === 2 && m.heldout > 0));
  const latent = JSON.parse(read('data/sections/latent.json')).models;
  for (const m of ['in', 'us']) {
    const map = wf.sectionMap(m);
    assert.equal(map.length, Object.keys(latent[m].coords).length, m);
    assert.ok(map.every(s => s.id && s.pattern && s.site && typeof s.x === 'number' && typeof s.y === 'number'), m);
    assert.deepEqual([map[0].x, map[0].y], latent[m].coords[map[0].id]);
  }
});

test('parity: own product file (read, then add)', async () => {
  const wf = await load();
  const count = () => wf.query('MATCH (x) RETURN count(x) AS n')[0].n + wf.query('MATCH ()-[r]->() RETURN count(r) AS n')[0].n;
  const base = count();
  for (const exp of expected.own) {
    let got;
    try { got = wf.readProduct(exp.text); } catch (e) { assert.equal(e.message, exp.error, exp.text.slice(0, 80)); continue; }
    assert.equal(exp.error, undefined, exp.text.slice(0, 80));
    assert.deepEqual(got, [exp.product, exp.flagged]);
    wf.addProduct(got[0]);
    assert.deepEqual(wf.lines(OWN), exp.lines);
    assert.deepEqual(wf.facts(OWN), exp.facts);
    wf.dropProduct(OWN); // a second file starts clean: nothing of the first is left
    assert.equal(count(), base);
  }
});

test('parity: before you change it (impact)', async () => {
  const wf = await load();
  const fixture = JSON.parse(read('tests/fixtures/catalogue-min.json'));
  loadCatalogue(wf, { products: fixture.map(p => [p.code, p.name, p.recipe]) }, expected.catalogue.parts);
  wf.addProduct(wf.readProduct(expected.own[0].text)[0]);
  for (const exp of expected.impact) assert.deepEqual(wf.impact(exp.kind, exp.id), exp.out, `${exp.kind} ${exp.id}`);
});
