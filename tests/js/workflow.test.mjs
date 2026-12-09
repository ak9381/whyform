// The studio workflow (PROBLEM-AND-UX.md section 3): the rail, the section why (role card, pattern problem, kept),
// the source at the end of every food why path, the reader cards and the undo of a change.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Whyform } from '../../docs/js/engine.js';
import { STEPS } from '../../docs/js/journey.js';
import { readerName } from '../../docs/js/labels.js';
import { NEUTRAL, PATTERNS, decode, renderPage } from '../../docs/js/page.js';
import { recipeNotes, sectionRoles, topWorry, keepSlots, pathHtml, whyParts, undoOf, nodeCard, surfaceOf, askFirst, ttSumHtml } from '../../docs/js/views.js';

const root = new URL('../../', import.meta.url);
const read = p => fs.readFileSync(new URL(p, root));
const load = () => Whyform.load({ graphJson: read('docs/data/graph.json').toString(), wasmBytes: read('docs/vendor/relate/relate_bg.wasm') });
const text = html => html.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ');
const US = 'daybreak-bar-us', WHEY = { swap: 'en:pea-protein', with: 'en:whey-protein-isolate' };

test('workflow: the rail is the seven steps of the copy deck, in order', () => {
  assert.deepEqual(STEPS, ['brief', 'graph', 'taste', 'reader', 'design', 'true', 'grow']);
  const html = read('docs/studio.html').toString();
  const rail = [...html.matchAll(/data-step="(\w+)"[^>]*>(.+?)<\/button>/g)].map(m => [m[1], m[2].replace(/<[^>]+>/g, '')]); // the visible words; "graph" hides on a phone
  assert.deepEqual(rail, [['brief', 'Brief'], ['graph', 'Domain graph'], ['taste', 'Taste'], ['reader', 'Reader'], ['design', 'Design'], ['true', 'Keep it true'], ['grow', 'Grow']]);
  assert.doesNotMatch(html, /role="tab"|Show sources|Audience|>Ship</);
  assert.doesNotMatch(read('docs/js/studio.js').toString(), /\bprompt\(/); // inline controls, never a browser dialog
});

test('workflow: role and pattern cards carry no long dash, and every rendered section why has none', async () => {
  const wf = await load();
  for (const c of [...Object.values(wf.roleCards()), ...Object.values(wf.patternCards())]) {
    assert.doesNotMatch(JSON.stringify(c), /[–—]/, c.id);
  }
  for (const v of wf.viewers()) {
    const plan = wf.pagePlan(US, v.id), roles = sectionRoles(wf, plan);
    assert.ok(roles.hero?.name, 'the hero has a page-job role');
    for (const pattern of PATTERNS) {
      const d = { pattern, sections: 3, nearest: [1, 2, 3], example_sites: ['ideo'] };
      const design = { hero: d, ...Object.fromEntries(plan.map(s => [s.concern, d])) };
      const html = renderPage({ name: 'Bar', plan, lines: wf.lines(US), facts: wf.facts(US), recipe: recipeNotes(wf, US), design,
        k: decode(NEUTRAL, wf.palettes()), cards: wf.patternCards(), roles, kept: topWorry(wf, v.id), showWhy: true });
      assert.doesNotMatch(text(html), /[–—]/, `${v.id} ${pattern}`);
    }
  }
});

test('workflow: each section why shows its role card, its pattern problem, the kept line and the hypothesis label', async () => {
  const wf = await load();
  const plan = wf.pagePlan(US, 'allergy-parent'), roles = sectionRoles(wf, plan);
  const d = { pattern: 'faq-accordion', sections: 3, nearest: [1, 2, 3], example_sites: ['ideo'] };
  const design = { hero: { ...d, pattern: 'split-hero' }, ...Object.fromEntries(plan.map(s => [s.concern, d])) };
  const args = { name: 'Bar', plan, lines: wf.lines(US), facts: wf.facts(US), recipe: recipeNotes(wf, US), design,
    k: decode(NEUTRAL, wf.palettes()), cards: wf.patternCards(), roles, kept: topWorry(wf, 'allergy-parent') };
  const t = text(renderPage({ ...args, showWhy: true }));
  assert.equal(topWorry(wf, 'allergy-parent'), 'allergy');
  assert.match(t, /Objection handling\. Anticipates the specific reasons/);
  assert.match(t, /Buyer worry: But what about the thing that usually goes wrong\?/);
  assert.match(t, /Pattern: Need to show both a clear value proposition/);
  assert.match(t, /allergy ← faq accordion ← 3 real sections near the ring/);
  assert.equal((t.match(/Kept: the allergy answer, the top worry for this reader\./g) || []).length, 1);
  assert.equal((t.match(/A design hypothesis, not a measured result\./g) || []).length, plan.length + 2); // hero, sections, colours
  assert.match(t, /colours ← Kokum and Cream/);
  assert.doesNotMatch(t, /blocked|lost|best/i);
  assert.doesNotMatch(text(renderPage({ ...args, showWhy: false })), /hypothesis|Kept:|Buyer worry/); // all behind the one Why control
});

test('workflow: a slot with no section near the ring keeps its last one', () => {
  const last = { hero: { pattern: 'split-hero' }, allergy: { pattern: 'faq-accordion' } };
  const { design, kept } = keepSlots({ hero: { pattern: 'campaign-hero' } }, last, ['hero', 'allergy']);
  assert.deepEqual(design, { hero: { pattern: 'campaign-hero' }, allergy: { pattern: 'faq-accordion' } });
  assert.deepEqual(kept, ['allergy']);
  assert.deepEqual(keepSlots({ hero: 1 }, {}, ['hero']).kept, []);
});

test('workflow: every food why path ends with its source line, linked to the pinned taxonomy file', async () => {
  const wf = await load();
  const res = wf.edit(US, WHEY);
  const pin = wf.query('MATCH (s:Source {id: "off"}) RETURN s.pinned AS p')[0].p;
  for (const line of res.lines) {
    const html = pathHtml(wf, line, WHEY);
    const last = line.path.at(-2), n = wf.query('MATCH (i:Ingredient {id: $i}) RETURN i.line AS n', { i: last })[0].n;
    assert.ok(html.includes(`href="https://github.com/openfoodfacts/openfoodfacts-server/blob/${pin}/taxonomies/food/ingredients.txt#L${n}"`), line.claim);
    assert.match(text(html), new RegExp(`Source: Open Food Facts ingredients taxonomy, line ${n}`));
  }
  const t = text(pathHtml(wf, res.lines.find(l => l.claim === 'faq.allergens'), WHEY));
  assert.match(t, /The recipe changed/);
  assert.match(t, /whey protein isolate now contains/);
  assert.match(t, /milk proteins carries milk/);
  assert.match(t, /Allergy answer rewritten/);
});

test('workflow: the result lines use the copy deck', async () => {
  const wf = await load();
  const planBefore = wf.pagePlan(US, 'allergy-parent').map(s => s.concern);
  const res = wf.edit(US, WHEY);
  const ctx = { planBefore, deep: wf.conflicts(US, 'allergy-parent'), oneHopAfter: wf.conflicts(US, 'allergy-parent', 0) };
  const p = whyParts(res, WHEY, ctx, wf.pagePlan(US, 'allergy-parent'));
  assert.equal(p.sum, `${res.lines.length} lines rewritten.`); // the parent's page already led with the allergy answer
  const gym = whyParts(res, WHEY, { ...ctx, planBefore: ['diet', 'compare'] }, wf.pagePlan(US, 'gym-regular'));
  assert.equal(gym.sum, `${res.lines.length} lines rewritten. The compare answer moved to the top.`);
  const t = text(p.body + p.more);
  assert.match(t, /One hop finds nothing\. The graph finds milk 2 hops up\./);
  assert.match(t, /Kept: the returns answer[^.]*\. Approved and still true\./);
  assert.match(t, /Approved, now untrue: [^.]+\. Rewritten\./);
  assert.doesNotMatch(p.body, /id="whyList"[^>]*hidden/); // the list is open behind Why
  const sum = text(ttSumHtml(res, WHEY, ctx));
  assert.match(sum, /^ ?11 lines rewritten whey milk 2 hops 1 kept 11 lines rewritten\. One hop finds nothing\. The graph finds milk 2 hops up: /);
  assert.equal((ttSumHtml(res, WHEY, ctx).match(/<li/g) || []).length, 4, 'four dots: the changed ingredient to the allergen');
  const none = whyParts({ lines: [], changed_facts: [], untouched_approved: [] }, { fact: 'mrp' }, { planBefore, deep: [], oneHopAfter: [] }, wf.pagePlan(US, 'allergy-parent'));
  assert.equal(none.sum, 'Nothing depended on that. No lines changed.');
});

test('workflow: undo puts the recipe, the lines and their approvals back', async () => {
  const wf = await load();
  const before = wf.claims(US).map(c => [c.key, c.shown, c.approved]);
  const res = wf.edit(US, WHEY);
  wf.edit(US, undoOf(WHEY));
  for (const l of res.lines.filter(x => x.was_approved)) wf.approve(US, l.claim, l.before);
  assert.deepEqual(wf.claims(US).map(c => [c.key, c.shown, c.approved]), before);
  assert.deepEqual(undoOf({ add: 'en:milk-solids', part: 'chocolate chips' }), { remove: 'en:milk-solids', part: 'chocolate chips' });
  assert.deepEqual(undoOf({ fact: 'mrp', value: 30 }, { mrp: 40 }), { fact: 'mrp', value: 40 });
});

test('workflow: reader cards, node cards and the preview switch read plainly', async () => {
  const wf = await load();
  assert.deepEqual(wf.viewers().map(v => readerName(v)), ['A parent buying for a child with a milk allergy', 'A gym regular', 'A gift buyer who avoids nuts', 'A student']);
  assert.equal(askFirst(wf, US, 'allergy-parent'), 'Asks first: is it safe for someone with an allergy?');
  const card = text(nodeCard(wf, { label: 'Ingredient', id: 'en:whey-protein', key: 'Ingredient|en:whey-protein' }));
  assert.match(card, /^ ?whey protein A kind of milk proteins\. Source: Open Food Facts ingredients taxonomy, line \d+/);
  assert.match(text(nodeCard(wf, { label: 'Recall', id: 'F-0001-2025' })), /FDA recall F-0001-2025 Source: openFDA, record F-0001-2025/);
  assert.deepEqual(['hero.badges', 'ad.diet', 'seo.title', 'jsonld.offer', 'aeo.answer', 'email.subject'].map(surfaceOf), ['page', 'ads', 'google', 'google', 'ai', 'email']);
});

test('fix round 1: a one-row zigzag has no empty art; the rival reads mid-sentence; Grow cards say Show', async () => {
  const wf = await load();
  const plan = wf.pagePlan(US, 'allergy-parent');
  const d = { pattern: 'zigzag-features', sections: 3 };
  const html = renderPage({ name: 'Bar', plan, lines: wf.lines(US), facts: wf.facts(US), recipe: recipeNotes(wf, US),
    design: { hero: { pattern: 'split-hero' }, compare: d }, k: decode(NEUTRAL, wf.palettes()), showWhy: false });
  const zig = html.slice(html.indexOf('data-concern="compare"'));
  assert.match(zig, /t-zig-row single/);
  assert.doesNotMatch(zig.slice(0, zig.indexOf('</section>')), /t-zig-art/);
  assert.match(wf.lines(US)['compare.rival'], /^Unlike the usual protein bar/);
  const js = read('docs/js/studio.js').toString();
  assert.match(js, /class="g-card\$\{[^}]+\}" data-why="\$\{surf\}">/); // a Grow card is one real button that opens its surface
  assert.doesNotMatch(js, /data-why="\$\{surf\}"[^>]*>Why</);
});

test('visual first: every honesty label keeps its short form on the first layer, and no claim of a run or approval', () => {
  const html = read('docs/studio.html').toString(), landing = read('docs/index.html').toString();
  const visible = h => h.replace(/<(script|style)[\s\S]*?<\/\1>/g, ' ');
  for (const label of ['Fictional bar, real ingredients', 'No AI model ran', 'Structure only. No affiliation.', 'Sample numbers, fictional brand',
    '<span class="ship-note">Drafts for a person</span>', 'Real data, by code or recall number. Drafts for a person.']) assert.ok(html.includes(label), label);
  assert.ok(landing.includes('Fictional brand, real ingredient data'));
  // the More sheet opens with its label, before any real data in it
  assert.ok(html.indexOf('Real data, by code or recall number.') < html.indexOf('id="recallBtn"'));
  for (const bad of [/\bprevents?\b/i, /\bsafe\b/i, /\bcompliant\b/i, /\bagent ran\b/i, /owner approved/i]) assert.doesNotMatch(visible(html), bad);
  // one Why per step, real buttons that toggle
  const whys = html.match(/<button class="pill small ghost why-btn" type="button"[^>]*aria-pressed="false">Why<\/button>/g) || [];
  assert.equal(whys.length, 7, 'brief, graph, pairs, taste result, reader, grow and the preview bar');
});

test('fix round 1: the Design tile counts real design parts; the schema line is only behind Why; graph labels wait for hover or focus', async () => {
  const wf = await load();
  const { designParts, builtFrom } = await import('../../docs/js/sources.js');
  const vt = builtFrom(wf).find(r => r.id === 'vt'), parts = designParts(wf);
  assert.deepEqual(parts.map(p => p[0]), ['genres', 'palettes', 'components', 'tells']);
  assert.equal(parts.reduce((a, [, n]) => a + n, 0), vt.nodes, 'the tile number is the sum of the parts it names');
  const js = read('docs/js/studio.js').toString(), css = read('docs/css/studio.css').toString(), html = read('docs/studio.html').toString();
  assert.match(js, /vt: \['grid', 'Design parts', 'ochre'\]/);
  assert.match(css, /\.journey \.step-path \{ display: none; \}/);
  assert.equal((html.match(/data-schema aria-hidden="true"/g) || []).length, 8);
  assert.match(css, /#graphHost \.gc-t:not\(\.gc-serif\) \{ opacity: 0;/);
  assert.match(css, /#graphHost \.gc-n:hover \.gc-t, #graphHost \.gc-n:focus \.gc-t/);
});

// Task 76 (judges G and H, live round): source pins for the fixes that have no DOM harness.
test('task 76: real data sits on the step, the sheet cannot be covered, no dead switch, no "every claim", dark cards keep dark ink', () => {
  const html = read('docs/studio.html').toString(), js = read('docs/js/studio.js').toString(), css = read('docs/css/studio.css').toString();
  const facts = html.slice(html.indexOf('id="viewFacts"'), html.indexOf('id="moreSheet"')), sheet = html.slice(html.indexOf('id="moreSheet"'), html.indexOf('id="viewShip"'));
  for (const id of ['recallBtn', 'barMiss', 'catBtn', 'recallOut', 'barOut']) { assert.ok(facts.includes(`id="${id}"`), id); assert.ok(!sheet.includes(`id="${id}"`), id); }
  assert.ok(facts.indexOf('id="trueNext"') < facts.indexOf('id="why"')); // Next keeps its place when the path is drawn
  assert.match(css, /@media \(min-width: 981px\) \{[^@]*\.sheet \{ position: static;[^@]*\.left:has\(#moreSheet:not\(\[hidden\]\)\) #viewFacts \{ display: none; \}/);
  assert.match(js, /\$\('#ownSwitch'\)\.hidden = !mine;\n  if \(mine\) for \(const el of \[\$\('#swapChips'\), \$\('#chainEmpty'\)\]\) el\.hidden = true;/);
  assert.doesNotMatch(html + js, /every claim/i);
  assert.match(css, /\.right2\.sc-dark \.sf \{ color: var\(--wf-ink\); \}/);
  assert.match(js, /if \(busy\) \{ queue\.push\(opts\.indexOf\(o\)\); return; \}/); // a fast tap is kept for the next pair
  assert.match(js, /in the store, \$\{here\.toLocaleString\('en-US'\)\} in this tab/);
  assert.doesNotMatch(js + read('docs/index.html').toString(), /a model we trained/i);
  assert.match(read('docs/js/hood.js').toString(), /first \$\{SHOWN_ROWS\} of up to \$\{MAX_ROWS\} shown/);
});
