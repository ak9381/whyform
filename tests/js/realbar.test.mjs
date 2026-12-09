// Task 68: the Grow downloads (page.html, ads.csv) and a real Open Food Facts bar taken through all seven studio steps.
// The two files this walk produces are committed in results/real-bar/ and compared byte for byte here.
// To write them again after a deliberate change: REAL_BAR_WRITE=1 node --test tests/js/realbar.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Whyform, OWN } from '../../docs/js/engine.js';
import { NEUTRAL, decode, cleanPage, renderSurfaces } from '../../docs/js/page.js';
import { recipeNotes, keepSlots, undoOf } from '../../docs/js/views.js';
import { metaTags, jsonld, adsCsv, pageDoc, OFF_CREDIT } from '../../docs/js/shippack.js';
import { REAL_BAR, NOT_IN_SLICE, SOYA_NOTE, realLabel, realName, realProduct, soyaGap, recipeIds, productNote } from '../../docs/js/catalogue.js';
import { STEPS } from '../../docs/js/journey.js';

const root = new URL('../../', import.meta.url);
const read = p => fs.readFileSync(new URL(p, root));
const load = () => Whyform.load({ graphJson: read('docs/data/graph.json').toString(), wasmBytes: read('docs/vendor/relate/relate_bg.wasm') });
const data = JSON.parse(read('docs/data/catalogue.json'));
const usesOf = (wf, pid) => Object.fromEntries(wf.query('MATCH (cl:Claim {product: $p})-[:USES]->(f:Fact) RETURN cl.key AS k, collect(f.key) AS f ORDER BY k', { p: pid }).map(r => [r.k, r.f])); // studio.js usesOf

// RFC 4180, the reading side: quoted fields, doubled quotes, CRLF rows.
function parseCsv(text) {
  const rows = [];
  let row = [], cur = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { cur += '"'; i++; } else if (c === '"') quoted = false; else cur += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') { row.push(cur); cur = ''; } else if (c === '\r' && text[i + 1] === '\n') { row.push(cur); rows.push(row); row = []; cur = ''; i++; } else cur += c;
  }
  assert.equal(cur, '', 'the file ends with a row break');
  return rows;
}

test('ads.csv round-trips: a comma, a quote and a line break survive, and a formula is not run', () => {
  const lines = {
    'ad.diet': 'Vegan | No dairy ingredients | Snack, "without" guesswork\nVegan. No dairy ingredients, none.',
    'ad.price': '10% off today\n10% off today. 30-day easy returns.',
    'seo.title': 'Oat, honey & "nut" bar', 'seo.description': 'Line one\nline two', 'aeo.answer': '=SUM(A1)', 'email.subject': 'Hello',
  };
  const csv = adsCsv(lines, { 'ad.diet': ['vegan', 'allergens'], 'seo.title': ['name'] }, 'A note, with a comma');
  assert.ok(csv.startsWith('surface,line,text,uses_facts\r\n'));
  const rows = parseCsv(csv);
  assert.ok(rows.every(r => r.length === 4), 'four cells in every row');
  const at = (s, l) => rows.find(r => r[0] === s && r[1] === l);
  assert.deepEqual(at('ad', 'headline 3'), ['ad', 'headline 3', 'Snack, "without" guesswork', 'allergens vegan']);
  assert.deepEqual(at('ad', 'headline 4'), ['ad', 'headline 4', '10% off today', '']);
  assert.equal(at('ad', 'description 1')[2], 'Vegan. No dairy ingredients, none.');
  assert.deepEqual(at('google', 'title'), ['google', 'title', 'Oat, honey & "nut" bar', 'name']);
  assert.equal(at('google', 'description')[2], 'Line one\nline two');
  assert.equal(at('ai answer', 'answer')[2], "'=SUM(A1)");
  assert.deepEqual(rows.slice(-2), [['credit', 'label', 'A note, with a comma', ''], ['credit', 'source', OFF_CREDIT, '']]);
  // too few true lines for an ad: one row says so, the other surfaces stay
  const few = parseCsv(adsCsv({ 'ad.diet': 'Vegan', 'seo.title': 'T' }));
  assert.deepEqual(few.slice(1), [['ad', 'none', 'Not enough true lines for an ad yet', ''], ['google', 'title', 'T', ''], ['credit', 'source', OFF_CREDIT, '']]);
});

test('a real bar through all seven steps, Brief to the downloaded page.html and ads.csv', async () => {
  const wf = await load();
  const bar = data.products.find(p => p[0] === REAL_BAR), viewer = 'allergy-parent', market = 'us';
  const walked = [];

  // 1 Brief: the bar by code, through the own-product path, with sample prices
  assert.equal(realProduct(data, '0'), null, NOT_IN_SLICE);
  const [product, flagged] = wf.readProduct(JSON.stringify(realProduct(data, REAL_BAR)));
  assert.deepEqual(flagged, [], 'every published ingredient is in the graph, so "Ingredient list as published" is true');
  wf.replaceOwn(product, 'daybreak-bar-us');
  const name = wf.productName(OWN);
  assert.equal(name, `Real bar ${REAL_BAR}`);
  // Task 77: all we hold is the published list, so the "no ..." lines say so and the slogan gives way to where the words come from
  assert.equal(wf.facts(OWN).listed, true);
  for (const [k, t] of Object.entries(wf.lines(OWN))) { assert.doesNotMatch(t ?? '', /guesswork/, k); assert.doesNotMatch(t ?? '', /No (dairy|nut) ingredients(?! listed)/, k); }
  assert.equal(wf.lines(OWN)['ad.diet'], 'No dairy ingredients listed | No nut ingredients listed\nNo dairy ingredients listed. No nut ingredients listed. Read from the ingredient list.');
  assert.equal(wf.facts('daybreak-bar-us').listed, undefined, 'no demo product gains a fact');
  assert.equal(wf.facts(OWN).demo, false);
  walked.push('brief');

  // 2 Graph: its corner of the graph holds every published ingredient; the walk finds every allergen the bar declares
  const hood = wf.neighbourhood(OWN, 4);
  for (const id of bar[2]) assert.ok(hood.nodes.some(n => n.label === 'Ingredient' && n.id === id), id);
  assert.deepEqual(wf.facts(OWN).allergens, [...bar[3]].sort(), 'the walk gives exactly the allergens the bar declares');
  assert.ok(bar[3].length > 0 && !soyaGap(bar[2], wf.facts(OWN).allergens), 'no listed soya without soybeans in the allergen line');
  walked.push('graph');

  // 3 Taste: skipped pairs, so the middle of the map and the neutral style (studio.js posFor, styleAt, finishTaste)
  const pts = wf.sectionMap(market), xs = pts.map(p => p.x), ys = pts.map(p => p.y);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const [x, y] = [x1 - 0.5 * (x1 - x0) * 0.8 - (x1 - x0) * 0.1, y0 + 0.5 * (y1 - y0) * 0.8 + (y1 - y0) * 0.1];
  wf.saveTaste(OWN, { ...NEUTRAL, density: 0.5, signal: 0.5 });
  const k = decode({ ...NEUTRAL, density: 1 - (x - x0) / (x1 - x0), signal: (y - y0) / (y1 - y0) }, wf.palettes());
  walked.push('taste');

  // 4 Reader: the default reader; the page answers their worries
  const plan = wf.pagePlan(OWN, viewer);
  assert.ok(plan.length > 0);
  walked.push('reader');

  // 5 Design: real sections near the ring (studio.js designFor: cells of 0.03)
  const CELL = 0.03, found = wf.designAt(OWN, viewer, Math.round(x / CELL) * CELL, Math.round(y / CELL) * CELL, plan);
  const { design } = keepSlots(found, {}, ['hero', ...plan.map(s => s.concern)]);
  assert.ok(design.hero, 'the hero has a section');
  walked.push('design');

  // 6 Keep it true: one ingredient changes, the lines follow with a path; the change is undone, so the files are the bar as published
  const before = wf.lines(OWN), change = { add: 'en:egg' };
  const res = wf.edit(OWN, change);
  assert.ok(res.lines.some(l => l.claim === 'faq.allergens' && /eggs/.test(l.after) && l.path.length), 'the allergen line follows the recipe');
  wf.edit(OWN, undoOf(change));
  assert.deepEqual(wf.lines(OWN), before);
  walked.push('true');

  // 7 Grow: the two downloads
  const lines = wf.lines(OWN), facts = wf.facts(OWN), note = realLabel(REAL_BAR);
  const body = cleanPage({ pid: OWN, name, plan, lines, facts, recipe: recipeNotes(wf, OWN), design, k });
  const html = pageDoc({ tags: metaTags(lines, facts, market, name, `https://example.com/bar-${REAL_BAR}`), schema: jsonld(facts, name, market, OWN),
    css: read('docs/css/whyform.css').toString(), body, note: `${note} ${OFF_CREDIT}` });
  const csv = adsCsv(lines, usesOf(wf, OWN), note);
  walked.push('grow');
  assert.deepEqual(walked, STEPS);

  // honest labels: real data with sample prices, by code, with the licence credit; never the catalogue name or our fictional brand
  assert.equal(note, `Real Open Food Facts bar ${REAL_BAR}. Ingredient list as published. Sample prices. Not the maker's page.`);
  const rows = parseCsv(csv);
  assert.deepEqual(rows[0], ['surface', 'line', 'text', 'uses_facts']);
  assert.ok(rows.length > 4 && rows.every(r => r.length === 4));
  assert.ok(rows.filter(r => r[0] === 'ad' && r[1].startsWith('headline')).length >= 3 && rows.filter(r => r[0] === 'ad' && r[1].startsWith('description')).length >= 2, 'the sample bar earns an ad under the ad rule');
  assert.deepEqual(rows.slice(-2), [['credit', 'label', note, ''], ['credit', 'source', OFF_CREDIT, '']]);
  assert.ok(html.includes(`${note} ${OFF_CREDIT}`) && /ODbL/.test(html));
  assert.match(html, /^<!doctype html>/);
  const screens = [html, csv, renderSurfaces({ lines }), JSON.stringify(hood.nodes.filter(n => n.label !== 'Ingredient'))].join('\n');
  assert.ok(bar[1].length > 12 && !screens.toLowerCase().includes(bar[1].toLowerCase()), 'the catalogue name is never shown');
  assert.ok(!/daybreak/i.test(html + csv), 'our fictional brand is not on a real bar');
  assert.ok(!/[–—]/.test(csv + note));

  for (const [file, text] of [['page.html', html], ['ads.csv', csv]]) {
    const at = new URL(`results/real-bar/${file}`, root);
    if (process.env.REAL_BAR_WRITE) fs.writeFileSync(at, text);
    assert.equal(fs.readFileSync(at, 'utf8'), text, `results/real-bar/${file} is what the walk produces`);
  }
  const noteFile = read('results/real-bar/NOTE.txt').toString();
  assert.equal(noteFile.trim().split('\n').length, 3);
  assert.ok(noteFile.includes(REAL_BAR) && noteFile.includes("sample prices; not the maker's page"));
});

test('the studio wires it: the two Grow downloads, the Brief chip and real bar, the label, and ?demo=design', () => {
  const html = read('docs/studio.html').toString(), js = read('docs/js/studio.js').toString();
  assert.match(html, /<button class="pill red" type="button" data-dl="page\.html">Download page \(HTML\)<\/button>/);
  assert.match(html, /<button class="pill red" type="button" data-dl="ads\.csv">Download ads \(CSV\)<\/button>/);
  assert.match(html, /<span class="chip-label">Food pack today<\/span>/);
  assert.match(html, /id="realCode"[^>]*value="0001600431010">\s*<button class="pill small" type="submit" id="realBtn">Try a real bar<\/button>/);
  assert.match(html, /<p class="real-label" id="realLabel" hidden><\/p>/);
  assert.equal(NOT_IN_SLICE, 'That code is not in the 1,000-bar slice.');
  assert.equal(data.n, 1000);
  assert.match(js, /DEMO = \['whey', 'ghee', 'design'\]\.includes\(DEMO_AT\)/);
  assert.match(js, /'ads\.csv': \['text\/csv', \(\) => adsCsv\(l, usesOf\(\), noteNow\(\)\)\]/);
  assert.match(js, /for \(const file of \['page\.html', 'ads\.csv',/);
  // no catalogue name is ever put on the page: the real bar is read through realProduct, which names it by code
  const p = realProduct(data, REAL_BAR);
  assert.equal(p.name, realName(REAL_BAR)); assert.equal(p.name, `Real bar ${REAL_BAR}`); assert.equal(p.listed, true);
  assert.ok(!JSON.stringify(p).includes(data.products.find(b => b[0] === REAL_BAR)[1]));
});

test('fix round 1: the pick is the script\'s; a bar that lists soya with no soybeans in the walk says so; a real bar never renames a demo bar', async () => {
  const pick = JSON.parse(read('results/real-bar/selection.json'));
  assert.equal(pick.picked.code, REAL_BAR, 'node scripts/pick_real_bar.mjs');
  const { list_en_soya: m, walk_misses_soybeans: n, of_those_declare_soybeans: k } = pick.soya;
  assert.ok(read('results/DETAILS.md').toString().includes(`on ${n} of the ${m} bars that list it, and ${k} of those ${n} declare soybeans`), 'DETAILS.md publishes the soya gap as measured');
  // bar 00102469 lists en:soya and the walk reaches no soybeans: its label, page and CSV carry the caveat
  const wf = await load();
  const [product] = wf.readProduct(JSON.stringify(realProduct(data, '00102469')));
  wf.replaceOwn(product, 'daybreak-bar-us');
  assert.ok(product.recipe.includes('en:soya') && !/soy/.test(wf.lines(OWN)['faq.allergens']));
  assert.equal(soyaGap(product.recipe, wf.facts(OWN).allergens), true);
  assert.equal(soyaGap(['en:soya'], ['en:soybeans']), false);
  assert.equal(soyaGap(['en:oat'], []), false);
  assert.doesNotMatch(SOYA_NOTE, /[\u2013\u2014]/);
  const js = read('docs/js/studio.js').toString();
  // I1, then Task 77: with a real bar on screen, rename names that bar only (the typed name, or "Real bar {code}" when empty): no demo bar takes it and nothing is saved
  const real = js.slice(js.indexOf('function rename(value) {'), js.indexOf("  const name = checkFact('name', value);"));
  assert.match(real, /if \(isReal\(\)\) \{/);
  assert.match(real, /checkFact\('name', value\.trim\(\) \|\| realName\(realCode\)\)/);
  assert.match(real, /wf\.edit\(OWN, \{ fact: 'name', value: name \}\);\n    return;/);
  assert.doesNotMatch(real, /save\(|PRODUCT/);
  assert.doesNotMatch(js, /nameIn\.readOnly/); // the field is open on a real bar
  wf.edit(OWN, { fact: 'name', value: 'Oat and honey bar' }); // the typed name reaches the lines that carry the name
  assert.match(wf.lines(OWN)['seo.title'], /^Oat and honey bar/);
  assert.match(js, /syncPills\(\); if \(own\) startBrief\(\); else paint\(\);/); // switching market on Brief redraws the name and label for that market's product
});

test('fix round 2: the label is read from the graph as it is now: "edited here" after a recipe edit on a real bar, and the soya caveat for any product', async () => {
  const wf = await load();
  const now = (pid, code = null, published = []) => productNote({ code, published, ids: recipeIds(wf.recipe(pid)), allergens: wf.facts(pid).allergens });
  // a real bar: as published, edited, undone
  const [product] = wf.readProduct(JSON.stringify(realProduct(data, REAL_BAR)));
  wf.replaceOwn(product, 'daybreak-bar-us');
  assert.equal(now(OWN, REAL_BAR, product.recipe), realLabel(REAL_BAR));
  wf.edit(OWN, { add: 'en:egg' });
  assert.equal(now(OWN, REAL_BAR, product.recipe), `Real Open Food Facts bar ${REAL_BAR}. Edited here from the published list. Sample prices. Not the maker's page.`);
  wf.edit(OWN, { remove: 'en:egg' });
  assert.equal(now(OWN, REAL_BAR, product.recipe), realLabel(REAL_BAR), 'an undo reads as published again');
  // the caveat is recomputed after every edit: soya added, then an ingredient the taxonomy does tag
  wf.edit(OWN, { remove: 'en:soya-lecithin' });
  assert.ok(!now(OWN, REAL_BAR, product.recipe).includes(SOYA_NOTE));
  wf.edit(OWN, { add: 'en:soya' });
  assert.ok(now(OWN, REAL_BAR, product.recipe).endsWith(`Edited here from the published list. Sample prices. Not the maker's page. ${SOYA_NOTE}`));
  assert.ok(!/soy/.test(wf.lines(OWN)['faq.allergens']), 'the allergen line leaves soy out, which is why the caveat is there');
  wf.edit(OWN, { add: 'en:soya-lecithin' });
  assert.ok(!now(OWN, REAL_BAR, product.recipe).includes(SOYA_NOTE), 'soybeans are in the walk again');
  // a person's own file that lists en:soya, inside a part: the caveat alone, no real-bar line
  const file = JSON.parse(read('docs/data/sample-product.json'));
  file.recipe = ['en:oat-flakes', 'en:honey', { part: 'coating', contains: ['en:sugar', 'en:soya'] }];
  delete file.rival;
  const [mine] = wf.readProduct(JSON.stringify(file));
  wf.replaceOwn(mine, 'daybreak-bar-us');
  assert.equal(now(OWN), SOYA_NOTE);
  // a demo bar: no label until an edit brings the gap in
  assert.equal(now('daybreak-bar-us'), '');
  wf.edit('daybreak-bar-us', { add: 'en:soya' });
  assert.equal(now('daybreak-bar-us'), soyaGap(recipeIds(wf.recipe('daybreak-bar-us')), wf.facts('daybreak-bar-us').allergens) ? SOYA_NOTE : '');
  // the studio reads this one function for the rail label, page.html and ads.csv, and again after every edit and undo (no DOM harness: source pins)
  const js = read('docs/js/studio.js').toString();
  assert.match(js, /const noteNow = \(\) => productNote\(\{ code: isReal\(\) \? realCode : null, published: isReal\(\) \? own\.product\.recipe : \[\], ids: recipeIds\(wf\.recipe\(pid\(\)\)\), allergens: wf\.facts\(pid\(\)\)\.allergens \}\);/);
  assert.match(js, /function renderFacts\(\) \{\n  ownLabels\(\);/);
  assert.match(js, /note: noteNow\(\) && `\$\{noteNow\(\)\} \$\{OFF_CREDIT\}`/);
  assert.match(js, /adsCsv\(l, usesOf\(\), noteNow\(\)\)/);
  assert.match(js, /\$\('#realLabel'\)\.hidden = !note;/);
});
