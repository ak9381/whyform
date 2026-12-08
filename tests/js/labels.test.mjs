// Human labels: every line has a plain name, and what a person reads never shows a taxonomy prefix.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { CLAIMS } from '../../docs/js/claims.js';
import { LINE_NAMES, lineName, nice } from '../../docs/js/labels.js';
import { Whyform } from '../../docs/js/engine.js';
import { NEUTRAL, decode, cleanPage, renderPage } from '../../docs/js/page.js';
import { shortLabel } from '../../docs/js/canvas.js';

const root = new URL('../../', import.meta.url);
const read = p => fs.readFileSync(new URL(p, root));
const US = 'daybreak-bar-us';
const visible = html => html.replace(/<(script|style|title)[\s\S]*?<\/\1>/g, '').replace(/<[^>]*>/g, ' '); // text only, attributes dropped

test('every line in the claim pack has a label, and only those lines do', () => {
  const ids = JSON.parse(read('data/packs/food.claims.json')).claims.map(c => c.id);
  assert.ok(Object.keys(CLAIMS).every(k => ids.includes(k)));
  assert.deepEqual(Object.keys(LINE_NAMES).sort(), [...ids].sort());
  for (const id of ids) assert.match(lineName(id), /^[A-Z][a-z]*( [a-z]+)*$/i, id);
  assert.equal(lineName('faq.allergens'), 'Allergy answer');
});

test('nice drops the prefix and the hyphens', () => {
  assert.equal(nice('en:whey-protein-isolate'), 'whey protein isolate');
  assert.equal(nice('fr:caramel-au-lait'), 'caramel au lait');
});

test('graph labels: ingredient, allergen and claim nodes read as words', () => {
  assert.equal(shortLabel({ label: 'Ingredient', id: 'en:milk-proteins' }), 'milk proteins');
  assert.equal(shortLabel({ label: 'Allergen', id: 'en:milk' }), 'milk');
  assert.equal(shortLabel({ label: 'Claim', id: `${US}:seo.title` }), 'Google title');
});

test('rendered page: no "en:" in visible text, before or after the whey change', async () => {
  const wf = await Whyform.load({ graphJson: read('tests/golden/graph.json').toString(), wasmBytes: read('docs/vendor/relate/relate_bg.wasm') });
  const old = wf.lines(US);
  const res = wf.edit(US, { swap: 'en:pea-protein', with: 'en:whey-protein-isolate' });
  const plan = wf.pagePlan(US, 'allergy-parent');
  const args = { name: wf.productName(US), plan, lines: wf.lines(US), facts: wf.facts(US), k: decode(NEUTRAL, wf.palettes()),
    recipe: wf.recipe(US).map(r => r.kind === 'part' ? r : { ...r, note: '' }), changed: new Set(res.lines.map(l => l.claim)), old,
    design: { hero: { pattern: 'split-hero', sections: 3, example_sites: ['a.example'] }, ...Object.fromEntries(plan.map(s => [s.concern, { pattern: 'faq-accordion', sections: 3, example_sites: ['a.example'] }])) } };
  for (const html of [renderPage(args), cleanPage(args)]) assert.ok(!/\ben:/.test(visible(html)), visible(html).match(/.{30}\ben:.{30}/)?.[0]);
});

test('studio and landing templates: ids go through a label helper, raw ids only in titles', () => {
  const js = read('docs/js/studio.js').toString() + read('docs/js/landing.js').toString();
  for (const bad of ['>${l.claim}<', '<li><span class="mono">${esc(k)}</span>', '<span class="lf-id mono">${claim}</span>', '>${esc(n.id)}</text>'])
    assert.ok(!js.includes(bad), `raw id shown: ${bad}`);
  assert.ok(!read('docs/index.html').toString().replace(/<[^>]*>/g, ' ').includes('en:'));
  assert.ok(!read('docs/studio.html').toString().replace(/<[^>]*>/g, ' ').includes('en:'));
});

test('reader cards: each short worry label names the worry the live page answers first, in both markets', async () => {
  const { READER_SHORT } = await import('../../docs/js/labels.js');
  const wf = await Whyform.load({ graphJson: read('docs/data/graph.json').toString(), wasmBytes: read('docs/vendor/relate/relate_bg.wasm') });
  assert.deepEqual(Object.keys(READER_SHORT).sort(), wf.viewers().map(v => v.id).sort());
  for (const pid of [US, 'daybreak-bar']) {
    for (const v of wf.viewers()) assert.equal(READER_SHORT[v.id].worry, wf.pagePlan(pid, v.id)[0].concern, `${pid} ${v.id}`);
  }
});
