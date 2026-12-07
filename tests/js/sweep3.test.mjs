// QA sweep 3: the why panel names only what the change did, a removal reads "removed", a real bar never reads as a wrong
// label, and a swap keeps its place in the recipe. Checked on rendered strings.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Whyform } from '../../docs/js/engine.js';
import { whyParts, pathHtml, barHtml } from '../../docs/js/views.js';
import { loadCatalogue, barSets } from '../../docs/js/catalogue.js';

const root = new URL('../../', import.meta.url);
const read = p => fs.readFileSync(new URL(p, root));
const load = () => Whyform.load({ graphJson: read('docs/data/graph.json').toString(), wasmBytes: read('docs/vendor/relate/relate_bg.wasm') });
const text = html => html.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ');
const US = 'daybreak-bar-us';
const WHEY = { swap: 'en:pea-protein', with: 'en:whey-protein-isolate' };

// The panel as the studio builds it for one reader.
function panel(wf, viewer, change) {
  const planBefore = wf.pagePlan(US, viewer).map(s => s.concern), deepBefore = wf.conflicts(US, viewer);
  const res = wf.edit(US, change);
  const ctx = { planBefore, deepBefore, deep: wf.conflicts(US, viewer), oneHopAfter: wf.conflicts(US, viewer, 0) };
  const p = whyParts(res, change, ctx, wf.pagePlan(US, viewer));
  return { res, t: text(p.sum + p.body) };
}

test('I1: the flip names only an allergen the change brought in', async () => {
  const gift = panel(await load(), 'gift-buyer', WHEY);
  assert.doesNotMatch(gift.t, /nuts/);
  assert.doesNotMatch(panel(await load(), 'gift-buyer', { add: 'en:milk-solids', part: 'chocolate chips' }).t, /nuts/);
  assert.match(panel(await load(), 'allergy-parent', WHEY).t, /One hop finds nothing\. The graph finds milk 2 hops up\./);
});

test('I2: "Now leads with" only when the first section changes', async () => {
  const parent = panel(await load(), 'allergy-parent', WHEY).t;
  assert.doesNotMatch(parent, /Now leads with/);
  assert.match(parent, /The diet answer moved down/);
  assert.match(panel(await load(), 'gym-regular', WHEY).t, /Now leads with the compare answer/);
});

test('I3: the first step of a removal reads "removed"', async () => {
  const wf = await load(), change = { remove: 'en:almond' };
  const res = wf.edit(US, change);
  const t = res.lines.map(l => text(pathHtml(wf, l, change))).join(' | ');
  assert.match(t, /almond removed/);
  assert.doesNotMatch(t, /now contains/);
});

test('I4: a real bar shows a walk-only allergen as a line for a person, and drafts use the label', async () => {
  const wf = await load(), data = JSON.parse(read('docs/data/catalogue.json'));
  loadCatalogue(wf, data, [data.demo.part]);
  const bar = data.products.find(p => p[0] === '0705599017339');
  const t = text(barHtml(wf, bar, barSets(wf, bar)));
  assert.match(t, /Found by the walk, not on the label: nuts\. A person checks this\./);
  assert.doesNotMatch(t, /nuts: almond/); // no path that reads as a finding against the label
  assert.match(t, /Contains: milk, peanuts, soybeans\./);
  assert.doesNotMatch(t.split('draft lines')[1], /\bnuts\b/);
  for (const code of ['5060367182561', '0860495001100']) {
    const b = data.products.find(p => p[0] === code);
    assert.match(text(barHtml(wf, b, barSets(wf, b))), /Found by the walk, not on the label: .+\. A person checks this\./);
  }
});

test('a swap keeps the ingredient in its place in the recipe', async () => {
  const wf = await load(), ids = () => wf.recipe(US).map(x => x.id);
  const before = ids();
  wf.edit(US, WHEY);
  assert.deepEqual(ids(), before.map(i => (i === 'en:pea-protein' ? 'en:whey-protein-isolate' : i)));
  wf.edit(US, { swap: 'en:whey-protein-isolate', with: 'en:pea-protein' });
  assert.deepEqual(ids(), before);
});
