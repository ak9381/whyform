// Ship pack: tags, llms.txt, brand kit and keywords derive from the graph. Run: node --test tests/js/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Whyform } from '../../docs/js/engine.js';
import { decode } from '../../docs/js/page.js';
import { metaTags, sitemapXml, robotsTxt, llmsTxt, brandKit, keywords, keywordsTxt, jsonld } from '../../docs/js/shippack.js';

const root = new URL('../../', import.meta.url);
const read = p => fs.readFileSync(new URL(p, root));
const graphJson = read('tests/golden/graph.json').toString();
const wasmBytes = read('docs/vendor/relate/relate_bg.wasm');
const load = () => Whyform.load({ graphJson, wasmBytes });
const US = 'daybreak-bar-us', URL0 = 'https://example.com/daybreak-bar';
const terms = list => list.map(k => k.term).join('\n');

test('ship: tags carry the seo title and USD for the US product', async () => {
  const wf = await load();
  const l = wf.lines(US), html = metaTags(l, wf.facts(US), wf.marketOf(US), wf.productName(US), URL0);
  const og = html.match(/property="og:title" content="([^"]*)"/)[1].replace(/&amp;/g, '&');
  assert.equal(og, l['seo.title']);
  assert.match(html, /product:price:currency" content="USD"/);
  assert.match(html, /<link rel="canonical" href="https:\/\/example.com\/daybreak-bar">/);
  assert.match(sitemapXml(URL0, '2026-12-07'), /<loc>https:\/\/example.com\/daybreak-bar<\/loc><lastmod>2026-12-07<\/lastmod>/);
  assert.match(robotsTxt(URL0), /Sitemap: https:\/\/example.com\/sitemap.xml/);
});

test('ship: llms.txt has the three sections', async () => {
  const wf = await load();
  const txt = llmsTxt(wf.lines(US), wf.facts(US), wf.productName(US));
  for (const h of ['## Ingredients and allergens', '## Price', '## Returns']) assert.ok(txt.includes(h), h);
  assert.ok(txt.startsWith(`# ${wf.productName(US)}\n\n> ${wf.lines(US)['aeo.answer']}`));
});

test('ship: brand kit palette equals decode() for a fixed taste, with tokens, CSS and brand.md', async () => {
  const wf = await load();
  const k = decode({ voice: 0.2, colour: 0.8, texture: 0.7, signal: 0.6, copy: 0.3, density: 0.4 }, wf.palettes());
  const kit = brandKit(k, 'Daybreak Choco Almond Bar');
  assert.equal(kit.palette.id, 'chilli-leaf'); // colour 0.8 is the strongest lean: vivid
  assert.deepEqual(Object.fromEntries(kit.palette.colours.map(c => [c.role, c.hex])),
    { bg: k.paper, surface: k.soft, text: k.ink, muted: k.muted, border: k.palette.roles.border, support: k.palette.roles.support,
      accent: k.brand, on_accent: k.onBrand });
  const tokens = JSON.parse(kit.tokens)['daybreak-choco-almond-bar'].color;
  assert.deepEqual(Object.keys(tokens), kit.palette.colours.map(c => c.role));
  for (const c of kit.palette.colours) {
    assert.equal(tokens[c.role].$value, c.hex);
    assert.ok(tokens[c.role].$description.includes(`${c.ratio}:1`));
    assert.ok(kit.md.includes(`| ${c.role.replace('_', ' ')} | ${c.hex} | ${c.ratio}:1`), c.role);
    assert.ok(kit.css.includes(`--brand-${c.role.replace('_', '-')}:${c.hex};`), c.role);
  }
  assert.ok(kit.md.includes('Rule for d2c food, snacks and beverages: A warm light ground'));
  assert.ok(!/[\u2013\u2014]/.test(kit.md.replace(kit.palette.rule, '')), 'no em or en dashes in our own text');
  assert.equal(kit.type.display, 'Instrument Serif');
  assert.equal(kit.voice.length, 3);
  assert.ok(kit.wordmarkSvg.includes(`fill="${k.brand}"`));
  assert.ok(kit.wordmarkSvg.includes('>Daybreak Choco Almond Bar</text>'));
});

test('ship: keywords follow the recipe (whey and ghee drop vegan and no dairy ingredients)', async () => {
  const wf = await load();
  const before = terms(keywords(wf, US));
  assert.ok(before.includes('vegan chocolate almond bar') && before.includes('snack bar with no dairy ingredients') && !before.includes('dairy-free'), before);
  assert.ok(!/volume|rank/i.test(before));
  wf.edit(US, { swap: 'en:pea-protein', with: 'en:whey-protein-isolate' });
  const after = terms(keywords(wf, US));
  assert.ok(!after.includes('no dairy') && !after.includes('vegan'), after);
  wf.edit('daybreak-bar', { swap: 'en:coconut-oil', with: 'en:ghee' });
  assert.ok(!terms(keywords(wf, 'daybreak-bar')).includes('no dairy'));
  assert.ok(!llmsTxt(wf.lines('daybreak-bar'), wf.facts('daybreak-bar'), 'x').includes('no dairy'));
  assert.ok(keywordsTxt([]).startsWith('Keywords derived from the product graph. Search volumes not measured.\n'));
  assert.ok(keywordsTxt([]).includes('Diet words come from the facts in the graph; they are not a certification.\n'));
});

test('ship: llms.txt skips empty sections; JSON-LD cannot close its script tag', () => {
  const txt = llmsTxt({ 'aeo.answer': 'A bar.', 'faq.returns': '30-day returns.' }, {}, 'Bar');
  assert.equal(txt, '# Bar\n\n> A bar.\n\n## Returns\n\n- 30-day returns.\n');
  const ld = jsonld({ code_price: 2 }, 'Bar</script><script>x', 'us');
  assert.ok(!ld.includes('</'), ld);
  assert.equal(JSON.parse(ld).name, 'Bar</script><script>x');
});

test('ship: the demo product has no aggregateRating; a real product with 20+ reviews does', async () => {
  const wf = await load();
  for (const p of [US, 'daybreak-bar']) {
    const f = wf.facts(p);
    assert.equal(f.demo, true);
    assert.equal(JSON.parse(jsonld(f, wf.productName(p), wf.marketOf(p))).aggregateRating, undefined, p);
  }
  const real = JSON.parse(jsonld({ ...wf.facts(US), demo: false }, 'Bar', 'us'));
  assert.equal(real.aggregateRating.reviewCount, 212);
});

test('ship: the product schema uses Product properties only and carries availability (Python: tests/test_corrections.py)', async () => {
  const wf = await load();
  for (const p of [US, 'daybreak-bar']) {
    const ld = JSON.parse(jsonld(wf.facts(p), wf.productName(p), wf.marketOf(p)));
    assert.equal(ld.suitableForDiet, undefined, p);
    assert.equal(ld.offers.availability, 'https://schema.org/InStock', p);
    assert.deepEqual(ld.additionalProperty[0], { '@type': 'PropertyValue', name: 'Diet', value: 'Vegan' }, p);
    assert.match(ld.image, /\.(png|jpg)$/, 'Google does not take SVG for a product image');
    assert.ok(fs.existsSync(new URL(`docs/img/${ld.image}`, root)), ld.image);
    assert.equal(ld.description, 'Nothing in it comes from an animal. ' + wf.lines(p)['faq.allergens']);
    const l = wf.lines(p), lines = JSON.parse(`{${l['jsonld.offer']}, ${l['jsonld.diet']}}`);
    assert.equal(lines.suitableForDiet, undefined, p);
    assert.equal(lines.offers.availability, 'https://schema.org/InStock', p);
  }
  wf.edit(US, { fact: 'in_stock', value: false });
  assert.equal(JSON.parse(jsonld(wf.facts(US), 'Bar', 'us')).offers.availability, 'https://schema.org/OutOfStock');
  assert.throws(() => wf.edit(US, { fact: 'in_stock', value: 1 }), /in_stock must be true or false/);
});
