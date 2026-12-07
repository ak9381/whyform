// The browser engine (docs/js/engine.js on Relate WASM) must reproduce the Python engine exactly.
// Golden files: python tests/golden/make_golden.py. Run: node --test tests/js/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Whyform } from '../../docs/js/engine.js';

const root = new URL('../../', import.meta.url);
const read = p => fs.readFileSync(new URL(p, root));
const graphJson = read('tests/golden/graph.json').toString();
const wasmBytes = read('docs/vendor/relate/relate_bg.wasm');
const expected = JSON.parse(read('tests/golden/expected.json'));
const PID = 'daybreak-bar';

function run(wf, step) {
  try {
    if (step.edit) return wf.edit(PID, step.edit);
    if (step.approve) return wf.approve(PID, ...step.approve);
    return wf.saveTaste(PID, step.taste);
  } catch (e) {
    return { error: e.message };
  }
}

for (const [name, exp] of Object.entries(expected)) {
  test(`parity: ${name}`, async () => {
    const wf = await Whyform.load({ graphJson, wasmBytes });
    assert.deepEqual(exp.steps.map(s => run(wf, s)), exp.results);
    assert.deepEqual(wf.lines(PID), exp.lines);
    assert.deepEqual(wf.facts(PID), exp.facts);
    for (const [viewer, plan] of Object.entries(exp.plans)) assert.deepEqual(wf.pagePlan(PID, viewer), plan, viewer);
  });
}

test('browser-only reads', async () => {
  const wf = await Whyform.load({ graphJson, wasmBytes });
  assert.deepEqual(wf.viewers().map(v => v.id), Object.keys(expected.start.plans));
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
  assert.equal(wf.claims(PID).length, 18);
});
