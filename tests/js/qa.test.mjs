// QA wave 1: every section template prints the market's currency, US prices keep cents, bad edits change nothing.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Whyform } from '../../docs/js/engine.js';
import { PATTERNS, NEUTRAL, decode, renderPage, renderSurfaces } from '../../docs/js/page.js';
import { derive } from '../../docs/js/pricing.js';

const root = new URL('../../', import.meta.url);
const read = p => fs.readFileSync(new URL(p, root));
const load = () => Whyform.load({ graphJson: read('tests/golden/graph.json').toString(), wasmBytes: read('docs/vendor/relate/relate_bg.wasm') });
const US = 'daybreak-bar-us', IN = 'daybreak-bar';

function everyTemplate(wf, pid) {
  const plan = wf.pagePlan(pid, 'student'), lines = wf.lines(pid), facts = wf.facts(pid), k = decode(NEUTRAL, wf.palettes());
  const recipe = wf.recipe(pid).map(r => r.kind === 'part' ? r : { ...r, note: '' });
  return PATTERNS.map(p => renderPage({ name: wf.productName(pid), plan, lines, facts, recipe, k,
    design: { hero: { pattern: p }, ...Object.fromEntries(plan.map(s => [s.concern, { pattern: p }])) } })).join('')
    + renderSurfaces({ lines });
}

test('qa: every section template uses the market currency', async () => {
  const wf = await load();
  assert.equal(PATTERNS.length, 16);
  const us = everyTemplate(wf, US), india = everyTemplate(wf, IN);
  assert.ok(!us.includes('₹'), 'rupee sign on the US page');
  assert.ok(!india.includes('$'), 'dollar sign on the India page');
  assert.ok(us.includes('$8') && us.includes('$6'), 'stats band money in dollars');
  assert.ok(india.includes('₹120'), 'stats band money in rupees');
});

test('qa: US prices keep cents, whole amounts stay whole', async () => {
  const wf = await load();
  wf.edit(US, { fact: 'mrp', value: 39.99 });
  assert.equal(wf.lines(US)['hero.price'], '$31.99 (was $39.99)');
  assert.equal(wf.facts(US).code_price, 31.99);
  const f = derive({ mrp: 40, sale_pct: 20, code_pct: 0, ship_threshold: 35, ship_fee: 6, emi_months: 4, return_days: 30, market: 'us' });
  assert.equal(JSON.stringify([f.code_price, f.savings, f.delivered, f.emi]), '[32,8,38,9.5]');
  const small = derive({ mrp: 2.5, sale_pct: 0, code_pct: 0, ship_threshold: 35, ship_fee: 6, emi_months: 4, return_days: 30, market: 'us' });
  assert.equal(small.code_price, 2.5);
  assert.equal(small.emi, 2.12); // Python round(2.125, 2)
});

test('qa: a bad edit is refused and changes nothing; no false price lines', async () => {
  const wf = await load();
  const facts = wf.facts(US), lines = wf.lines(US);
  for (const [k, v] of [['emi_months', 0], ['emi_months', 1.5], ['mrp', 0], ['mrp', -10], ['mrp', NaN], ['mrp', 'abc'],
    ['sale_pct', 150], ['sale_pct', -20], ['review_avg', 7], ['review_count', 2.5], ['rival_price', -5]]) {
    assert.throws(() => wf.edit(US, { fact: k, value: v }), /Nothing was changed/, `${k}=${v}`);
    assert.deepEqual(wf.facts(US), facts, `${k}=${v}`);
    assert.deepEqual(wf.lines(US), lines, `${k}=${v}`);
  }
  wf.edit(US, { fact: 'sale_pct', value: 0 });
  const l = wf.lines(US);
  assert.equal(l['hero.price'], '$40');
  assert.equal(l['offer.savings'], null);
  assert.ok(!Object.values(l).some(x => x && /null%|\$-|\$0\b|You save \$0/.test(x)), JSON.stringify(l));
});

test('qa: equal-depth tie picks the alphabetically smallest value', async () => {
  for (const [a, b] of [['maybe', 'yes'], ['yes', 'maybe']]) {
    const wf = await load();
    wf.query("CREATE (:Ingredient {id: 'en:tie-x'})");
    for (const [n, v] of [['en:tie-p1', a], ['en:tie-p2', b]]) {
      wf.query("MATCH (x:Ingredient {id: 'en:tie-x'}) CREATE (x)-[:IS_A]->(:Ingredient {id: $n, vegetarian: $v})", { n, v });
    }
    wf.query("CREATE (p:Product {id: 'tie'}) WITH p MATCH (x:Ingredient {id: 'en:tie-x'}) CREATE (p)-[:CONTAINS]->(x)");
    assert.equal(wf.foodFacts('tie').vegetarian, 'maybe', `${a}, ${b}`);
  }
});
