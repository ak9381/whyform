// Smart canvas frame time in Relate WebAssembly under Node: the same calls docs/js/smart.js makes for one drag frame.
// Uncached: designAt and decodeAt inside wf.act('drag'), then decode and renderPage. Cached: decode and renderPage only.
// No DOM here, so the browser's own layout and paint are not in these numbers; the Chrome runs in results/DETAILS.md are.
//   node scripts/bench_canvas.mjs     writes results/canvas.json
import fs from 'node:fs';
import os from 'node:os';
import { Whyform } from '../docs/js/engine.js';
import { NEUTRAL, decode, renderPage } from '../docs/js/page.js';
import { recipeNotes } from '../docs/js/views.js';

const root = new URL('../', import.meta.url);
const read = p => fs.readFileSync(new URL(p, root));
const pct = (xs, q) => [...xs].sort((a, b) => a - b)[Math.max(0, Math.ceil(q * xs.length) - 1)]; // nearest rank
const r2 = x => Math.round(x * 100) / 100;

const wf = await Whyform.load({ graphJson: read('docs/data/graph.json').toString(), wasmBytes: read('docs/vendor/relate/relate_bg.wasm') });
const uncached = [], cached = [], byText = new Map();
wf.onQuery = q => { if (q.action === 'drag') { const k = q.text.trim().split('\n')[0].slice(0, 60); (byText.get(k) ?? byText.set(k, []).get(k)).push(q.ms); } };
for (const pid of ['daybreak-bar-us', 'daybreak-bar']) {
  const market = wf.marketOf(pid), pts = wf.sectionMap(market);
  const xs = pts.map(p => p.x), ys = pts.map(p => p.y);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  for (const { id: viewer } of wf.viewers()) {
    const plan = wf.pagePlan(pid, viewer), palettes = wf.palettes();
    const args = { pid, name: wf.productName(pid), plan, lines: wf.lines(pid), facts: wf.facts(pid), recipe: recipeNotes(wf, pid) };
    for (let i = 0; i < 5; i++) for (let j = 0; j < 5; j++) {
      const x = x0 + (x1 - x0) * i / 4, y = y0 + (y1 - y0) * j / 4;
      const page = design => renderPage({ ...args, design, k: decode({ ...NEUTRAL, density: 1 - i / 4, signal: j / 4 }, palettes), interactive: false, showWhy: false });
      let t0 = performance.now();
      const cell = wf.act('drag', () => ({ design: wf.designAt(pid, viewer, x, y, plan), decoded: wf.decodeAt(x, y, market) }));
      page(cell.design);
      uncached.push(performance.now() - t0);
      t0 = performance.now();
      page(cell.design);
      cached.push(performance.now() - t0);
    }
  }
}
const stat = xs => ({ n: xs.length, p50_ms: r2(pct(xs, 0.5)), p95_ms: r2(pct(xs, 0.95)) });
const out = { date: new Date().toISOString().slice(0, 10), node: process.version, machine: `${os.cpus()[0].model}, ${Math.round(os.totalmem() / 2 ** 30)} GB, ${os.type()} ${os.release()}`,
  uncached_frame: stat(uncached), cached_frame: stat(cached),
  drag_statements: Object.fromEntries([...byText].map(([k, v]) => [k, { ...stat(v), per_frame: r2(v.length / uncached.length) }])),
  note: 'Node, no DOM: query and page string only. 2 products, 4 readers, a 5 by 5 grid across each map.' };
fs.writeFileSync(new URL('results/canvas.json', root), JSON.stringify(out, null, 1) + '\n');
console.log(JSON.stringify(out, null, 1));
