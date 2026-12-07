// "Open a real bar" in the studio: the three allergen sets and the "one hop misses its label" picker.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Whyform } from '../../docs/js/engine.js';
import { loadCatalogue, facts, barSets, oneHopMiss } from '../../docs/js/catalogue.js';

const root = new URL('../../', import.meta.url);
const read = p => fs.readFileSync(new URL(p, root));
const data = JSON.parse(read('docs/data/catalogue.json'));

test('bar sets match the eval miss rate and the picker finds a one-hop miss', async () => {
  const wf = await Whyform.load({ graphJson: read('docs/data/graph.json').toString(), wasmBytes: read('docs/vendor/relate/relate_bg.wasm') });
  loadCatalogue(wf, data, [data.demo.part]); // as the studio loads it
  // same counts as results/catalogue.json miss_rate (Python, base taxonomy) over all 1,000 bars
  let products = 0, declared = 0, miss1 = 0, missw = 0;
  for (const bar of data.products) {
    if (!bar[3].length) continue;
    const s = barSets(wf, bar);
    products++; declared += s.declared.length;
    miss1 += s.declared.filter(a => !s.oneHop.includes(a)).length;
    missw += s.declared.filter(a => !s.walk.includes(a)).length;
  }
  const mr = JSON.parse(read('results/catalogue.json')).miss_rate;
  assert.deepEqual([products, declared, miss1, missw], [mr.products, mr.declared, mr.missed_one_hop, mr.missed_walk]);

  const [bar, sets] = oneHopMiss(wf, data.products);
  assert.ok(sets.declared.some(a => sets.walk.includes(a) && !sets.oneHop.includes(a)));
  assert.equal(bar[0], [...data.products].map(p => p[0]).sort().find(c => {
    const s = barSets(wf, data.products.find(p => p[0] === c));
    return s.declared.some(a => s.walk.includes(a) && !s.oneHop.includes(a));
  }));
  assert.deepEqual(sets.declared, [...bar[3]].sort());
  assert.deepEqual(sets.walk, facts(wf, ['off:' + bar[0]])['off:' + bar[0]].allergens);
});
