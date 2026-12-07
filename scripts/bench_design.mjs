// Drag retrieval time: designAt on Relate WASM in Node, with the same engine as the studio.
// Both demo products, all readers, a fixed 5 x 5 grid across each market's map extent, plan computed once (as the studio).
//   node scripts/bench_design.mjs     writes results/design-browser.json
import fs from 'node:fs';
import { Whyform } from '../docs/js/engine.js';

const root = new URL('../', import.meta.url);
const read = p => fs.readFileSync(new URL(p, root));
const pct = (xs, q) => [...xs].sort((a, b) => a - b)[Math.max(0, Math.ceil(q * xs.length) - 1)]; // nearest rank
const r2 = x => Math.round(x * 100) / 100;

const wf = await Whyform.load({ graphJson: read('docs/data/graph.json').toString(), wasmBytes: read('docs/vendor/relate/relate_bg.wasm') });
const ms = [];
for (const pid of ['daybreak-bar-us', 'daybreak-bar']) {
  const pts = wf.sectionMap(wf.marketOf(pid));
  const xs = pts.map(p => p.x), ys = pts.map(p => p.y);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  for (const { id: viewer } of wf.viewers()) {
    const plan = wf.pagePlan(pid, viewer);
    for (let i = 0; i < 5; i++) for (let j = 0; j < 5; j++) {
      const t0 = performance.now();
      wf.designAt(pid, viewer, x0 + (x1 - x0) * i / 4, y0 + (y1 - y0) * j / 4, plan);
      ms.push(performance.now() - t0);
    }
  }
}
const out = { date: new Date().toISOString().slice(0, 10), node: process.version, n: ms.length, p50_ms: r2(pct(ms, 0.5)),
  p95_ms: r2(pct(ms, 0.95)),
  cells_cached_note: 'Each call is a map cell not yet visited. The studio caches each cell it has retrieved, so a revisit runs no query.' };
fs.writeFileSync(new URL('results/design-browser.json', root), JSON.stringify(out, null, 1) + '\n');
console.log(`n = ${out.n} drag positions (2 products, ${wf.viewers().length} readers, 5 x 5 grid): p50 ${out.p50_ms} ms, p95 ${out.p95_ms} ms`);
