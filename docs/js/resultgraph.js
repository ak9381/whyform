// One statement's result, drawn: Relate extracts the result graph (wf.graphOf), this file only places dots and lines.
import { MAX_HOPS } from './cyguard.js';
import { clusterOf } from './grow.js';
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

// Deterministic spring layout. With no start: a circle in id order, then springs and repulsion, then shrunk to fit.
// With a start (the last drawing's places): only the new nodes settle; the old ones never move.
export function layout(graph, w, h, start = new Map()) {
  const nodes = [...graph.nodes].sort(byId), n = nodes.length, pos = new Map();
  if (!n) return pos;
  if (n === 1 && !start.has(nodes[0].id)) return pos.set(nodes[0].id, [w / 2, h / 2]);
  const rels = graph.rels.filter(r => r.start_node !== r.end_node), turn = i => (2 * Math.PI * i) / n;
  const kept = nodes.filter(v => start.has(v.id));
  for (const v of kept) pos.set(v.id, [...start.get(v.id)]);
  const free = nodes.filter(v => !start.has(v.id)), radius = Math.min(w, h) / 3;
  // Springs pull with d*d/k and every pair pushes apart with k*k/d, so a linked pair rests k apart: 70, or, when the
  // graph grows inside a drawing already scaled to its box, the mean length of the lines already drawn.
  const drawn = rels.filter(r => start.has(r.start_node) && start.has(r.end_node)).map(r => Math.hypot(start.get(r.start_node)[0] - start.get(r.end_node)[0], start.get(r.start_node)[1] - start.get(r.end_node)[1]));
  const k = drawn.length ? drawn.reduce((a, b) => a + b) / drawn.length : REST;
  nodes.forEach((v, i) => {
    if (pos.has(v.id)) return;
    // a new node starts beside a placed neighbour when it has one, else on the circle
    const r = kept.length && rels.find(r => (r.start_node === v.id && start.has(r.end_node)) || (r.end_node === v.id && start.has(r.start_node)));
    const [cx, cy] = r ? start.get(r.start_node === v.id ? r.end_node : r.start_node) : [w / 2, h / 2];
    pos.set(v.id, [cx + (r ? k / 2 : radius) * Math.cos(turn(i)), cy + (r ? k / 2 : radius) * Math.sin(turn(i))]);
  });
  const lo = [MARGIN, MARGIN], hi = [w - MARGIN, h - MARGIN], size = [w, h];
  for (let round = 0; round < ROUNDS && free.length; round++) {
    const push = new Map(free.map(v => [v.id, [0, 0]])), cool = 1 - round / ROUNDS;
    const add = (id, x, y) => { const f = push.get(id); if (f) { f[0] += x; f[1] += y; } };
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
    // grown: each side of the box pushes like a dot on the wall, so new dots turn along the free axis, not pile up on it
    if (kept.length) for (const [id, f] of push) for (const i of [0, 1]) {
      const p = pos.get(id)[i];
      f[i] += (k * k) / Math.max(1, p) - (k * k) / Math.max(1, size[i] - p);
    }
    for (const [id, [fx, fy]] of push) {
      const p = pos.get(id), len = Math.hypot(fx, fy) || 1, step = Math.min(len, 0.2 * k * cool + 0.5) / len;
      p[0] += fx * step; p[1] += fy * step;
      if (kept.length) for (const i of [0, 1]) p[i] = Math.min(hi[i], Math.max(lo[i], p[i])); // grown: never past the margin
    }
  }
  if (kept.length) return pos; // a grown graph: kept nodes never moved, and new ones settled inside the box
  // First layout: one scale for both axes, shrink only, into the middle of the box, so growth has room around it.
  const all = [...pos.values()], min = [0, 1].map(i => Math.min(...all.map(p => p[i])));
  const span = [0, 1].map(i => Math.max(...all.map(p => p[i])) - min[i]);
  const s = Math.min(1, ...[0, 1].filter(i => span[i] >= 1).map(i => Math.max(0, size[i] - 2 * (MARGIN + HEAD * size[i])) / span[i]));
  for (const p of all) for (const i of [0, 1]) p[i] = size[i] / 2 + (p[i] - min[i] - span[i] / 2) * s;
  return pos;
}

// Dot colour by cluster; show.css may set --cl-<cluster> to override. Each reaches 3:1 on #14110f.
const FILL = { ingredients: '#d9a441', recalls: '#c77dd6', products: '#6fa8ff', design: '#4fb39f', model: '#9aa0a6', record: '#b8b0a6' };
const fillOf = label => { try { const c = clusterOf(label); return `var(--cl-${c}, ${FILL[c]})`; } catch { return 'var(--sc-dim, #a39a90)'; } };
const NS = 'http://www.w3.org/2000/svg';
const el = (name, attrs = {}, text = null) => {
  const e = document.createElementNS(NS, name);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  if (text !== null) e.textContent = text;
  return e;
};
const places = new WeakMap(); // per svg: its size and every place a node has had, so a node that comes back does not jump

// hot: Relate node ids, or the nodes' own `id` property, to draw in --sc-hot.
export function drawResult(svg, graph, { hot = [] } = {}) {
  const w = svg.clientWidth || 400, h = svg.clientHeight || 300;
  let s = places.get(svg);
  if (!s || s.w !== w || s.h !== h) places.set(svg, s = { w, h, at: new Map() }); // a resized box is laid out afresh
  const pos = layout(graph, w, h, new Map(graph.nodes.filter(n => s.at.has(n.id)).map(n => [n.id, s.at.get(n.id)])));
  for (const [id, xy] of pos) s.at.set(id, xy);
  const red = new Set(hot), isHot = n => red.has(n.id) || red.has(n.properties.id);
  const lines = el('g', { stroke: 'var(--sc-dim, #a39a90)', 'stroke-width': 1.5, 'stroke-linecap': 'round' });
  for (const r of graph.rels) {
    const a = pos.get(r.start_node), b = pos.get(r.end_node);
    if (!a || !b) continue;
    lines.appendChild(el('line', { x1: a[0], y1: a[1], x2: b[0], y2: b[1] })).append(el('title', {}, r.type)); // appendChild returns the line
  }
  const dots = el('g', { 'font-family': 'var(--sans)', 'font-size': 12 });
  for (const n of [...graph.nodes].sort(byId)) {
    const [x, y] = pos.get(n.id), on = isHot(n), name = String(n.properties.name ?? nice(n.properties.id ?? n.labels[0] ?? n.id));
    const g = el('g', on ? { 'data-hot': '' } : {});
    g.append(el('circle', { cx: x, cy: y, r: on ? 9 : 7, fill: on ? 'var(--sc-hot, #e2533c)' : fillOf(n.labels[0]), stroke: 'var(--sc-bg, #14110f)', 'stroke-width': 2 }),
      el('text', { x, y: y + 22, fill: 'var(--sc-ink, #ece7e1)', 'text-anchor': x < w * 0.25 ? 'start' : x > w * 0.75 ? 'end' : 'middle' }, name));
    g.firstChild.append(el('title', {}, `${n.labels.join(', ')}: ${name}`));
    dots.append(g);
  }
  svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
  svg.replaceChildren(lines, dots);
}
