// Every string a person reads, rendered: page templates, surfaces, why panels, audience, recipe, real bars and the
// landing tab panels, for both demo products, before and after each try chip. Tags (and with them every title and data
// attribute) are stripped; the text must carry no taxonomy id, no snake_case fact key and no claim id.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Whyform } from '../../docs/js/engine.js';
import { CLAIMS } from '../../docs/js/claims.js';
import { NEUTRAL, PATTERNS, decode, renderPage, cleanPage, renderSurfaces } from '../../docs/js/page.js';
import { recipeNotes, recipeRows, rivalNote, audienceHtml, whyParts, pathHtml, barHtml, causeHtml, vpathHtml, landingPaths, sectionRoles, topWorry, askFirst, ttSumHtml } from '../../docs/js/views.js';
import { readerName } from '../../docs/js/labels.js';
import { loadCatalogue, touched, apply, cause, allergenPath, barSets, oneHopMiss } from '../../docs/js/catalogue.js';

const root = new URL('../../', import.meta.url);
const read = p => fs.readFileSync(new URL(p, root));
const load = () => Whyform.load({ graphJson: read('docs/data/graph.json').toString(), wasmBytes: read('docs/vendor/relate/relate_bg.wasm') });
const text = html => html.replace(/<(script|style|title)[\s\S]*?<\/\1>/g, ' ').replace(/<[^>]*>/g, ' ').replace(/&[a-z]+;/g, ' ');
const IDS = [...Object.keys(CLAIMS), ...JSON.parse(read('data/packs/food.claims.json')).claims.map(c => c.id)];
const CLAIM_RE = new RegExp(`(${IDS.map(k => k.replace('.', '\\.')).join('|')})`);
function clean(html, where) {
  const t = text(html);
  for (const re of [/[\u2013\u2014]/, /\ben:/, /\b[a-z]+_[a-z_]+\b/, /\b(mrp|emi)\b/, CLAIM_RE, /daybreak-bar/]) {
    const m = t.match(new RegExp(`.{0,40}${re.source}.{0,40}`));
    assert.ok(!m, `${where}: ${m?.[0]}`);
  }
}

const CHIPS = {
  'daybreak-bar-us': [{ swap: 'en:pea-protein', with: 'en:whey-protein-isolate' }, { add: 'en:milk-solids', part: 'chocolate chips' }, { fact: 'mrp', value: 'low' }],
  'daybreak-bar': [{ swap: 'en:coconut-oil', with: 'en:ghee' }, { add: 'en:milk-solids', part: 'chocolate chips' }, { fact: 'mrp', value: 'low' }],
};

function renderAll(wf, pid, where, changed = new Set(), old = {}) {
  const lines = wf.lines(pid), facts = wf.facts(pid), recipe = recipeNotes(wf, pid), name = wf.productName(pid);
  for (const v of wf.viewers()) {
    const plan = wf.pagePlan(pid, v.id);
    clean(audienceHtml(wf, pid, v), `${where} audience ${v.id}`);
    for (const pattern of PATTERNS) {
      const d = { pattern, sections: 3, example_sites: ['ideo', 'clickup'] };
      const design = { hero: d, ...Object.fromEntries(plan.map(s => [s.concern, d])) };
      for (const copy of [0.1, 0.9]) {
        const args = { name, plan, lines, facts, recipe, design, k: decode({ ...NEUTRAL, copy }, wf.palettes()), changed, old,
          cards: wf.patternCards(), roles: sectionRoles(wf, plan), kept: topWorry(wf, v.id) }; // the section why: role and pattern cards
        clean(renderPage(args), `${where} page ${v.id} ${pattern}`);
        clean(cleanPage(args), `${where} clean page ${v.id} ${pattern}`);
      }
    }
  }
  clean(renderSurfaces({ lines, changed, old }), `${where} surfaces`);
  const uses = Object.fromEntries(wf.query('MATCH (cl:Claim {product: $p})-[:USES]->(f:Fact) RETURN cl.key AS k, collect(f.key) AS f', { p: pid }).map(r => [r.k, r.f]));
  clean(renderSurfaces({ lines, changed, old, uses }), `${where} surfaces with why`);
  for (const v of wf.viewers()) clean(readerName(v) + askFirst(wf, pid, v.id), `${where} reader card ${v.id}`);
  clean(recipeRows(wf, pid, null), `${where} recipe`);
  clean(rivalNote(facts), `${where} rival`);
}

for (const pid of Object.keys(CHIPS)) {
  test(`rendered text, ${pid}: before and after each try chip`, async () => {
    const wf = await load();
    renderAll(wf, pid, 'before');
    for (const chip of CHIPS[pid]) {
      const change = chip.value === 'low' ? { ...chip, value: Math.round(wf.facts(pid).mrp * 0.75) } : chip;
      const old = wf.lines(pid), planBefore = wf.pagePlan(pid, 'allergy-parent').map(s => s.concern);
      const res = wf.edit(pid, change);
      const ctx = { planBefore, deep: wf.conflicts(pid, 'allergy-parent'), oneHopAfter: wf.conflicts(pid, 'allergy-parent', 0) };
      const p = whyParts(res, change, ctx, wf.pagePlan(pid, 'allergy-parent'));
      clean(p.sum + p.body + p.more + ttSumHtml(res, change, ctx), `why ${JSON.stringify(chip)}`);
      for (const line of res.lines) clean(pathHtml(wf, line, change), `path ${line.claim} after ${JSON.stringify(chip)}`);
      renderAll(wf, pid, `after ${JSON.stringify(chip)}`, new Set(res.lines.map(l => l.claim)), old);
    }
  });
}

test('rendered text: the landing tab panels', async () => {
  const wf = await load();
  for (const [tab, path] of Object.entries(landingPaths(wf, 'daybreak-bar-us', { swap: 'en:pea-protein', with: 'en:whey-protein-isolate' }))) {
    clean(vpathHtml(path), `landing ${tab}`);
  }
});

test('rendered text: real bars and the supplier switch', async () => {
  const wf = await load();
  const data = JSON.parse(read('docs/data/catalogue.json'));
  loadCatalogue(wf, data, [data.demo.part]);
  const [miss, sets] = oneHopMiss(wf, data.products);
  clean(barHtml(wf, miss, sets), `bar ${miss[0]}`);
  for (const bar of data.products.slice(0, 40)) clean(barHtml(wf, bar, barSets(wf, bar)), `bar ${bar[0]}`);
  const change = { part: `supplier/${data.demo.part}`, swap: data.demo.part, with: data.demo.with };
  const undo = apply(wf, change);
  const hit = touched(wf, change);
  clean(causeHtml(cause(wf, change, hit[0]), allergenPath(wf, change.with)), 'cause');
  apply(wf, undo);
});
