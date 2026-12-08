// Before you change it, on Relate WASM in Node: milk, after the whey switch, on the demo bar and the 1,000 real bars.
//   node scripts/bench_impact.mjs     writes results/impact.json
import fs from 'node:fs';
import { Whyform } from '../docs/js/engine.js';
import { loadCatalogue } from '../docs/js/catalogue.js';

const root = new URL('../', import.meta.url);
const read = p => fs.readFileSync(new URL(p, root));
const wf = await Whyform.load({ graphJson: read('docs/data/graph.json').toString(), wasmBytes: read('docs/vendor/relate/relate_bg.wasm') });
const data = JSON.parse(read('docs/data/catalogue.json'));
loadCatalogue(wf, data, JSON.parse(read('results/catalogue.json')).parts);
wf.edit('daybreak-bar-us', { swap: 'en:pea-protein', with: 'en:whey-protein-isolate' });
const ms = [];
let rows;
for (let i = 0; i < 20; i++) { const t0 = performance.now(); rows = wf.impact('Allergen', 'en:milk'); ms.push(performance.now() - t0); }
ms.sort((a, b) => a - b);
const bar = rows.find(r => r.id === 'daybreak-bar-us');
const out = { date: new Date().toISOString().slice(0, 10), node: process.version, node_id: 'en:milk', n_walks: ms.length, n_products: data.n,
  demo_lines: bar.lines.length, bars_reached: rows.filter(r => r.catalogue).length, p50_ms: Math.round(ms[9] * 100) / 100 };
fs.writeFileSync(new URL('results/impact.json', root), JSON.stringify(out, null, 1) + '\n');
console.log(out);
