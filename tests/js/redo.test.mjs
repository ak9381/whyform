// UI redo: the shipped page carries no edit markup, and a market or reader switch empties stale output.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Whyform } from '../../docs/js/engine.js';
import { NEUTRAL, decode, cleanPage, renderPage } from '../../docs/js/page.js';
import { STALE, clearStale } from '../../docs/js/journey.js';

const root = new URL('../../', import.meta.url);
const read = p => fs.readFileSync(new URL(p, root));
const US = 'daybreak-bar-us';

test('cleanPage: no struck-out, highlighted or captioned markup, even right after a change', async () => {
  const wf = await Whyform.load({ graphJson: read('tests/golden/graph.json').toString(), wasmBytes: read('docs/vendor/relate/relate_bg.wasm') });
  const old = wf.lines(US);
  const res = wf.edit(US, { swap: 'en:pea-protein', with: 'en:whey-protein-isolate' });
  const plan = wf.pagePlan(US, 'allergy-parent');
  const args = { name: wf.productName(US), plan, lines: wf.lines(US), facts: wf.facts(US), k: decode(NEUTRAL, wf.palettes()),
    recipe: wf.recipe(US).map(r => r.kind === 'part' ? r : { ...r, note: '' }), changed: new Set(res.lines.map(l => l.claim)), old,
    design: { hero: { pattern: 'split-hero', sections: 3, example_sites: ['a.example'] }, ...Object.fromEntries(plan.map(s => [s.concern, { pattern: 'faq-accordion', sections: 3, example_sites: ['a.example'] }])) } };
  const marked = renderPage(args);
  assert.match(marked, /<del>/); // the studio preview does mark the change
  const clean = cleanPage(args);
  for (const bad of ['<del', '<s>', '<strike', '<mark', 'pg-new', 'pg-why', 'class="gone"']) assert.ok(!clean.includes(bad), `cleanPage has ${bad}`);
  assert.ok(clean.includes('Contains: milk, nuts.'), 'current wording is there');
  assert.ok(!clean.includes('No dairy ingredients'), 'old wording is gone');
});

test('market or reader switch: catalogue and real-bar output are emptied', () => {
  const els = {}, $ = s => (els[s] ??= { kids: 1, value: 'whey', replaceChildren() { this.kids = 0; } });
  clearStale($);
  for (const s of STALE) assert.equal(els[s].kids, 0, `${s} not emptied`);
  assert.equal(els['#barSearch'].value, '');
  const html = read('docs/studio.html').toString(), js = read('docs/js/studio.js').toString();
  for (const s of [...STALE, '#barSearch']) assert.ok(html.includes(`id="${s.slice(1)}"`), `${s} missing from studio.html`);
  assert.match(js, /function clearOutputs\(\) \{ runId \+= 1; clearStale\(\$\); \}/);
  const market = js.slice(js.indexOf("const mk = ev.target.closest('[data-market]')"), js.indexOf('function swapInline'));
  const reader = js.slice(js.indexOf("$('#readerSelect').addEventListener"), js.indexOf("$('#resetBtn')"));
  assert.match(market, /clearOutputs\(\)/, 'market switch clears');
  assert.match(reader, /clearOutputs\(\)/, 'reader switch clears');
});
