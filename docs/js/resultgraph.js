// One statement's result, drawn: Relate extracts the result graph (wf.graphOf), this file only places dots and lines.
import { MAX_HOPS } from './cyguard.js';
import { nice } from './labels.js';

// The product, its ingredients, and up IS_A to anything that carries an allergen. {hops} as in WALK (engine.js).
export const PATHS = 'MATCH (p:Product {id: $p})-[c:CONTAINS*1..4]->(i:Ingredient) '
  + 'MATCH up=(i)-[:IS_A*0..{hops}]->(x:Ingredient)-[k:CARRIES]->(a:Allergen) RETURN p, c, up, k, a LIMIT 50';

export const pathsAt = (wf, pid, hops) =>
  wf.graphOf(PATHS.replace('{hops}', Math.min(MAX_HOPS, Math.max(0, Math.trunc(hops) || 0))), { p: pid });

// The smallest number of hops at which the allergen is in the result: found by running it, up to nine statements.
export function firstHop(wf, pid, allergen) {
  for (let h = 0; h <= MAX_HOPS; h++) {
    if (pathsAt(wf, pid, h).nodes.some(n => n.labels.includes('Allergen') && n.properties.id === allergen)) return h;
  }
  return null;
}

const REST = 70, ROUNDS = 200, MARGIN = 28, HEAD = 0.12; // HEAD: share of each side left empty on a first layout
const byId = (a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

// Point p's distance to the segment s-e, and whether segments a-b and c-d cross (shared ends do not count).
const gap = (p, s, e) => {
  const dx = e[0] - s[0], dy = e[1] - s[1], t = Math.max(0, Math.min(1, ((p[0] - s[0]) * dx + (p[1] - s[1]) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(p[0] - s[0] - t * dx, p[1] - s[1] - t * dy);
};
const side = (p, q, r) => Math.sign((q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]));
const cross = (a, b, c, d) => side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0;
const CLEAR = 18; // a line keeps this far from any dot it does not join: twice the largest dot radius

// Deterministic layout. With no start: a circle in id order, then springs and repulsion, then shrunk to fit.
// With a start (the last drawing's places): the old nodes never move, and each new one is put, one at a time, at the
// spot round a placed neighbour where its dot and lines touch no other dot or line, so the drawing shows only paths
// Relate returned. Spring forces alone could not promise that: at some box sizes they curled a new chain across the old.
export function layout(graph, w, h, start = new Map()) {
  const nodes = [...graph.nodes].sort(byId), n = nodes.length, pos = new Map();
  if (!n) return pos;
  if (n === 1 && !start.has(nodes[0].id)) return pos.set(nodes[0].id, [w / 2, h / 2]);
  const rels = graph.rels.filter(r => r.start_node !== r.end_node), turn = i => (2 * Math.PI * i) / n;
  const size = [w, h];
  for (const v of nodes) if (start.has(v.id)) pos.set(v.id, [...start.get(v.id)]);
  if (pos.size) return grow(nodes, rels, pos, size);
  const radius = Math.min(w, h) / 3, k = REST;
  nodes.forEach((v, i) => pos.set(v.id, [w / 2 + radius * Math.cos(turn(i)), h / 2 + radius * Math.sin(turn(i))]));
  for (let round = 0; round < ROUNDS; round++) {
    const push = new Map(nodes.map(v => [v.id, [0, 0]])), cool = 1 - round / ROUNDS;
    const add = (id, x, y) => { const f = push.get(id); f[0] += x; f[1] += y; };
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
      const a = pos.get(nodes[i].id), b = pos.get(nodes[j].id);
      let dx = a[0] - b[0], dy = a[1] - b[1];
      if (!dx && !dy) { dx = Math.cos(turn(i)); dy = Math.sin(turn(i)); } // two on one spot: part them the same way every time
      const d2 = Math.max(1, dx * dx + dy * dy), f = (k * k) / d2;
      add(nodes[i].id, dx * f, dy * f); add(nodes[j].id, -dx * f, -dy * f);
    }
    for (const r of rels) {
      const a = pos.get(r.start_node), b = pos.get(r.end_node);
      if (!a || !b) continue;
      const dx = b[0] - a[0], dy = b[1] - a[1], f = Math.hypot(dx, dy) / k;
      add(r.start_node, dx * f, dy * f); add(r.end_node, -dx * f, -dy * f);
    }
    for (const [id, [fx, fy]] of push) {
      const p = pos.get(id), len = Math.hypot(fx, fy) || 1, step = Math.min(len, 0.2 * k * cool + 0.5) / len;
      p[0] += fx * step; p[1] += fy * step;
    }
  }
  // First layout: one scale for both axes, shrink only, into the middle of the box, so growth has room around it.
  const all = [...pos.values()], min = [0, 1].map(i => Math.min(...all.map(p => p[i])));
  const span = [0, 1].map(i => Math.max(...all.map(p => p[i])) - min[i]);
  const s = Math.min(1, ...[0, 1].filter(i => span[i] >= 1).map(i => Math.max(0, size[i] - 2 * (MARGIN + HEAD * size[i])) / span[i]));
  for (const p of all) for (const i of [0, 1]) p[i] = size[i] / 2 + (p[i] - min[i] - span[i] / 2) * s;
  return pos;
}

// pos holds the kept nodes; adds each new one inside the margin. Line length: the mean of the lines already drawn.
function grow(nodes, rels, pos, [w, h]) {
  const at = r => [pos.get(r.start_node), pos.get(r.end_node)];
  const placed = () => rels.filter(r => pos.has(r.start_node) && pos.has(r.end_node));
  const drawn = placed().map(r => Math.hypot(...[0, 1].map(i => at(r)[0][i] - at(r)[1][i])));
  const k = drawn.length ? drawn.reduce((a, b) => a + b) / drawn.length : REST;
  for (let free = nodes.filter(v => !pos.has(v.id)); free.length; free = free.filter(v => !pos.has(v.id))) {
    // next: the first new node (id order) joined to a placed one; with none, the first new node, from the box centre
    const ends = v => rels.filter(r => r.start_node === v.id || r.end_node === v.id).map(r => (r.start_node === v.id ? r.end_node : r.start_node)).filter(id => pos.has(id) && id !== v.id);
    const v = free.find(u => ends(u).length) ?? free[0], to = ends(v), lines = placed();
    const anchor = to.length ? pos.get(to[0]) : [w / 2, h / 2], dots = [...pos.values()];
    const mid = [0, 1].map(i => dots.reduce((a, p) => a + p[i], 0) / dots.length);
    const out = Math.atan2(anchor[1] - mid[1], anchor[0] - mid[0]) || 0; // prefer heading away from the drawing
    let best = null;
    for (const r of [k, 0.8 * k, 1.25 * k, 0.6 * k, 1.6 * k, 0.45 * k, 2.2 * k]) for (let a = 0; a < 72; a++) {
      const turn = (a % 2 ? 1 : -1) * Math.ceil(a / 2) * (Math.PI / 36), p = [anchor[0] + r * Math.cos(out + turn), anchor[1] + r * Math.sin(out + turn)];
      if (p[0] < MARGIN || p[0] > w - MARGIN || p[1] < MARGIN || p[1] > h - MARGIN) continue;
      let bad = 0;
      for (const q of dots) if (Math.hypot(p[0] - q[0], p[1] - q[1]) < 2 * CLEAR) bad++;
      for (const l of lines) if (gap(p, ...at(l)) < CLEAR) bad++;
      for (const id of to) {
        const q = pos.get(id);
        for (const u of pos.keys()) if (u !== id && gap(pos.get(u), p, q) < CLEAR) bad++;
        for (const l of lines) if (l.start_node !== id && l.end_node !== id && cross(p, q, ...at(l))) bad++;
      }
      // room: how far the spot is from the nearest dot or margin, so a chain heads for open space, not into a corner
      const room = Math.min(2 * k, p[0] - MARGIN, w - MARGIN - p[0], p[1] - MARGIN, h - MARGIN - p[1], ...dots.map(q => Math.hypot(p[0] - q[0], p[1] - q[1])));
      const cost = bad * 1e6 + Math.abs(r - k) / k + Math.abs(turn) / Math.PI - 0.6 * room / k;
      if (!best || cost < best.cost) best = { cost, p };
    }
    pos.set(v.id, best ? best.p : [Math.min(w - MARGIN, Math.max(MARGIN, anchor[0])), Math.min(h - MARGIN, Math.max(MARGIN, anchor[1]))]);
  }
  return pos;
}

// ---------- the Relate screen's graph ----------
// One colour per node label, each at least 3:1 on white (a test holds them there); any other label is drawn in OTHER.
export const COLORS = { Product: '#2563eb', Ingredient: '#b45309', Allergen: '#c026d3', Fact: '#0f766e', Claim: '#7c3aed', Source: '#4d7c0f', Recall: '#64748b', Viewer: '#0891b2' };
export const OTHER = '#8a8178';

// The demo product's corner of the graph, as the statements that return it: recipe, taxonomy, allergens, page, recalls, reader, rival.
export const SCENE = [
  'MATCH r=(:Product {id: $p})-[:CONTAINS*1..4]->(:Ingredient) RETURN r',
  'MATCH (:Product {id: $p})-[:CONTAINS*1..4]->(i:Ingredient) MATCH up=(i)-[:IS_A*1..8]->(:Ingredient) RETURN up',
  'MATCH (:Product {id: $p})-[:CONTAINS*1..4]->(i:Ingredient) MATCH up=(i)-[:IS_A*0..8]->(:Ingredient)-[:CARRIES]->(:Allergen) RETURN up',
  'MATCH page=(:Product {id: $p})<-[:DERIVES_FROM]-(f:Fact)<-[:USES]-(:Claim) MATCH src=(f)-[:FROM_SOURCE]->(:Source) RETURN page, src',
  'MATCH (:Product {id: $p})-[:CONTAINS*1..4]->(i:Ingredient) MATCH r=(i)-[:LISTS]-(:Recall) RETURN r LIMIT 40',
  'MATCH r=(:Viewer {id: $v})-[:AVOIDS]->(:Allergen) RETURN r',
  'MATCH r=(:Product {id: $p})-[:COMPETES_WITH]->(:Product) RETURN r',
];
// After the swap. ROUTE: the recipe down to the new ingredient, then up IS_A to the allergen. REACH: the lines that read the fact naming it.
export const ROUTE = 'MATCH r=(:Product {id: $p})-[:CONTAINS*1..4]->(i:Ingredient {id: $ing}) MATCH up=(i)-[:IS_A*0..8]->(:Ingredient)-[:CARRIES]->(:Allergen {id: $a}) RETURN r, up';
export const REACH = "MATCH hit=(:Product {id: $p})<-[:DERIVES_FROM]-(f:Fact {key: 'allergens'})<-[:USES]-(:Claim) WHERE f.value CONTAINS $a RETURN hit";

export const readScene = (wf, params) => SCENE.map(q => wf.graphOf(q, params)); // one result graph per statement, in order
// The union of result graphs, at most `cap` nodes; a relationship is kept only with both its ends.
export function merge(graphs, cap = 400) {
  const nodes = new Map(), rels = new Map();
  for (const g of graphs) for (const n of g.nodes) if (nodes.size < cap || nodes.has(n.id)) nodes.set(n.id, n);
  for (const g of graphs) for (const r of g.rels) if (nodes.has(r.start_node) && nodes.has(r.end_node)) rels.set(r.id, r);
  return { nodes: [...nodes.values()], rels: [...rels.values()] };
}
// What a statement may light. keysOf: everything in its result graph. touched: the drawn nodes its parameters name by id.
export const keysOf = g => new Set([...g.nodes.map(n => `n${n.id}`), ...g.rels.map(r => `r${r.id}`)]);
export function touched(graph, params) {
  const ids = new Set(Object.values(params ?? {}).flat().filter(v => typeof v === 'string'));
  return new Set(graph.nodes.filter(n => ids.has(n.properties.id)).map(n => `n${n.id}`));
}

const NS = 'http://www.w3.org/2000/svg', RADIUS = { Product: 12, Allergen: 10, Viewer: 9 }, NAMED = 'Allergen';
const el = (name, attrs = {}, text = null) => {
  const e = document.createElementNS(NS, name);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  if (text !== null) e.textContent = text;
  return e;
};
const places = new WeakMap(); // per svg: its size, every place a node has had (one that comes back does not jump), and what the last drawing held

// Draws the graph; a node or line the last drawing did not hold gets class "new". marks: { class: Set of keys } to carry over.
// Names show on allergens, on the nodes whose `id` property is in names, and on whatever is lit; the rest have a hover title.
export function drawResult(svg, graph, { marks = {}, names = [] } = {}) {
  const w = svg.clientWidth, h = svg.clientHeight;
  if (!w || !h) return; // not shown
  let s = places.get(svg);
  if (!s || s.w !== w || s.h !== h) places.set(svg, s = { w, h, at: new Map(), seen: s?.seen ?? new Set() }); // a resized box is laid out afresh
  const pos = layout(graph, w, h, new Map(graph.nodes.filter(n => s.at.has(n.id)).map(n => [n.id, s.at.get(n.id)])));
  if (pos.size > 1 && !graph.nodes.some(n => s.at.has(n.id))) { // a first drawing is stretched to fill the box (room is left for names and the key)
    const all = [...pos.values()], lo = [48, 28], hi = [w - 48, h - 64];
    for (const i of [0, 1]) {
      const min = Math.min(...all.map(q => q[i])), span = Math.max(...all.map(q => q[i])) - min || 1;
      for (const q of all) q[i] = lo[i] + (q[i] - min) / span * (hi[i] - lo[i]);
    }
  }
  for (const [id, xy] of pos) s.at.set(id, xy);
  const cls = k => [!s.seen.has(k) && 'new', ...Object.keys(marks).filter(m => marks[m].has(k))].filter(Boolean).join(' ');
  const lines = el('g', { class: 'rg-edges' }), dots = el('g', { class: 'rg-nodes' }), keys = new Set();
  for (const r of graph.rels) {
    const a = pos.get(r.start_node), b = pos.get(r.end_node), k = `r${r.id}`;
    if (!a || !b || r.start_node === r.end_node) continue;
    keys.add(k);
    lines.appendChild(el('line', { x1: a[0], y1: a[1], x2: b[0], y2: b[1], 'data-k': k, class: cls(k) })).append(el('title', {}, r.type)); // appendChild returns the line
  }
  [...graph.nodes].sort(byId).forEach((n, i) => {
    const [x, y] = pos.get(n.id), label = n.labels[0], k = `n${n.id}`, name = String(n.properties.name ?? nice(String(n.properties.id ?? label ?? n.id).split(':').pop()));
    const g = el('g', { 'data-k': k, class: `${cls(k)}${label === NAMED || names.includes(n.properties.id) ? ' named' : ''}`, style: `--i:${i}` });
    g.append(el('circle', { cx: x, cy: y, r: RADIUS[label] ?? 6, fill: COLORS[label] ?? OTHER }),
      el('text', { x, y: y + (RADIUS[label] ?? 6) + 14, 'text-anchor': x < w * 0.15 ? 'start' : x > w * 0.85 ? 'end' : 'middle' }, name));
    g.firstChild.append(el('title', {}, `${n.labels.join(', ')}: ${name}`));
    keys.add(k); dots.append(g);
  });
  s.seen = keys;
  svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
  svg.replaceChildren(lines, dots);
}
// Sets or clears one class on the drawn nodes and lines with these keys.
export function mark(svg, keys, cls, on = true) {
  for (const k of keys) {
    const e = svg.querySelector(`[data-k="${k}"]`);
    if (on) e?.classList.remove('new'); // or its joining animation would start again when a ping ends
    e?.classList.toggle(cls, on);
  }
}
