// QA sweep 4: free-from badges name ingredients, the product name is a fact edited through the engine and escaped
// everywhere, the vegan answer gives animal reasons only, parts list their contents, and the kept line is named.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Whyform } from '../../docs/js/engine.js';
import { NEUTRAL, decode, cleanPage, renderSurfaces } from '../../docs/js/page.js';
import { recipeNotes, recipeRows, rivalNote, whyParts, pathHtml } from '../../docs/js/views.js';
import { llmsTxt, jsonld, metaTags, brandKit, keywords } from '../../docs/js/shippack.js';

const root = new URL('../../', import.meta.url);
const read = p => fs.readFileSync(new URL(p, root));
const load = () => Whyform.load({ graphJson: read('docs/data/graph.json').toString(), wasmBytes: read('docs/vendor/relate/relate_bg.wasm') });
const text = html => html.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ');
const US = 'daybreak-bar-us';
const WHEY = { swap: 'en:pea-protein', with: 'en:whey-protein-isolate' };

const page = (wf, pid = US) => {
  const plan = wf.pagePlan(pid, 'allergy-parent'), d = { pattern: 'faq-accordion', sections: 3, example_sites: [] };
  return cleanPage({ name: wf.productName(pid), plan, lines: wf.lines(pid), facts: wf.facts(pid), recipe: recipeNotes(wf, pid),
    design: { hero: { pattern: 'split-hero' }, ...Object.fromEntries(plan.map(s => [s.concern, d])) }, k: decode(NEUTRAL, wf.palettes()) });
};

test('I1: free-from badges say "No ... ingredients" on every surface', async () => {
  const wf = await load();
  wf.edit(US, { remove: 'en:almond' });
  const all = page(wf) + renderSurfaces({ lines: wf.lines(US) });
  assert.match(all, /No nut ingredients/);
  assert.doesNotMatch(all, /Nut-free|Dairy-free/);
  assert.match(wf.lines(US)['ad.diet'], /^Vegan\. No dairy ingredients \| No nut ingredients\nVegan\. No dairy ingredients\. No nut ingredients\. Gluten-free\./);
});

test('I2: the name is a fact; a change rewrites the lines that use it, with a path', async () => {
  const wf = await load();
  const res = wf.edit(US, { fact: 'name', value: ' Acme <b>"Oat"</b> & Co ' });
  assert.deepEqual(res.lines.map(l => [l.claim, l.path]), [['seo.title', ['name', 'seo.title']], ['aeo.answer', ['name', 'aeo.answer']],
    ['email.subject', ['name', 'email.subject']]]);
  const name = 'Acme <b>"Oat"</b> & Co';
  assert.equal(wf.productName(US), name);
  assert.match(text(pathHtml(wf, res.lines[0], { fact: 'name' })), /Product name changed/);
  const html = page(wf);
  assert.ok(!html.includes('<b>"Oat"</b>') && html.includes('Acme &lt;b&gt;&quot;Oat&quot;&lt;/b&gt; &amp; Co'), 'escaped on the page');
  assert.equal(JSON.parse(jsonld(wf.facts(US), name, 'us')).name, name);
  assert.ok(!jsonld(wf.facts(US), '</script>x', 'us').includes('</script>'));
  assert.ok(llmsTxt(wf.lines(US), wf.facts(US), name).startsWith('# Acme \\<b\\>"Oat"\\</b\\> \\& Co\n'), 'markdown-escaped in llms.txt');
  assert.ok(!metaTags(wf.lines(US), wf.facts(US), 'us', name, 'https://x.example').includes('<b>'));
  assert.ok(!brandKit(decode(NEUTRAL, wf.palettes()), name).wordmarkSvg.includes('<b>'));
  assert.equal(JSON.parse(jsonld(wf.facts(US), name, 'us')).brand, undefined, 'no Daybreak brand on a renamed product');
});

test('I2: a bad name is refused and changes nothing', async () => {
  const wf = await load();
  const before = JSON.stringify(wf.lines(US));
  for (const bad of ['', '   ', 'x'.repeat(61), 'two\nlines', 42, null]) {
    assert.throws(() => wf.edit(US, { fact: 'name', value: bad }), /Nothing was changed/);
  }
  assert.equal(JSON.stringify(wf.lines(US)), before);
});

test('M1: the vegan answer names only animal-derived reasons', async () => {
  const wf = await load();
  wf.edit(US, WHEY);
  assert.equal(wf.lines(US)['aeo.answer'], 'Is Daybreak Choco Almond Bar vegan? No. It contains milk.');
});

test('M2: "What exactly is in it?" lists what a part holds', async () => {
  const wf = await load();
  wf.edit(US, { add: 'en:milk-solids', part: 'chocolate chips' });
  assert.match(text(page(wf)), /chocolate chips \(cocoa paste, coconut sugar, cocoa butter, sunflower lecithin, milk solids\)/);
});

test('M3: the kept approved line is named, the sum does not say "kept"', async () => {
  const wf = await load();
  const planBefore = wf.pagePlan(US, 'allergy-parent').map(s => s.concern);
  const res = wf.edit(US, WHEY);
  const p = whyParts(res, WHEY, { planBefore, deep: [], oneHopAfter: [] }, wf.pagePlan(US, 'allergy-parent'));
  assert.equal(p.sum, '11 lines rewritten.');
  assert.match(text(p.body), /The returns answer was approved and is still true; kept\./);
});

test('minor one-liners: recipe tags without hops, part names in labels, rival note, hero badges keep their id', async () => {
  const wf = await load();
  const rows = recipeRows(wf, US, null);
  assert.doesNotMatch(text(rows), /hop/);
  assert.match(text(rows), /nuts \(from tree nut\)/);
  assert.match(rows, /aria-label="Swap coconut sugar in chocolate chips"/);
  assert.doesNotMatch(rivalNote(wf.facts(US)), /walked|taxonomy/);
  assert.match(page(wf), /<ul class="pg-badges[^"]*"[^>]*data-claim="hero.badges"/);
});

test('fix 1: "$" patterns in a name stay literal in every line and keyword', async () => {
  const wf = await load();
  const name = "Bar $& $' $` $$ x";
  wf.edit(US, { fact: 'name', value: name });
  for (const k of ['seo.title', 'aeo.answer', 'email.subject']) assert.ok(wf.lines(US)[k].includes(name), `${k}: ${wf.lines(US)[k]}`);
  assert.ok(keywords(wf, US).some(k => k.term.includes(name.toLowerCase())), 'keywords keep the name');
});

test('fix 1: one name rule: code points, ASCII trim, no control, separator, BOM or bidi characters', async () => {
  const wf = await load();
  wf.edit(US, { fact: 'name', value: '\u{1F36B}'.repeat(40) });
  assert.equal([...wf.productName(US)].length, 40);
  for (const bad of ['\u{1F36B}'.repeat(61), 'a\u2028b', 'a\u2029b', 'a\u202eb', 'a\u2066b', '\ufeffa', 'a\u0085', 'a\x9fb']) {
    assert.throws(() => wf.edit(US, { fact: 'name', value: bad }), /Nothing was changed/, JSON.stringify(bad));
  }
  wf.edit(US, { fact: 'name', value: ' \t\u00a0Nbsp bar\u00a0 ' });
  assert.equal(wf.productName(US), '\u00a0Nbsp bar\u00a0', 'only ASCII whitespace is trimmed');
});
