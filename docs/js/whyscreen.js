// The Why Relate screen, drawn: the query stays inside the tab for Relate and crosses a wire to a server below; under it,
// whey reaches milk by the graph's path and by a flat table, and the path goes on into the page's lines.
// Every number shown is measured in this tab when the screen runs. The server lane is a drawing and carries no number.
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
// Where each engine runs when a page asks it something. Ports and protocols from each project's own docs (refs/why-relate.md).
export const LANES = [
  { name: 'Neo4j server, Aura', wire: 'Bolt · HTTP' },
  { name: 'FalkorDB', wire: 'RESP · Bolt' },
  { name: 'Memgraph', wire: 'Bolt' },
];
// What the wire passes on its way to a server, drawn as icons
export const NEEDS = ['account', 'key', 'backend'];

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
const color = label => CLUSTERS.find(c => c.id === clusterOf(label)).color;
const ICON = {
  server: '<rect x="3" y="4" width="18" height="7" rx="2"/><rect x="3" y="13" width="18" height="7" rx="2"/><path d="M7 7.5h.01M7 16.5h.01"/>',
  account: '<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 4-6 8-6s8 2 8 6"/>',
  key: '<circle cx="8" cy="15" r="4"/><path d="M11 12l9-9M16 7l3 3"/>',
  backend: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M9 10l-2 2 2 2M15 10l2 2-2 2"/>',
  table: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 10h18M3 15h18M10 4v16"/>',
  graph: '<circle cx="6" cy="7" r="2.5"/><circle cx="18" cy="6" r="2.5"/><circle cx="12" cy="18" r="2.5"/><path d="M8.5 7l7-1M7 9l4 7M17 8l-4 8"/>',
  wifi: '<path d="M2 9a15 15 0 0 1 20 0M5.5 12.5a10 10 0 0 1 13 0M9 16a5 5 0 0 1 6 0"/><path d="M12 19.5h.01"/>',
  again: '<path d="M20 12a8 8 0 1 1-2.6-5.9M20 4v5h-5"/>',
};
const icon = name => `<svg class="wy-ic" viewBox="0 0 24 24" aria-hidden="true">${ICON[name]}</svg>`;

// The strip, from one row of the walk. Top route: the path's nodes (first and last named, the rest named on hover).
// Bottom route: the flat table, start to end with nothing between. They meet at the allergen; `same` is the live comparison.
// From there the path goes into the page: one bar per line that reads the fact, each with a small copy of the path.
export function fork(row, same, product = '') {
  const ing = color('Ingredient'), hot = 'var(--sc-hot)', dim = 'var(--sc-dot)', mid = row.path.slice(1);
  const xs = mid.map((_, k) => 200 + 280 * (k + 0.5) / mid.length), first = pretty(row.path[0]), end = pretty(row.allergen);
  const chain = (x, y) => `<path d="M${x} ${y}h${(row.path.length - 1) * 7}" stroke="${ing}" stroke-width="1.5"/>` + row.path.map((_, j) => `<circle cx="${x + j * 7}" cy="${y}" r="2.4" fill="${ing}"/>`).join('');
  let i = 0;
  const bars = Array.from({ length: Math.min(row.lines, 9) }, (_, k) => { const w = 150 - (k * 37) % 60, y = 30 + k * 9.5;
    return `<g class="wy-s" style="--i:${mid.length + 4 + k}"><rect x="760" y="${y - 2.5}" width="${w}" height="5" rx="2.5" fill="${hot}"/>${chain(770 + w, y)}</g>`; }).join('');
  return `<svg viewBox="0 0 1000 120" role="img" aria-label="${esc(`${row.path.map(pretty).join(', then ')}: ${end}. A flat table gives ${same ? 'the same answer' : 'a different answer'} without the path. ${row.lines} lines of ${product} read it, each with its path.`)}">
<path d="M110 60C150 60 150 96 190 96H490C530 96 530 60 570 60" fill="none" stroke="${dim}" stroke-width="2" stroke-dasharray="6 6"/>
<path d="M110 60C150 60 150 24 190 24H490C530 24 530 60 570 60" fill="none" stroke="${ing}" stroke-width="2.5"/>
<g class="wy-s" style="--i:${i++}"><title>${esc(first)}</title><rect x="12" y="40" width="98" height="40" rx="10" fill="var(--sc-bg)" stroke="${ing}" stroke-width="2"/><text x="61" y="67">${esc(first.split(' ')[0])}</text></g>
${mid.map((id, k) => `<g class="wy-s" style="--i:${i++}"><title>${esc(pretty(id))}</title><circle cx="${xs[k].toFixed(0)}" cy="24" r="9" fill="${ing}"/></g>`).join('')}
<g transform="translate(322 82)" stroke="var(--sc-dim)" fill="none" stroke-width="1.6" stroke-linejoin="round"><title>Flat table</title><rect x="-4" y="-2" width="32" height="32" fill="var(--sc-bg)" stroke="none"/>${ICON.table}</g>
<g class="wy-s" style="--i:${i++}"><title>${esc(`${end}, Allergen`)}</title><rect x="570" y="40" width="98" height="40" rx="10" fill="var(--sc-bg)" stroke="${ing}" stroke-width="2"/><text x="619" y="67">${esc(end)}</text></g>
<g class="wy-s" style="--i:${i++}"><title>${same ? 'Same answer' : 'The answers differ'}</title><circle cx="540" cy="92" r="12" fill="var(--sc-bg)" stroke="${same ? dim : hot}" stroke-width="1.5"/><text x="540" y="99" style="fill:${same ? 'var(--sc-dim)' : hot}">${same ? '=' : '≠'}</text></g>
<path class="wy-s" style="--i:${i++}" d="M668 60H730m-8 -6l8 6l-8 6" fill="none" stroke="var(--sc-ink)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
<g class="wy-s" style="--i:${i++}"><title>${esc(product)}</title><rect x="740" y="4" width="250" height="112" rx="10" fill="none" stroke="var(--sc-ink)" stroke-width="2"/>${[0, 1, 2].map(k => `<circle cx="${752 + k * 9}" cy="15" r="2.6" fill="${dim}"/>`).join('')}</g>
${bars}</svg>`;
}

if (typeof document !== 'undefined') {
  const $ = id => document.getElementById(id), scene = $('wyScene'), netBtn = $('wyNet');
  let requests = 0, t0 = 0, token = 0, flat = null, cut = false;
  // every network request this page makes after the run begins, whatever made it
  if (typeof PerformanceObserver !== 'undefined') {
    new PerformanceObserver(list => { requests += list.getEntries().filter(e => e.startTime >= t0).length; meter(); }).observe({ type: 'resource' });
  }
  const ms = [];
  function meter() {
    $('wyReq').textContent = requests; $('wyRuns').textContent = ms.length; $('wyMs').textContent = ms.length ? median(ms).toFixed(1) : '';
    $('wySpark').setAttribute('d', spark(ms, 120, 20));
  }
  // the wire is cut when the browser is offline, or when the button cuts it in the drawing
  function net() { const on = navigator.onLine && !cut; scene.classList.toggle('off', !on); netBtn.setAttribute('aria-pressed', on); }
  addEventListener('online', net); addEventListener('offline', net);

  async function run(wf) {
    const mine = ++token, params = { ing: SWAP.with, pid: P };
    const row = wf.act('why', () => wf.query(WHY_WALK, params))[0];
    // the same question, flat: the closure of IS_A built here from Relate's own edge list (once), then a lookup
    flat ??= wf.act('why', () => {
      const edges = wf.query('MATCH (a:Ingredient)-[:IS_A]->(b:Ingredient) RETURN a.id AS a, b.id AS b').map(r => [r.a, r.b]);
      return { c: closure(edges), carries: wf.query('MATCH (i:Ingredient)-[:CARRIES]->(a:Allergen) RETURN i.id AS i, a.id AS a').map(r => [r.i, r.a]) };
    });
    const g = wf.act('why', () => wf.query(REACH, params)).map(r => r.a).sort(), f = flatAnswer(flat.c, flat.carries, SWAP.with);
    $('wyFork').innerHTML = fork(row, g.join() === f.join(), wf.productName(P));
    $('wyCy').textContent = WHY_WALK;
    // the meter: the same walk again and again, a few frames apart so the count is seen to move. It starts once the
    // drawing above has its fonts: those are the page's own requests, not a query's.
    await new Promise(r => setTimeout(r, 60)); await document.fonts?.ready;
    if (mine !== token) return;
    requests = 0; ms.length = 0; t0 = performance.now(); meter(); scene.classList.add('run');
    while (ms.length < RUNS) {
      await new Promise(r => setTimeout(r, 60));
      if (mine !== token) return;
      wf.act('why', () => wf.query(WHY_WALK, params)); ms.push(wf.last.ms); meter();
    }
    scene.classList.remove('run');
  }

  const start = wf => {
    $('wyG').insertAdjacentHTML('afterbegin', icon('graph')); $('wyRack').insertAdjacentHTML('afterbegin', icon('server'));
    $('wyWire').insertAdjacentHTML('beforeend', NEEDS.map(icon).join(''));
    $('wyServer').setAttribute('aria-label', `A server database (${LANES.map(l => l.name).join(', ')}, where each runs by default): the page asks over the network, past an ${NEEDS.join(', a ')}.`);
    $('wyServer').title = `${LANES.map(l => l.name).join(' · ')}: where each runs by default`;
    netBtn.innerHTML = icon('wifi'); $('wyAgain').innerHTML = icon('again');
    netBtn.onclick = () => { cut = !cut; net(); run(wf); };
    $('wyAgain').onclick = () => run(wf);
    start.again = () => run(wf);
    net(); run(wf);
  };
  onShow('why', start);
}
