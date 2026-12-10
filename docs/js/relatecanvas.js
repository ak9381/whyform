// The Relate screen's Graph lens: the whole graph of this tab, read from Relate, on one canvas. Dots by label, the
// sections Claude picked as pictures. Drawn by force-graph (MIT, docs/vendor/force-graph), a global set by show.html.
// The statements and the pure helpers come first and import in Node; only mountCanvas touches the page.
import { COLORS, OTHER } from './resultgraph.js';
import { REF_COLORS } from './refgraph.js';
import { wireframeNode } from './wireframe.js';

export const ALL_NODES = 'MATCH (n) RETURN id(n) AS i, labels(n)[0] AS l, n.id AS id, n.name AS name';
export const ALL_RELS = 'MATCH (a)-[r]->(b) RETURN id(a) AS a, id(b) AS b, type(r) AS t';
export const ONE = 'MATCH (n) WHERE id(n) = $i RETURN n'; // the card of a picked node
// one colour per label, the same as the Recipe lens where it has one
export const LABEL_COLORS = { ...COLORS, ...REF_COLORS, Ingredient: '#f59e0b', Embedding: '#38bdf8', Site: '#16a34a', Loading: '#db2777', Tell: '#ea580c', Recall: '#475569' };
export const colorOf = label => LABEL_COLORS[label] ?? OTHER;
export const CHIPS = 9, PIC = REF_COLORS.Section;

const num = v => Number(v).toLocaleString('en-US');
export const nice = v => String(v).replace(/^[a-z]{2}:/, '').replace(/^prov-/, '').replace(/-/g, ' ');
export const chipText = (shown, total, label) => `${num(shown)} / ${num(total)} ${label}`;

// Two statements. -> { nodes: [{ id, label, name, val }], links: [{ source, target, type }], labels: [[label, total]] largest first }
export function readWhole(wf) {
  const rows = wf.query(ALL_NODES), rels = wf.query(ALL_RELS), deg = new Map(), count = new Map();
  for (const r of rels) for (const k of [r.a, r.b]) deg.set(k, (deg.get(k) ?? 0) + 1);
  for (const r of rows) count.set(r.l, (count.get(r.l) ?? 0) + 1);
  return {
    nodes: rows.map(r => ({ id: r.i, label: r.l, name: nice(r.name ?? r.id ?? r.l), val: 1 + Math.min(deg.get(r.i) ?? 0, 120) / 4 })), // val: the dot's area, by degree
    links: rels.map(r => ({ source: r.a, target: r.b, type: r.t })),
    labels: [...count].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)),
  };
}

// The legend: the largest labels get a chip each, the small ones share one. -> [{ label, total, labels: [..] }]
export function legend(labels, max = CHIPS) {
  const own = labels.slice(0, max).map(([label, total]) => ({ label, total, labels: [label] })), rest = labels.slice(max);
  return rest.length ? [...own, { label: 'Other', total: rest.reduce((s, [, n]) => s + n, 0), labels: rest.map(([l]) => l) }] : own;
}

// Search: nodes whose name or label holds the text, any case. Under two letters finds nothing.
export function find(nodes, text) {
  const q = String(text ?? '').trim().toLowerCase();
  return q.length < 2 ? [] : nodes.filter(n => n.name.toLowerCase().includes(q) || n.label.toLowerCase().includes(q));
}

// A node's card: up to `max` plain values, words before numbers, no id (the title has it), no lists.
export const cardProps = (properties = {}, max = 4) => Object.entries(properties)
  .filter(([k, v]) => !['id', 'name'].includes(k) && ['string', 'number', 'boolean'].includes(typeof v))
  .sort((a, b) => (typeof a[1] !== 'string') - (typeof b[1] !== 'string')).slice(0, max)
  .map(([k, v]) => [k, typeof v === 'number' ? String(Math.round(v * 100) / 100) : nice(v).slice(0, 40)]);

// What a picked section opens into, from readSection's answer: its pattern, components and image roles.
export const partsOf = detail => [
  ...(detail.pattern ? [{ label: 'Pattern', name: nice(detail.pattern), count: 1 }] : []),
  ...detail.elements.map(e => ({ label: e.kind === 'component' ? 'Component' : 'ImageRole', name: nice(e.type), count: e.count })),
];

// box: #relCanvas. openPick(pick) asks Relate for one section and returns readSection's answer.
// -> { load(data, picks), show(), hide(), light(keys), clear(), pick(id) }
export function mountCanvas(box, { wf, openPick }) {
  const $ = s => box.querySelector(s), el = $('#rcGraph'), keyEl = $('#rcKey'), findEl = $('#rcFind'), hits = $('#rcHits'), cardEl = $('#rcCard');
  const ink = '#1f1c19', sans = getComputedStyle(box).fontFamily, fg = new globalThis.ForceGraph(el);
  let data = { nodes: [], links: [], labels: [] }, by = new Map(), adj = new Map(), pics = new Map();
  const hidden = new Set();
  let sel = null, near = null, found = null, lit = null, open = null, moved = false, ticks = 0;
  const focus = () => lit ?? found ?? near; // the ids that stay bright; null: everything
  const dim = n => { const f = focus(); return !!f && !f.has(n.id); };
  const end = e => (typeof e === 'object' ? e : by.get(e)); // a link's end is an id until the layout starts
  const seen = n => !hidden.has(n.label);
  const redraw = () => fg.nodeColor(fg.nodeColor()); // setting a painter again is how force-graph is told to repaint

  // A picked section: its wireframe, the same size on screen at any zoom, five times that when open.
  const picW = (n, scale) => Math.max(12, 46 / scale) * (open?.node === n ? 5 : 1);
  const paint = (n, ctx, scale) => {
    const img = pics.get(n.id).img, w = picW(n, scale), h = w * 0.75, x = n.x - w / 2, y = n.y - h / 2;
    ctx.save();
    ctx.globalAlpha = dim(n) ? 0.25 : 1;
    ctx.fillStyle = '#fff'; ctx.fillRect(x, y, w, h);
    if (img.complete && img.naturalWidth) ctx.drawImage(img, x, y, w, h);
    ctx.strokeStyle = PIC; ctx.lineWidth = (n === sel ? 4 : 2) / scale; ctx.strokeRect(x, y, w, h);
    ctx.restore();
  };
  // The open section's parts, as a ring of dots around its picture, over a white disc so the names read.
  // A few bright nodes (a search, a pick's neighbours) carry their names; a crowd stays dots.
  const names = (ctx, scale) => {
    const f = found ?? near;
    if (!f || f.size > 40) return;
    ctx.save();
    ctx.font = `500 ${12 / scale}px ${sans}`; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round'; ctx.lineWidth = 3 / scale; ctx.strokeStyle = '#fff'; ctx.fillStyle = ink;
    for (const id of f) {
      const n = by.get(id);
      if (!n || !seen(n) || pics.has(id)) continue;
      const x = n.x + Math.sqrt(n.val) * 3.5 + 3 / scale;
      ctx.strokeText(n.name, x, n.y); ctx.fillText(n.name, x, n.y);
    }
    ctx.restore();
  };
  const ring = (ctx, scale) => {
    if (!open) return names(ctx, scale);
    const { node: n, items } = open, w = picW(n, scale), R = w * 0.92, at = i => { const a = -Math.PI / 2 + (i + 0.5) / items.length * 2 * Math.PI; return [n.x + Math.cos(a) * R, n.y + Math.sin(a) * R * 0.8, Math.cos(a)]; };
    ctx.save();
    ctx.fillStyle = 'rgba(255,255,255,.93)'; ctx.beginPath(); ctx.ellipse(n.x, n.y, R * 1.75, R * 1.05, 0, 0, 2 * Math.PI); ctx.fill();
    ctx.strokeStyle = '#b9b4c4'; ctx.lineWidth = 1.2 / scale; ctx.beginPath();
    items.forEach((_, i) => { const [x, y] = at(i); ctx.moveTo(n.x, n.y); ctx.lineTo(x, y); });
    ctx.stroke();
    paint(n, ctx, scale);
    ctx.font = `500 ${w * 0.06}px ${sans}`; ctx.textBaseline = 'middle';
    items.forEach((it, i) => {
      const [x, y, side] = at(i), r = w * 0.032;
      ctx.fillStyle = colorOf(it.label); ctx.beginPath(); ctx.arc(x, y, r, 0, 2 * Math.PI); ctx.fill();
      ctx.fillStyle = ink; ctx.textAlign = side < 0 ? 'right' : 'left';
      ctx.fillText(it.name + (it.count > 1 ? ` ×${it.count}` : ''), x + (side < 0 ? -1 : 1) * r * 1.6, y);
    });
    ctx.restore();
  };

  const row = (tag, text, cls) => { const e = document.createElement(tag); e.textContent = text; if (cls) e.className = cls; return e; };
  // The card: label, name, a few values Relate returns for this one node, and for a pick the reason it was picked.
  const card = n => {
    cardEl.hidden = !n;
    if (!n) return;
    const got = wf.act('node', () => wf.graphOf(ONE, { i: n.id })).nodes[0], pic = pics.get(n.id), head = row('p', n.label, 'rc-l'), dl = document.createElement('dl');
    head.style.setProperty('--c', colorOf(n.label));
    for (const [k, v] of cardProps(got?.properties)) dl.append(row('dt', k), row('dd', v));
    cardEl.replaceChildren(head, row('strong', n.name), dl, ...(pic?.pick.why ? [row('p', pic.pick.why, 'rc-why')] : []));
  };
  // Pick a node: it and its neighbours stay, the rest steps back. A picture also opens into its parts; again closes it.
  const select = n => {
    if (n && n === sel) n = null;
    sel = n; open = null;
    near = n ? new Set([n.id, ...(adj.get(n.id) ?? [])]) : null;
    card(n);
    const pic = n && pics.get(n.id);
    if (pic) {
      const detail = openPick(pic.pick);
      if (detail.section) open = { node: n, items: partsOf(detail) };
      moved = true; fg.centerAt(n.x / 2, n.y / 2, 500); // half way: the open picture and the graph it belongs to, both in view
    }
    redraw();
  };

  const chips = () => keyEl.replaceChildren(...legend(data.labels).map(g => {
    const li = document.createElement('li'), b = row('button', ''), off = g.labels.every(l => hidden.has(l));
    b.type = 'button'; b.setAttribute('aria-pressed', !off); b.style.setProperty('--c', g.labels.length > 1 ? OTHER : colorOf(g.label));
    b.textContent = chipText(off ? 0 : g.total, g.total, g.label);
    b.addEventListener('click', () => { for (const l of g.labels) off ? hidden.delete(l) : hidden.add(l); chips(); redraw(); });
    li.append(b);
    return li;
  }));

  fg.backgroundColor('#ffffff').nodeRelSize(3.5).nodeLabel(n => (pics.has(n.id) ? '' : n.name)).enableNodeDrag(false).minZoom(0.03).maxZoom(8)
    .nodeColor(n => (dim(n) ? '#e9e7ee' : colorOf(n.label))).nodeVisibility(seen)
    .linkVisibility(l => seen(end(l.source)) && seen(end(l.target)))
    .linkColor(l => { const f = focus(); return !f ? (pics.has(end(l.source).id) ? 'rgba(135,72,156,.3)' : 'rgba(70,70,95,.1)') : f.has(end(l.source).id) && f.has(end(l.target).id) ? 'rgba(40,40,60,.7)' : 'rgba(70,70,95,.04)'; })
    .linkWidth(1)
    .nodeCanvasObjectMode(n => (pics.has(n.id) ? 'replace' : undefined)).nodeCanvasObject(paint)
    .nodePointerAreaPaint((n, color, ctx, scale) => { const w = picW(n, scale); ctx.fillStyle = color; ctx.fillRect(n.x - w / 2, n.y - w * 0.375, w, w * 0.75); })
    .onRenderFramePost(ring)
    .onNodeClick(select).onBackgroundClick(() => select(null))
    .onNodeHover(n => { el.style.cursor = n ? 'pointer' : ''; })
    // the layout runs in animation frames, the camera following it, then stops; after that nothing repaints until something changes
    .cooldownTime(120000).d3AlphaDecay(0.045).d3VelocityDecay(0.3) // it stops by its own cooling, about 150 steps, not by the clock: a tab in the background must not freeze a half-made layout
    .onEngineTick(() => { if (!moved && (ticks++ === 0 || ticks % 30 === 0)) fg.zoomToFit(ticks === 1 ? 0 : 400, 58, seen); })
    .onEngineStop(() => { if (!moved) fg.zoomToFit(500, 58, seen); });
  // Our own force: every dot leans to the middle, so loose nodes stay in one disc; the pictures are held on a ring
  // around that disc, each tied to its neighbours by its own relationships, so none covers the graph or another picture.
  fg.d3Force('charge').strength(-9);
  let ringR = 0;
  fg.d3Force('frame', alpha => {
    const dots = data.nodes.length - pics.size;
    if (!ringR || ticks % 10 === 0) ringR = data.nodes.reduce((s, n) => s + (pics.has(n.id) ? 0 : Math.hypot(n.x, n.y)), 0) / (dots || 1) * 2.3;
    let i = 0;
    for (const n of data.nodes) {
      if (!pics.has(n.id)) { n.vx -= n.x * 0.07 * alpha; n.vy -= n.y * 0.07 * alpha; continue; }
      const a = (i++ + 0.5) / pics.size * 2 * Math.PI - Math.PI / 2;
      n.fx = Math.cos(a) * ringR * 1.12; n.fy = Math.sin(a) * ringR * 0.8;
    }
  });
  for (const type of ['pointerdown', 'wheel']) el.addEventListener(type, () => { moved = true; }, { passive: true });

  let wait = 0;
  findEl.addEventListener('input', () => {
    clearTimeout(wait);
    wait = setTimeout(() => {
      const hit = find(data.nodes, findEl.value);
      found = hit.length ? new Set(hit.map(n => n.id)) : null;
      hits.textContent = findEl.value.trim().length > 1 ? num(hit.length) : '';
      if (found) { moved = true; fg.zoomToFit(600, 90, n => found.has(n.id)); }
      redraw();
    }, 160);
  });
  const [zin, zout, fit] = box.querySelectorAll('#rcZoom button');
  zin.addEventListener('click', () => { moved = true; fg.zoom(fg.zoom() * 1.6, 250); });
  zout.addEventListener('click', () => { moved = true; fg.zoom(fg.zoom() / 1.6, 250); });
  fit.addEventListener('click', () => fg.zoomToFit(400, 58, seen));
  const size = () => { if (!el.clientWidth) return; fg.width(el.clientWidth).height(el.clientHeight); if (!moved && ticks) fg.zoomToFit(0, 58, seen); }; // a new window size fits again, unless the viewer has moved the camera

  return {
    // New data keeps the places of the nodes it shares with the old, so a re-read after a write only settles.
    load(d, picks) {
      pics = new Map(picks.map(p => [Number(p.key.slice(1)), { pick: p, img: Object.assign(new Image(), { onload: redraw, src: wireframeNode(p.section, 240).url }) }]));
      for (const n of d.nodes) { const o = by.get(n.id); if (o) { n.x = o.x; n.y = o.y; } }
      d.nodes.sort((a, b) => pics.has(a.id) - pics.has(b.id)); // pictures are painted last, over the dots
      data = d; by = new Map(d.nodes.map(n => [n.id, n])); adj = new Map();
      for (const l of d.links) for (const [a, b] of [[l.source, l.target], [l.target, l.source]]) (adj.get(a) ?? adj.set(a, new Set()).get(a)).add(b);
      sel = near = found = lit = open = null; ticks = 0; card(null); findEl.value = ''; hits.textContent = '';
      chips(); size();
      fg.graphData({ nodes: d.nodes, links: d.links });
    },
    show() { size(); fg.resumeAnimation(); },
    hide() { fg.pauseAnimation(); },
    size,
    // A log line's result keys ('n12', 'r7'): the nodes among them stay bright. -> how many this canvas has
    light(keys) {
      const ids = keys ? [...keys].filter(k => k[0] === 'n').map(k => Number(k.slice(1))).filter(i => by.has(i)) : [];
      lit = ids.length ? new Set(ids) : null;
      redraw();
      return ids.length;
    },
    clear() { if (sel) select(null); },
    pick(id) { const n = [...pics].find(([, p]) => p.pick.id === id); if (n && by.get(n[0]) !== sel) select(by.get(n[0])); },
  };
}
