// QA sweep 2: the tagline is a claim, a try chip knows when its change is already in, and no system key reaches a reader.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Whyform } from '../../docs/js/engine.js';
import { NEUTRAL, decode, renderPage } from '../../docs/js/page.js';
import { applied } from '../../docs/js/journey.js';
import { FACT_NAMES, factName, plainError } from '../../docs/js/labels.js';
import { highlights } from '../../docs/js/views.js';

const root = new URL('../../', import.meta.url);
const read = p => fs.readFileSync(new URL(p, root));
const US = 'daybreak-bar-us';
const load = () => Whyform.load({ graphJson: read('tests/golden/graph.json').toString(), wasmBytes: read('docs/vendor/relate/relate_bg.wasm') });
const WHEY = { swap: 'en:pea-protein', with: 'en:whey-protein-isolate' };
const MILK = { add: 'en:milk-solids', part: 'chocolate chips' };

test('tagline: the hero shows the claim, and it follows the whey change', async () => {
  assert.ok(!read('docs/js/page.js').toString().includes('Nothing else to hide'));
  const wf = await load();
  const page = () => renderPage({ name: wf.productName(US), plan: [], lines: wf.lines(US), facts: wf.facts(US), recipe: [],
    design: { hero: { pattern: 'split-hero' } }, k: decode({ ...NEUTRAL, copy: 0.9 }, wf.palettes()) });
  assert.match(page(), /Nothing in it comes from an animal\./);
  const res = wf.edit(US, WHEY);
  assert.ok(res.lines.some(l => l.claim === 'hero.tagline'));
  assert.match(page(), /Made with an animal ingredient\./);
  assert.doesNotMatch(page(), /comes from an animal/);
});

test('try chips: a change already in the recipe is seen in the graph, after any other edit', async () => {
  const wf = await load();
  assert.equal(applied(wf.recipe(US), WHEY), false);
  assert.equal(applied(wf.recipe(US), MILK), false);
  wf.edit(US, WHEY);
  assert.equal(applied(wf.recipe(US), WHEY), true);
  wf.edit(US, MILK);
  assert.equal(applied(wf.recipe(US), WHEY), true, 'still in after another change');
  assert.equal(applied(wf.recipe(US), MILK), true);
  wf.edit(US, { swap: WHEY.with, with: WHEY.swap });
  assert.equal(applied(wf.recipe(US), WHEY), false, 'undone: the chip runs again');
});

test('try chips: "Lower the price" counts as applied while the price it set still stands', async () => {
  const wf = await load();
  const LOW = { fact: 'mrp', value: 'low' };
  assert.equal(applied(wf.recipe(US), LOW, wf.facts(US), null), false, 'never pressed');
  const done = { fact: 'mrp', value: Math.round(wf.facts(US).mrp * 0.75) };
  wf.edit(US, done);
  assert.equal(applied(wf.recipe(US), LOW, wf.facts(US), done), true, 'a second press shows its story, it does not cut again');
  wf.edit(US, { fact: 'mrp', value: 44 });
  assert.equal(applied(wf.recipe(US), LOW, wf.facts(US), done), false, 'the price moved since: the chip runs again');
});

test('try chips: a repeat press restores that change\'s page highlights (whey, milk solids, whey)', async () => {
  const wf = await load();
  const page = ({ changed, old }) => renderPage({ name: wf.productName(US), plan: [], lines: wf.lines(US), facts: wf.facts(US), recipe: [],
    design: { hero: { pattern: 'split-hero' } }, k: decode({ ...NEUTRAL, copy: 0.9 }, wf.palettes()), changed, old });
  const story = { old: wf.lines(US), res: wf.edit(US, WHEY) };
  const milk = { old: wf.lines(US), res: wf.edit(US, MILK) };
  assert.doesNotMatch(page(highlights(milk)), /pg-new/, 'milk solids rewrote nothing, so nothing is marked');
  const html = page(highlights(story));
  assert.match(html, /<span class="pg-new" data-claim="hero.tagline"><del>Nothing in it comes from an animal\.<\/del> Made with an animal ingredient\.<\/span>/);
  assert.match(html, /class="gone"><del>Vegan<\/del>/);
});

test('fact names: every fact a reader can see has a plain name', async () => {
  const wf = await load();
  for (const k of Object.keys(wf.facts(US))) assert.ok(FACT_NAMES[k], `no name for ${k}`);
  for (const v of Object.values(FACT_NAMES)) assert.match(v, /^[A-Z][a-z]*( [a-z]+)*$/);
  assert.equal(factName('mrp'), 'List price');
  assert.equal(factName('emi'), 'Monthly payment');
});

test('engine errors read as words: no fact keys, taxonomy ids or product ids', async () => {
  const wf = await load();
  const errs = [];
  for (const change of [{ fact: 'emi_months', value: 0 }, { fact: 'mrp', value: -1 }, { add: 'en:pea-protein' }, WHEY, WHEY,
    { swap: 'en:honey', with: 'en:milk' }, { add: 'en:unicorn-dust' }, { add: 'en:milk', part: 'nopart' }]) {
    try { wf.edit(US, change); } catch (e) { errs.push(plainError(e.message)); }
  }
  assert.ok(errs.length >= 6, errs.join(' | '));
  for (const e of errs) {
    assert.doesNotMatch(e, /\ben:|daybreak|_|'/, e);
    assert.doesNotMatch(e, new RegExp(`\\b(${Object.keys(FACT_NAMES).join('|')})\\b`), e);
  }
  assert.equal(plainError("'en:whey-protein-isolate' is already in daybreak-bar-us"), 'Whey protein isolate is already in the bar.');
});

test('studio and landing: no raw key in the visible templates', () => {
  const js = ['studio', 'landing', 'views'].map(f => read(`docs/js/${f}.js`).toString()).join('\n');
  for (const bad of ["${esc(warn[0].path.join(' → '))}</span>", "label: k, rel: i === 0 ? 'changed'", "i ? 'is derived'", 'res.changed_facts.join',
    '<span class="mono">${esc(state.plan[0]?.concern)}', 'approved kept', 'hops up</span>', 'esc(err.message)}</p>`;\n}', 'whyMessage(err.message)'])
    assert.ok(!js.includes(bad), `raw key shown: ${bad}`);
});
