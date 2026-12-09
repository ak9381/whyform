// "Use your own product" (Brief) and "Before you change it" (Keep it true, More) on the real graph: the sample file loads
// clean with the pack's template line; a hostile name, part or rival is escaped everywhere it is rendered; the impact walk
// answers for the demo product and the 1,000 real bars.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Whyform, OWN, impactKeys } from '../../docs/js/engine.js';
import { NEUTRAL, PATTERNS, decode, renderPage, cleanPage, renderSurfaces, barSvg } from '../../docs/js/page.js';
import { recipeNotes, recipeRows, rivalNote, ownNote, impactHtml, impactDefault } from '../../docs/js/views.js';
import { metaTags, brandKit, jsonld } from '../../docs/js/shippack.js';
import { loadCatalogue, FOOD_LINES } from '../../docs/js/catalogue.js';
import { CLAIMS } from '../../docs/js/claims.js';

const root = new URL('../../', import.meta.url);
const read = p => fs.readFileSync(new URL(p, root));
const load = () => Whyform.load({ graphJson: read('docs/data/graph.json').toString(), wasmBytes: read('docs/vendor/relate/relate_bg.wasm') });
const sample = read('docs/data/sample-product.json').toString();

test('the sample file loads with no flags, as a draft, with the template line the build gives every product', async () => {
  const wf = await load();
  const [p, flagged] = wf.readProduct(sample);
  assert.deepEqual(flagged, []);
  wf.addProduct(p);
  wf.packFrom(OWN, 'daybreak-bar-us');
  const lines = wf.lines(OWN);
  assert.equal(Object.keys(lines).length, Object.keys(wf.lines('daybreak-bar-us')).length);
  assert.equal(lines['trust.sources'], wf.lines('daybreak-bar-us')['trust.sources']);
  assert.ok(wf.claims(OWN).every(c => c.approved === false));
  assert.equal(wf.facts(OWN).demo, false); // never labelled as our sample numbers
  assert.deepEqual(wf.facts(OWN).allergens, ['en:peanuts', 'en:soybeans']);
  assert.ok(wf.pagePlan(OWN, 'allergy-parent').length > 0);
  assert.equal(wf.query('MATCH (:Claim {id: $c})-[:IN_PACK]->(:Pack) RETURN count(*) AS n', { c: `${OWN}:trust.sources` })[0].n, 1);
});

test('a hostile name, part and rival are escaped wherever they are rendered', async () => {
  const wf = await load();
  const bad = '<img src=x onerror=alert(1)>';
  const file = JSON.parse(sample);
  Object.assign(file, { name: bad, recipe: [...file.recipe.slice(0, 5), { part: '<script>x</script>', contains: ['en:cocoa-paste'] }, 'en:no-such-thing'] });
  file.rival.name = '<b onmouseover=x>R</b>';
  const [p, flagged] = wf.readProduct(JSON.stringify(file));
  assert.deepEqual(flagged, ['en:no-such-thing']);
  wf.addProduct(p);
  wf.packFrom(OWN, 'daybreak-bar-us');
  const name = wf.productName(OWN), lines = wf.lines(OWN), facts = wf.facts(OWN), recipe = recipeNotes(wf, OWN);
  const plan = wf.pagePlan(OWN, 'allergy-parent');
  const d = { pattern: PATTERNS[0], sections: 3, example_sites: [] };
  const design = { hero: d, ...Object.fromEntries(plan.map(s => [s.concern, d])) };
  const k = decode(NEUTRAL, wf.palettes());
  const html = [renderPage({ pid: OWN, name, plan, lines, facts, recipe, design, k }), cleanPage({ pid: OWN, name, plan, lines, facts, recipe, design, k }),
    renderSurfaces({ lines }), recipeRows(wf, OWN, null), rivalNote(facts), barSvg(k, name, '', false), metaTags(lines, facts, 'us', name, 'https://x.test/'),
    brandKit(k, name, 'us').wordmarkSvg, ownNote(name, flagged)].join('\n');
  assert.ok(!/<img|<script|<b /i.test(html), html.match(/.{0,40}(<img|<script|<b ).{0,40}/i)?.[0]);
  assert.ok(!html.includes('DAYBREAK'), 'our fictional brand never lands on a person\'s product');
  assert.ok(!JSON.stringify(jsonld(facts, name, 'us', OWN)).includes('Daybreak'));
  assert.match(ownNote(name, flagged), /1 not in the taxonomy/);
});

test('a second file replaces the first; a bad file changes nothing', async () => {
  const wf = await load();
  wf.addProduct(wf.readProduct(sample)[0]);
  const before = wf.lines(OWN);
  assert.throws(() => wf.readProduct('{"name": "x"'), /The file is not JSON. Nothing was loaded./);
  assert.deepEqual(wf.lines(OWN), before);
  wf.dropProduct(OWN);
  assert.equal(wf.query('MATCH (p:Product {id: $p}) RETURN p.id AS id', { p: OWN }).length, 0);
});

test('before you change it: one walk, on the demo product and on the 1,000 real bars', async () => {
  const wf = await load();
  const data = JSON.parse(read('docs/data/catalogue.json'));
  loadCatalogue(wf, data, [data.demo.part]);
  const milk = wf.impact('Allergen', 'en:milk');
  const bars = milk.filter(r => r.catalogue);
  assert.ok(bars.length > 100 && bars.length < 1000, bars.length);
  assert.ok(bars.every(r => r.id.startsWith('off:') && r.lines.length === 0));
  assert.equal(milk.filter(r => !r.catalogue).length, 0); // the demo bars hold no milk until the whey switch
  wf.edit('daybreak-bar-us', { swap: 'en:pea-protein', with: 'en:whey-protein-isolate' });
  const after = wf.impact('Allergen', 'en:milk').find(r => r.id === 'daybreak-bar-us');
  assert.deepEqual(after.lines, Object.keys(CLAIMS).filter(c => CLAIMS[c][1].includes('allergens')).sort());
  const html = impactHtml({ label: 'milk', kind: 'Allergen', rows: wf.impact('Allergen', 'en:milk'), pid: 'daybreak-bar-us', ms: 12.3, total: data.n });
  const perBar = FOOD_LINES.filter(c => CLAIMS[c][1].some(u => impactKeys('Allergen').includes(u))).length;
  assert.match(html, new RegExp(`${(bars.length).toLocaleString('en-US')} of 1,000 real bars`));
  assert.match(html, new RegExp(`${(bars.length * perBar).toLocaleString('en-US')} lines would read it \\(${perBar} per bar\\)`));
  assert.match(html, /Relate 12 ms/);
  assert.ok(!/\ben:|off:/.test(html.replace(/<[^>]*>/g, ' ')), 'no raw ids in the words');
  assert.ok(!/safe|prevent|label check|cannot/i.test(html));
});

test('the studio wires both: an icon on the Brief (no new words on screen) and a form in the More sheet', () => {
  const html = read('docs/studio.html').toString(), js = read('docs/js/studio.js').toString();
  assert.match(html, /<button class="own-btn" type="button" id="ownBtn" aria-label="Use your own product" title="Use your own product"><span data-icon="upload"><\/span><\/button>/);
  assert.match(html, /<input type="file" id="ownFile" accept="\.json,application\/json" hidden>/);
  assert.match(html, /<a href="data\/sample-product.json" download="sample-product.json">sample file<\/a>/);
  const sheet = html.slice(html.indexOf('id="moreSheet"'), html.indexOf('id="viewShip"'));
  assert.ok(sheet.includes('<h3>Before you change it</h3>') && sheet.includes('id="impForm"'));
  assert.match(js, /'Your product, your file' : 'Fictional bar, real ingredients'/);
  assert.match(js, /'Your numbers, your file' : 'Sample numbers, fictional brand'/);
});

test('the brand follows the product, not its name: a file named Daybreak gets no mark or brand; the demo keeps both', async () => {
  const wf = await load();
  const file = { ...JSON.parse(sample), name: 'Daybreak Choco Almond Bar' };
  wf.addProduct(wf.readProduct(JSON.stringify(file))[0]);
  const k = decode(NEUTRAL, wf.palettes());
  const page = pid => renderPage({ pid, name: wf.productName(pid), plan: wf.pagePlan(pid, 'student'), lines: wf.lines(pid), facts: wf.facts(pid),
    recipe: recipeNotes(wf, pid), design: { hero: { pattern: 'split-hero', sections: 1, example_sites: [] } }, k });
  assert.ok(!page(OWN).includes('DAYBREAK'));
  assert.ok(page('daybreak-bar-us').includes('DAYBREAK'));
  assert.equal(JSON.parse(jsonld(wf.facts(OWN), wf.productName(OWN), 'us', OWN)).brand, undefined);
  assert.equal(JSON.parse(jsonld(wf.facts('daybreak-bar-us'), wf.productName('daybreak-bar-us'), 'us', 'daybreak-bar-us')).brand, 'Daybreak');
});

test('a product that fails to build puts the previous one back whole; with none before, nothing is left', async () => {
  const wf = await load();
  const count = () => wf.query('MATCH (x) RETURN count(x) AS n')[0].n + wf.query('MATCH ()-[r]->() RETURN count(r) AS n')[0].n;
  const base = count();
  const [first] = wf.readProduct(sample);
  const broken = { ...first, recipe: ['en:oat-flakes', 'en:no-such-thing'] }; // skips readProduct, so the build throws
  assert.throws(() => wf.replaceOwn(broken, 'daybreak-bar-us'), /unknown ingredient/);
  assert.equal(count(), base);
  wf.replaceOwn(first, 'daybreak-bar-us');
  const lines = wf.lines(OWN), full = count();
  assert.throws(() => wf.replaceOwn(broken, 'daybreak-bar-us', { product: first, ref: 'daybreak-bar-us' }), /unknown ingredient/);
  assert.deepEqual(wf.lines(OWN), lines);
  assert.equal(count(), full);
});

test('the walk opens on almond before a change and on milk after the whey switch; both reach the demo bar', async () => {
  const wf = await load(), US = 'daybreak-bar-us';
  assert.equal(impactDefault(wf, null), 'almond');
  assert.ok(wf.impact('Ingredient', 'en:almond').find(r => r.id === US).lines.length > 0);
  const change = { swap: 'en:pea-protein', with: 'en:whey-protein-isolate' };
  const res = wf.edit(US, change);
  assert.equal(impactDefault(wf, { ...res, change }), 'milk');
  assert.ok(wf.impact('Allergen', 'en:milk').find(r => r.id === US).lines.length > 0);
  assert.equal(impactDefault(wf, { change: { fact: 'mrp', value: 30 } }), 'almond');
  const html = read('docs/studio.html').toString(), js = read('docs/js/studio.js').toString();
  assert.match(html, /placeholder="An ingredient or allergen, such as milk" autocomplete="off" value="almond"/);
  assert.match(js, /'That is not in the graph\. Try milk or almond\.'/);
  assert.match(js, /const start = impactDefault\(wf, state\.lastEdit, pid\(\)\);/);
  // Task 77: on a product with no almond the walk opens on its own first ingredient, and a part's chip shows only on a recipe with that part
  assert.equal(impactDefault(wf, null, US), 'almond');
  const [own] = wf.readProduct(JSON.stringify({ name: 'Plain oat bar', recipe: ['en:oat-flakes', 'en:honey'], pricing: { mrp: 30, sale_pct: 0, code_pct: 0, ship_threshold: 35, ship_fee: 6, emi_months: 4, return_days: 30 } }));
  wf.replaceOwn(own, US);
  assert.equal(impactDefault(wf, null, 'my-product'), 'oat flakes');
  assert.match(js, /b\.hidden = Boolean\(part\) && !wf\.recipe\(pid\(\)\)\.some\(x => x\.kind === 'part' && x\.name === part\);/);
  assert.match(js, /\$\('#rivalNote'\)\.innerHTML = f\.rival_name \? rivalNote\(f\) : '';/); // no "at \$0. Contains no listed allergens." with no rival
});

test('the sample file says it is a sample', () => {
  assert.equal(JSON.parse(sample).note, 'Sample file. Replace with your own product.');
});
