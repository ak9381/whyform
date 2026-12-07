// The browser figure for the catalogue eval (clause 4): the 200 changes of results/catalogue.json on Relate WASM in Node,
// with the same engine and catalogue code as the studio. Each change: apply, touched, facts, lines (timed), then undo.
//   node scripts/bench_catalogue.mjs     writes results/catalogue-browser.json
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Whyform } from '../docs/js/engine.js';
import { loadCatalogue, touched, facts, lines, apply } from '../docs/js/catalogue.js';

const root = new URL('../', import.meta.url);
const read = p => fs.readFileSync(new URL(p, root));
const data = JSON.parse(read('docs/data/catalogue.json'));
const evalRes = JSON.parse(read('results/catalogue.json'));
const pct = (xs, q) => [...xs].sort((a, b) => a - b)[Math.max(0, Math.ceil(q * xs.length) - 1)]; // nearest rank, as eval/run_catalogue.py
const r2 = x => Math.round(x * 100) / 100;

const wf = await Whyform.load({ graphJson: read('docs/data/graph.json').toString(), wasmBytes: read('docs/vendor/relate/relate_bg.wasm') });
let t0 = performance.now();
loadCatalogue(wf, data, evalRes.parts);
const loadMs = performance.now() - t0;
const name = Object.fromEntries(data.products.map(([code, n]) => ['off:' + code, n]));

const ms = [];
let recomputed = 0; // must equal the Python graph figure at this size (results/catalogue.json)
for (const { kind, ...change } of evalRes.changes) {
  t0 = performance.now();
  const undo = apply(wf, change);
  const hit = touched(wf, change);
  recomputed += hit.length;
  const f = facts(wf, hit);
  for (const p of hit) lines(f[p], name[p]);
  ms.push(performance.now() - t0);
  apply(wf, undo);
}
assert.equal(recomputed, evalRes.sizes['1000'].graph.recomputed, 'WASM and Python recompute different products');
const out = { date: new Date().toISOString().slice(0, 10), node: process.version, n_products: data.n, n_changes: ms.length,
  load_ms: r2(loadMs), p50_ms: r2(pct(ms, 0.5)), p95_ms: r2(pct(ms, 0.95)) };
fs.writeFileSync(new URL('results/catalogue-browser.json', root), JSON.stringify(out, null, 1) + '\n');
console.log(`${data.n} products, n = ${ms.length} changes: load ${out.load_ms} ms, p50 ${out.p50_ms} ms, p95 ${out.p95_ms} ms, ${recomputed} products recomputed`);
