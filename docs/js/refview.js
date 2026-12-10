// The Page lens of the Relate screen: the sections a run picked, each drawn as its wireframe, and one of them opened
// into its parts. This file only places shapes: every node and line it draws comes from a result graph, and carries
// that node's or relationship's key (data-k), so a log line can light what its statement returned.
import { wireframe, wireframeNode } from './wireframe.js';
import { REF_COLORS as C } from './refgraph.js';
import { keysOf } from './resultgraph.js';

export const W = 1010, H = 770; // the drawing's box; the svg scales it
const BIG = 176, TH = BIG * 0.75, K = 96 / BIG, RUN = [50, H / 2 - 10]; // a tile spread out, and how much smaller it is docked
const BX = 405, BW = 320, CY = H / 2 - 30, CX = 825, MX = BX + BW / 2; // the opened picture, and the column of its parts

// [x, y, scale] of tile i: a 4x3 grid, or two staggered columns at the left while one is open
export const place = (i, docked) => (docked ? [128 + (i % 2) * 122, 30 + Math.floor(i / 2) * 119 + (i % 2) * 22, K]
  : [150 + (i % 4) * 212, 108 + Math.floor(i / 4) * 190, 1]);
// parts in the order they sit in the picture, top to bottom, so their lines do not tangle (the sort is stable)
export const order = (elements, originY) => [...elements].sort((a, b) => originY(a) - originY(b));
// what each of the five statements of an opened section returned
export const keysFor = detail => detail.parts.map(keysOf);
// n 2px dots, one per grid cell, each nudged by a fixed hash: the dots stand for a count, their places mean nothing
export function fieldPath(n, w, h) {
  const cols = Math.max(1, Math.ceil(Math.sqrt(n * w / h))), rows = Math.max(1, Math.ceil(n / cols)), cw = w / cols, ch = h / rows;
  const nudge = i => 0.1 + 0.7 * ((Math.imul(i + 1, 2654435761) >>> 0) / 2 ** 32);
  let d = '';
  for (let i = 0; i < n; i++) d += `M${(((i % cols) + nudge(i)) * cw).toFixed(1)} ${((Math.floor(i / cols) + nudge(i + n)) * ch).toFixed(1)}h2v2h-2z`;
  return d;
}

const NS = 'http://www.w3.org/2000/svg';
const el = (name, attrs = {}, text = null) => {
  const e = document.createElementNS(NS, name);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  if (text !== null) e.textContent = text;
  return e;
};
const curve = (x1, y1, x2, y2) => { const m = (x1 + x2) / 2; return `M${x1} ${y1}C${m} ${y1} ${m} ${y2} ${x2} ${y2}`; };
const SHAPE = { // one shape per label, so colour is never the only cue
  Run: (x, y) => el('circle', { cx: x, cy: y, r: 13, fill: '#fff', stroke: C.Run, 'stroke-width': 5 }),
  Section: (x, y) => el('rect', { x: x - 12, y: y - 9, width: 24, height: 18, rx: 3, fill: '#fff', stroke: C.Section, 'stroke-width': 3 }),
  Component: (x, y) => el('rect', { x: x - 15, y: y - 15, width: 30, height: 30, rx: 8, fill: C.Component }),
  ImageRole: (x, y) => el('path', { d: `M${x - 14} ${y - 14}h28v28h-28zM${x - 14} ${y - 14}l28 28M${x + 14} ${y - 14}l-28 28`, fill: '#fff', stroke: C.ImageRole, 'stroke-width': 2, 'stroke-linejoin': 'round' }),
  Pattern: (x, y) => el('path', { d: 'M' + [0, 1, 2, 3, 4, 5].map(i => `${(x + 17 * Math.cos(Math.PI / 3 * i)).toFixed(1)} ${(y + 17 * Math.sin(Math.PI / 3 * i)).toFixed(1)}`).join('L') + 'Z', fill: C.Pattern }),
  Technique: (x, y) => el('path', { d: `M${x} ${y - 13}l13 13l-13 13l-13 -13Z`, fill: C.Technique }),
};
// a label's shape as a small picture, for the key
export function keyShape(label) {
  const s = el('svg', { viewBox: '-20 -20 40 40', 'aria-hidden': 'true' });
  s.append(SHAPE[label](0, 0));
  return s;
}
// Sets a class on every drawn thing with one of these keys; returns how many it found.
export function markAll(svg, keys, cls) {
  let n = 0;
  for (const k of keys) for (const e of svg.querySelectorAll(`[data-k="${k}"]`)) { e.classList.remove('new'); e.classList.add(cls); n++; }
  return n;
}
// The sections that were not picked, as one faint path behind everything. It has one key, so a log line can light it.
export function drawField(svg, n) {
  svg.querySelector('[data-k="field"]')?.remove();
  svg.prepend(el('path', { d: fieldPath(n, W, H), 'data-k': 'field', 'aria-hidden': 'true', fill: C.Section, opacity: 0.18 }));
}

const drawn = new WeakMap(); // per svg: its picks, its layers, and which tile is open
// which wireframe part draws a component type: asked of wireframe.js itself, so the two cannot drift apart
const drawers = new Map();
const drawerOf = type => {
  if (type === 'carousel') return type;
  if (!drawers.has(type)) drawers.set(type, /data-el="(?!text")([^"]+)"/.exec(wireframe({ components: [{ type }] }))?.[1] ?? 'other');
  return drawers.get(type);
};

function lay(s, docked) {
  s.picks.forEach((_, i) => {
    const [x, y, k] = place(i, docked);
    s.tiles.children[i + 1].style.transform = `translate(${x}px, ${y}px) scale(${k})`;
    s.edges.children[i].setAttribute('d', curve(RUN[0] + 16, RUN[1], x, y + TH * k / 2));
  });
}

// The run's ring, a PICKED line to each tile, the tiles in the order given. onOpen(i): a tile was clicked or
// pressed. onWhy(pick | null): the tile under the pointer or holding focus changed.
export function drawPicks(svg, picks, { run = null, onOpen, onWhy } = {}) {
  const edges = el('g'), open = el('g'), tiles = el('g'), field = svg.querySelector('[data-k="field"]');
  const s = { picks, edges, open, tiles, now: null };
  const ring = el('g', { 'data-k': run ? `n${run.id}` : 'run' });
  ring.append(SHAPE.Run(...RUN)); ring.firstChild.append(el('title', {}, 'Run'));
  tiles.append(ring);
  const say = () => { const t = tiles.querySelector('.rv-tile:hover') ?? tiles.querySelector('.rv-tile:focus'); onWhy?.(t ? picks[t.dataset.i] : null); };
  picks.forEach((p, i) => {
    edges.appendChild(el('path', { class: 'rv-edge', stroke: C.Run, opacity: 0.75, 'data-k': p.relKey })).append(el('title', {}, 'PICKED'));
    const g = el('g', { class: 'rv-tile', tabindex: 0, role: 'button', 'aria-expanded': 'false', 'aria-label': `Section ${i + 1}: ${p.pattern ?? ''}`, 'data-k': p.key, 'data-i': i });
    g.innerHTML = wireframeNode(p.section, BIG).svg; // our own markup: numbers and a fixed set of type ids, no graph string
    const plus = el('g', { class: 'rv-plus', transform: `translate(${BIG - 3} 3) scale(1.15)` });
    plus.append(el('circle', { r: 8 }), el('path', { d: 'M-4 0h8' }), el('path', { class: 'v', d: 'M0 -4v8' }));
    g.append(el('rect', { class: 'rv-frame', x: 0, y: 0, width: BIG, height: TH, rx: 8 }), plus);
    g.addEventListener('click', () => onOpen?.(i));
    g.addEventListener('keydown', e => {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onOpen?.(i); }
      const row = s.now === null ? 4 : 2, to = { ArrowDown: i + row, ArrowUp: i - row, ArrowRight: i + 1, ArrowLeft: i - 1 }[e.key];
      if (to !== undefined && to >= 0 && tiles.children[to + 1]) { e.preventDefault(); tiles.children[to + 1].focus(); }
    });
    for (const type of ['pointerenter', 'pointerleave', 'focus', 'blur']) g.addEventListener(type, say);
    tiles.append(g);
  });
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  svg.replaceChildren(...(field ? [field] : []), edges, open, tiles);
  drawn.set(svg, s);
  lay(s, false);
}

// Docks the tiles and draws the picked section large, with what detail.parts returned: its components and image
// roles at the right (each line starts on the part it names), its pattern above, its techniques below.
// Reads getBBox, so the svg must be shown.
export function openSection(svg, pick, detail) {
  const s = drawn.get(svg), i = s ? s.picks.indexOf(pick) : -1;
  if (i < 0) return;
  closeSection(svg);
  if (!detail.section) return;
  s.now = i; lay(s, true);
  const tile = s.tiles.children[i + 1], [tx, ty] = place(i, true), open = s.open;
  tile.classList.add('on'); tile.setAttribute('aria-expanded', 'true');
  const pic = wireframe(detail.section, { w: BW }), bigH = Number(/^<svg[^>]* height="(\d+)"/.exec(pic)[1]), by = Math.round(CY - bigH / 2);
  // the tile opens: a wedge from the small picture to the large one
  open.append(el('path', { d: `M${tx + 96} ${ty}L${BX} ${by}V${by + bigH}L${tx + 96} ${ty + 72}Z`, fill: C.Section, opacity: 0.07, class: 'rv-fade', 'data-k': pick.key }));
  const big = el('g', { transform: `translate(${BX} ${by})`, class: 'rv-zoom', 'data-k': pick.key });
  big.innerHTML = pic;
  big.append(el('rect', { x: 0, y: 0, width: BW, height: bigH, rx: 6, fill: 'none', stroke: C.Section, 'stroke-width': 2.5 }));
  const lines = el('g'), nodes = el('g');
  open.append(big, lines, nodes);
  const [has, shows, is, styled, uses] = detail.parts;
  const ends = (g, type) => { const at = new Map(g.nodes.map(n => [n.id, n])); return g.rels.filter(r => r.type === type && at.has(r.end_node)).map(r => ({ r, n: at.get(r.end_node) })); };
  const node = (label, x, y, n, name, i, side) => {
    const g = el('g', { class: 'rv-n rv-pop', 'data-k': `n${n.id}`, style: `--i:${i}`, tabindex: 0 });
    g.append(SHAPE[label](x, y));
    g.firstChild.append(el('title', {}, `${label}: ${n.properties.id}`));
    g.append(side === 'left' ? el('text', { x: x - 26, y, 'text-anchor': 'end' }, name) : el('text', { x: x + 26, y }, name));
    nodes.append(g);
    return g;
  };
  // components and image roles: where each one's part sits in the picture decides where its line starts and its place in the column
  const parts = order([...ends(has, 'HAS_ELEMENT').map(e => ({ ...e, label: 'Component' })), ...ends(shows, 'SHOWS').map(e => ({ ...e, label: 'ImageRole' }))].map(e => {
    const img = e.label === 'ImageRole', d = img ? 'image-media' : drawerOf(e.n.properties.id), b = big.querySelector(`[data-el="${d}"]`)?.getBBox() ?? null;
    return { ...e, img, d, b, count: Number(e.r.properties?.count ?? 1) || 1, from: b ? [BX + b.x + b.width * (img ? 0.85 : 0.5), by + b.y + b.height / 2] : [BX + BW, by + bigH - 14] };
  }), e => e.from[1]);
  const gap = Math.min(56, 520 / parts.length), y0 = CY - gap * (parts.length - 1) / 2, seen = {}, at = new Map();
  parts.forEach((e, j) => {
    const y = y0 + j * gap, { img, d, b, from, r, n, label, count } = e, k = `r${r.id}`;
    const off = b ? (seen[d] = (seen[d] ?? -1) + 1) * 7 : 0; // parts drawn alike share one spot: step the dots apart
    lines.appendChild(el('path', { class: 'rv-edge rv-fade', style: `--i:${j}`, 'data-k': k, d: curve(from[0] + off, from[1], CX - 17, y), stroke: C[label], 'stroke-width': (1.2 + Math.log2(count) * 0.45).toFixed(1), ...(img ? { 'stroke-dasharray': '5 4' } : {}) })).append(el('title', {}, r.type));
    lines.append(el('circle', { class: 'rv-fade', style: `--i:${j}`, 'data-k': k, cx: from[0] + off, cy: from[1], r: 3.5, fill: C[label], stroke: '#fff' }));
    const g = node(label, CX, y, n, img ? `${n.properties.id} ×${count}` : n.properties.id, j);
    if (!img) { g.insertBefore(el('text', { class: 'rv-cnt', x: CX, y }, count > 99 ? '99+' : count), g.lastChild); at.set(n.id, y); }
    if (b) nodes.append(el('rect', { class: 'rv-src', x: BX + b.x - 3, y: by + b.y - 3, width: b.width + 6, height: b.height + 6, rx: 4 })); // shows while the node before it is hovered or focused
  });
  // its pattern above, and a dotted line to each drawn component the taxonomy says that pattern uses
  const py = Math.max(34, by - 56);
  for (const { r, n } of ends(is, 'IS').slice(0, 1)) {
    lines.appendChild(el('path', { class: 'rv-edge rv-fade', 'data-k': `r${r.id}`, d: `M${MX} ${by}V${py + 17}`, stroke: C.Pattern, 'stroke-width': 2 })).append(el('title', {}, r.type));
    node('Pattern', MX, py, n, n.properties.id, parts.length, 'left');
    for (const u of ends(uses, 'USES_COMPONENT')) {
      if (u.r.start_node !== n.id || !at.has(u.n.id)) continue;
      lines.appendChild(el('path', { class: 'rv-edge rv-fade', style: `--i:${parts.length}`, 'data-k': `r${u.r.id}`, d: `M${MX + 17} ${py}C${CX - 70} ${py} ${CX - 52} ${at.get(u.n.id) - 44} ${CX - 14} ${at.get(u.n.id) - 17}`, stroke: C.Pattern, 'stroke-dasharray': '2 4', 'stroke-linecap': 'round' })).append(el('title', {}, u.r.type));
    }
  }
  // its techniques below: one trunk down from the picture, an elbow to each, names to the right
  const tech = ends(styled, 'STYLED_WITH'), t0 = by + bigH + 40, step = Math.min(30, (H - 24 - t0) / Math.max(1, tech.length - 1));
  tech.forEach(({ r, n }, j) => {
    const y = t0 + j * step, i = parts.length + 1 + j;
    lines.appendChild(el('path', { class: 'rv-edge rv-fade', style: `--i:${i}`, 'data-k': `r${r.id}`, d: `M${BX + 24} ${by + bigH}V${y - 8}q0 8 8 8H${BX + 49}`, stroke: C.Technique, 'stroke-dasharray': '1 5', 'stroke-linecap': 'round', 'stroke-width': 2 })).append(el('title', {}, r.type));
    node('Technique', BX + 62, y, n, n.properties.id, i);
  });
}

export function closeSection(svg) {
  const s = drawn.get(svg);
  if (!s) return;
  s.open.replaceChildren();
  for (const t of s.tiles.querySelectorAll('.rv-tile')) { t.classList.remove('on'); t.setAttribute('aria-expanded', 'false'); }
  s.now = null; lay(s, false);
}
