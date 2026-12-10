// The Why Relate screen: where the graph lives, the same question asked of a flat table, and one walk across every layer.
// Every number is measured in this tab when the screen runs, except EVAL (the held-out eval, results/eval-heldout.json).
import { onShow, P, SWAP, spark } from './show.js';
import { CLUSTERS, clusterOf } from './grow.js';
import { esc } from './views.js';

export const RUNS = 30; // how many times the walk is repeated for the meter
// Read only: what the new ingredient reaches (taxonomy, allergen, recalls) and what reads the product's allergens fact
// (lines, page slots). The product does not contain the ingredient yet, so the two patterns share no relationship: the
// drawing shows that gap as a dashed link.
export const WHY_WALK = `MATCH up=(i:Ingredient {id: $ing})-[:IS_A*0..8]->(:Ingredient)-[:CARRIES]->(a:Allergen)
MATCH (p:Product {id: $pid})<-[:DERIVES_FROM]-(f:Fact {key: 'allergens'})<-[:USES]-(cl:Claim)
OPTIONAL MATCH (cl)<-[:ANSWERED_BY]-(c:Concern)
OPTIONAL MATCH (a)<-[:UNDECLARED]-(r:Recall)
RETURN [n IN nodes(up) | n.id] AS path, a.id AS allergen, count(DISTINCT cl) AS lines, count(DISTINCT c) AS slots, count(DISTINCT r) AS recalls
ORDER BY size(path) LIMIT 1`;
const REACH = 'MATCH (:Ingredient {id: $ing})-[:IS_A*0..8]->(:Ingredient)-[:CARRIES]->(a:Allergen) RETURN DISTINCT a.id AS a';
// Held-out eval, 600 edits: facts recomputed by the graph and by the flat recompute. Both leave 0 wrong lines (a test reads the file).
export const EVAL = { edits: 600, graph: 1678, flat: 6000 };
// Where each engine runs when a page asks it something. Ports and protocols from each project's own docs (refs/why-relate.md).
export const LANES = [
  { name: 'Neo4j server, Aura', wire: 'Bolt · HTTP' },
  { name: 'FalkorDB', wire: 'RESP · Bolt' },
  { name: 'Memgraph', wire: 'Bolt' },
];

// The flat way: every (descendant, ancestor) pair of an edge list, kept as id -> Set of ancestors. Cycles are safe.
export function closure(edges) {
  const up = new Map(), out = new Map();
  for (const [a, b] of edges) (up.get(a) ?? up.set(a, []).get(a)).push(b);
  for (const start of up.keys()) {
    const seen = new Set(), todo = [...up.get(start)];
    while (todo.length) { const n = todo.pop(); if (!seen.has(n) && n !== start) { seen.add(n); todo.push(...(up.get(n) ?? [])); } }
    out.set(start, seen);
  }
  return out;
}
export const pairs = c => [...c.values()].reduce((n, s) => n + s.size, 0);
// The closure table's answer: the allergens an ingredient or any ancestor carries. carries: [[ingredient, allergen], ...]
export function flatAnswer(c, carries, ing) {
  const own = new Set([ing, ...(c.get(ing) ?? [])]);
  return [...new Set(carries.filter(([i]) => own.has(i)).map(([, a]) => a))].sort();
}
export const median = xs => { const s = [...xs].sort((a, b) => a - b); return s.length ? s[Math.floor((s.length - 1) / 2)] : 0; };

const pretty = id => String(id).replace(/^en:/, '').replaceAll('-', ' ');
const n = v => Number(v).toLocaleString('en-US');
const color = label => CLUSTERS.find(c => c.id === clusterOf(label)).color;

if (typeof document !== 'undefined') {
  const $ = id => document.getElementById(id);
  let requests = 0, t0 = 0, token = 0, flat = null;
  // every network request this page makes after the run begins, whatever made it
  if (typeof PerformanceObserver !== 'undefined') {
    new PerformanceObserver(list => { requests += list.getEntries().filter(e => e.startTime >= t0).length; meter(); }).observe({ type: 'resource' });
  }
  const ms = [];
  function meter() {
    $('wyReq').textContent = requests; $('wyReqs').textContent = requests === 1 ? 'network request' : 'network requests'; $('wyRuns').textContent = ms.length; $('wyMs').textContent = ms.length ? median(ms).toFixed(1) : '';
    $('wySpark').setAttribute('d', spark(ms, 120, 20));
    $('wyNet').textContent = navigator.onLine ? 'online' : 'offline'; $('wyNet').classList.toggle('sh-live', navigator.onLine);
  }
  addEventListener('online', meter); addEventListener('offline', meter);

  const node = (i, label, name, kind = label) => `<li class="wy-n" style="--c:${color(label)};--i:${i}"><b>${esc(name)}</b><small>${esc(kind)}</small></li>`;
  const edge = (i, type, dash) => `<li class="wy-e${dash ? ' dash' : ''}" style="--i:${i}" aria-hidden="true">${esc(type)}</li>`;
  const bar = (v, max, c) => `<i style="width:${(v / max * 100).toFixed(1)}%;background:${c}"></i>`;

  async function run(wf) {
    const mine = ++token, params = { ing: SWAP.with, pid: P };
    const row = wf.act('why', () => wf.query(WHY_WALK, params))[0];
    // the walk, drawn from the row: the product, the dashed swap, up the taxonomy to the allergen and its recalls; under it, what reads the fact
    let i = 0;
    $('wyUp').innerHTML = edge(i++, 'swap', true) + row.path.map((id, k) => node(i++, 'Ingredient', pretty(id)) + edge(i++, k < row.path.length - 1 ? 'IS_A' : 'CARRIES')).join('')
      + node(i++, 'Allergen', pretty(row.allergen), 'Allergen') + edge(i++, 'UNDECLARED') + node(i++, 'Recall', n(row.recalls), 'Recalls');
    $('wyDown').innerHTML = edge(i++, 'DERIVES_FROM') + node(i++, 'Fact', 'allergens') + edge(i++, 'USES') + node(i++, 'Claim', n(row.lines), 'Lines')
      + edge(i++, 'ANSWERED_BY') + node(i++, 'PageSlot', n(row.slots), 'Page slots');
    $('wyFrom').innerHTML = node(0, 'Product', wf.productName(P));
    $('wyCy').textContent = WHY_WALK;
    // the same question, flat: the closure of IS_A built here from Relate's own edge list (once), then a lookup
    flat ??= wf.act('why', () => {
      const edges = wf.query('MATCH (a:Ingredient)-[:IS_A]->(b:Ingredient) RETURN a.id AS a, b.id AS b').map(r => [r.a, r.b]);
      return { edges: edges.length, c: closure(edges), carries: wf.query('MATCH (i:Ingredient)-[:CARRIES]->(a:Allergen) RETURN i.id AS i, a.id AS a').map(r => [r.i, r.a]) };
    });
    const g = wf.act('why', () => wf.query(REACH, params)).map(r => r.a).sort(), f = flatAnswer(flat.c, flat.carries, SWAP.with), kept = pairs(flat.c);
    const same = g.join() === f.join(), ink = 'var(--sc-ink)', dim = 'var(--sc-dot)';
    $('wyVs').innerHTML = `<tr><th scope="row">Answer</th><td>${esc(g.map(pretty).join(', '))}</td><td>${esc(f.map(pretty).join(', '))} <span class="sh-chip">${same ? 'same' : 'differs'}</span></td></tr>`
      + `<tr><th scope="row">Why</th><td>${row.path.map(pretty).map(esc).join(' → ')}</td><td>yes or no</td></tr>`
      + `<tr><th scope="row">Rows kept</th><td>${n(flat.edges)}${bar(flat.edges, kept, ink)}</td><td>${n(kept)}${bar(kept, kept, dim)}</td></tr>`
      + `<tr title="Held-out eval, results/eval-heldout.json. Both leave 0 wrong lines."><th scope="row">Facts redone, ${n(EVAL.edits)} edits</th><td>${n(EVAL.graph)}${bar(EVAL.graph, EVAL.flat, ink)}</td><td>${n(EVAL.flat)}${bar(EVAL.flat, EVAL.flat, dim)}</td></tr>`;
    // the meter: the same walk again and again, a frame apart so the count is seen to move. It starts once the drawing
    // above has its fonts: those are the page's own requests, not a query's.
    await new Promise(r => setTimeout(r, 60)); await document.fonts?.ready;
    if (mine !== token) return;
    requests = 0; ms.length = 0; t0 = performance.now(); meter();
    while (ms.length < RUNS) {
      await new Promise(r => setTimeout(r, 16));
      if (mine !== token) return;
      wf.act('why', () => wf.query(WHY_WALK, params)); ms.push(wf.last.ms); meter();
    }
  }

  const start = wf => {
    $('wyLanes').innerHTML = LANES.map(l => `<li><b>${esc(l.name)}</b><span class="wy-box">tab</span><span class="wy-wire">${esc(l.wire)}</span><span class="wy-box">server</span></li>`).join('');
    $('wyAgain').onclick = () => run(wf);
    start.again = () => run(wf);
    run(wf);
  };
  onShow('why', start);
}
